use std::io::{Read, Seek, SeekFrom};

use ruvie_core::media::{parse_byte_range, ByteRangeOutcome, ScopedMediaRegistry};
use tauri::http::{header, Method, Request, Response, StatusCode};
use tauri::UriSchemeResponder;

/// Maximum per-range byte slice returned by the scoped custom URI protocol (4 MiB).
const MAX_RANGE_CHUNK_BYTES: u64 = 4 * 1024 * 1024;
/// Maximum non-range full response size (32 MiB) to avoid loading multi-GB videos into RAM.
const MAX_FULL_READ_BYTES: u64 = 32 * 1024 * 1024;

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
) -> Response<Vec<u8>> {
    if method == Method::OPTIONS {
        return Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
            .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range, Content-Type")
            .body(Vec::new())
            .unwrap_or_else(|_| Response::new(Vec::new()));
    }

    if method != Method::GET && method != Method::HEAD {
        return plain_error(StatusCode::METHOD_NOT_ALLOWED, "Method not allowed");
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
        return plain_error(StatusCode::FORBIDDEN, "Invalid scoped media URI");
    }

    let decoded_sub_path = match raw_sub_path {
        Some(raw) => match percent_decode_sub_path(raw) {
            Ok(decoded) => Some(decoded),
            Err(msg) => return plain_error(StatusCode::FORBIDDEN, msg),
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
            return plain_error(status, &err.to_string());
        }
    };

    let mut file = match std::fs::File::open(&file_path) {
        Ok(f) => f,
        Err(_) => return plain_error(StatusCode::NOT_FOUND, "Media file not found"),
    };

    let file_size = match file.metadata() {
        Ok(m) => m.len(),
        Err(_) => return plain_error(StatusCode::INTERNAL_SERVER_ERROR, "Metadata error"),
    };

    if method == Method::HEAD {
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime_type)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_LENGTH, file_size.to_string())
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::CACHE_CONTROL, "no-store")
            .body(Vec::new())
            .unwrap_or_else(|_| Response::new(Vec::new()));
    }

    match parse_byte_range(range_header, file_size, MAX_RANGE_CHUNK_BYTES) {
        ByteRangeOutcome::Unsatisfiable => Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{}", file_size))
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(Vec::new())
            .unwrap_or_else(|_| Response::new(Vec::new())),
        ByteRangeOutcome::Partial { start, end } => {
            let len = (end - start + 1) as usize;
            let mut buf = vec![0u8; len];
            if file.seek(SeekFrom::Start(start)).is_err() || file.read_exact(&mut buf).is_err() {
                return plain_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Failed to read media range",
                );
            }
            Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, mime_type)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_LENGTH, len.to_string())
                .header(
                    header::CONTENT_RANGE,
                    format!("bytes {}-{}/{}", start, end, file_size),
                )
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header(header::CACHE_CONTROL, "no-store")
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
                    return plain_error(StatusCode::INTERNAL_SERVER_ERROR, "Failed to read media");
                }
                return Response::builder()
                    .status(StatusCode::PARTIAL_CONTENT)
                    .header(header::CONTENT_TYPE, mime_type)
                    .header(header::ACCEPT_RANGES, "bytes")
                    .header(header::CONTENT_LENGTH, len.to_string())
                    .header(
                        header::CONTENT_RANGE,
                        format!("bytes 0-{}/{}", end, file_size),
                    )
                    .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                    .header(header::CACHE_CONTROL, "no-store")
                    .body(buf)
                    .unwrap_or_else(|_| Response::new(Vec::new()));
            }
            let mut buf = Vec::with_capacity(file_size as usize);
            if file.read_to_end(&mut buf).is_err() {
                return plain_error(StatusCode::INTERNAL_SERVER_ERROR, "Failed to read media");
            }
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime_type)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_LENGTH, buf.len().to_string())
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header(header::CACHE_CONTROL, "no-store")
                .body(buf)
                .unwrap_or_else(|_| Response::new(Vec::new()))
        }
    }
}

pub fn handle_media_protocol(
    registry: ScopedMediaRegistry,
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

    tauri::async_runtime::spawn_blocking(move || {
        let resp =
            build_scoped_media_response(&registry, &method, &uri_path, range_header.as_deref());
        responder.respond(resp);
    });
}

fn plain_error(status: StatusCode, msg: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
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

        // Full 200 OK
        let full = build_scoped_media_response(&reg, &Method::GET, &format!("/item/{token}"), None);
        assert_eq!(full.status(), StatusCode::OK);
        assert_eq!(full.body().len(), 2048);

        // 206 Partial Content
        let partial = build_scoped_media_response(
            &reg,
            &Method::GET,
            &format!("/item/{token}"),
            Some("bytes=100-199"),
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
        let ok_spaced = build_scoped_media_response(&reg, &Method::GET, &path_only, None);
        assert_eq!(ok_spaced.status(), StatusCode::OK);
        assert_eq!(ok_spaced.body(), b"\x89PNG\r\n\x1a\nDATA");

        let enc_trav = build_scoped_media_response(
            &reg,
            &Method::GET,
            &format!("/item/{dir_tok}/%2e%2e%2foutside.png"),
            None,
        );
        assert_eq!(enc_trav.status(), StatusCode::FORBIDDEN);

        let null_trav = build_scoped_media_response(
            &reg,
            &Method::GET,
            &format!("/item/{dir_tok}/page%00.png"),
            None,
        );
        assert_eq!(null_trav.status(), StatusCode::FORBIDDEN);
    }
}
