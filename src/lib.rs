//! Fortitude (FORT) Website Server — built on Solid (`wasi:http/incoming-handler`).
//!
//! Serves the Apple-style Work-in-Progress Fortitude website (`fortitude.grexie.com`),
//! `FORTITUDE.md`, and WIT contract specifications (`/wit/*.wit`) directly from read-only
//! `EmbeddedFs` inside a single self-booting `solid pkg` executable with zero temp-dir extraction.

use std::fs;
use wasi::http::types::{
    Fields, IncomingRequest, OutgoingBody, OutgoingResponse, ResponseOutparam,
};

struct FortitudeWebsiteServer;

wasi::http::proxy::export!(FortitudeWebsiteServer);

impl wasi::exports::http::incoming_handler::Guest for FortitudeWebsiteServer {
    fn handle(request: IncomingRequest, response_out: ResponseOutparam) {
        let raw_path = request
            .path_with_query()
            .unwrap_or_else(|| "/".to_string());
        let path = raw_path.split('?').next().unwrap_or("/");

        if path == "/healthz" {
            send_response(
                response_out,
                200,
                "application/json; charset=utf-8",
                br#"{"status":"ok","service":"fortitude-website","wip":true,"runtime":"solid-wasip2","embedded":true}"#,
            );
            return;
        }

        // Strict path sanitization: reject traversal or null bytes.
        if path.contains("..") || path.contains('\0') || path.contains('\\') {
            send_response(
                response_out,
                400,
                "text/plain; charset=utf-8",
                b"400 Bad Request",
            );
            return;
        }

        let clean = match path {
            "/" | "/index.html" => "/public/index.html".to_string(),
            p => format!("/public/{}", p.trim_start_matches('/')),
        };

        match fs::read(&clean) {
            Ok(bytes) => {
                let ct = content_type_for(&clean);
                send_response(response_out, 200, ct, &bytes);
            }
            Err(_) => {
                send_response(
                    response_out,
                    404,
                    "text/html; charset=utf-8",
                    b"<!doctype html><html><head><meta charset=utf-8><title>404 - Fortitude</title></head><body style='font-family:-apple-system,sans-serif;padding:64px;text-align:center;background:#fbfbfd;color:#1d1d1f'><h1>404</h1><p>Resource not found in embedded Solid bundle.</p><p><a href='/' style='color:#0071e3'>Return to Fortitude</a></p></body></html>",
                );
            }
        }
    }
}

fn content_type_for(path: &str) -> &'static str {
    if path.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if path.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if path.ends_with(".js") {
        "application/javascript; charset=utf-8"
    } else if path.ends_with(".json") {
        "application/json; charset=utf-8"
    } else if path.ends_with(".svg") {
        "image/svg+xml"
    } else if path.ends_with(".md") {
        "text/markdown; charset=utf-8"
    } else if path.ends_with(".wit") || path.ends_with(".txt") || path.ends_with(".toml") {
        "text/plain; charset=utf-8"
    } else {
        "application/octet-stream"
    }
}

fn send_response(out: ResponseOutparam, status: u16, content_type: &str, body: &[u8]) {
    let headers = Fields::new();
    let _ = headers.set(&"content-type".to_string(), &[content_type.as_bytes().to_vec()]);
    let _ = headers.set(
        &"content-length".to_string(),
        &[body.len().to_string().into_bytes()],
    );
    let _ = headers.set(&"x-powered-by".to_string(), &[b"solid-wasip2".to_vec()]);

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
