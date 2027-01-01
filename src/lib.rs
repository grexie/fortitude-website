//! Fortitude (FORT) Website Server — built on Solid (`wasi:http/incoming-handler`).
//!
//! Portable WASI Preview 2 component serving:
//! - Embedded pre-gzipped landing, engineering, and compiled spec/Forlica/RPC pages
//! - Live S3-backed Blog (`solid-storage` VFS at `/blog`) rendered strictly as HTML
//!   with YAML frontmatter (`title`, `date`), syntax-highlighted code blocks, native MathML,
//!   S3-backed images, and left-sidebar TOC (strictly blocking dotfiles, `README.txt`, & `.md`)
//! - Dynamic `/sitemap.xml` covering all static pages and all live S3 blog posts
//! - Home page dynamically featuring up to 2 most recent blog posts

#![cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]

mod blog;
mod negotiation;
#[path = "../render/reader.rs"]
#[allow(dead_code)]
mod reader;

use wasi::http::types::{
    Fields, IncomingRequest, Method, OutgoingBody, OutgoingResponse, ResponseOutparam,
};

const INDEX_HTML_RAW: &str = include_str!("../public/index.html");
const RELEASE_JSON: &[u8] = include_bytes!("../release.json");
const STYLES_CSS_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/styles.css.gz"));
const APP_JS_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/app.js.gz"));
const TFRC20_SVG_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gz/tokens/tfrc20.svg.gz"));
const FIXTURES_JSON_GZ: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/gz/specs/FIXTURES.json.gz"));
const CONTRACT_WIT_GZ: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/contract.wit.gz"));
const CHAIN_CTX_WIT_GZ: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/chain-ctx.wit.gz"));
const CHAIN_STATE_WIT_GZ: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/chain-state.wit.gz"));
const CRYPTO_PQ_WIT_GZ: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/gz/wit/crypto-pq.wit.gz"));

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

const SITEMAP_STATIC_URLS: &[&str] = include!(concat!(env!("OUT_DIR"), "/sitemap_static.rs"));

const NOT_FOUND_HTML: &[u8] = b"<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>404 - Fortitude</title><link rel=icon href='/favicon.ico' sizes=any><link rel=stylesheet href='/styles.css'></head><body class=page-404><img class=page-404-logo src='/logo.png' width='56' height='56' alt='Fortitude'><h1>404</h1><p class=page-404-msg>Resource not found.</p><p><a class=page-404-link href='/'>Return to Fortitude</a></p></body></html>";

const DEFAULT_CSP: &str = "default-src 'self'; img-src 'self' data: https:; style-src 'self' https://hello.grexie.com; script-src 'self' https://hello.grexie.com; connect-src 'self' https://rpc.testnet-maranaia.fortitude.grexie.com https://rpc.mainnet.fortitude.grexie.com https://p.grexie.com https://hello.grexie.com wss://hello.grexie.com; worker-src 'self' blob:; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const SVG_SANDBOX_CSP: &str = "default-src 'none'; sandbox";

#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
struct FortitudeWebsiteServer;

#[cfg(target_arch = "wasm32")]
wasi::http::proxy::export!(FortitudeWebsiteServer);

impl wasi::exports::http::incoming_handler::Guest for FortitudeWebsiteServer {
    fn handle(request: IncomingRequest, response_out: ResponseOutparam) {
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
                None,
                None,
            );
            return;
        }

        let raw_path = request.path_with_query().unwrap_or_else(|| "/".to_string());
        let (path, query) = raw_path.split_once('?').unwrap_or((&raw_path, ""));

        // Never serve dotfiles or README.txt anywhere on the site
        if path_contains_forbidden_segment(path) {
            send_not_found(response_out, is_head);
            return;
        }

        if path == "/healthz" {
            send_response(
                response_out,
                200,
                "application/json; charset=utf-8",
                false,
                is_head,
                "no-store",
                concat!(
                    r#"{"status":"ok","service":"fortitude-website","version":""#,
                    env!("FORT_RELEASE"),
                    r#"","wip":true,"runtime":"solid-hosted","wasip2":true,"blog_vfs":true}"#
                )
                .as_bytes(),
                None,
                None,
            );
            return;
        }

        if path == "/release.json" {
            send_response(
                response_out,
                200,
                "application/json; charset=utf-8",
                false,
                is_head,
                "public, max-age=300",
                RELEASE_JSON,
                None,
                None,
            );
            return;
        }

        if path == "/wit" {
            send_redirect(response_out, 301, &redirect_with_query("/wit/", query), is_head);
            return;
        }

        if path == "/wit/" || path == "/wit/index.html" {
            let html = wit_index_html();
            send_response(
                response_out,
                200,
                "text/html; charset=utf-8",
                false,
                is_head,
                "public, max-age=300",
                html.as_bytes(),
                None,
                None,
            );
            return;
        }

        if path == "/robots.txt" {
            send_response(
                response_out,
                200,
                "text/plain; charset=utf-8",
                false,
                is_head,
                "public, max-age=3600",
                b"User-agent: *\nAllow: /\nSitemap: https://fortitude.grexie.com/sitemap.xml\n",
                None,
                None,
            );
            return;
        }

        if path == "/sitemap.xml" {
            let posts = blog::list_posts();
            let xml = blog::render_sitemap_xml(SITEMAP_STATIC_URLS, &posts);
            send_response(
                response_out,
                200,
                "application/xml; charset=utf-8",
                false,
                is_head,
                "public, max-age=300",
                xml.as_bytes(),
                None,
                None,
            );
            return;
        }

        // Home page: dynamically inject up to 2 most recent blog posts from the S3 VFS
        if path == "/" || path == "/index.html" {
            let posts = blog::list_posts();
            let refs: Vec<blog::BlogPostSummaryRef<'_>> =
                posts.iter().take(2).map(Into::into).collect();
            let section_html = blog::render_home_recent_section(&refs);
            let rendered = INDEX_HTML_RAW.replace("<!-- BLOG_RECENT_POSTS -->", &section_html);
            send_response(
                response_out,
                200,
                "text/html; charset=utf-8",
                false,
                is_head,
                "public, max-age=60, stale-while-revalidate=300",
                rendered.as_bytes(),
                None,
                None,
            );
            return;
        }

        if path == "/rss.xml" || path == "/feed.xml" || path == "/blog/feed.xml" {
            send_redirect(response_out, 301, "/blog/rss.xml", is_head);
            return;
        }

        if path == "/blog/rss.xml" {
            let xml = blog::render_blog_rss_xml_from_fs();
            send_response(
                response_out,
                200,
                "application/rss+xml; charset=utf-8",
                false,
                is_head,
                "public, max-age=300",
                xml.as_bytes(),
                None,
                None,
            );
            return;
        }

        // Blog section (always HTML; raw .md, dotfiles, and README.txt are strictly forbidden)
        if path == "/blog" {
            send_redirect(response_out, 301, &redirect_with_query("/blog/", query), is_head);
            return;
        }
        if path == "/blog/" {
            let posts = blog::list_posts();
            let html = blog::render_blog_index_html(&posts);
            send_response(
                response_out,
                200,
                "text/html; charset=utf-8",
                false,
                is_head,
                "public, max-age=60, stale-while-revalidate=300",
                html.as_bytes(),
                None,
                None,
            );
            return;
        }
        if let Some(rest) = path.strip_prefix("/blog/") {
            handle_blog_subpath(rest, query, is_head, response_out);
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
                None,
                None,
            );
            return;
        }

        let asset: Option<(&str, &[u8])> = match path {
            "/quickstart" | "/quickstart/" | "/quickstart/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/quickstart/index.html.gz")),
            )),
            "/quickstart/PrivateCounter.for" => Some((
                "text/plain; charset=utf-8",
                include_bytes!(concat!(
                    env!("OUT_DIR"),
                    "/gz/quickstart/PrivateCounter.for.gz"
                )),
            )),
            "/quickstart/create-counter.mjs" => Some((
                "application/javascript; charset=utf-8",
                include_bytes!(concat!(
                    env!("OUT_DIR"),
                    "/gz/quickstart/create-counter.mjs.gz"
                )),
            )),
            "/quickstart/update-counter.mjs" => Some((
                "application/javascript; charset=utf-8",
                include_bytes!(concat!(
                    env!("OUT_DIR"),
                    "/gz/quickstart/update-counter.mjs.gz"
                )),
            )),
            "/quickstart.css" => Some((
                "text/css; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/quickstart.css.gz")),
            )),
            "/quickstart.js" => Some((
                "application/javascript; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/quickstart.js.gz")),
            )),
            "/engineering" | "/engineering/" | "/engineering/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/engineering/index.html.gz")),
            )),
            "/engineering/privacy"
            | "/engineering/privacy/"
            | "/engineering/privacy/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(
                    env!("OUT_DIR"),
                    "/gz/engineering/privacy/index.html.gz"
                )),
            )),
            "/engineering/faucet" | "/engineering/faucet/" | "/engineering/faucet/index.html" => {
                Some((
                    "text/html; charset=utf-8",
                    include_bytes!(concat!(
                        env!("OUT_DIR"),
                        "/gz/engineering/faucet/index.html.gz"
                    )),
                ))
            }
            "/engineering/standards"
            | "/engineering/standards/"
            | "/engineering/standards/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(
                    env!("OUT_DIR"),
                    "/gz/engineering/standards/index.html.gz"
                )),
            )),
            "/engineering/benchmarks"
            | "/engineering/benchmarks/"
            | "/engineering/benchmarks/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(
                    env!("OUT_DIR"),
                    "/gz/engineering/benchmarks/index.html.gz"
                )),
            )),
            "/engineering/architecture"
            | "/engineering/architecture/"
            | "/engineering/architecture/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(
                    env!("OUT_DIR"),
                    "/gz/engineering/architecture/index.html.gz"
                )),
            )),
            "/tx" | "/tx/" | "/tx/index.html" => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/tx/index.html.gz")),
            )),
            p if is_tx_hash_route(p) => Some((
                "text/html; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/tx/index.html.gz")),
            )),
            "/tx.js" => Some((
                "application/javascript; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/tx.js.gz")),
            )),
            "/home.css" => Some((
                "text/css; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/home.css.gz")),
            )),
            "/home.js" => Some((
                "application/javascript; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/home.js.gz")),
            )),
            "/console-guard.js" => Some((
                "application/javascript; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/console-guard.js.gz")),
            )),
            "/posthog.js" => Some((
                "application/javascript; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/posthog.js.gz")),
            )),
            "/economics.css" => Some((
                "text/css; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/economics.css.gz")),
            )),
            "/economics.js" => Some((
                "application/javascript; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/economics.js.gz")),
            )),
            "/styles.css" | env!("FORT_STYLE") => Some(("text/css; charset=utf-8", STYLES_CSS_GZ)),
            "/app.js" | env!("FORT_SCRIPT") => {
                Some(("application/javascript; charset=utf-8", APP_JS_GZ))
            }
            "/tokens/tfrc20.svg" => Some(("image/svg+xml", TFRC20_SVG_GZ)),
            "/specs/FIP-101-treasuries.json" => Some((
                "application/json; charset=utf-8",
                include_bytes!(concat!(
                    env!("OUT_DIR"),
                    "/gz/specs/FIP-101-treasuries.json.gz"
                )),
            )),
            "/specs/FIP-106-inputs.json" => Some((
                "application/json; charset=utf-8",
                include_bytes!(concat!(
                    env!("OUT_DIR"),
                    "/gz/specs/FIP-106-inputs.json.gz"
                )),
            )),
            "/specs/FIXTURES.json" => Some(("application/json; charset=utf-8", FIXTURES_JSON_GZ)),
            "/specs/RELEASE_SIGNING_KEY.pub" => Some((
                "text/plain; charset=utf-8",
                include_bytes!(concat!(
                    env!("OUT_DIR"),
                    "/gz/specs/RELEASE_SIGNING_KEY.pub.gz"
                )),
            )),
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
            "/reader.css" => Some((
                "text/css; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/reader.css.gz")),
            )),
            "/reader.js" => Some((
                "application/javascript; charset=utf-8",
                include_bytes!(concat!(env!("OUT_DIR"), "/gz/reader.js.gz")),
            )),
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
                    "/quickstart"
                    | "/quickstart/"
                    | "/quickstart/index.html"
                    | "/quickstart/PrivateCounter.for"
                    | "/quickstart/create-counter.mjs"
                    | "/quickstart/update-counter.mjs"
                    | "/quickstart.css"
                    | "/quickstart.js"
                    | "/engineering"
                    | "/engineering/"
                    | "/engineering/index.html"
                    | "/engineering/privacy"
                    | "/engineering/privacy/"
                    | "/engineering/privacy/index.html"
                    | "/engineering/faucet"
                    | "/engineering/faucet/"
                    | "/engineering/faucet/index.html"
                    | "/engineering/standards"
                    | "/engineering/standards/"
                    | "/engineering/standards/index.html"
                    | "/engineering/benchmarks"
                    | "/engineering/benchmarks/"
                    | "/engineering/benchmarks/index.html"
                    | "/engineering/architecture"
                    | "/engineering/architecture/"
                    | "/engineering/architecture/index.html"
                    | "/tx"
                    | "/tx/"
                    | "/tx/index.html"
                    | "/tx.js"
                    | "/home.css"
                    | "/home.js"
                    | "/economics.css"
                    | "/economics.js"
                    | "/console-guard.js"
                    | "/posthog.js"
                    | "/reader.css"
                    | "/reader.js"
                    | "/app.js"
                    | "/styles.css" => "private, no-store, must-revalidate",
                    p if is_tx_hash_route(p) => "private, no-store, must-revalidate",
                    env!("FORT_SCRIPT") | env!("FORT_STYLE") => "public, max-age=31536000, immutable",
                    _ => "public, max-age=300",
                };
                let csp_override = csp_override_for_path(path);
                if accepts_gzip {
                    send_response(
                        response_out,
                        200,
                        ct,
                        true,
                        is_head,
                        cc,
                        gz,
                        None,
                        csp_override,
                    );
                } else if let Some(raw) = gunzip_bytes(gz) {
                    send_response(
                        response_out,
                        200,
                        ct,
                        false,
                        is_head,
                        cc,
                        &raw,
                        None,
                        csp_override,
                    );
                } else {
                    send_response(
                        response_out,
                        406,
                        "text/plain; charset=utf-8",
                        false,
                        is_head,
                        "no-store",
                        b"Not Acceptable",
                        None,
                        None,
                    );
                }
            }
            None => send_not_found(response_out, is_head),
        }
    }
}

fn path_contains_forbidden_segment(path: &str) -> bool {
    // Allow explicit well-known skill discovery endpoint only
    if path == "/.well-known/skill.md" {
        return false;
    }
    for seg in path.split('/').filter(|s| !s.is_empty()) {
        if seg.starts_with('.') || seg.eq_ignore_ascii_case("readme.txt") {
            return true;
        }
    }
    false
}

fn handle_blog_subpath(rest: &str, query: &str, is_head: bool, out: ResponseOutparam) {
    // Strictly block empty, raw markdown, dotfiles, README.txt, or traversal
    if rest.is_empty()
        || rest.to_ascii_lowercase().ends_with(".md")
        || rest.to_ascii_lowercase().ends_with(".md/")
    {
        send_not_found(out, is_head);
        return;
    }

    // 1. Canonical blog post route: `/blog/<slug>/`
    // Direct O(1) `<slug>.md` read (+ optional O(1) `index.json` sidebar); never scans the full directory on cache miss (`DOCS-002`).
    if let Some(slug) = rest.strip_suffix('/') {
        if !slug.contains('/') && blog::is_valid_slug(slug) {
            let sidebar_posts = blog::load_manifest_posts().unwrap_or_default();
            if let Some(html) = blog::render_blog_post_html(slug, &sidebar_posts) {
                send_response(
                    out,
                    200,
                    "text/html; charset=utf-8",
                    false,
                    is_head,
                    "public, max-age=60, stale-while-revalidate=300",
                    html.as_bytes(),
                    None,
                    None,
                );
                return;
            }
        }
        send_not_found(out, is_head);
        return;
    }

    // 2. Non-trailing-slash slug (`/blog/<slug>`): redirect 301 to `/blog/<slug>/` if valid post exists
    if !rest.contains('/') && blog::post_exists(rest) {
        send_redirect(
            out,
            301,
            &redirect_with_query(&format!("/blog/{rest}/"), query),
            is_head,
        );
        return;
    }

    // 3. Allowlisted S3-backed blog image asset (`/blog/images/...` or `/blog/<slug>/foo.png`)
    if let Some((ct, bytes)) = blog::read_blog_image(rest) {
        let csp_override = if ct == "image/svg+xml" {
            Some("default-src 'none'; sandbox")
        } else {
            None
        };
        send_response(
            out,
            200,
            ct,
            false,
            is_head,
            "public, max-age=3600",
            &bytes,
            None,
            csp_override,
        );
        return;
    }

    send_not_found(out, is_head);
}

fn send_not_found(out: ResponseOutparam, is_head: bool) {
    send_response(
        out,
        404,
        "text/html; charset=utf-8",
        false,
        is_head,
        "no-store",
        NOT_FOUND_HTML,
        None,
        None,
    );
}

fn redirect_with_query(target: &str, query: &str) -> String {
    if query.is_empty() {
        target.to_string()
    } else {
        format!("{target}?{query}")
    }
}

fn send_redirect(out: ResponseOutparam, status: u16, location: &str, is_head: bool) {
    send_response(
        out,
        status,
        "text/plain; charset=utf-8",
        false,
        is_head,
        "public, max-age=300",
        b"",
        Some(location),
        None,
    );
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

#[allow(clippy::too_many_arguments)]
fn send_response(
    out: ResponseOutparam,
    status: u16,
    content_type: &str,
    mut gzip: bool,
    head_only: bool,
    cache_control: &str,
    body: &[u8],
    location: Option<&str>,
    csp_override: Option<&str>,
) {
    let mut injected_buf: Option<Vec<u8>> = None;
    if status == 200 && content_type.starts_with("text/html") {
        if let Some((token, host, ui_host)) = read_posthog_config() {
            if gzip {
                if let Some(plain) = gunzip_bytes(body) {
                    if let Some(updated) =
                        inject_posthog_meta_with(&plain, &token, &host, ui_host.as_deref())
                    {
                        injected_buf = Some(updated);
                        gzip = false;
                    }
                }
            } else if let Some(updated) =
                inject_posthog_meta_with(body, &token, &host, ui_host.as_deref())
            {
                injected_buf = Some(updated);
            }
        }
    }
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
    if let Some(loc) = location {
        let _ = headers.set(&"location".to_string(), &[loc.as_bytes().to_vec()]);
    }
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
    let csp = csp_override.unwrap_or(DEFAULT_CSP);
    let _ = headers.set(&"content-security-policy".to_string(), &[csp.as_bytes().to_vec()]);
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

fn header_accepts_gzip(raw: &[u8]) -> bool {
    let Ok(s) = std::str::from_utf8(raw) else {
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

fn gunzip_bytes(gz: &[u8]) -> Option<Vec<u8>> {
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
    let mut out = vec![0u8; expected_len];
    let mut decomp = Box::new(miniz_oxide::inflate::core::DecompressorOxide::new());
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

fn csp_override_for_path(path: &str) -> Option<&'static str> {
    if path == "/tokens/tfrc20.svg" {
        Some(SVG_SANDBOX_CSP)
    } else {
        None
    }
}

fn wit_index_html() -> String {
    concat!(
        r##"<!doctype html>
<html lang="en" id="top">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>WIT Contract World Index | Fortitude</title>
  <meta name="description" content="Canonical WASI Preview 2 WIT contract interfaces for Fortitude smart contracts.">
  <meta name="theme-color" content="#ffffff">
  <link rel="canonical" href="https://fortitude.grexie.com/wit/">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="icon" type="image/png" sizes="64x64" href="/favicon.png">
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/reader.css?v=11">
  <script src="/console-guard.js"></script>
  <script defer src="/posthog.js"></script>
  <script defer src="https://hello.grexie.com/support.js"></script>
</head>
<body class="reader">
  <a class="skip" href="#article">Skip to content</a>
  <header class="nav">
    <div class="nav-inner">
      <a class="brand" href="/"><img src="/logo.png" alt="" class="brand-logo" width="28" height="28"><span>Fortitude</span></a>
      <nav class="reader-sections" aria-label="Main">
        <a class="catalog" href="/blog/">Blog</a>
        <a class="catalog" href="/specs/">Standards</a>
        <a class="catalog" href="/forlica/">Forlica Reference</a>
        <a class="catalog" href="/rpc/">RPC Reference</a>
        <a class="catalog" href="/engineering/">Engineering</a>
        <a class="catalog" href="https://fortscan.grexie.com">Explorer</a>
        <a class="catalog" href="https://grants.fortitude.grexie.com">Grants</a>
        <a class="catalog" href="https://vesting.fortitude.grexie.com">Vesting</a>
        <a class="catalog" href="https://bounty.fortitude.grexie.com">Bug Bounty</a>
        <a class="catalog" href="https://honeypot.grexie.com">Honeypot</a>
      </nav>
    </div>
  </header>
  <main>
    <div class="mast">
      <div class="measure">
        <div class="identity"><strong>WASI Preview 2</strong><span class="category">WIT Contract World</span></div>
        <h1>Fortitude WIT Interfaces</h1>
      </div>
    </div>
    <div class="measure layout">
      <aside><a class="back" href="/engineering/architecture/">← Architecture &amp; WIT Viewer</a></aside>
      <article id="article">
        <p>Canonical WASI Preview 2 WebAssembly Interface Types (WIT) definitions synced from <code>grexie/fortitude</code>:</p>
        <ul>
          <li><a href="/wit/contract.wit"><code>/wit/contract.wit</code></a> — Root smart contract world (<code>fortitude:contract</code>)</li>
          <li><a href="/wit/chain-ctx.wit"><code>/wit/chain-ctx.wit</code></a> (<a href="/wit/deps/chain-ctx/chain-ctx.wit"><code>deps/chain-ctx</code></a>) — Execution context, caller tags, <code>FIP-115</code> custody &amp; <code>FIP-117</code> deferred timers</li>
          <li><a href="/wit/chain-state.wit"><code>/wit/chain-state.wit</code></a> (<a href="/wit/deps/chain-state/chain-state.wit"><code>deps/chain-state</code></a>) — Persistent slots, KV state &amp; host-backed transient <code>tload</code>/<code>tstore</code></li>
          <li><a href="/wit/crypto-pq.wit"><code>/wit/crypto-pq.wit</code></a> (<a href="/wit/deps/crypto-pq/crypto-pq.wit"><code>deps/crypto-pq</code></a>) — Fuel-metered PQ signatures, Poseidon2, SHA3 &amp; <code>zk-verify</code></li>
        </ul>
      </article>
    </div>
  </main>
  <footer class="measure">
    <a href="/blog/">Blog</a>
    <a href="/specs/">Standards</a>
    <a href="/forlica/">Forlica Reference</a>
    <a href="/rpc/">RPC Reference</a>
    <a href="/engineering/">Engineering</a>
    <a href="https://fortscan.grexie.com">Explorer</a>
    <a href="https://grants.fortitude.grexie.com">Grants</a>
    <a href="https://vesting.fortitude.grexie.com">Vesting</a>
    <a href="https://bounty.fortitude.grexie.com">Security Bounties</a>
    <a href="https://honeypot.grexie.com">Honeypot</a>
  </footer>
</body>
</html>"##
    )
    .to_string()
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
    let html_str = std::str::from_utf8(html).ok()?;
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
    fn grok_network_001_csp_excludes_stale_testnet_rpc_and_sandboxes_svg() {
        assert!(!DEFAULT_CSP.contains("rpc.testnet.fortitude.grexie.com"));
        assert!(DEFAULT_CSP.contains("https://rpc.testnet-maranaia.fortitude.grexie.com"));
        assert!(DEFAULT_CSP.contains("https://rpc.mainnet.fortitude.grexie.com"));
        assert!(DEFAULT_CSP.contains("style-src 'self' https://hello.grexie.com;"));
        assert!(DEFAULT_CSP.contains("script-src 'self' https://hello.grexie.com;"));
        assert!(!DEFAULT_CSP.contains("script-src 'self' https://p.grexie.com"));
        assert!(DEFAULT_CSP.contains("connect-src 'self' https://rpc.testnet-maranaia.fortitude.grexie.com https://rpc.mainnet.fortitude.grexie.com https://p.grexie.com"));
        assert!(DEFAULT_CSP.contains("https://hello.grexie.com"));
        assert!(DEFAULT_CSP.contains("wss://hello.grexie.com"));
        assert!(DEFAULT_CSP.contains("worker-src 'self' blob:;"));
        assert!(!DEFAULT_CSP.contains("us.i.posthog.com"));
        assert!(!DEFAULT_CSP.contains("us-assets.i.posthog.com"));
        assert!(!DEFAULT_CSP.contains("unsafe-inline"));
        assert!(!DEFAULT_CSP.contains("script-src 'self' https://hello.grexie.com blob:"));
        assert_eq!(csp_override_for_path("/tokens/tfrc20.svg"), Some(SVG_SANDBOX_CSP));
        assert_eq!(csp_override_for_path("/app.js"), None);
    }

    #[test]
    fn posthog_env_normalization_and_html_meta_injection() {
        assert_eq!(normalize_posthog_config("", "", ""), None);
        assert_eq!(normalize_posthog_config("phc_test_123", "", ""), None);
        assert_eq!(
            normalize_posthog_config("phc_test_123", "https://p.grexie.com/", "https://us.posthog.com/"),
            Some((
                "phc_test_123".into(),
                "https://p.grexie.com".into(),
                Some("https://us.posthog.com".into()),
            ))
        );
        assert_eq!(
            normalize_posthog_config("bad\"token", "https://p.grexie.com", ""),
            None
        );
        assert_eq!(
            normalize_posthog_config("phc_test_123", "http://p.grexie.com", ""),
            None
        );
        let sample = b"<html><head><title>x</title></head><body>ok</body></html>";
        let injected = inject_posthog_meta_with(
            sample,
            "phc_test_123",
            "https://p.grexie.com",
            Some("https://us.posthog.com"),
        )
        .expect("inject");
        let injected_s = std::str::from_utf8(&injected).unwrap();
        assert!(injected_s.contains(r#"<meta name="posthog-token" content="phc_test_123">"#));
        assert!(injected_s.contains(r#"<meta name="posthog-host" content="https://p.grexie.com">"#));
        assert!(injected_s.contains(r#"<meta name="posthog-ui-host" content="https://us.posthog.com">"#));
    }

    #[test]
    fn release_json_and_wit_index_are_embedded_and_valid() {
        let rel = std::str::from_utf8(RELEASE_JSON).expect("utf8 release.json");
        assert!(rel.contains(env!("FORT_RELEASE")));
        let wit_html = wit_index_html();
        assert!(wit_html.contains("/wit/contract.wit"));
        assert!(wit_html.contains("/wit/chain-ctx.wit"));
        assert!(wit_html.contains("/wit/chain-state.wit"));
        assert!(wit_html.contains("/wit/crypto-pq.wit"));
    }
}
