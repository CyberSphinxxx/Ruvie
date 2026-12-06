use std::path::{Path, PathBuf};

use tokio::io::AsyncWriteExt;
use tokio::sync::watch;
use url::Url;

use crate::downloads::http::ControlSignal;
use crate::error::{CoreError, CoreResult};
use crate::providers::source::{split_hls_attributes, validate_clear_hls_manifest};
use crate::providers::url_guard::{
    read_bounded_bytes, safe_get_streaming_with_redirects, safe_get_with_redirects, UrlPolicy,
};

const MAX_MANIFEST_BYTES: usize = 2 * 1024 * 1024;
const MAX_HLS_SEGMENTS: usize = 5000;
const MAX_HLS_SEGMENT_BYTES: usize = 64 * 1024 * 1024;

pub enum HlsDownloadExit {
    Completed {
        manifest_path: PathBuf,
        total_bytes: u64,
        segment_count: u32,
    },
    Paused {
        received_bytes: u64,
        completed_units: u32,
        total_units: u32,
    },
    Cancelled,
}

#[derive(Debug, Clone)]
pub struct HlsProgressUpdate {
    pub received_bytes: u64,
    pub completed_units: u32,
    pub total_units: u32,
}

enum ControlOutcome<T> {
    Value(T),
    Paused,
    Cancelled,
}

async fn run_with_control<T, Fut>(
    fut: Fut,
    control_rx: &mut watch::Receiver<ControlSignal>,
) -> CoreResult<ControlOutcome<T>>
where
    Fut: std::future::Future<Output = CoreResult<T>>,
{
    tokio::pin!(fut);
    loop {
        match *control_rx.borrow() {
            ControlSignal::Pause => return Ok(ControlOutcome::Paused),
            ControlSignal::Cancel => return Ok(ControlOutcome::Cancelled),
            ControlSignal::Run => {}
        }
        tokio::select! {
            biased;
            res = control_rx.changed() => {
                if res.is_err() {
                    return Ok(ControlOutcome::Paused);
                }
                match *control_rx.borrow() {
                    ControlSignal::Pause => return Ok(ControlOutcome::Paused),
                    ControlSignal::Cancel => return Ok(ControlOutcome::Cancelled),
                    ControlSignal::Run => continue,
                }
            }
            val = &mut fut => {
                return Ok(ControlOutcome::Value(val?));
            }
        }
    }
}

/// Downloads a clear (unencrypted) HLS VOD playlist and all segments into `dest_dir`,
/// rewriting a local `index.m3u8` referencing strictly relative local segment filenames
/// so offline playback makes zero remote requests.
pub async fn download_clear_hls_vod<F>(
    client: &reqwest::Client,
    manifest_url: &str,
    dest_dir: &Path,
    policy: UrlPolicy,
    control_rx: &mut watch::Receiver<ControlSignal>,
    on_progress: F,
) -> CoreResult<HlsDownloadExit>
where
    F: FnMut(HlsProgressUpdate),
{
    download_clear_hls_vod_with_headers(
        client,
        manifest_url,
        dest_dir,
        policy,
        control_rx,
        on_progress,
        &[],
    )
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn download_clear_hls_vod_with_headers<F>(
    client: &reqwest::Client,
    manifest_url: &str,
    dest_dir: &Path,
    policy: UrlPolicy,
    control_rx: &mut watch::Receiver<ControlSignal>,
    mut on_progress: F,
    request_headers: &[(reqwest::header::HeaderName, reqwest::header::HeaderValue)],
) -> CoreResult<HlsDownloadExit>
where
    F: FnMut(HlsProgressUpdate),
{
    tokio::fs::create_dir_all(dest_dir).await?;

    let (resolved_url, manifest_text) = match run_with_control(
        fetch_validated_manifest(client, manifest_url, policy, request_headers),
        control_rx,
    )
    .await?
    {
        ControlOutcome::Value(v) => v,
        ControlOutcome::Paused => {
            return Ok(HlsDownloadExit::Paused {
                received_bytes: 0,
                completed_units: 0,
                total_units: 0,
            })
        }
        ControlOutcome::Cancelled => {
            let _ = tokio::fs::remove_dir_all(dest_dir).await;
            return Ok(HlsDownloadExit::Cancelled);
        }
    };

    // Save the selected video variant together with its audio/subtitle renditions.
    let mut renditions: Vec<(String, Url, String)> = Vec::new();
    let mut master_lines: Vec<String> = Vec::new();
    let (media_url, media_text) = if manifest_text.contains("#EXT-X-STREAM-INF") {
        let variant_rel = select_best_variant(&manifest_text).ok_or_else(|| {
            CoreError::UnsupportedFormat(
                "Master HLS playlist contains no playable variant".to_string(),
            )
        })?;
        let selected_info = variant_info(&manifest_text, &variant_rel).unwrap_or_default();
        let attributes =
            split_hls_attributes(selected_info.trim_start_matches("#EXT-X-STREAM-INF:"));
        for line in manifest_text
            .lines()
            .map(str::trim)
            .filter(|line| line.starts_with("#EXT-X-MEDIA:"))
        {
            let attrs = split_hls_attributes(&line["#EXT-X-MEDIA:".len()..]);
            let attr = |key: &str| {
                attrs
                    .iter()
                    .find(|(name, _)| name == key)
                    .map(|(_, value)| value.as_str())
            };
            let Some(kind @ ("AUDIO" | "SUBTITLES")) = attr("TYPE") else {
                continue;
            };
            let Some(group) = attr("GROUP-ID") else {
                continue;
            };
            if !attributes
                .iter()
                .any(|(name, value)| name == kind && value == group)
            {
                continue;
            }
            let Some(uri) = attr("URI") else {
                continue;
            };
            if renditions.len() >= 32 {
                return Err(CoreError::UnsupportedFormat(
                    "Too many HLS audio/subtitle tracks".into(),
                ));
            }
            let url = resolved_url
                .join(uri)
                .map_err(|_| CoreError::InvalidInput("Invalid rendition URL".into()))?;
            let (url, text) = match run_with_control(
                fetch_validated_manifest(client, url.as_str(), policy, request_headers),
                control_rx,
            )
            .await?
            {
                ControlOutcome::Value(value) => value,
                ControlOutcome::Paused => {
                    return Ok(HlsDownloadExit::Paused {
                        received_bytes: 0,
                        completed_units: 0,
                        total_units: 0,
                    })
                }
                ControlOutcome::Cancelled => return Ok(HlsDownloadExit::Cancelled),
            };
            let name = format!("track_{}.m3u8", renditions.len());
            let rewritten = attrs
                .iter()
                .map(|(key, value)| {
                    if key == "URI" {
                        format!("URI=\"{name}\"")
                    } else if matches!(key.as_str(), "DEFAULT" | "AUTOSELECT" | "FORCED" | "TYPE") {
                        format!("{key}={value}")
                    } else {
                        format!("{key}=\"{value}\"")
                    }
                })
                .collect::<Vec<_>>()
                .join(",");
            master_lines.push(format!("#EXT-X-MEDIA:{rewritten}"));
            renditions.push((name, url, text));
        }
        if !renditions.is_empty() {
            master_lines.insert(0, "#EXTM3U".into());
            master_lines.push(selected_info);
            master_lines.push("video.m3u8".into());
        }
        let variant_abs = resolved_url
            .join(&variant_rel)
            .map_err(|_| CoreError::InvalidInput("Invalid HLS variant URL".to_string()))?;
        match run_with_control(
            fetch_validated_manifest(client, variant_abs.as_str(), policy, request_headers),
            control_rx,
        )
        .await?
        {
            ControlOutcome::Value(v) => v,
            ControlOutcome::Paused => {
                return Ok(HlsDownloadExit::Paused {
                    received_bytes: 0,
                    completed_units: 0,
                    total_units: 0,
                })
            }
            ControlOutcome::Cancelled => {
                let _ = tokio::fs::remove_dir_all(dest_dir).await;
                return Ok(HlsDownloadExit::Cancelled);
            }
        }
    } else {
        (resolved_url, manifest_text)
    };

    let video_name = if renditions.is_empty() {
        "index.m3u8"
    } else {
        "video.m3u8"
    };
    let mut playlists = vec![(video_name.to_string(), media_url, media_text)];
    playlists.extend(renditions);
    let mut output_files: Vec<(String, Vec<String>)> = Vec::new();
    let mut segment_entries: Vec<(usize, Url, String)> = Vec::new();
    let mut seg_idx = 0usize;
    for (playlist_name, media_url, media_text) in playlists {
        if !media_text.contains("#EXT-X-ENDLIST") {
            return Err(CoreError::UnsupportedFormat("Only bounded HLS VOD playlists (#EXT-X-ENDLIST) are supported for offline download".into()));
        }
        let mut output_lines = Vec::new();
        let mut media_segments = 0usize;
        for raw in media_text.lines() {
            let line = raw.trim();
            if line.is_empty() {
                continue;
            }
            if line.starts_with('#') {
                let upper = line.to_ascii_uppercase();
                if upper.starts_with("#EXT-X-BYTERANGE")
                    || (upper.starts_with("#EXT-X-MAP:") && upper.contains("BYTERANGE="))
                {
                    return Err(CoreError::UnsupportedFormat(
                        "Byte-range HLS playlists are not yet supported for offline download"
                            .into(),
                    ));
                }
                if upper.starts_with("#EXT-X-MAP:") {
                    let attrs = split_hls_attributes(&line["#EXT-X-MAP:".len()..]);
                    let uri = attrs
                        .iter()
                        .find(|(key, _)| key == "URI")
                        .map(|(_, value)| value)
                        .ok_or_else(|| {
                            CoreError::InvalidInput("HLS init segment has no URI".into())
                        })?;
                    let url = media_url
                        .join(uri)
                        .map_err(|_| CoreError::InvalidInput("Invalid init segment URI".into()))?;
                    let name = format!("init_{seg_idx:04}.mp4");
                    segment_entries.push((seg_idx, url, name.clone()));
                    seg_idx += 1;
                    if seg_idx > MAX_HLS_SEGMENTS {
                        return Err(CoreError::InvalidInput(
                            "HLS playlist exceeds maximum segment count limit".into(),
                        ));
                    }
                    output_lines.push(format!("#EXT-X-MAP:URI=\"{name}\""));
                    continue;
                }
                if upper.contains("URI=") {
                    return Err(CoreError::UnsupportedFormat(
                        "Unsupported external resource in HLS media playlist".into(),
                    ));
                }
                output_lines.push(line.to_string());
                continue;
            }
            let url = media_url
                .join(line)
                .map_err(|_| CoreError::InvalidInput("Invalid HLS segment URI".into()))?;
            let ext = match url
                .path()
                .rsplit('.')
                .next()
                .unwrap_or("")
                .to_ascii_lowercase()
                .as_str()
            {
                "m4s" => "m4s",
                "mp4" => "mp4",
                "aac" => "aac",
                "vtt" => "vtt",
                _ => "ts",
            };
            let name = format!("seg_{seg_idx:04}.{ext}");
            segment_entries.push((seg_idx, url, name.clone()));
            output_lines.push(name);
            media_segments += 1;
            seg_idx += 1;
            if seg_idx > MAX_HLS_SEGMENTS {
                return Err(CoreError::InvalidInput(
                    "HLS playlist exceeds maximum segment count limit".into(),
                ));
            }
        }
        if media_segments == 0 {
            return Err(CoreError::UnsupportedFormat(
                "HLS playlist contains zero media segments".into(),
            ));
        }
        output_files.push((playlist_name, output_lines));
    }
    if !master_lines.is_empty() {
        output_files.push(("index.m3u8".into(), master_lines));
    }

    if segment_entries.is_empty() {
        return Err(CoreError::UnsupportedFormat(
            "HLS playlist contains zero media segments".to_string(),
        ));
    }

    let total_units = segment_entries.len() as u32;
    let mut completed_units = 0u32;
    let mut total_bytes = 0u64;

    for (_idx, seg_url, local_name) in segment_entries {
        let sig = *control_rx.borrow();
        match sig {
            ControlSignal::Pause => {
                return Ok(HlsDownloadExit::Paused {
                    received_bytes: total_bytes,
                    completed_units,
                    total_units,
                });
            }
            ControlSignal::Cancel => {
                let _ = tokio::fs::remove_dir_all(dest_dir).await;
                return Ok(HlsDownloadExit::Cancelled);
            }
            ControlSignal::Run => {}
        }

        let seg_final = dest_dir.join(&local_name);
        if let Ok(meta) = tokio::fs::metadata(&seg_final).await {
            if meta.len() > 0 {
                // Already downloaded segment reused cleanly on resume!
                total_bytes += meta.len();
                completed_units += 1;
                on_progress(HlsProgressUpdate {
                    received_bytes: total_bytes,
                    completed_units,
                    total_units,
                });
                continue;
            }
        }

        let local_name_ref = local_name.clone();
        let bytes = match run_with_control(
            async {
                let (_, resp) = safe_get_streaming_with_redirects(
                    client,
                    seg_url.as_str(),
                    policy,
                    request_headers,
                )
                .await?;
                if !resp.status().is_success() {
                    return Err(CoreError::SourceUnavailable(format!(
                        "HLS segment '{}' returned HTTP {}",
                        local_name_ref,
                        resp.status().as_u16()
                    )));
                }
                read_bounded_bytes(
                    resp,
                    MAX_HLS_SEGMENT_BYTES,
                    &format!("HLS segment '{}'", local_name_ref),
                )
                .await
            },
            control_rx,
        )
        .await?
        {
            ControlOutcome::Value(b) => b,
            ControlOutcome::Paused => {
                return Ok(HlsDownloadExit::Paused {
                    received_bytes: total_bytes,
                    completed_units,
                    total_units,
                });
            }
            ControlOutcome::Cancelled => {
                let _ = tokio::fs::remove_dir_all(dest_dir).await;
                return Ok(HlsDownloadExit::Cancelled);
            }
        };
        if bytes.is_empty() {
            return Err(CoreError::SourceUnavailable(format!(
                "HLS segment '{}' was empty",
                local_name
            )));
        }

        let seg_part = dest_dir.join(format!("{}.part", local_name));
        let mut f = tokio::fs::File::create(&seg_part).await?;
        f.write_all(&bytes).await?;
        f.flush().await?;
        drop(f);
        tokio::fs::rename(&seg_part, &seg_final).await?;

        total_bytes += bytes.len() as u64;
        completed_units += 1;
        on_progress(HlsProgressUpdate {
            received_bytes: total_bytes,
            completed_units,
            total_units,
        });
    }

    // Publish the master last, only after every video/audio/subtitle resource succeeded.
    for (name, lines) in output_files {
        let final_path = dest_dir.join(&name);
        let part_path = dest_dir.join(format!("{name}.part"));
        tokio::fs::write(&part_path, format!("{}\n", lines.join("\n"))).await?;
        tokio::fs::rename(part_path, final_path).await?;
    }
    let manifest_final = dest_dir.join("index.m3u8");

    Ok(HlsDownloadExit::Completed {
        manifest_path: manifest_final,
        total_bytes,
        segment_count: total_units,
    })
}

async fn fetch_validated_manifest(
    client: &reqwest::Client,
    url: &str,
    policy: UrlPolicy,
    request_headers: &[(reqwest::header::HeaderName, reqwest::header::HeaderValue)],
) -> CoreResult<(Url, String)> {
    let (final_url, resp) = safe_get_with_redirects(client, url, policy, request_headers).await?;
    if !resp.status().is_success() {
        return Err(CoreError::SourceUnavailable(format!(
            "HLS manifest returned HTTP {}",
            resp.status().as_u16()
        )));
    }
    let bytes = read_bounded_bytes(resp, MAX_MANIFEST_BYTES, "HLS manifest").await?;
    let text = String::from_utf8_lossy(&bytes)
        .trim_start_matches('\u{feff}')
        .to_string();
    validate_clear_hls_manifest(&text)?;
    Ok((final_url, text))
}

fn variant_info(master: &str, selected: &str) -> Option<String> {
    let mut info = None;
    for line in master.lines().map(str::trim) {
        if line.starts_with("#EXT-X-STREAM-INF:") {
            info = Some(line.to_string());
        } else if !line.starts_with('#') && !line.is_empty() {
            if line == selected {
                return info;
            }
            info = None;
        }
    }
    None
}

fn select_best_variant(master: &str) -> Option<String> {
    let mut best: Option<(u64, String)> = None;
    let mut next_bw: Option<u64> = None;

    for raw in master.lines() {
        let line = raw.trim();
        let upper = line.to_ascii_uppercase();
        if let Some(attr_rest) = upper
            .strip_prefix("#EXT-X-STREAM-INF:")
            .map(|_| &line["#EXT-X-STREAM-INF:".len()..])
        {
            let mut bw = 0u64;
            let mut start = 0usize;
            let mut in_quotes = false;
            for (idx, ch) in attr_rest.char_indices() {
                match ch {
                    '"' => in_quotes = !in_quotes,
                    ',' if !in_quotes => {
                        let part = attr_rest[start..idx].trim();
                        if let Some((k, v)) = part.split_once('=') {
                            if k.trim().eq_ignore_ascii_case("BANDWIDTH") {
                                if let Ok(parsed) = v.trim().trim_matches('"').parse::<u64>() {
                                    bw = parsed;
                                }
                            }
                        }
                        start = idx + 1;
                    }
                    _ => {}
                }
            }
            let tail = attr_rest[start..].trim();
            if let Some((k, v)) = tail.split_once('=') {
                if k.trim().eq_ignore_ascii_case("BANDWIDTH") {
                    if let Ok(parsed) = v.trim().trim_matches('"').parse::<u64>() {
                        bw = parsed;
                    }
                }
            }
            next_bw = Some(bw);
        } else if let Some(bw) = next_bw {
            if !line.is_empty() && !line.starts_with('#') {
                next_bw = None;
                if best.as_ref().is_none_or(|(b, _)| bw >= *b) {
                    best = Some((bw, line.to_string()));
                }
            }
        }
    }
    best.map(|(_, uri)| uri)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn player_headers_reach_master_variant_and_segments() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            for index in 0..3 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut bytes = vec![0u8; 8192];
                let count = socket.read(&mut bytes).await.unwrap();
                let request = String::from_utf8_lossy(&bytes[..count]).to_lowercase();
                assert!(request.contains("referer: https://player.example/"));
                let body = match index {
                    0 => "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000\nmedia.m3u8\n",
                    1 => {
                        "#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nsegment.ts\n#EXT-X-ENDLIST\n"
                    }
                    _ => "test segment",
                };
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                socket.write_all(response.as_bytes()).await.unwrap();
            }
        });
        let temp = tempfile::tempdir().unwrap();
        let (_send, mut control) = watch::channel(ControlSignal::Run);
        let headers = vec![(
            reqwest::header::REFERER,
            reqwest::header::HeaderValue::from_static("https://player.example/"),
        )];
        let result = download_clear_hls_vod_with_headers(
            &reqwest::Client::new(),
            &format!("http://{addr}/master.m3u8"),
            temp.path(),
            UrlPolicy::loopback_for_tests(),
            &mut control,
            |_| {},
            &headers,
        )
        .await
        .unwrap();
        assert!(matches!(result, HlsDownloadExit::Completed { .. }));
        server.await.unwrap();
    }

    #[test]
    fn select_best_variant_parses_bandwidth_with_quoted_attributes() {
        let master = "#EXTM3U\n#EXT-X-STREAM-INF:CODECS=\"avc1.4d401f,mp4a.40.2\",BANDWIDTH=1200000\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=\"3500000\",RESOLUTION=1920x1080\nhigh.m3u8\n";
        assert_eq!(select_best_variant(master).as_deref(), Some("high.m3u8"));
    }

    #[tokio::test]
    async fn downloads_external_audio_and_fmp4_init_without_remote_references() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            for _ in 0..6 {
                let (mut sock, _) = listener.accept().await.unwrap();
                let mut buf = vec![0u8; 4096];
                let count = sock.read(&mut buf).await.unwrap();
                let request = String::from_utf8_lossy(&buf[..count]);
                let body = if request.contains("/master.m3u8") {
                    "\u{feff}#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"English\",DEFAULT=YES,URI=\"audio.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=800000,AUDIO=\"a\"\nvideo.m3u8\n"
                } else if request.contains("/audio.m3u8") {
                    "#EXTM3U\n#EXTINF:4,\naudio.aac\n#EXT-X-ENDLIST\n"
                } else if request.contains("/video.m3u8") {
                    "#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:4,\nvideo.m4s\n#EXT-X-ENDLIST\n"
                } else {
                    "media-bytes"
                };
                sock.write_all(
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    )
                    .as_bytes(),
                )
                .await
                .unwrap();
            }
        });
        let dir = tempfile::tempdir().unwrap();
        let client = crate::credentials::build_credential_safe_http_client();
        let (_tx, mut rx) = watch::channel(ControlSignal::Run);
        let result = download_clear_hls_vod(
            &client,
            &format!("http://{addr}/master.m3u8"),
            dir.path(),
            UrlPolicy::loopback_for_tests(),
            &mut rx,
            |_| {},
        )
        .await
        .unwrap();
        assert!(matches!(
            result,
            HlsDownloadExit::Completed {
                segment_count: 3,
                ..
            }
        ));
        let master = std::fs::read_to_string(dir.path().join("index.m3u8")).unwrap();
        assert!(master.contains("URI=\"track_0.m3u8\""));
        assert!(master.contains("video.m3u8"));
        let video = std::fs::read_to_string(dir.path().join("video.m3u8")).unwrap();
        assert!(video.contains("#EXT-X-MAP:URI=\"init_0000.mp4\""));
        assert!(!video.contains("http"));
        assert!(dir.path().join("init_0000.mp4").exists());
        assert!(dir.path().join("seg_0002.aac").exists());
        server.await.unwrap();
    }
}
