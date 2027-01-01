#![cfg_attr(target_arch = "wasm32", no_std)]
#![cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
//! Standalone Solid Hosted treasury site. Read-only HTTP and no signing keys.
extern crate alloc;

use alloc::alloc::{GlobalAlloc, Layout};
use alloc::format;
use alloc::string::{String, ToString};
use alloc::vec::Vec;
use core::cell::UnsafeCell;
use wasi::http::types::{
    Fields, IncomingRequest, Method, OutgoingBody, OutgoingResponse, ResponseOutparam,
};

#[repr(C, align(16))]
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
        // Use raw pointer cast directly (never materialize `&[u8; N]` / `&mut [u8; N]`)
        // to avoid Stacked Borrows / Tree Borrows aliasing UB across live allocations (`DOCS-002`).
        let base_ptr = self.heap.get().cast::<u8>();
        let base = base_ptr as usize;
        let off = &mut *self.offset.get();
        let align = layout.align().max(16);
        let mask = align - 1;
        let Some(cur_addr) = base.checked_add(*off) else {
            return core::ptr::null_mut();
        };
        let Some(rounded) = cur_addr.checked_add(mask) else {
            return core::ptr::null_mut();
        };
        let aligned_addr = rounded & !mask;
        let start = aligned_addr - base;
        let Some(end) = start.checked_add(layout.size()) else {
            return core::ptr::null_mut();
        };
        if end > N {
            return core::ptr::null_mut();
        }
        *off = end;
        base_ptr.add(start)
    }

    unsafe fn dealloc(&self, _ptr: *mut u8, _layout: Layout) {}
}

#[cfg(target_arch = "wasm32")]
#[global_allocator]
static ALLOC: BumpAlloc<{ 1024 * 1024 }> = BumpAlloc {
    heap: UnsafeCell::new([0u8; 1024 * 1024]),
    offset: UnsafeCell::new(0),
};

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

#[cfg(target_arch = "wasm32")]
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

#[cfg(target_arch = "wasm32")]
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

#[cfg(target_arch = "wasm32")]
wasi::http::proxy::export!(Vesting);

const MAX_REQUEST_PATH_BYTES: usize = 4096;
const VESTING_CSP: &str = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self' https://honeypot.grexie.com wss://honeypot.grexie.com https://rpc.mainnet.fortitude.grexie.com wss://rpc.mainnet.fortitude.grexie.com https://rpc.testnet-maranaia.fortitude.grexie.com wss://rpc.testnet-maranaia.fortitude.grexie.com; worker-src 'self'; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

impl wasi::exports::http::incoming_handler::Guest for Vesting {
    fn handle(request: IncomingRequest, response_out: ResponseOutparam) {
        // SAFETY: Wasm32 is single-threaded; no live allocations survive between HTTP invocations.
        #[cfg(target_arch = "wasm32")]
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
        if raw_path.len() > MAX_REQUEST_PATH_BYTES {
            send_response(
                response_out,
                414,
                "text/plain; charset=utf-8",
                false,
                is_head,
                "no-store",
                b"URI Too Long",
            );
            return;
        }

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
            "/pools.js" => (
                200,
                "text/javascript; charset=utf-8",
                "no-store",
                include_bytes!("../public/pools.js"),
            ),
            "/liquidity.js" => (
                200,
                "text/javascript; charset=utf-8",
                "no-store",
                include_bytes!("../public/liquidity.js"),
            ),
            "/wallet.js" => (
                200,
                "text/javascript; charset=utf-8",
                "no-store",
                include_bytes!("../public/wallet.js"),
            ),
            "/mlkem1024.js" => (
                200,
                "text/javascript; charset=utf-8",
                "no-store",
                include_bytes!("../public/mlkem1024.js"),
            ),
            "/console-guard.js" => (
                200,
                "text/javascript; charset=utf-8",
                "no-store",
                include_bytes!("../public/console-guard.js"),
            ),
            "/posthog.js" => (
                200,
                "text/javascript; charset=utf-8",
                "no-store",
                include_bytes!("../public/posthog.js"),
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
                concat!(
                    r#"{"status":"ok","service":"fortitude-vesting","version":""#,
                    env!("CARGO_PKG_VERSION"),
                    r#""}"#
                )
                .as_bytes(),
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
    let injected_buf = if status == 200 && content_type.starts_with("text/html") && !gzip {
        read_posthog_config()
            .and_then(|(token, host, ui_host)| inject_posthog_meta_with(body, &token, &host, ui_host.as_deref()))
    } else {
        None
    };
    let body = injected_buf.as_deref().unwrap_or(body);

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
        &[VESTING_CSP.as_bytes().to_vec()],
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

fn normalize_https_origin(raw: &str) -> Option<String> {
    let origin = raw.trim().trim_end_matches('/');
    if origin.is_empty()
        || origin.len() > 256
        || !origin.starts_with("https://")
        || origin.len() <= "https://".len()
        || origin
            .bytes()
            .any(|b| b <= 0x20 || b >= 0x7f || matches!(b, b'"' | b'\'' | b'<' | b'>'))
    {
        return None;
    }
    Some(origin.to_string())
}

fn normalize_posthog_config(
    raw_token: &str,
    raw_host: &str,
    raw_ui_host: &str,
) -> Option<(String, String, Option<String>)> {
    let token = raw_token.trim();
    if token.is_empty()
        || token.len() > 128
        || !token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return None;
    }
    let host = normalize_https_origin(raw_host)?;
    let ui_host = normalize_https_origin(raw_ui_host);
    Some((token.to_string(), host, ui_host))
}

fn read_posthog_config() -> Option<(String, String, Option<String>)> {
    #[cfg(target_arch = "wasm32")]
    let (token, host, ui_host) = {
        let mut token = String::new();
        let mut host = String::new();
        let mut ui_host = String::new();
        for (k, v) in wasi::cli::environment::get_environment() {
            if k == "POSTHOG_PROJECT_TOKEN" {
                token = v;
            } else if k == "POSTHOG_HOST" {
                host = v;
            } else if k == "POSTHOG_UI_HOST" {
                ui_host = v;
            }
        }
        (token, host, ui_host)
    };
    #[cfg(not(target_arch = "wasm32"))]
    let (token, host, ui_host) = (
        std::env::var("POSTHOG_PROJECT_TOKEN").unwrap_or_default(),
        std::env::var("POSTHOG_HOST").unwrap_or_default(),
        std::env::var("POSTHOG_UI_HOST").unwrap_or_default(),
    );
    normalize_posthog_config(&token, &host, &ui_host)
}

fn inject_posthog_meta_with(
    html: &[u8],
    token: &str,
    host: &str,
    ui_host: Option<&str>,
) -> Option<Vec<u8>> {
    let html_str = core::str::from_utf8(html).ok()?;
    let idx = html_str.find("</head>")?;
    let ui_meta = match ui_host {
        Some(ui) => format!("  <meta name=\"posthog-ui-host\" content=\"{ui}\">\n"),
        None => String::new(),
    };
    let meta = format!(
        "  <meta name=\"posthog-token\" content=\"{token}\">\n  <meta name=\"posthog-host\" content=\"{host}\">\n{ui_meta}"
    );
    let mut out = String::with_capacity(html_str.len() + meta.len());
    out.push_str(&html_str[..idx]);
    out.push_str(&meta);
    out.push_str(&html_str[idx..]);
    Some(out.into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vesting_csp_enforces_strict_self_scripts_with_zero_third_origin_script_tags() {
        assert!(VESTING_CSP.contains("style-src 'self';"));
        assert!(VESTING_CSP.contains("script-src 'self';"));
        assert!(VESTING_CSP.contains("worker-src 'self';"));
        assert!(!VESTING_CSP.contains("hello.grexie.com"));
        assert!(!VESTING_CSP.contains("p.grexie.com"));
        assert!(!VESTING_CSP.contains("blob:"));
        assert!(!VESTING_CSP.contains("us.i.posthog.com"));
        assert!(!VESTING_CSP.contains("us-assets.i.posthog.com"));
        assert!(!VESTING_CSP.contains("unsafe-inline"));

        let html = include_str!("../public/index.html");
        assert!(html.contains(r#"<meta name="posthog-disable-replay" content="true">"#));
        assert!(html.contains(
            r#"<a href="https://hello.grexie.com" target="_blank" rel="noopener noreferrer">Support</a>"#
        ));
        assert!(!html.contains("hello.grexie.com/support.js"));
        // Assert zero third-origin <script> tags (every <script> tag must have a same-origin root-relative src="/...")
        let mut rest = html;
        let mut script_count = 0usize;
        while let Some(idx) = rest.find("<script") {
            let after = &rest[idx..];
            let end = after.find('>').expect("unclosed <script tag");
            let tag = &after[..=end];
            script_count += 1;
            let src_start = tag.find("src=\"").expect("<script> must have src attribute") + 5;
            let src_tail = &tag[src_start..];
            let src_end = src_tail.find('"').expect("unclosed src attribute");
            let src = &src_tail[..src_end];
            assert!(
                src.starts_with('/') && !src.starts_with("//"),
                "vesting index.html must not load third-origin script: {src}"
            );
            rest = &after[end + 1..];
        }
        assert!(script_count > 0, "expected local same-origin <script> tags");
    }

    #[test]
    fn vesting_posthog_config_validation_and_injection() {
        assert_eq!(normalize_posthog_config("", "", ""), None);
        assert_eq!(
            normalize_posthog_config("phc_vest_1", "https://p.grexie.com/", "https://us.posthog.com/"),
            Some((
                "phc_vest_1".into(),
                "https://p.grexie.com".into(),
                Some("https://us.posthog.com".into()),
            ))
        );
        let sample = b"<html><head></head><body>ok</body></html>";
        let injected = inject_posthog_meta_with(
            sample,
            "phc_vest_1",
            "https://p.grexie.com",
            Some("https://us.posthog.com"),
        )
        .expect("inject");
        let s = core::str::from_utf8(&injected).unwrap();
        assert!(s.contains(r#"<meta name="posthog-token" content="phc_vest_1">"#));
        assert!(s.contains(r#"<meta name="posthog-host" content="https://p.grexie.com">"#));
        assert!(s.contains(r#"<meta name="posthog-ui-host" content="https://us.posthog.com">"#));
    }

    #[test]
    fn wallet008_bump_alloc_guarantees_16_byte_alignment_and_1000_sequential_resets() {
        static TEST_ALLOC: BumpAlloc<{ 1024 * 1024 }> = BumpAlloc {
            heap: UnsafeCell::new([0u8; 1024 * 1024]),
            offset: UnsafeCell::new(0),
        };
        assert_eq!(
            core::mem::align_of::<BumpAlloc<{ 1024 * 1024 }>>(),
            16,
            "BumpAlloc struct alignment must be 16"
        );
        unsafe {
            for req in 0..1000usize {
                TEST_ALLOC.reset();
                for align in [1usize, 4, 8, 16, 32] {
                    let layout = Layout::from_size_align(256 + (req % 64), align).unwrap();
                    let ptr = TEST_ALLOC.alloc(layout);
                    assert!(!ptr.is_null(), "OOM at sequential request {req}");
                    assert_eq!(
                        (ptr as usize) % layout.align().max(16),
                        0,
                        "pointer misaligned for align={align}"
                    );
                }
            }

            // DOCS-002: concurrent live allocations do not alias and overflow alignment returns null
            TEST_ALLOC.reset();
            let l1 = Layout::from_size_align(64, 16).unwrap();
            let l2 = Layout::from_size_align(64, 32).unwrap();
            let p1 = TEST_ALLOC.alloc(l1);
            let p2 = TEST_ALLOC.alloc(l2);
            assert!(!p1.is_null() && !p2.is_null());
            core::ptr::write_bytes(p1, 0xAA, 64);
            core::ptr::write_bytes(p2, 0x55, 64);
            assert_eq!(*p1.add(0), 0xAA);
            assert_eq!(*p1.add(63), 0xAA);
            assert_eq!(*p2.add(0), 0x55);
            assert_eq!(*p2.add(63), 0x55);

            // Huge size / alignment returns null cleanly without arithmetic overflow
            let huge_size = Layout::from_size_align((isize::MAX as usize) - 32, 16).unwrap();
            assert!(TEST_ALLOC.alloc(huge_size).is_null());
            let huge_align = Layout::from_size_align(16, 1usize << (usize::BITS - 2)).unwrap();
            assert!(TEST_ALLOC.alloc(huge_align).is_null());
        }
    }
}
