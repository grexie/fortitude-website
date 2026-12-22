#![no_std]

//! Fortitude (FORT) Website Server — built on Solid (`wasi:http/incoming-handler`).
//!
//! Ultra-compact `no_std` WASI Preview 2 component embedding gzip-compressed static assets
//! and crisp Fortitude brand PNGs into a single portable `.solid` artifact.
//!
//! Security hardening (`v0.1.1`):
//! - Per-request bump allocator reset (zero heap exhaustion across pooled invocations)
//! - Full security headers (`CSP`, `HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Vary`)
//! - Strict `GET` / `HEAD` method allow-list (`405 Method Not Allowed` otherwise)

extern crate alloc;

use alloc::alloc::{GlobalAlloc, Layout};
use alloc::string::ToString;
use core::cell::UnsafeCell;
use wasi::http::types::{
    Fields, IncomingRequest, Method, OutgoingBody, OutgoingResponse, ResponseOutparam,
};

struct BumpAlloc<const N: usize> {
    heap: UnsafeCell<[u8; N]>,
    offset: UnsafeCell<usize>,
}

unsafe impl<const N: usize> Sync for BumpAlloc<N> {}

impl<const N: usize> BumpAlloc<N> {
    /// Resets bump cursor at the beginning of each single-threaded WASI HTTP invocation
    /// so pooled Wasmtime instances never exhaust linear memory (`[S-04]`).
    #[inline]
    unsafe fn reset(&self) {
        *self.offset.get() = 0;
    }
}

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
const FIR1_MD_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/FIR1.md.gz"));
const TFRC20_SVG_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/tokens/tfrc20.svg.gz"));
const SPECS_README_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/README.md.gz"));
const FORLICA_MD_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FORLICA.md.gz"));
const FIXTURES_JSON_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIXTURES.json.gz"));
const FIP_1_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIP-1.md.gz"));
const FIP_4_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIP-4.md.gz"));
const FIP_155_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIP-155.md.gz"));
const FIP_1559_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIP-1559.md.gz"));
const FIP_2930_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIP-2930.md.gz"));
const FIP_4337_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIP-4337.md.gz"));
const FRC_20_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FRC-20.md.gz"));
const FRC_165_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FRC-165.md.gz"));
const FRC_721_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FRC-721.md.gz"));
const FRC_1155_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FRC-1155.md.gz"));
const FRC_2612_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FRC-2612.md.gz"));
const FRC_4626_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FRC-4626.md.gz"));
const CONTRACT_WIT_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/contract.wit.gz"));
const CHAIN_CTX_WIT_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/chain-ctx.wit.gz"));
const CHAIN_STATE_WIT_GZ: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/chain-state.wit.gz"));
const CRYPTO_PQ_WIT_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/crypto-pq.wit.gz"));

const LOGO_PNG: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/raw/logo.png"));
const FAVICON_PNG: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/raw/favicon.png"));
const APPLE_TOUCH_ICON_PNG: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/raw/apple-touch-icon.png"));

struct FortitudeWebsiteServer;

wasi::http::proxy::export!(FortitudeWebsiteServer);

impl wasi::exports::http::incoming_handler::Guest for FortitudeWebsiteServer {
    fn handle(request: IncomingRequest, response_out: ResponseOutparam) {
        // SAFETY: Wasm32 is single-threaded; no live allocations survive between HTTP invocations.
        unsafe {
            ALLOC.reset();
        }

        let method = request.method();
        let is_head = matches!(method, Method::Head);
        if !matches!(method, Method::Get | Method::Head) {
            send_response(
                response_out,
                405,
                "text/plain; charset=utf-8",
                false,
                false,
                "no-store",
                b"Method Not Allowed",
            );
            return;
        }

        let raw_path = request.path_with_query().unwrap_or_else(|| "/".to_string());
        let path = raw_path.split('?').next().unwrap_or("/");

        if path == "/healthz" {
            send_response(
                response_out,
                200,
                "application/json; charset=utf-8",
                false,
                is_head,
                "no-store",
                concat!(r#"{"status":"ok","service":"fortitude-website","version":""#,
                    env!("FORT_RELEASE"), r#"","wip":true,"runtime":"solid-hosted","wasip2":true}"#).as_bytes(),
            );
            return;
        }

        // Binary PNG assets (already compressed; cache for 24h)
        let png_asset: Option<&[u8]> = match path {
            "/logo.png" => Some(LOGO_PNG),
            "/favicon.png" | "/favicon.ico" => Some(FAVICON_PNG),
            "/apple-touch-icon.png" => Some(APPLE_TOUCH_ICON_PNG),
            _ => None,
        };
        if let Some(bytes) = png_asset {
            send_response(
                response_out,
                200,
                "image/png",
                false,
                is_head,
                "public, max-age=86400",
                bytes,
            );
            return;
        }

        let asset: Option<(&str, &[u8])> = match path {
            "/" | "/index.html" => Some(("text/html; charset=utf-8", INDEX_HTML_GZ)),
            "/styles.css" => Some(("text/css; charset=utf-8", STYLES_CSS_GZ)),
            "/app.js" | env!("FORT_SCRIPT") => Some(("application/javascript; charset=utf-8", APP_JS_GZ)),
            "/FORTITUDE.md" => Some(("text/markdown; charset=utf-8", FORTITUDE_MD_GZ)),
            "/FIR1.md" => Some(("text/markdown; charset=utf-8", FIR1_MD_GZ)),
            "/tokens/tfrc20.svg" => Some(("image/svg+xml", TFRC20_SVG_GZ)),
            "/specs" | "/specs/" | "/specs/README.md" => {
                Some(("text/markdown; charset=utf-8", SPECS_README_GZ))
            }
            "/specs/FORLICA.md" => Some(("text/markdown; charset=utf-8", FORLICA_MD_GZ)),
            "/specs/FIP-101-treasuries.json" => Some(("application/json; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIP-101-treasuries.json.gz")))),
            "/specs/FIP-106-inputs.json" => Some(("application/json; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIP-106-inputs.json.gz")))),
            "/specs/FIXTURES.json" => Some(("application/json; charset=utf-8", FIXTURES_JSON_GZ)),
            "/specs/FIP-1.md" => Some(("text/markdown; charset=utf-8", FIP_1_GZ)),
            "/specs/FIP-4.md" => Some(("text/markdown; charset=utf-8", FIP_4_GZ)),
            "/specs/FIP-155.md" => Some(("text/markdown; charset=utf-8", FIP_155_GZ)),
            "/specs/FIP-1559.md" => Some(("text/markdown; charset=utf-8", FIP_1559_GZ)),
            "/specs/FIP-2930.md" => Some(("text/markdown; charset=utf-8", FIP_2930_GZ)),
            "/specs/FIP-4337.md" => Some(("text/markdown; charset=utf-8", FIP_4337_GZ)),
            "/specs/FRC-20.md" => Some(("text/markdown; charset=utf-8", FRC_20_GZ)),
            "/specs/FRC-165.md" => Some(("text/markdown; charset=utf-8", FRC_165_GZ)),
            "/specs/FRC-721.md" => Some(("text/markdown; charset=utf-8", FRC_721_GZ)),
            "/specs/FRC-1155.md" => Some(("text/markdown; charset=utf-8", FRC_1155_GZ)),
            "/specs/FRC-2612.md" => Some(("text/markdown; charset=utf-8", FRC_2612_GZ)),
            "/specs/FRC-4626.md" => Some(("text/markdown; charset=utf-8", FRC_4626_GZ)),
            "/wit/contract.wit" => Some(("text/plain; charset=utf-8", CONTRACT_WIT_GZ)),
            "/wit/chain-ctx.wit" => Some(("text/plain; charset=utf-8", CHAIN_CTX_WIT_GZ)),
            "/wit/chain-state.wit" => Some(("text/plain; charset=utf-8", CHAIN_STATE_WIT_GZ)),
            "/wit/crypto-pq.wit" => Some(("text/plain; charset=utf-8", CRYPTO_PQ_WIT_GZ)),
            _ => include!(concat!(env!("OUT_DIR"), "/spec_routes.rs")),
        };

        match asset {
            Some((ct, gz)) => send_response(
                response_out,
                200,
                ct,
                true,
                is_head,
                match path {
                    "/" | "/index.html" | "/app.js" => "no-cache, must-revalidate",
                    env!("FORT_SCRIPT") => "public, max-age=31536000, immutable",
                    _ => "public, max-age=300",
                },
                gz,
            ),
            None => send_response(
                response_out,
                404,
                "text/html; charset=utf-8",
                false,
                is_head,
                "no-store",
                b"<!doctype html><html><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>404 - Fortitude</title></head><body style='font-family:-apple-system,sans-serif;padding:64px 20px;text-align:center;background:#07070c;color:#f5f5f7'><img src='/logo.png' width='56' height='56' alt='Fortitude' style='margin-bottom:16px'><h1>404</h1><p style='color:#a1a1a6'>Resource not found.</p><p><a href='/' style='color:#c084fc'>Return to Fortitude</a></p></body></html>",
            ),
        }
    }
}

fn send_response(
    out: ResponseOutparam,
    status: u16,
    content_type: &str,
    gzip: bool,
    head_only: bool,
    cache_control: &str,
    body: &[u8],
) {
    let headers = Fields::new();
    let _ = headers.set(&"content-type".to_string(), &[content_type.as_bytes().to_vec()]);
    let _ = headers.set(
        &"content-length".to_string(),
        &[body.len().to_string().into_bytes()],
    );
    let _ = headers.set(
        &"cache-control".to_string(),
        &[cache_control.as_bytes().to_vec()],
    );
    if gzip {
        let _ = headers.set(&"content-encoding".to_string(), &[b"gzip".to_vec()]);
        let _ = headers.set(&"vary".to_string(), &[b"Accept-Encoding".to_vec()]);
    }
    // Security headers (`[S-04]`)
    let _ = headers.set(
        &"content-security-policy".to_string(),
        &[b"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' https://rpc-testnet-v0.1.2.fortitude.grexie.com https://rpc.fortitude.grexie.com; base-uri 'none'; frame-ancestors 'none'".to_vec()],
    );
    let _ = headers.set(&"x-content-type-options".to_string(), &[b"nosniff".to_vec()]);
    let _ = headers.set(&"x-frame-options".to_string(), &[b"DENY".to_vec()]);
    let _ = headers.set(
        &"referrer-policy".to_string(),
        &[b"strict-origin-when-cross-origin".to_vec()],
    );
    let _ = headers.set(
        &"permissions-policy".to_string(),
        &[b"camera=(), microphone=(), geolocation=()".to_vec()],
    );
    let _ = headers.set(
        &"strict-transport-security".to_string(),
        &[b"max-age=31536000; includeSubDomains".to_vec()],
    );
    let _ = headers.set(&"x-powered-by".to_string(), &[b"solid-hosted-wasip2".to_vec()]);

    let resp = OutgoingResponse::new(headers);
    let _ = resp.set_status_code(status);
    let ob = resp.body().expect("outgoing body");
    ResponseOutparam::set(out, Ok(resp));

    if !head_only {
        if let Ok(stream) = ob.write() {
            for chunk in body.chunks(4096) {
                if stream.blocking_write_and_flush(chunk).is_err() {
                    break;
                }
            }
            drop(stream);
        }
    }
    let _ = OutgoingBody::finish(ob, None);
}
