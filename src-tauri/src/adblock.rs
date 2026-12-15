//! Small, bundled network filter for player advertising. No remote rules or page scripts.

// Match host boundaries, never URL substrings: signed media URLs may contain arbitrary text.
// The last three hosts were observed in the configured players' advertising script tags.
#[cfg(any(windows, test))]
const AD_HOSTS: &[&str] = &[
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adsterra.com",
    "adsterra.net",
    "popads.net",
    "popcash.net",
    "propellerads.com",
    "exoclick.com",
    "exosrv.com",
    "juicyads.com",
    "trafficjunky.net",
    "hilltopads.net",
    "onclickads.net",
    "onclkds.com",
    "butchestusker.com",
    "createlouisville.org",
    "tagivi.com",
];

#[cfg(any(windows, test))]
fn blocks_request(address: &str) -> bool {
    let Ok(url) = url::Url::parse(address) else {
        return false;
    };
    if !matches!(url.scheme(), "https" | "http") {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let host = host.trim_end_matches('.');
    AD_HOSTS.iter().any(|blocked| {
        host == *blocked
            || host
                .strip_suffix(blocked)
                .is_some_and(|prefix| prefix.ends_with('.'))
    })
}

#[cfg(windows)]
pub fn install(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use webview2_com::{
        take_pwstr,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_22, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
            COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
        },
        WebResourceRequestedEventHandler,
    };
    use windows::core::{w, Interface, PWSTR};

    window.with_webview(|webview| {
        // COM interfaces and callbacks remain on WebView2's UI thread. The WebView owns
        // the registered handler until it closes; it holds no window/app references.
        let result = (|| -> windows::core::Result<()> {
            unsafe {
                let core = webview.controller().CoreWebView2()?;
                let environment = webview.environment();
                let handler = WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else { return Ok(()) };
                    let request = args.Request()?;
                    let mut uri = PWSTR::null();
                    request.Uri(&mut uri)?;
                    let address = take_pwstr(uri);
                    if blocks_request(&address) {
                        let response = environment.CreateWebResourceResponse(
                            None,
                            204,
                            w!("No Content"),
                            w!("Cache-Control: no-store\r\nAccess-Control-Allow-Origin: *"),
                        )?;
                        args.SetResponse(&response)?;
                    }
                    Ok(())
                }));
                let mut token = 0;
                core.add_WebResourceRequested(&handler, &mut token)?;
                if let Ok(core22) = core.cast::<ICoreWebView2_22>() {
                    core22.AddWebResourceRequestedFilterWithRequestSourceKinds(
                        w!("*"),
                        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
                    )?;
                } else {
                    // Older runtimes support document/iframe filtering, without workers.
                    core.AddWebResourceRequestedFilter(
                        w!("*"),
                        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                    )?;
                }
            }
            Ok(())
        })();
        if result.is_err() {
            // Keep the library usable if the installed runtime cannot register the filter.
            // Do not log request URLs, which can contain signed media tokens.
            log::warn!("Player ad filtering could not be installed in WebView2");
        }
    })
}

#[cfg(not(windows))]
pub fn install(_window: &tauri::WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::blocks_request;

    #[test]
    fn blocks_ads_at_exact_hosts_and_subdomains() {
        assert!(blocks_request("https://doubleclick.net/ad.js"));
        assert!(blocks_request("https://securepubads.g.doubleclick.net/ad"));
        assert!(blocks_request("https://LK.BUTCHESTUSKER.COM./script.js"));
        assert!(blocks_request("http://tagivi.com/1/example"));
    }

    #[test]
    fn preserves_players_media_and_local_transport() {
        for address in [
            "https://vidsrc.sh/embed/movie/42",
            "https://vidlink.pro/movie/42",
            "https://zokoanime.video/stream/mal/42/1/sub",
            "https://hianime.at/api/theme/episode/servers?episodeId=42",
            "https://video.example/ads/master.m3u8?token=doubleclick.net",
            "http://ruvie-proxy.localhost/stream/opaque-token",
            "ruvie-media://localhost/stream/opaque-token",
            "https://notdoubleclick.net/media.mp4",
            "https://doubleclick.net.example/media.mp4",
            "data:text/plain,doubleclick.net",
            "invalid address",
        ] {
            assert!(!blocks_request(address), "must preserve {address}");
        }
    }
}
