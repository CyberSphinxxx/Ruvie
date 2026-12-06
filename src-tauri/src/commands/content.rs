//! Provider transport. No cookies, credentials, script execution, or external proxy service.
use crate::state::AppState;
use ruvie_core::downloads::queue::PlayerRequestContext;
use ruvie_core::error::{ApiError, CoreError, CoreResult};
use ruvie_core::providers::url_guard::{
    read_bounded_bytes, safe_get_with_redirects, validate_remote_url, UrlPolicy,
};
use std::collections::HashMap;
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Mutex,
};
use tauri::{
    http::{header, Method, Request, Response, StatusCode},
    State,
};

const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
#[derive(Clone)]
struct Remote {
    url: String,
    referer: String,
    last_used: u64,
}
#[derive(Default)]
pub struct ContentProxy {
    entries: Mutex<HashMap<String, Remote>>,
    counter: AtomicU64,
}

const MAX_PROXY_ENTRIES: usize = 4096;
impl ContentProxy {
    fn register(&self, url: String, referer: String) -> CoreResult<String> {
        let tick = self.counter.fetch_add(1, Ordering::Relaxed);
        let mut entries = self
            .entries
            .lock()
            .map_err(|_| CoreError::Internal("Media proxy unavailable".into()))?;
        if let Some((token, remote)) = entries
            .iter_mut()
            .find(|(_, remote)| remote.url == url && remote.referer == referer)
        {
            remote.last_used = tick;
            return Ok(scheme_url(token, None));
        }
        if entries.len() >= MAX_PROXY_ENTRIES {
            if let Some(old) = entries
                .iter()
                .min_by_key(|(_, remote)| remote.last_used)
                .map(|(token, _)| token.clone())
            {
                entries.remove(&old);
            }
        }
        let token = uuid::Uuid::new_v4().to_string();
        entries.insert(
            token.clone(),
            Remote {
                url,
                referer,
                last_used: tick,
            },
        );
        Ok(scheme_url(&token, None))
    }
    fn resolve(&self, token: &str) -> CoreResult<Remote> {
        let mut entries = self
            .entries
            .lock()
            .map_err(|_| CoreError::Internal("Media proxy unavailable".into()))?;
        let remote = entries.get_mut(token).ok_or_else(|| {
            CoreError::SourceUnavailable("This stream has expired. Reopen the player.".into())
        })?;
        remote.last_used = self.counter.fetch_add(1, Ordering::Relaxed);
        Ok(remote.clone())
    }
}

fn scheme_url(token: &str, target: Option<&url::Url>) -> String {
    let prefix = if cfg!(target_os = "windows") {
        "http://ruvie-proxy.localhost"
    } else {
        "ruvie-proxy://localhost"
    };
    let mut result = format!("{prefix}/stream/{token}");
    if let Some(target) = target {
        result.push('?');
        result.push_str(
            &url::form_urlencoded::Serializer::new(String::new())
                .append_pair("url", target.as_str())
                .finish(),
        );
    }
    result
}
fn headers(
    referer: &str,
) -> CoreResult<Vec<(reqwest::header::HeaderName, reqwest::header::HeaderValue)>> {
    let mut result = vec![(
        reqwest::header::USER_AGENT,
        reqwest::header::HeaderValue::from_static(USER_AGENT),
    )];
    if !referer.is_empty() {
        let parsed = url::Url::parse(referer)
            .map_err(|_| CoreError::InvalidInput("Invalid source referer".into()))?;
        if parsed.scheme() != "https"
            || !parsed.username().is_empty()
            || parsed.password().is_some()
        {
            return Err(CoreError::InvalidInput("Invalid source referer".into()));
        }
        result.push((
            reqwest::header::REFERER,
            reqwest::header::HeaderValue::from_str(referer)
                .map_err(|_| CoreError::InvalidInput("Invalid source referer".into()))?,
        ));
    }
    Ok(result)
}

#[tauri::command]
pub async fn content_fetch_text(
    url: String,
    referer: String,
    ajax: Option<bool>,
) -> Result<String, ApiError> {
    let mut request_headers = headers(&referer)?;
    if ajax.unwrap_or(false) {
        request_headers.push((
            reqwest::header::HeaderName::from_static("x-requested-with"),
            reqwest::header::HeaderValue::from_static("XMLHttpRequest"),
        ));
    }
    let client = ruvie_core::credentials::build_credential_safe_http_client();
    let (_, response) =
        safe_get_with_redirects(&client, &url, UrlPolicy::strict_https(), &request_headers).await?;
    if !response.status().is_success() {
        return Err(CoreError::SourceUnavailable(format!(
            "Content source returned HTTP {}. Try again later.",
            response.status().as_u16()
        ))
        .into());
    }
    let bytes = read_bounded_bytes(response, 5 * 1024 * 1024, "Source page").await?;
    String::from_utf8(bytes)
        .map_err(|_| CoreError::UnsupportedFormat("Source returned non-text content".into()).into())
}

#[tauri::command]
pub async fn content_proxy_url(
    url: String,
    referer: String,
    proxy: State<'_, ContentProxy>,
) -> Result<String, ApiError> {
    validate_remote_url(&url, UrlPolicy::strict_https()).await?;
    headers(&referer)?;
    proxy.register(url, referer).map_err(ApiError::from)
}

fn rewrite_manifest(text: &str, base: &url::Url, token: &str) -> CoreResult<String> {
    let resolve = |value: &str| -> CoreResult<String> {
        let target = base
            .join(value)
            .map_err(|_| CoreError::InvalidInput("Invalid playlist resource".into()))?;
        if target.scheme() != "https"
            || !target.username().is_empty()
            || target.password().is_some()
        {
            return Err(CoreError::InvalidInput("Invalid playlist resource".into()));
        }
        Ok(scheme_url(token, Some(&target)))
    };
    let mut output = String::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty() && !trimmed.starts_with('#') {
            output.push_str(&resolve(trimmed)?);
        } else {
            let mut rest = line;
            while let Some(index) = rest.find("URI=\"") {
                output.push_str(&rest[..index + 5]);
                rest = &rest[index + 5..];
                let end = rest
                    .find('"')
                    .ok_or_else(|| CoreError::InvalidInput("Invalid playlist attribute".into()))?;
                output.push_str(&resolve(&rest[..end])?);
                output.push('"');
                rest = &rest[end + 1..];
            }
            output.push_str(rest);
        }
        output.push('\n');
    }
    Ok(output)
}

pub async fn proxy_response(
    proxy: &ContentProxy,
    dev_origins: &[String],
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let origin = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok());
    let allowed =
        origin.filter(|value| crate::media::protocol::is_allowed_media_origin(value, dev_origins));
    let response = |status: StatusCode, bytes: Vec<u8>, mime: &str| {
        let mut builder = Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, mime)
            .header(header::CACHE_CONTROL, "no-store")
            .header("X-Content-Type-Options", "nosniff")
            .header(header::VARY, "Origin");
        if let Some(origin) = allowed {
            builder = builder
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin)
                .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
                .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range")
                .header(
                    header::ACCESS_CONTROL_EXPOSE_HEADERS,
                    "Content-Range, Accept-Ranges, Content-Length",
                );
        }
        builder.body(bytes).unwrap_or_default()
    };
    if origin.is_some() && allowed.is_none() {
        return response(
            StatusCode::FORBIDDEN,
            b"Origin not allowed".to_vec(),
            "text/plain",
        );
    }
    if request.method() == Method::OPTIONS {
        return response(StatusCode::NO_CONTENT, vec![], "text/plain");
    }
    if !matches!(*request.method(), Method::GET | Method::HEAD) {
        return response(StatusCode::METHOD_NOT_ALLOWED, vec![], "text/plain");
    }
    let result: CoreResult<_> = async {
        let path = request
            .uri()
            .path()
            .strip_prefix("/stream/")
            .ok_or_else(|| CoreError::InvalidInput("Invalid proxy path".into()))?;
        let remote = proxy.resolve(path)?;
        let target = request
            .uri()
            .query()
            .and_then(|query| {
                url::form_urlencoded::parse(query.as_bytes())
                    .find(|(key, _)| key == "url")
                    .map(|(_, value)| value.into_owned())
            })
            .unwrap_or(remote.url);
        let mut request_headers = headers(&remote.referer)?;
        if let Some(range) = request
            .headers()
            .get(header::RANGE)
            .and_then(|v| v.to_str().ok())
        {
            // WebViews request open-ended ranges. Bound each response instead of buffering a whole film.
            let range = bounded_range(range)?;
            request_headers.push((
                reqwest::header::RANGE,
                reqwest::header::HeaderValue::from_str(&range)
                    .map_err(|_| CoreError::InvalidInput("Invalid range".into()))?,
            ));
        }
        let client = ruvie_core::credentials::build_credential_safe_http_client();
        let (final_url, upstream) = safe_get_with_redirects(
            &client,
            &target,
            UrlPolicy::strict_https(),
            &request_headers,
        )
        .await?;
        let status = upstream.status();
        if !status.is_success() {
            return Err(CoreError::SourceUnavailable(format!(
                "Media source returned HTTP {}",
                status.as_u16()
            )));
        }
        let content_range = upstream
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .cloned();
        let mime = upstream
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_string();
        if mime.contains("text/html") {
            return Err(CoreError::SourceUnavailable(
                "The source returned a web page instead of media. Try another source.".into(),
            ));
        }
        let bytes = read_bounded_bytes(upstream, 64 * 1024 * 1024, "Media resource").await?;
        let content = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes);
        let (mime, bytes) = if content.starts_with(b"#EXTM3U") {
            let text = std::str::from_utf8(content)
                .map_err(|_| CoreError::InvalidInput("Invalid playlist".into()))?;
            (
                "application/vnd.apple.mpegurl".to_string(),
                rewrite_manifest(text, &final_url, path)?.into_bytes(),
            )
        } else {
            (
                verified_media_mime(&bytes).unwrap_or(&mime).to_string(),
                bytes,
            )
        };
        Ok((status, content_range, mime, bytes))
    }
    .await;
    match result {
        Ok((status, content_range, mime, bytes)) => {
            let length = bytes.len();
            let mut reply = response(
                status,
                if request.method() == Method::HEAD {
                    vec![]
                } else {
                    bytes
                },
                &mime,
            );
            reply
                .headers_mut()
                .insert(header::CONTENT_LENGTH, length.into());
            if let Some(value) = content_range {
                reply.headers_mut().insert(header::CONTENT_RANGE, value);
            }
            reply
                .headers_mut()
                .insert(header::ACCEPT_RANGES, "bytes".parse().unwrap());
            reply
        }
        Err(error) => response(
            StatusCode::BAD_GATEWAY,
            error.to_string().into_bytes(),
            "text/plain",
        ),
    }
}

fn verified_media_mime(bytes: &[u8]) -> Option<&'static str> {
    ruvie_core::downloads::detect_image_magic(bytes).map(|extension| match extension {
        "jpg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "avif" => "image/avif",
        _ => "application/octet-stream",
    })
}

fn bounded_range(value: &str) -> CoreResult<String> {
    let raw = value
        .strip_prefix("bytes=")
        .ok_or_else(|| CoreError::InvalidInput("Invalid range".into()))?;
    let (start, end) = raw
        .split_once('-')
        .ok_or_else(|| CoreError::InvalidInput("Invalid range".into()))?;
    let start: u64 = start
        .parse()
        .map_err(|_| CoreError::InvalidInput("Invalid range".into()))?;
    let limit = start.saturating_add(4 * 1024 * 1024 - 1);
    let end = if end.is_empty() {
        limit
    } else {
        end.parse::<u64>()
            .map_err(|_| CoreError::InvalidInput("Invalid range".into()))?
            .min(limit)
    };
    if end < start {
        return Err(CoreError::InvalidInput("Invalid range".into()));
    }
    Ok(format!("bytes={start}-{end}"))
}

#[tauri::command]
pub async fn content_prepare_anime(
    media_item_id: String,
    episode: i32,
    state: State<'_, AppState>,
) -> Result<ruvie_core::db::streaming::StreamDescriptor, ApiError> {
    state
        .db
        .prepare_anime(&media_item_id, episode)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn content_download_video(
    media_item_id: String,
    episode: i32,
    url: String,
    referer: String,
    is_hls: bool,
    state: State<'_, AppState>,
) -> Result<ruvie_core::domain::DownloadJob, ApiError> {
    let descriptor = state.db.prepare_anime(&media_item_id, episode)?;
    state
        .downloads
        .enqueue_player_stream(
            &descriptor,
            &url,
            is_hls,
            url.contains(".webm"),
            PlayerRequestContext {
                referer: Some(referer),
                user_agent: Some(USER_AGENT.into()),
            },
        )
        .await
        .map_err(ApiError::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn proxy_reuses_urls_and_keeps_an_active_player_when_old_pages_are_evicted() {
        let proxy = ContentProxy::default();
        let url = proxy
            .register("https://video.example/master.m3u8".into(), String::new())
            .unwrap();
        assert_eq!(
            url,
            proxy
                .register("https://video.example/master.m3u8".into(), String::new())
                .unwrap()
        );
        let token = url.split('/').next_back().unwrap();
        for index in 0..MAX_PROXY_ENTRIES - 1 {
            proxy
                .register(format!("https://images.example/{index}.jpg"), String::new())
                .unwrap();
        }
        proxy.resolve(token).unwrap();
        proxy
            .register("https://images.example/new.jpg".into(), String::new())
            .unwrap();
        assert!(proxy.resolve(token).is_ok());
        assert_eq!(proxy.entries.lock().unwrap().len(), MAX_PROXY_ENTRIES);
    }
    #[test]
    fn rewrites_all_hls_resources_and_bounds_ranges() {
        let base = url::Url::parse("https://cdn.example/video/master.m3u8").unwrap();
        let text = "#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,URI=\"audio/index.m3u8\"\n#EXT-X-MAP:URI=\"init.mp4\"\nsegment.ts?token=1\n";
        let result = rewrite_manifest(text, &base, "token").unwrap();
        assert!(result.contains("audio%2Findex.m3u8"));
        assert!(result.contains("init.mp4"));
        assert!(result.contains("segment.ts%3Ftoken%3D1"));
        assert!(rewrite_manifest("#EXTM3U\nhttp://127.0.0.1/secret", &base, "token").is_err());
        assert_eq!(bounded_range("bytes=10-").unwrap(), "bytes=10-4194313");
        assert_eq!(verified_media_mime(b"\xff\xd8\xff\xe0"), Some("image/jpeg"));
        assert_eq!(verified_media_mime(b"<html>blocked</html>"), None);
        assert!(bounded_range("bytes=9-1").is_err());
        assert!(bounded_range("bytes=0-1,3-4").is_err());
    }
}
