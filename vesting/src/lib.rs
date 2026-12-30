#![no_std]
//! Standalone Solid Hosted treasury site. Read-only HTTP and no signing keys.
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

struct Vesting;

wasi::http::proxy::export!(Vesting);

impl wasi::exports::http::incoming_handler::Guest for Vesting {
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
        let (status, mime, cc, data): (u16, &str, &str, &[u8]) = match path {
            "/" | "/index.html" => (
                200,
                "text/html; charset=utf-8",
                "no-store",
                include_bytes!("../public/index.html"),
            ),
            "/view.js" => (
                200,
                "text/javascript; charset=utf-8",
                "no-store",
                include_bytes!("../public/view.js"),
            ),
            "/chain.js" => (
                200,
                "text/javascript; charset=utf-8",
                "no-store",
                include_bytes!("../public/chain.js"),
            ),
            "/wallet.js" => (
                200,
                "text/javascript; charset=utf-8",
                "no-store",
                include_bytes!("../public/wallet.js"),
            ),
            "/style.css" => (
                200,
                "text/css; charset=utf-8",
                "no-store",
                include_bytes!("../public/style.css"),
            ),
            "/logo.png" => (
                200,
                "image/png",
                "public, max-age=86400",
                include_bytes!("../../public/logo.png"),
            ),
            "/favicon.png" => (
                200,
                "image/png",
                "public, max-age=86400",
                include_bytes!("../../public/favicon.png"),
            ),
            "/favicon.ico" => (
                200,
                "image/x-icon",
                "public, max-age=86400",
                include_bytes!("../../public/favicon.ico"),
            ),
            "/apple-touch-icon.png" => (
                200,
                "image/png",
                "public, max-age=86400",
                include_bytes!("../../public/apple-touch-icon.png"),
            ),
            "/og-image.jpg" => (
                200,
                "image/jpeg",
                "public, max-age=86400",
                include_bytes!("../../public/og-image.jpg"),
            ),
            "/healthz" => (
                200,
                "application/json",
                "no-store",
                br#"{"status":"ok","service":"fortitude-vesting","version":"0.8.9"}"#,
            ),
            _ => (404, "text/plain", "no-store", b"Not found"),
        };
        send_response(response_out, status, mime, false, is_head, cc, data);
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
    let _ = headers.set(
        &"content-type".to_string(),
        &[content_type.as_bytes().to_vec()],
    );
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
        let vary = if cache_control == "private, no-store" {
            "Accept, Accept-Encoding"
        } else {
            "Accept-Encoding"
        };
        let _ = headers.set(&"vary".to_string(), &[vary.as_bytes().to_vec()]);
    }
    if status == 405 {
        let _ = headers.set(&"allow".to_string(), &[b"GET, HEAD".to_vec()]);
    }
    // Security headers (`[S-04]`)
    let _ = headers.set(
        &"content-security-policy".to_string(),
        &[b"default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self' https://honeypot.grexie.com wss://honeypot.grexie.com https://rpc.mainnet.fortitude.grexie.com wss://rpc.mainnet.fortitude.grexie.com https://rpc.testnet-maranaia.fortitude.grexie.com wss://rpc.testnet-maranaia.fortitude.grexie.com; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'".to_vec()],
    );
    let _ = headers.set(
        &"x-content-type-options".to_string(),
        &[b"nosniff".to_vec()],
    );
    let _ = headers.set(&"x-frame-options".to_string(), &[b"DENY".to_vec()]);
    let _ = headers.set(&"referrer-policy".to_string(), &[b"no-referrer".to_vec()]);
    let _ = headers.set(
        &"permissions-policy".to_string(),
        &[b"camera=(), microphone=(), geolocation=()".to_vec()],
    );
    let _ = headers.set(
        &"cross-origin-opener-policy".to_string(),
        &[b"same-origin-allow-popups".to_vec()],
    );
    let _ = headers.set(
        &"strict-transport-security".to_string(),
        &[b"max-age=31536000; includeSubDomains".to_vec()],
    );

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
