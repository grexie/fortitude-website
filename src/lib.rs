#![no_std]

//! Fortitude (FORT) Website Server — built on Solid (`wasi:http/incoming-handler`).
//!
//! Ultra-compact `no_std` WASI Preview 2 component embedding gzip-compressed static assets
//! and crisp Fortitude brand PNGs into a single portable `.solid` artifact.
//!
//! Security hardening:
//! - Per-request bump allocator reset (zero heap exhaustion across pooled invocations)
//! - Full security headers (`CSP`, `HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Vary`)
//! - Strict `GET` / `HEAD` method allow-list (`405 Method Not Allowed` with `Allow: GET, HEAD`)

extern crate alloc;
mod negotiation;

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
static ALLOC: BumpAlloc<{ 1024 * 1024 }> = BumpAlloc {
    heap: UnsafeCell::new([0u8; 1024 * 1024]),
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
const TFRC20_SVG_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/tokens/tfrc20.svg.gz"));
const FIXTURES_JSON_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIXTURES.json.gz"));
const CONTRACT_WIT_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/contract.wit.gz"));
const CHAIN_CTX_WIT_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/chain-ctx.wit.gz"));
const CHAIN_STATE_WIT_GZ: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/chain-state.wit.gz"));
const CRYPTO_PQ_WIT_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/crypto-pq.wit.gz"));

const LOGO_PNG: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/raw/logo.png"));
const FAVICON_PNG: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/raw/favicon.png"));
const FAVICON_ICO: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/raw/favicon.ico"));
const APPLE_TOUCH_ICON_PNG: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/raw/apple-touch-icon.png"));
const OG_IMAGE_JPG: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/raw/og-image.jpg"));
const PLANETARY5_CHART_PNG: &[u8] = include_bytes!(concat!(
    env!("OUT_DIR"),
    "/raw/engineering/benchmarks/planetary5_dual_axis_chart.png"
));
const CHAOS7_CHART_PNG: &[u8] = include_bytes!(concat!(
    env!("OUT_DIR"),
    "/raw/engineering/benchmarks/chaos7_dual_axis_chart.png"
));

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
        let (path, query) = raw_path.split_once('?').unwrap_or((&raw_path, ""));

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

        // Binary image & icon assets (already compressed; cache for 24h)
        let raw_asset: Option<(&str, &[u8])> = match path {
            "/logo.png" => Some(("image/png", LOGO_PNG)),
            "/favicon.png" => Some(("image/png", FAVICON_PNG)),
            "/favicon.ico" => Some(("image/x-icon", FAVICON_ICO)),
            "/apple-touch-icon.png" => Some(("image/png", APPLE_TOUCH_ICON_PNG)),
            "/og-image.jpg" | "/og-image-v054.jpg" | "/og-image-v060.jpg" => {
                Some(("image/jpeg", OG_IMAGE_JPG))
            }
            "/engineering/benchmarks/planetary5_dual_axis_chart.png" => {
                Some(("image/png", PLANETARY5_CHART_PNG))
            }
            "/engineering/benchmarks/chaos7_dual_axis_chart.png" => {
                Some(("image/png", CHAOS7_CHART_PNG))
            }
            _ => None,
        };
        if let Some((ct, bytes)) = raw_asset {
            send_response(
                response_out,
                200,
                ct,
                false,
                is_head,
                "public, max-age=86400",
                bytes,
            );
            return;
        }

        let asset: Option<(&str, &[u8])> = match path {
            "/" | "/index.html" => Some(("text/html; charset=utf-8", INDEX_HTML_GZ)),
            "/engineering" | "/engineering/" | "/engineering/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/engineering/index.html.gz")),
            )),
            "/engineering/privacy" | "/engineering/privacy/" | "/engineering/privacy/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/engineering/privacy/index.html.gz")),
            )),
            "/engineering/faucet" | "/engineering/faucet/" | "/engineering/faucet/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/engineering/faucet/index.html.gz")),
            )),
            "/engineering/standards" | "/engineering/standards/" | "/engineering/standards/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/engineering/standards/index.html.gz")),
            )),
            "/engineering/benchmarks" | "/engineering/benchmarks/" | "/engineering/benchmarks/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/engineering/benchmarks/index.html.gz")),
            )),
            "/engineering/architecture" | "/engineering/architecture/" | "/engineering/architecture/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/engineering/architecture/index.html.gz")),
            )),
            "/tx" | "/tx/" | "/tx/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/tx/index.html.gz")),
            )),
            p if is_tx_hash_route(p) => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/tx/index.html.gz")),
            )),
            "/tx.js" => Some(("application/javascript; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/tx.js.gz")))),
            "/home.css" => Some(("text/css; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/home.css.gz")))),
            "/home.js" => Some(("application/javascript; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/home.js.gz")))),
            "/economics.css" => Some(("text/css; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/economics.css.gz")))),
            "/economics.js" => Some(("application/javascript; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/economics.js.gz")))),
            "/styles.css" | env!("FORT_STYLE") => Some(("text/css; charset=utf-8", STYLES_CSS_GZ)),
            "/app.js" | env!("FORT_SCRIPT") => Some(("application/javascript; charset=utf-8", APP_JS_GZ)),
            "/tokens/tfrc20.svg" => Some(("image/svg+xml", TFRC20_SVG_GZ)),
            "/specs/FIP-101-treasuries.json" => Some(("application/json; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIP-101-treasuries.json.gz")))),
            "/specs/FIP-106-inputs.json" => Some(("application/json; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIP-106-inputs.json.gz")))),
            "/specs/FIXTURES.json" => Some(("application/json; charset=utf-8", FIXTURES_JSON_GZ)),
            "/wit/contract.wit" => Some(("text/plain; charset=utf-8", CONTRACT_WIT_GZ)),
            "/wit/chain-ctx.wit" | "/wit/deps/chain-ctx/chain-ctx.wit" => {
                Some(("text/plain; charset=utf-8", CHAIN_CTX_WIT_GZ))
            }
            "/wit/chain-state.wit" | "/wit/deps/chain-state/chain-state.wit" => {
                Some(("text/plain; charset=utf-8", CHAIN_STATE_WIT_GZ))
            }
            "/wit/crypto-pq.wit" | "/wit/deps/crypto-pq/crypto-pq.wit" => {
                Some(("text/plain; charset=utf-8", CRYPTO_PQ_WIT_GZ))
            }
            "/reader.css" => Some(("text/css; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/reader.css.gz")))),
            "/reader.js" => Some(("application/javascript; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/reader.js.gz")))),
            _ => {
                let raw_only = path == "/.well-known/skill.md";
                let path = match path {
                    "/specs" | "/specs/" => "/specs/README.md",
                    "/forlica" | "/forlica/" => "/forlica/README.md",
                    "/rpc" | "/rpc/" => "/rpc/README.md",
                    "/skill" | "/skill/" | "/SKILL.md" | "/.well-known/skill.md" => {
                        "/skill/SKILL.md"
                    }
                    other => other,
                };
                let pair: Option<(&[u8], &[u8])> =
                    include!(concat!(env!("OUT_DIR"), "/spec_routes.rs"));
                pair.map(|(markdown, html)| {
                    if raw_only {
                        return ("text/markdown; charset=utf-8", markdown);
                    }
                    let req_headers = request.headers();
                    let headers = req_headers.get(&"accept".to_string());
                    let total_accept_len: usize = headers.iter().map(|v| v.len()).sum();
                    let ua_headers = req_headers.get(&"user-agent".to_string());
                    let total_ua_len: usize = ua_headers.iter().map(|v| v.len()).sum();
                    let ua_slice = if total_ua_len < 1024 {
                        ua_headers.as_slice()
                    } else {
                        &[]
                    };
                    if total_accept_len < 4096
                        && negotiation::wants_html_with_ua(
                            query,
                            headers.iter().map(|v| v.as_slice()),
                            ua_slice.iter().map(|v| v.as_slice()),
                        )
                    {
                        ("text/html; charset=utf-8", html)
                    } else {
                        ("text/markdown; charset=utf-8", markdown)
                    }
                })
            }
        };

        let accept_enc_vals = request.headers().get(&"accept-encoding".to_string());
        let accept_enc_len: usize = accept_enc_vals.iter().map(|v| v.len()).sum();
        let accepts_gzip = accept_enc_len < 1024
            && accept_enc_vals
                .iter()
                .any(|v| header_accepts_gzip(v.as_slice()));

        match asset {
            Some((ct, gz)) => {
                let cc = match path {
                    // Shared caches may ignore Vary on .md paths.
                    _ if path.ends_with(".md")
                        || matches!(
                            path,
                            "/specs"
                                | "/specs/"
                                | "/forlica"
                                | "/forlica/"
                                | "/rpc"
                                | "/rpc/"
                                | "/skill"
                                | "/skill/"
                        ) => "private, no-store, no-transform",
                    "/" | "/index.html"
                    | "/engineering" | "/engineering/" | "/engineering/index.html"
                    | "/engineering/privacy" | "/engineering/privacy/" | "/engineering/privacy/index.html"
                    | "/engineering/faucet" | "/engineering/faucet/" | "/engineering/faucet/index.html"
                    | "/engineering/standards" | "/engineering/standards/" | "/engineering/standards/index.html"
                    | "/engineering/benchmarks" | "/engineering/benchmarks/" | "/engineering/benchmarks/index.html"
                    | "/engineering/architecture" | "/engineering/architecture/" | "/engineering/architecture/index.html"
                    | "/tx" | "/tx/" | "/tx/index.html" | "/tx.js"
                    | "/home.css" | "/home.js" | "/economics.css" | "/economics.js" | "/reader.css" | "/reader.js" | "/app.js" | "/styles.css" => "private, no-store, must-revalidate",
                    p if is_tx_hash_route(p) => "private, no-store, must-revalidate",
                    env!("FORT_SCRIPT") | env!("FORT_STYLE") => "public, max-age=31536000, immutable",
                    _ => "public, max-age=300",
                };
                if accepts_gzip {
                    send_response(response_out, 200, ct, true, is_head, cc, gz);
                } else if let Some(raw) = gunzip_bytes(gz) {
                    send_response(response_out, 200, ct, false, is_head, cc, &raw);
                } else {
                    send_response(
                        response_out,
                        406,
                        "text/plain; charset=utf-8",
                        false,
                        is_head,
                        "no-store",
                        b"Not Acceptable",
                    );
                }
            }
            None => send_response(
                response_out,
                404,
                "text/html; charset=utf-8",
                false,
                is_head,
                "no-store",
                b"<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>404 - Fortitude</title><link rel=icon href='/favicon.ico' sizes=any><link rel=stylesheet href='/styles.css'></head><body class=page-404><img class=page-404-logo src='/logo.png' width='56' height='56' alt='Fortitude'><h1>404</h1><p class=page-404-msg>Resource not found.</p><p><a class=page-404-link href='/'>Return to Fortitude</a></p></body></html>",
            ),
        }
    }
}

fn is_tx_hash_route(path: &str) -> bool {
    let Some(rest) = path.strip_prefix("/tx/") else {
        return false;
    };
    let rest = rest.trim_end_matches('/');
    let hex = rest
        .strip_prefix("0x")
        .or_else(|| rest.strip_prefix("0X"))
        .unwrap_or(rest);
    hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit())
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
    }
    let vary = if cache_control == "private, no-store, no-transform" {
        "Accept, User-Agent, Accept-Encoding"
    } else {
        "Accept-Encoding"
    };
    let _ = headers.set(&"vary".to_string(), &[vary.as_bytes().to_vec()]);
    if status == 405 {
        let _ = headers.set(&"allow".to_string(), &[b"GET, HEAD".to_vec()]);
    }
    // Security headers (`[S-04]`)
    let _ = headers.set(
        &"content-security-policy".to_string(),
        &[b"default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self' https://rpc.testnet-maranaia.fortitude.grexie.com https://rpc.testnet.fortitude.grexie.com https://rpc.mainnet.fortitude.grexie.com; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'".to_vec()],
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

fn header_accepts_gzip(raw: &[u8]) -> bool {
    let Ok(s) = core::str::from_utf8(raw) else {
        return false;
    };
    for part in s.split(',') {
        let mut iter = part.split(';');
        let enc = iter.next().unwrap_or("").trim();
        if enc.eq_ignore_ascii_case("gzip") || enc.eq_ignore_ascii_case("x-gzip") {
            let zero_q = iter
                .filter_map(|p| p.split_once('='))
                .find(|(k, _)| k.trim().eq_ignore_ascii_case("q"))
                .map_or(false, |(_, v)| {
                    let v = v.trim();
                    v == "0" || v == "0.0" || v == "0.00" || v == "0.000"
                });
            if !zero_q {
                return true;
            }
        }
    }
    false
}

fn gunzip_bytes(gz: &[u8]) -> Option<alloc::vec::Vec<u8>> {
    if gz.len() < 18 || gz[0] != 0x1f || gz[1] != 0x8b || gz[2] != 8 {
        return None;
    }
    let flg = gz[3];
    let mut pos = 10usize;
    if flg & 0x04 != 0 {
        if pos + 2 > gz.len() {
            return None;
        }
        let xlen = u16::from_le_bytes([gz[pos], gz[pos + 1]]) as usize;
        pos = pos.checked_add(2)?.checked_add(xlen)?;
    }
    if flg & 0x08 != 0 {
        while pos < gz.len() && gz[pos] != 0 {
            pos += 1;
        }
        pos = pos.checked_add(1)?;
    }
    if flg & 0x10 != 0 {
        while pos < gz.len() && gz[pos] != 0 {
            pos += 1;
        }
        pos = pos.checked_add(1)?;
    }
    if flg & 0x02 != 0 {
        pos = pos.checked_add(2)?;
    }
    if pos + 8 > gz.len() {
        return None;
    }
    const MAX_INFLATE_BYTES: usize = 512 * 1024;
    let isize_offset = gz.len() - 4;
    let expected_len = u32::from_le_bytes([
        gz[isize_offset],
        gz[isize_offset + 1],
        gz[isize_offset + 2],
        gz[isize_offset + 3],
    ]) as usize;
    if expected_len > MAX_INFLATE_BYTES {
        return None;
    }
    let deflate = &gz[pos..gz.len() - 8];
    let mut out = alloc::vec![0u8; expected_len];
    let mut decomp = alloc::boxed::Box::new(miniz_oxide::inflate::core::DecompressorOxide::new());
    let (status, in_consumed, out_written) = miniz_oxide::inflate::core::decompress(
        &mut decomp,
        deflate,
        &mut out,
        0,
        miniz_oxide::inflate::core::inflate_flags::TINFL_FLAG_USING_NON_WRAPPING_OUTPUT_BUF,
    );
    if status == miniz_oxide::inflate::TINFLStatus::Done
        && in_consumed == deflate.len()
        && out_written == expected_len
    {
        Some(out)
    } else {
        None
    }
}
