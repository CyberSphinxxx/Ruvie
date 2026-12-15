mod adblock;
pub mod commands;
pub mod media;
mod player_extraction;
pub mod state;

use state::AppState;
use tauri::{Emitter, Manager};

pub fn build_media_scheme_url(token: &str, sub_path: Option<&str>) -> String {
    ruvie_core::media::build_scoped_scheme_url(token, sub_path)
}

fn is_app_navigation(url: &url::Url, dev_origins: &[String]) -> bool {
    let packaged = url.port().is_none()
        && (url.host_str() == Some("localhost") && url.scheme() == "tauri"
            || url.host_str() == Some("tauri.localhost")
                && matches!(url.scheme(), "http" | "https"));
    let url_origin = url.origin().ascii_serialization();
    packaged || dev_origins.iter().any(|origin| origin == &url_origin)
}

/// On Windows, WebView2's `NavigationStarting` only fires for top-level document navigations.
/// On macOS (`WKWebView`) and Linux (`WebKitGTK`), `wry::on_navigation` also receives `<iframe>`
/// sub-frame navigations, so we permit our allowlisted embed origins there while still blocking
/// all arbitrary navigations and non-HTTPS schemes.
fn is_allowed_navigation(url: &url::Url, dev_origins: &[String], top_level_only: bool) -> bool {
    if is_app_navigation(url, dev_origins) {
        return true;
    }
    if !top_level_only
        && url.scheme() == "https"
        && url.port().is_none()
        && matches!(
            url.host_str(),
            Some("vidsrc.sh" | "vidlink.pro" | "player.vidfast.vc" | "www.youtube-nocookie.com")
        )
    {
        return true;
    }
    false
}

macro_rules! build_invoke_handler {
    ($($extra:path),* $(,)?) => {
        tauri::generate_handler![
            commands::discord::discord_presence,
            commands::discord::discord_probe,
            commands::discovery::discovery_anime,
            commands::content::content_fetch_text,
            commands::content::content_proxy_url,
            commands::content::content_download_video,
            commands::content::content_prepare_anime,
            commands::activity::activity_record,
            commands::activity::activity_summary,
            commands::system::app_info,
            commands::system::downloads_open_folder,
            commands::system::settings_get,
            commands::system::settings_update,
            commands::credentials::credential_set,
            commands::credentials::credential_status,
            commands::credentials::credential_test,
            commands::credentials::credential_remove,
            commands::catalog::moods_list,
            commands::catalog::catalog_metadata,
            commands::catalog::catalog_clear_cache,
            commands::catalog::catalog_browse,
            commands::catalog::catalog_search,
            commands::catalog::catalog_details,
            commands::catalog::catalog_create_local,
            commands::novels::novels_search,
            commands::novels::novels_list,
            commands::novels::novels_get,
            commands::novels::novels_import,
            commands::novels::novels_progress_get,
            commands::novels::novels_progress_list,
            commands::novels::novels_progress_save,
            commands::sources::source_list,
            commands::streaming::streaming_prepare,
            commands::streaming::streaming_options,
            commands::streaming::movie_collection,
            commands::sources::source_add_authorized,
            commands::sources::media_import_video,
            commands::sources::media_attach_subtitle,
            commands::sources::media_relink,
            commands::playback::playback_descriptor,
            commands::playback::player_picture_in_picture,
            commands::playback::progress_save_watch,
            commands::playback::progress_get_watch,
            commands::playback::progress_watched_episodes,
            commands::playback::progress_list_continue_watching,
            commands::playback::history_page,
            commands::playback::history_remove,
            commands::playback::video_bookmarks_list,
            commands::playback::video_bookmark_add,
            commands::playback::video_bookmark_delete,
            commands::playback::playback_skip_segments,
            commands::playback::media_convert_subtitle_text,
            commands::playback::media_save_png_export,
            commands::playback::window_set_always_on_top,
            commands::downloads::download_enqueue,
            commands::downloads::download_player,
            commands::downloads::download_list,
            commands::downloads::download_pause,
            commands::downloads::download_resume,
            commands::downloads::download_cancel,
            commands::downloads::download_retry,
            commands::downloads::download_delete,
            commands::manga::media_import_manga,
            commands::manga::manga_open,
            commands::manga::progress_save_read,
            commands::manga::progress_list_continue_reading,
            commands::manga::reader_prefs_get,
            commands::manga::reader_prefs_set,
            commands::manga::reader_prefs_reset,
            commands::manga::manga_bookmarks_list,
            commands::manga::manga_bookmark_toggle,
            commands::manga::manga_bookmark_delete,
            commands::manga::manga_set_cover,
            commands::library::library_upsert,
            commands::library::library_get,
            commands::library::library_list,
            commands::library::library_remove,
            commands::library::playlist_create,
            commands::library::playlist_rename,
            commands::library::playlist_list,
            commands::library::playlist_items,
            commands::library::playlist_add_item,
            commands::library::playlist_remove_item,
            commands::library::playlist_reorder,
            commands::library::playlist_delete,
            commands::storage::storage_summary,
            commands::storage::storage_missing_sources,
            commands::storage::export_library,
            commands::storage::import_library,
            commands::storage::sync_preview_envelope,
            commands::updater::updater_status,
            commands::updater::updater_check,
            commands::updater::updater_install,
            commands::updater::updater_download,
            commands::updater::updater_restart
            $(, $extra)*
        ]
    };
}

fn attach_invoke_handler(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    #[cfg(any(debug_assertions, feature = "smoke"))]
    {
        builder.invoke_handler(build_invoke_handler!(
            commands::smoke::smoke_get_config,
            commands::smoke::smoke_inspect_player,
            commands::smoke::smoke_download_renditions,
            commands::smoke::smoke_submit_report,
        ))
    }
    #[cfg(not(any(debug_assertions, feature = "smoke")))]
    {
        builder.invoke_handler(build_invoke_handler!())
    }
}

pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .manage(commands::updater::PendingUpdateState::default())
        .manage(commands::content::ContentProxy::default())
        .manage(commands::discord::DiscordState::default())
        .setup(|app| {
            let app_data_dir = std::env::var_os("RUVIE_APP_DATA_DIR")
                .map(std::path::PathBuf::from)
                .or_else(|| app.path().app_data_dir().ok());
            let dev_origins = if cfg!(debug_assertions) {
                let mut origins = Vec::new();
                let mut dev_port = 5173u16;
                if let Some(dev_url) = app.config().build.dev_url.as_ref() {
                    if let Some(port) = dev_url.port() {
                        dev_port = port;
                    }
                    origins.push(dev_url.origin().ascii_serialization());
                    match dev_url.host_str() {
                        Some("localhost") => {
                            origins.push(format!("{}://127.0.0.1:{}", dev_url.scheme(), dev_port));
                        }
                        Some("127.0.0.1") => {
                            origins.push(format!("{}://localhost:{}", dev_url.scheme(), dev_port));
                        }
                        _ => {}
                    }
                }
                if let Ok(host) = std::env::var("TAURI_DEV_HOST") {
                    let host = host.trim();
                    if !host.is_empty() {
                        origins.push(format!("http://{}:{}", host, dev_port));
                    }
                }
                origins
            } else {
                Vec::new()
            };
            let app_state = AppState::new(app_data_dir, dev_origins.clone())
                .map_err(|e| -> Box<dyn std::error::Error> { Box::new(e) })?;

            // Forward Rust download progress broadcast events to Tauri frontend listeners.
            // Explicitly recover from RecvError::Lagged so bursty progress never terminates forwarding.
            let mut progress_rx = app_state.downloads.subscribe();
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    match progress_rx.recv().await {
                        Ok(evt) => {
                            let _ = handle.emit("download-progress", &evt);
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(skipped)) => {
                            log::warn!(
                                "Download progress listener lagged by {} event(s); continuing",
                                skipped
                            );
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                    }
                }
            });

            app.manage(app_state);
            // The provider refuses sandboxed iframes. Keep its page cross-origin,
            // deny popup windows in config, prevent it from replacing the app,
            // and cancel any WebView-initiated downloads.
            let window_config = app
                .config()
                .app
                .windows
                .iter()
                .find(|window| window.label == "main")
                .ok_or("Missing main window configuration")?;
            let window_builder = tauri::WebviewWindowBuilder::from_config(app, window_config)?;
            let window_builder = if let Some(directory) = std::env::var_os("RUVIE_APP_DATA_DIR") {
                window_builder.data_directory(std::path::PathBuf::from(directory).join("webview"))
            } else {
                window_builder
            };
            let window = window_builder
                .initialization_script_for_all_frames(player_extraction::OBSERVE_MEDIA)
                .initialization_script_for_all_frames(include_str!("vidfast-controls.js"))
                .initialization_script_for_all_frames(include_str!("trailer-quality.js"))
                .on_navigation(move |url| {
                    is_allowed_navigation(url, &dev_origins, cfg!(target_os = "windows"))
                })
                .on_download(|_webview, _event| false)
                .build()?;
            adblock::install(&window)?;
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("ruvie-proxy", |ctx, request, responder| {
            let handle = ctx.app_handle().clone();
            tauri::async_runtime::spawn(async move {
                let proxy = handle.state::<commands::content::ContentProxy>();
                let state = handle.state::<AppState>();
                responder.respond(
                    commands::content::proxy_response(&proxy, &state.dev_origins, request).await,
                );
            });
        })
        .register_asynchronous_uri_scheme_protocol("ruvie-media", |ctx, request, responder| {
            let state = ctx.app_handle().state::<AppState>();
            let registry = state.media_registry.clone();
            let dev_origins = state.dev_origins.clone();
            media::handle_media_protocol(registry, dev_origins, request, responder);
        });
    attach_invoke_handler(builder)
        .run(tauri::generate_context!())
        .expect("error while running Ruvie application");
}

#[cfg(test)]
mod navigation_tests {
    use super::{is_allowed_navigation, is_app_navigation};

    #[test]
    fn only_the_app_can_replace_the_main_document() {
        for url in [
            "http://tauri.localhost/stream",
            "tauri://localhost/settings",
        ] {
            assert!(is_app_navigation(&url.parse().unwrap(), &[]));
            assert!(is_allowed_navigation(&url.parse().unwrap(), &[], true));
            assert!(is_allowed_navigation(&url.parse().unwrap(), &[], false));
        }
        for url in [
            "https://vidsrc.sh/embed/movie/603",
            "https://evil.example",
            "http://tauri.localhost.evil.example",
            "file:///C:/secret.txt",
        ] {
            assert!(!is_app_navigation(&url.parse().unwrap(), &[]));
            assert!(!is_allowed_navigation(&url.parse().unwrap(), &[], true));
        }

        let dev = vec![
            "http://localhost:5173".to_string(),
            "http://127.0.0.1:5173".to_string(),
        ];
        assert!(is_app_navigation(
            &"http://localhost:5173/stream".parse().unwrap(),
            &dev
        ));
        assert!(is_app_navigation(
            &"http://127.0.0.1:5173/stream".parse().unwrap(),
            &dev
        ));
        assert!(!is_app_navigation(
            &"http://localhost:5174/stream".parse().unwrap(),
            &dev
        ));

        let movie = "https://player.vidfast.vc/movie/771".parse().unwrap();
        assert!(is_allowed_navigation(&movie, &dev, false));
        assert!(!is_allowed_navigation(&movie, &dev, true));
        assert!(!is_allowed_navigation(
            &"https://player.vidfast.vc.example/movie/771"
                .parse()
                .unwrap(),
            &dev,
            false
        ));
        // On macOS/Linux (top_level_only = false), allowlisted HTTPS embed origins are allowed,
        // while arbitrary hosts and plain HTTP embed hosts remain blocked.
        assert!(is_allowed_navigation(
            &"https://vidsrc.sh/embed/movie/603".parse().unwrap(),
            &dev,
            false
        ));
        assert!(is_allowed_navigation(
            &"https://vidlink.pro/tv/1399/1/1".parse().unwrap(),
            &dev,
            false
        ));
        assert!(!is_allowed_navigation(
            &"http://vidsrc.sh/embed/movie/603".parse().unwrap(),
            &dev,
            false
        ));
        assert!(!is_allowed_navigation(
            &"https://evil.example".parse().unwrap(),
            &dev,
            false
        ));
        assert!(!is_allowed_navigation(
            &"file:///C:/secret.txt".parse().unwrap(),
            &dev,
            false
        ));
    }
}
