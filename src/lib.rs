#![no_std]

//! Fortitude (FORT) Website Server — built on Solid (`wasi:http/incoming-handler`).
//!
//! Ultra-compact `no_std` WASI Preview 2 component embedding gzip-compressed static assets
//! (`index.html`, `styles.css`, `app.js`, `FORTITUDE.md`, `/wit/*.wit`) directly into a
//! single portable `.solid` artifact for Solid Hosted (`https://fortitude.grexie.com`).

extern crate alloc;

use alloc::alloc::{GlobalAlloc, Layout};
use alloc::string::ToString;
use core::cell::UnsafeCell;
use wasi::http::types::{
    Fields, IncomingRequest, OutgoingBody, OutgoingResponse, ResponseOutparam,
};

struct BumpAlloc<const N: usize> {
    heap: UnsafeCell<[u8; N]>,
    offset: UnsafeCell<usize>,
}

unsafe impl<const N: usize> Sync for BumpAlloc<N> {}

unsafe impl<const N: usize> GlobalAlloc for BumpAlloc<N> {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let off = &mut *self.offset.get();
        let align = layout.align().max(8);
        let start = (*off + align - 1) & !(align - 1);
        let end = start.saturating_add(layout.size());
        if end > N {
            return core::ptr::null_mut();
        }
        *off = end;
        (*self.heap.get()).as_mut_ptr().add(start)
    }

    unsafe fn dealloc(&self, _ptr: *mut u8, _layout: Layout) {}
}

#[global_allocator]
static ALLOC: BumpAlloc<{ 256 * 1024 }> = BumpAlloc {
    heap: UnsafeCell::new([0u8; 256 * 1024]),
    offset: UnsafeCell::new(0),
};

#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

#[allow(suspicious_runtime_symbol_definitions)]
#[no_mangle]
pub unsafe extern "C" fn memcmp(s1: *const u8, s2: *const u8, n: usize) -> i32 {
    for i in 0..n {
        let a = *s1.add(i);
        let b = *s2.add(i);
        if a != b {
            return (a as i32) - (b as i32);
        }
    }
    0
}

#[no_mangle]
pub unsafe extern "C" fn cabi_realloc(
    old_ptr: *mut u8,
    old_size: usize,
    align: usize,
    new_size: usize,
) -> *mut u8 {
    use alloc::alloc::{alloc, realloc};
    if new_size == 0 {
        return align as *mut u8;
    }
    let layout = Layout::from_size_align_unchecked(new_size, align.max(1));
    if old_size == 0 {
        alloc(layout)
    } else {
        let old_layout = Layout::from_size_align_unchecked(old_size, align.max(1));
        realloc(old_ptr, old_layout, new_size)
    }
}

const INDEX_HTML_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/index.html.gz"));
const STYLES_CSS_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/styles.css.gz"));
const APP_JS_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/app.js.gz"));
const FORTITUDE_MD_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/FORTITUDE.md.gz"));
const CONTRACT_WIT_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/contract.wit.gz"));
const CHAIN_CTX_WIT_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/chain-ctx.wit.gz"));
const CHAIN_STATE_WIT_GZ: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/chain-state.wit.gz"));
const CRYPTO_PQ_WIT_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/crypto-pq.wit.gz"));

struct FortitudeWebsiteServer;

wasi::http::proxy::export!(FortitudeWebsiteServer);

impl wasi::exports::http::incoming_handler::Guest for FortitudeWebsiteServer {
    fn handle(request: IncomingRequest, response_out: ResponseOutparam) {
        let raw_path = request.path_with_query().unwrap_or_else(|| "/".to_string());
        let path = raw_path.split('?').next().unwrap_or("/");

        if path == "/healthz" {
            send_response(
                response_out,
                200,
                "application/json; charset=utf-8",
                false,
                br#"{"status":"ok","service":"fortitude-website","wip":true,"runtime":"solid-hosted","wasip2":true}"#,
            );
            return;
        }

        let asset: Option<(&str, &[u8])> = match path {
            "/" | "/index.html" => Some(("text/html; charset=utf-8", INDEX_HTML_GZ)),
            "/styles.css" => Some(("text/css; charset=utf-8", STYLES_CSS_GZ)),
            "/app.js" => Some(("application/javascript; charset=utf-8", APP_JS_GZ)),
            "/FORTITUDE.md" => Some(("text/markdown; charset=utf-8", FORTITUDE_MD_GZ)),
            "/wit/contract.wit" => Some(("text/plain; charset=utf-8", CONTRACT_WIT_GZ)),
            "/wit/chain-ctx.wit" => Some(("text/plain; charset=utf-8", CHAIN_CTX_WIT_GZ)),
            "/wit/chain-state.wit" => Some(("text/plain; charset=utf-8", CHAIN_STATE_WIT_GZ)),
            "/wit/crypto-pq.wit" => Some(("text/plain; charset=utf-8", CRYPTO_PQ_WIT_GZ)),
            _ => None,
        };

        match asset {
            Some((ct, gz)) => send_response(response_out, 200, ct, true, gz),
            None => send_response(
                response_out,
                404,
                "text/html; charset=utf-8",
                false,
                b"<!doctype html><html><head><meta charset=utf-8><title>404 - Fortitude</title></head><body style='font-family:-apple-system,sans-serif;padding:64px;text-align:center;background:#fbfbfd;color:#1d1d1f'><h1>404</h1><p>Resource not found.</p><p><a href='/' style='color:#0071e3'>Return to Fortitude</a></p></body></html>",
            ),
        }
    }
}

fn send_response(
    out: ResponseOutparam,
    status: u16,
    content_type: &str,
    gzip: bool,
    body: &[u8],
) {
    let headers = Fields::new();
    let _ = headers.set(&"content-type".to_string(), &[content_type.as_bytes().to_vec()]);
    let _ = headers.set(
        &"content-length".to_string(),
        &[body.len().to_string().into_bytes()],
    );
    let _ = headers.set(&"cache-control".to_string(), &[b"public, max-age=300".to_vec()]);
    if gzip {
        let _ = headers.set(&"content-encoding".to_string(), &[b"gzip".to_vec()]);
    }
    let _ = headers.set(&"x-powered-by".to_string(), &[b"solid-hosted-wasip2".to_vec()]);

    let resp = OutgoingResponse::new(headers);
    let _ = resp.set_status_code(status);
    let ob = resp.body().expect("outgoing body");
    ResponseOutparam::set(out, Ok(resp));

    if let Ok(stream) = ob.write() {
        for chunk in body.chunks(4096) {
            if stream.blocking_write_and_flush(chunk).is_err() {
                break;
            }
        }
        drop(stream);
    }
    let _ = OutgoingBody::finish(ob, None);
}
