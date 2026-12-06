//! Read-only extraction from the active embed, without exposing native IPC to remote pages.
use ruvie_core::error::{CoreError, CoreResult};
#[cfg(windows)]
const REQUEST_PIP: &str = r#"(async () => {
  const video = Array.from(document.querySelectorAll('video')).filter(v => !v.paused && v.readyState >= 2 && v.duration >= 120).sort((a,b) => b.duration-a.duration)[0];
  if (!video) return [];
  if (document.pictureInPictureElement !== video) await video.requestPictureInPicture();
  return [{ duration: video.duration, position: video.currentTime, paused: video.paused, src: video.currentSrc || '', resources: [], referer: location.origin + '/', userAgent: navigator.userAgent }];
})()"#;

#[cfg(any(windows, test))]
use serde::Deserialize;
#[cfg(any(windows, test))]
use serde_json::{json, Value};

// Preserve playlist observations when a provider clears its resource timing buffer.
// Runs only in subframes and never exposes native APIs to a provider.
pub const OBSERVE_MEDIA: &str = r#"(() => {
  if (window === window.top || typeof PerformanceObserver === 'undefined') return;
  const urls = [];
  const remember = entries => {
    for (const entry of entries) {
      if (!/^https:\/\//.test(entry.name) || !/\.m3u8(?:[?#]|$)/i.test(entry.name) || entry.name.length > 2048) continue;
      const previous = urls.indexOf(entry.name); if (previous >= 0) urls.splice(previous, 1);
      urls.push(entry.name); if (urls.length > 64) urls.shift();
    }
    if (document.documentElement) document.documentElement.setAttribute('data-ruvie-playlists', JSON.stringify(urls));
  };
  try { new PerformanceObserver(list => remember(list.getEntries())).observe({ type: 'resource', buffered: true }); } catch {}
})()"#;

#[cfg(windows)]
const READ_MEDIA: &str = r#"(() => {
  let remembered = [];
  try { remembered = JSON.parse(document.documentElement?.getAttribute('data-ruvie-playlists') || '[]'); } catch {}
  const observed = Array.isArray(remembered) ? remembered.filter(url => typeof url === 'string' && url.length <= 2048).slice(-64) : [];
  const resources = observed.concat(performance.getEntriesByType('resource')
    .filter(e => /\.m3u8(?:[?#]|$)/i.test(e.name))
    .slice(-64).map(e => e.name));
  return Array.from(document.querySelectorAll('video')).filter(v =>
    v.readyState >= 2 && !v.mediaKeys && Number.isFinite(v.duration) && v.duration > 0
  ).map(v => ({ duration: v.duration, position: v.currentTime, paused: v.paused,
    src: v.currentSrc || v.src, resources, referer: location.origin + '/', userAgent: navigator.userAgent }));
})()"#;

#[cfg(any(windows, test))]
#[derive(Clone)]
struct Frame {
    id: String,
    parent: Option<String>,
    url: String,
    session: Option<String>,
}

#[cfg(any(windows, test))]
fn collect_frames(tree: &Value, session: Option<&str>, frames: &mut Vec<Frame>) {
    if let Some(frame) = tree.get("frame") {
        if let (Some(id), Some(url)) = (frame["id"].as_str(), frame["url"].as_str()) {
            frames.push(Frame {
                id: id.into(),
                parent: frame["parentId"].as_str().map(str::to_owned),
                url: url.into(),
                session: session.map(str::to_owned),
            });
        }
    }
    if let Some(children) = tree["childFrames"].as_array() {
        for child in children {
            collect_frames(child, session, frames);
        }
    }
}

#[cfg(any(windows, test))]
fn belongs_to_player(frame: &Frame, frames: &[Frame], embed: &url::Url) -> bool {
    let mut current = Some(frame);
    for _ in 0..32 {
        let Some(item) = current else {
            return false;
        };
        if let Ok(url) = url::Url::parse(&item.url) {
            if item.url == embed.as_str()
                || (url.origin() == embed.origin() && url.path() == embed.path())
            {
                return true;
            }
        }
        current = item
            .parent
            .as_ref()
            .and_then(|parent| frames.iter().find(|candidate| &candidate.id == parent));
    }
    false
}

#[cfg(any(windows, test))]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Video {
    duration: f64,
    position: f64,
    paused: bool,
    src: String,
    resources: Vec<String>,
    referer: String,
    user_agent: String,
}

pub struct ExtractedMedia {
    pub url: String,
    pub is_hls: bool,
    pub is_webm: bool,
    pub context: ruvie_core::downloads::queue::PlayerRequestContext,
}

#[cfg(any(windows, test))]
fn select_video(videos: Vec<Video>, expected_duration: f64) -> CoreResult<ExtractedMedia> {
    for video in videos {
        // Match the authenticated player event's duration to avoid selecting an advertisement.
        // Providers without events must at least have a long-form video actively playing.
        if !video.duration.is_finite()
            || video.duration <= 0.0
            || (expected_duration > 0.0 && (video.duration - expected_duration).abs() > 3.0)
            || (expected_duration <= 0.0
                && (video.paused || video.duration < 120.0 || video.position <= 0.0))
        {
            continue;
        }
        let source = if video.src.starts_with("https://") {
            Some(video.src)
        } else {
            // Prefer a master manifest so the HLS validator can see rendition/encryption declarations.
            let resources: Vec<_> = video
                .resources
                .into_iter()
                .filter(|url| url.starts_with("https://"))
                .collect();
            resources
                .iter()
                .rev()
                .find(|url| url.to_ascii_lowercase().contains("master.m3u8"))
                .cloned()
                .or_else(|| resources.last().cloned())
        };
        let Some(source) = source else {
            continue;
        };
        let Ok(parsed) = url::Url::parse(&source) else {
            continue;
        };
        let path = parsed.path().to_ascii_lowercase();
        return Ok(ExtractedMedia {
            url: source,
            is_hls: path.ends_with(".m3u8"),
            is_webm: path.ends_with(".webm"),
            context: ruvie_core::downloads::queue::PlayerRequestContext {
                referer: Some(video.referer),
                user_agent: Some(video.user_agent),
            },
        });
    }
    Err(CoreError::SourceUnavailable("No downloadable video was found in the current player. Start the movie or episode, then try Download again. If this server does not expose a clear video stream, try the alternate server.".into()))
}

#[cfg(windows)]
async fn cdp(
    window: &tauri::WebviewWindow,
    method: &str,
    params: Value,
    session: Option<&str>,
) -> CoreResult<Value> {
    use webview2_com::{
        CallDevToolsProtocolMethodCompletedHandler,
        Microsoft::Web::WebView2::Win32::ICoreWebView2_11,
    };
    use windows::core::{Interface, HSTRING};
    let (send, receive) = tokio::sync::oneshot::channel::<Result<String, String>>();
    let method = method.to_string();
    let session = session.map(str::to_string);
    window.with_webview(move |webview| {
        let mut send = Some(send);
        let callback = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |status, response| {
            if let Some(send) = send.take() { let _ = send.send(status.map(|_| response).map_err(|_| "Player inspection failed".into())); }
            Ok(())
        }));
        // The callback and COM calls stay on WebView2's UI thread.
        unsafe {
            let result = webview.controller().CoreWebView2().and_then(|core| {
                let method = HSTRING::from(method);
                let params = HSTRING::from(params.to_string());
                if let Some(session) = session {
                    core.cast::<ICoreWebView2_11>()?.CallDevToolsProtocolMethodForSession(&HSTRING::from(session), &method, &params, &callback)
                } else { core.CallDevToolsProtocolMethod(&method, &params, &callback) }
            });
            if result.is_err() { /* A dropped callback closes the channel; no URLs are logged. */ }
        }
    }).map_err(|_| CoreError::Internal("Could not inspect the player".into()))?;
    let response = tokio::time::timeout(std::time::Duration::from_secs(5), receive)
        .await
        .map_err(|_| {
            CoreError::SourceUnavailable(
                "Player inspection timed out. Start playback and try again.".into(),
            )
        })?
        .map_err(|_| CoreError::SourceUnavailable("Player inspection is unavailable".into()))?
        .map_err(CoreError::SourceUnavailable)?;
    if response.len() > 2 * 1024 * 1024 {
        return Err(CoreError::InvalidInput(
            "Player response was too large".into(),
        ));
    }
    serde_json::from_str(&response)
        .map_err(|_| CoreError::SourceUnavailable("Could not read the active player".into()))
}

#[cfg(windows)]
async fn read_videos(
    window: &tauri::WebviewWindow,
    embed: &url::Url,
    script: &str,
) -> CoreResult<Vec<Video>> {
    let root = cdp(window, "Page.getFrameTree", json!({}), None).await?;
    let mut frames = Vec::new();
    collect_frames(&root["frameTree"], None, &mut frames);
    let mut sessions = Vec::new();
    // Cross-site iframes can be separate renderer targets; inspect them through scoped CDP sessions.
    if let Ok(targets) = cdp(window, "Target.getTargets", json!({}), None).await {
        for target in targets["targetInfos"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|target| target["type"] == "iframe")
            .take(16)
        {
            let Some(id) = target["targetId"].as_str() else {
                continue;
            };
            if let Ok(attached) = cdp(
                window,
                "Target.attachToTarget",
                json!({"targetId": id, "flatten": true}),
                None,
            )
            .await
            {
                if let Some(session) = attached["sessionId"].as_str() {
                    sessions.push(session.to_owned());
                    if let Ok(tree) =
                        cdp(window, "Page.getFrameTree", json!({}), Some(session)).await
                    {
                        collect_frames(&tree["frameTree"], Some(session), &mut frames);
                    }
                }
            }
        }
    }
    let parents: std::collections::HashMap<_, _> = frames
        .iter()
        .filter_map(|frame| {
            frame
                .parent
                .clone()
                .map(|parent| (frame.id.clone(), parent))
        })
        .collect();
    for frame in &mut frames {
        if frame.parent.is_none() {
            frame.parent = parents.get(&frame.id).cloned();
        }
    }
    let result = inspect_frames(window, embed, &frames, script).await;
    for session in sessions {
        let _ = cdp(
            window,
            "Target.detachFromTarget",
            json!({"sessionId": session}),
            None,
        )
        .await;
    }
    result
}

#[cfg(windows)]
async fn inspect_frames(
    window: &tauri::WebviewWindow,
    embed: &url::Url,
    frames: &[Frame],
    script: &str,
) -> CoreResult<Vec<Video>> {
    let mut videos = Vec::new();
    // Session-backed entries take precedence over a duplicate frame from the top-level tree.
    let mut inspected = std::collections::HashSet::new();
    for frame in frames
        .iter()
        .rev()
        .filter(|frame| belongs_to_player(frame, frames, embed))
    {
        if !inspected.insert(&frame.id) {
            continue;
        }
        let Ok(world) = cdp(
            window,
            "Page.createIsolatedWorld",
            json!({"frameId": frame.id, "worldName": "ruvie-media-inspection"}),
            frame.session.as_deref(),
        )
        .await
        else {
            continue;
        };
        let Ok(result) = cdp(window, "Runtime.evaluate", json!({"expression": script, "userGesture": script == REQUEST_PIP, "awaitPromise": true, "contextId": world["executionContextId"], "returnByValue": true}), frame.session.as_deref()).await else { continue; };
        if let Ok(found) = serde_json::from_value::<Vec<Video>>(result["result"]["value"].clone()) {
            videos.extend(found);
        }
    }
    Ok(videos)
}

#[cfg(windows)]
pub async fn extract(
    window: &tauri::WebviewWindow,
    embed: &url::Url,
    duration: f64,
) -> CoreResult<ExtractedMedia> {
    select_video(read_videos(window, embed, READ_MEDIA).await?, duration)
}

#[cfg(all(windows, any(debug_assertions, feature = "smoke")))]
pub async fn smoke_inspect(
    window: &tauri::WebviewWindow,
    frame_url: &url::Url,
) -> CoreResult<bool> {
    Ok(read_videos(window, frame_url, READ_MEDIA)
        .await?
        .iter()
        .any(|video| video.duration > 0.0 && video.src.contains("sample-bars.mp4")))
}

#[cfg(not(windows))]
pub async fn extract(
    _window: &tauri::WebviewWindow,
    _embed: &url::Url,
    _duration: f64,
) -> CoreResult<ExtractedMedia> {
    Err(CoreError::UnsupportedFormat(
        "Automatic player extraction currently requires the Windows desktop app.".into(),
    ))
}

#[cfg(windows)]
pub async fn picture_in_picture(window: &tauri::WebviewWindow, embed: &url::Url) -> CoreResult<()> {
    let videos = read_videos(window, embed, REQUEST_PIP).await?;
    if videos.is_empty() {
        return Err(CoreError::SourceUnavailable(
            "Start the video before opening picture in picture".into(),
        ));
    }
    Ok(())
}
#[cfg(not(windows))]
pub async fn picture_in_picture(
    _window: &tauri::WebviewWindow,
    _embed: &url::Url,
) -> CoreResult<()> {
    Err(CoreError::UnsupportedFormat(
        "Use the embedded player's picture in picture control on this platform".into(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn child_frames_keep_their_scoped_renderer_session() {
        let tree = json!({
            "frame": { "id": "player", "url": "https://vidsrc.sh/embed/movie/603" },
            "childFrames": [{ "frame": {
                "id": "video", "parentId": "player", "url": "https://video.example/player"
            }}]
        });
        let mut frames = Vec::new();
        collect_frames(&tree, Some("renderer-session"), &mut frames);
        assert_eq!(frames.len(), 2);
        assert!(frames
            .iter()
            .all(|frame| frame.session.as_deref() == Some("renderer-session")));
        frames.clear();
        collect_frames(&tree, None, &mut frames);
        assert!(frames.iter().all(|frame| frame.session.is_none()));
    }
    fn video(src: &str, duration: f64) -> Video {
        Video {
            duration,
            position: 30.0,
            paused: false,
            src: src.into(),
            resources: vec![],
            referer: "https://player.example/".into(),
            user_agent: "Test player".into(),
        }
    }
    #[test]
    fn selects_direct_video_and_hls_from_the_matching_movie_not_an_ad() {
        let selected = select_video(
            vec![
                video("https://ads.example/ad.mp4", 30.0),
                video("https://media.example/film.webm", 3600.0),
            ],
            3600.0,
        )
        .unwrap();
        assert!(selected.is_webm);
        assert_eq!(selected.url, "https://media.example/film.webm");
        let mut hls = video("blob:https://player.example/opaque", 3600.0);
        hls.resources = vec!["https://cdn.example/index.m3u8?expires=123".into()];
        let selected = select_video(vec![hls], 3600.0).unwrap();
        assert!(selected.is_hls);
        assert!(select_video(vec![video("blob:opaque", 3600.0)], 3600.0).is_err());
        assert!(select_video(vec![video("https://ads.example/ad.mp4", 30.0)], 0.0).is_err());
    }
    #[test]
    fn inspects_only_the_selected_embed_and_its_descendants() {
        let embed = url::Url::parse("https://vidsrc.sh/embed/movie/603?autoplay=0").unwrap();
        let mut frames = Vec::new();
        collect_frames(
            &json!({"frame":{"id":"app","url":"http://tauri.localhost"},"childFrames":[
                {"frame":{"id":"player","parentId":"app","url":embed.as_str()},"childFrames":[{"frame":{"id":"nested","parentId":"player","url":"https://cdn.example/embed/123"}}]},
                {"frame":{"id":"unrelated","parentId":"app","url":"https://vidsrc.sh/embed/movie/999"}}
            ]}),
            None,
            &mut frames,
        );
        assert!(!belongs_to_player(&frames[0], &frames, &embed));
        assert!(belongs_to_player(&frames[1], &frames, &embed));
        assert!(belongs_to_player(&frames[2], &frames, &embed));
        assert!(!belongs_to_player(&frames[3], &frames, &embed));
    }
}
