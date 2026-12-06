use std::io::{Read, Seek, SeekFrom};
use std::sync::Arc;

use ruvie_core::media::{parse_byte_range, ByteRangeOutcome, ScopedMediaRegistry};
use tauri::http::{header, Method, Request, Response, StatusCode};
use tauri::UriSchemeResponder;

/// Maximum per-range byte slice returned by the scoped custom URI protocol (4 MiB).
const MAX_RANGE_CHUNK_BYTES: u64 = 4 * 1024 * 1024;
/// Maximum non-range full response size (64 MiB) to avoid loading multi-GB videos into RAM
/// while matching `MAX_HLS_SEGMENT_BYTES` so non-Range HLS segment fetches return `200 OK`.
const MAX_FULL_READ_BYTES: u64 = 64 * 1024 * 1024;

pub(crate) fn is_allowed_media_origin(origin: &str, dev_origins: &[String]) -> bool {
    if matches!(
        origin,
        "http://tauri.localhost" | "https://tauri.localhost" | "tauri://localhost"
    ) {
        return true;
    }
    if cfg!(debug_assertions) {
        if dev_origins.iter().any(|allowed| allowed == origin) {
            return true;
        }
        if matches!(origin, "http://localhost:5173" | "http://127.0.0.1:5173") {
            return true;
        }
        if let Ok(host) = std::env::var("TAURI_DEV_HOST") {
            let host = host.trim();
            if !host.is_empty() && origin == format!("http://{}:5173", host) {
                return true;
            }
        }
    }
    false
}

fn with_origin_cors_headers(
    mut builder: tauri::http::response::Builder,
    allowed_origin: Option<&str>,
) -> tauri::http::response::Builder {
    builder = builder.header(header::VARY, "Origin");
    if let Some(origin) = allowed_origin {
        builder = builder
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin)
            .header(
                header::ACCESS_CONTROL_EXPOSE_HEADERS,
                "Content-Range, Content-Length, Accept-Ranges",
            );
    }
    builder
}

fn percent_decode_sub_path(raw: &str) -> Result<String, &'static str> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err("Invalid percent encoding");
            }
            let hi = (bytes[i + 1] as char)
                .to_digit(16)
                .ok_or("Invalid percent encoding")?;
            let lo = (bytes[i + 2] as char)
                .to_digit(16)
                .ok_or("Invalid percent encoding")?;
            let decoded = ((hi << 4) | lo) as u8;
            if decoded == 0 {
                return Err("Null byte rejected");
            }
            out.push(decoded);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "Invalid UTF-8 path")
}

pub fn build_scoped_media_response(
    registry: &ScopedMediaRegistry,
    method: &Method,
    uri_path: &str,
    range_header: Option<&str>,
    origin_header: Option<&str>,
) -> Response<Vec<u8>> {
    build_scoped_media_response_with_origins(
        registry,
        &[],
        method,
        uri_path,
        range_header,
        origin_header,
    )
}

pub fn build_scoped_media_response_with_origins(
    registry: &ScopedMediaRegistry,
    dev_origins: &[String],
    method: &Method,
    uri_path: &str,
    range_header: Option<&str>,
    origin_header: Option<&str>,
) -> Response<Vec<u8>> {
    let allowed_origin = match origin_header {
        Some(origin) if is_allowed_media_origin(origin, dev_origins) => Some(origin),
        Some(_) => return plain_error(StatusCode::FORBIDDEN, "Origin not allowed", None),
        None => None,
    };

    if method == Method::OPTIONS {
        return with_origin_cors_headers(
            Response::builder()
                .status(StatusCode::NO_CONTENT)
                .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
                .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range, Content-Type"),
            allowed_origin,
        )
        .body(Vec::new())
        .unwrap_or_else(|_| Response::new(Vec::new()));
    }

    if method != Method::GET && method != Method::HEAD {
        return plain_error(
            StatusCode::METHOD_NOT_ALLOWED,
            "Method not allowed",
            allowed_origin,
        );
    }

    // Expected paths:
    //   /item/<token>
    //   /item/<token>/<relative-sub-path>
    let trimmed = uri_path.trim_start_matches('/');
    let mut segments = trimmed.splitn(3, '/');
    let prefix = segments.next().unwrap_or("");
    let token = segments.next().unwrap_or("");
    let raw_sub_path = segments.next().filter(|s| !s.is_empty());

    if prefix != "item" || token.is_empty() {
        return plain_error(
            StatusCode::FORBIDDEN,
            "Invalid scoped media URI",
            allowed_origin,
        );
    }

    let decoded_sub_path = match raw_sub_path {
        Some(raw) => match percent_decode_sub_path(raw) {
            Ok(decoded) => Some(decoded),
            Err(msg) => return plain_error(StatusCode::FORBIDDEN, msg, allowed_origin),
        },
        None => None,
    };

    let (file_path, mime_type) = match registry.resolve(token, decoded_sub_path.as_deref()) {
        Ok(found) => found,
        Err(err) => {
            let status = match err.code() {
                ruvie_core::error::ErrorCode::InvalidInput => StatusCode::FORBIDDEN,
                ruvie_core::error::ErrorCode::UnsupportedFormat => {
                    StatusCode::UNSUPPORTED_MEDIA_TYPE
                }
                _ => StatusCode::NOT_FOUND,
            };
            return plain_error(status, &err.to_string(), allowed_origin);
        }
    };

    let mut file = match std::fs::File::open(&file_path) {
        Ok(f) => f,
        Err(_) => {
            return plain_error(
                StatusCode::NOT_FOUND,
                "Media file not found",
                allowed_origin,
            )
        }
    };

    let file_size = match file.metadata() {
        Ok(m) => m.len(),
        Err(_) => {
            return plain_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Metadata error",
                allowed_origin,
            )
        }
    };

    if method == Method::HEAD {
        return with_origin_cors_headers(
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime_type)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_LENGTH, file_size.to_string())
                .header(header::CACHE_CONTROL, "no-store"),
            allowed_origin,
        )
        .body(Vec::new())
        .unwrap_or_else(|_| Response::new(Vec::new()));
    }

    match parse_byte_range(range_header, file_size, MAX_RANGE_CHUNK_BYTES) {
        ByteRangeOutcome::Unsatisfiable => with_origin_cors_headers(
            Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{}", file_size))
                .header(header::ACCEPT_RANGES, "bytes"),
            allowed_origin,
        )
        .body(Vec::new())
        .unwrap_or_else(|_| Response::new(Vec::new())),
        ByteRangeOutcome::Partial { start, end } => {
            let len = (end - start + 1) as usize;
            let mut buf = vec![0u8; len];
            if file.seek(SeekFrom::Start(start)).is_err() || file.read_exact(&mut buf).is_err() {
                return plain_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Failed to read media range",
                    allowed_origin,
                );
            }
            with_origin_cors_headers(
                Response::builder()
                    .status(StatusCode::PARTIAL_CONTENT)
                    .header(header::CONTENT_TYPE, mime_type)
                    .header(header::ACCEPT_RANGES, "bytes")
                    .header(header::CONTENT_LENGTH, len.to_string())
                    .header(
                        header::CONTENT_RANGE,
                        format!("bytes {}-{}/{}", start, end, file_size),
                    )
                    .header(header::CACHE_CONTROL, "no-store"),
                allowed_origin,
            )
            .body(buf)
            .unwrap_or_else(|_| Response::new(Vec::new()))
        }
        ByteRangeOutcome::Full => {
            if file_size > MAX_FULL_READ_BYTES {
                // Return initial bounded chunk as 206 so WebView video immediately issues byte ranges.
                let end = (MAX_RANGE_CHUNK_BYTES - 1).min(file_size.saturating_sub(1));
                let len = (end + 1) as usize;
                let mut buf = vec![0u8; len];
                if file.read_exact(&mut buf).is_err() {
                    return plain_error(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        "Failed to read media",
                        allowed_origin,
                    );
                }
                return with_origin_cors_headers(
                    Response::builder()
                        .status(StatusCode::PARTIAL_CONTENT)
                        .header(header::CONTENT_TYPE, mime_type)
                        .header(header::ACCEPT_RANGES, "bytes")
                        .header(header::CONTENT_LENGTH, len.to_string())
                        .header(
                            header::CONTENT_RANGE,
                            format!("bytes 0-{}/{}", end, file_size),
                        )
                        .header(header::CACHE_CONTROL, "no-store"),
                    allowed_origin,
                )
                .body(buf)
                .unwrap_or_else(|_| Response::new(Vec::new()));
            }
            let mut buf = Vec::with_capacity(file_size as usize);
            if file
                .take(MAX_FULL_READ_BYTES.saturating_add(1))
                .read_to_end(&mut buf)
                .is_err()
            {
                return plain_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Failed to read media",
                    allowed_origin,
                );
            }
            if buf.len() as u64 > MAX_FULL_READ_BYTES {
                return plain_error(
                    StatusCode::RANGE_NOT_SATISFIABLE,
                    "Media exceeds full-response limit; use Range requests",
                    allowed_origin,
                );
            }
            with_origin_cors_headers(
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, mime_type)
                    .header(header::ACCEPT_RANGES, "bytes")
                    .header(header::CONTENT_LENGTH, buf.len().to_string())
                    .header(header::CACHE_CONTROL, "no-store"),
                allowed_origin,
            )
            .body(buf)
            .unwrap_or_else(|_| Response::new(Vec::new()))
        }
    }
}

pub fn handle_media_protocol(
    registry: ScopedMediaRegistry,
    dev_origins: Arc<Vec<String>>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let method = request.method().clone();
    let uri_path = request.uri().path().to_string();
    let range_header = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let origin_header = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    tauri::async_runtime::spawn_blocking(move || {
        let resp = build_scoped_media_response_with_origins(
            &registry,
            &dev_origins,
            &method,
            &uri_path,
            range_header.as_deref(),
            origin_header.as_deref(),
        );
        responder.respond(resp);
    });
}

fn plain_error(status: StatusCode, msg: &str, allowed_origin: Option<&str>) -> Response<Vec<u8>> {
    with_origin_cors_headers(
        Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, "text/plain; charset=utf-8"),
        allowed_origin,
    )
    .body(msg.as_bytes().to_vec())
    .unwrap_or_else(|_| Response::new(Vec::new()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protocol_serves_200_206_416_and_denies_traversal() {
        let tmp = tempfile::tempdir().unwrap();
        let sample = tmp.path().join("clip.mp4");
        let bytes: Vec<u8> = (0u8..=255u8).cycle().take(2048).collect();
        std::fs::write(&sample, &bytes).unwrap();

        let reg = ScopedMediaRegistry::new();
        let (token, _) = reg.register_file(&sample).unwrap();

        // Full 200 OK without Origin (never emits Access-Control-Allow-Origin: *)
        let full =
            build_scoped_media_response(&reg, &Method::GET, &format!("/item/{token}"), None, None);
        assert_eq!(full.status(), StatusCode::OK);
        assert_eq!(full.body().len(), 2048);
        assert!(full
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .is_none());
        assert_eq!(full.headers().get(header::VARY).unwrap(), "Origin");

        // Allowed app Origin echoes exact origin
        let app_ok = build_scoped_media_response(
            &reg,
            &Method::GET,
            &format!("/item/{token}"),
            None,
            Some("http://tauri.localhost"),
        );
        assert_eq!(app_ok.status(), StatusCode::OK);
        assert_eq!(
            app_ok
                .headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .unwrap(),
            "http://tauri.localhost"
        );
        assert_eq!(app_ok.headers().get(header::VARY).unwrap(), "Origin");

        // Disallowed third-party Origin must receive 403 without ACAO on both GET and OPTIONS
        for method in [Method::GET, Method::OPTIONS] {
            for bad_origin in ["https://vidsrc.sh", "https://evil.example"] {
                let blocked = build_scoped_media_response(
                    &reg,
                    &method,
                    &format!("/item/{token}"),
                    None,
                    Some(bad_origin),
                );
                assert_eq!(blocked.status(), StatusCode::FORBIDDEN);
                assert!(blocked
                    .headers()
                    .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                    .is_none());
            }
        }

        // 206 Partial Content
        let partial = build_scoped_media_response(
            &reg,
            &Method::GET,
            &format!("/item/{token}"),
            Some("bytes=100-199"),
            None,
        );
        assert_eq!(partial.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(partial.body(), &bytes[100..200]);
        assert_eq!(
            partial.headers().get(header::CONTENT_RANGE).unwrap(),
            "bytes 100-199/2048"
        );

        // 416 Range Not Satisfiable
        let bad_range = build_scoped_media_response(
            &reg,
            &Method::GET,
            &format!("/item/{token}"),
            Some("bytes=5000-6000"),
            None,
        );
        assert_eq!(bad_range.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert_eq!(
            bad_range.headers().get(header::CONTENT_RANGE).unwrap(),
            "bytes */2048"
        );

        // Invalid path / arbitrary path attempt denied
        let denied = build_scoped_media_response(
            &reg,
            &Method::GET,
            "/local-file?path=C:/Windows/win.ini",
            None,
            None,
        );
        assert_eq!(denied.status(), StatusCode::FORBIDDEN);

        // Percent-encoded space & Unicode filenames inside directory scope must resolve cleanly,
        // while percent-encoded traversal (%2e%2e%2f) and null bytes (%00) must be denied.
        let chapter_dir = tmp.path().join("manga_pages");
        std::fs::create_dir_all(&chapter_dir).unwrap();
        let spaced_file = chapter_dir.join("page 01 #cover.png");
        std::fs::write(&spaced_file, b"\x89PNG\r\n\x1a\nDATA").unwrap();
        std::fs::write(tmp.path().join("outside.png"), b"\x89PNG\r\n\x1a\nOUT").unwrap();

        let dir_tok = reg.register_directory(&chapter_dir, None).unwrap();
        let encoded_url =
            ruvie_core::media::build_scoped_scheme_url(&dir_tok, Some("page 01 #cover.png"));
        assert!(encoded_url.ends_with("page%2001%20%23cover.png"));
        let path_only = encoded_url
            .split("/item/")
            .nth(1)
            .map(|rest| format!("/item/{rest}"))
            .unwrap();
        let ok_spaced = build_scoped_media_response(&reg, &Method::GET, &path_only, None, None);
        assert_eq!(ok_spaced.status(), StatusCode::OK);
        assert_eq!(ok_spaced.body(), b"\x89PNG\r\n\x1a\nDATA");

        let enc_trav = build_scoped_media_response(
            &reg,
            &Method::GET,
            &format!("/item/{dir_tok}/%2e%2e%2foutside.png"),
            None,
            None,
        );
        assert_eq!(enc_trav.status(), StatusCode::FORBIDDEN);

        let null_trav = build_scoped_media_response(
            &reg,
            &Method::GET,
            &format!("/item/{dir_tok}/page%00.png"),
            None,
            None,
        );
        assert_eq!(null_trav.status(), StatusCode::FORBIDDEN);
    }
}
