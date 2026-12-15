use super::*;
use crate::credentials::MemoryTestVault;
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

fn catalog(base: &str) -> TmdbMetadataProvider {
    let db = Arc::new(Database::open_in_memory().unwrap());
    let credentials = Arc::new(CredentialService::new(
        Arc::new(MemoryTestVault::new()),
        db.clone(),
    ));
    let mut provider = TmdbMetadataProvider::with_base_url(credentials, db, base.into());
    provider.transport.bases[Service::Feed as usize] = base.into();
    provider.transport.bases[Service::Maze as usize] = base.into();
    provider
}

async fn respond(listener: &TcpListener, status: &str, headers: &str, body: &str) -> String {
    let (mut socket, _) = listener.accept().await.unwrap();
    let mut bytes = vec![0; 8192];
    let count = socket.read(&mut bytes).await.unwrap();
    socket.write_all(format!("HTTP/1.1 {status}\r\nConnection: close\r\n{headers}Content-Length: {}\r\n\r\n{body}",body.len()).as_bytes()).await.unwrap();
    String::from_utf8_lossy(&bytes[..count]).to_string()
}

#[tokio::test]
async fn keyless_search_keeps_ids_progress_and_private_credentials_separate() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let p = catalog(&format!("http://{}", listener.local_addr().unwrap()));
    let server = tokio::spawn(async move {
        let first=respond(&listener,"200 OK","",r#"{"results":[{"mediaType":"movie","id":42,"title":"Film","posterUrl":"https://image.tmdb.org/t/p/w500/film.jpg","releaseYear":2020},{"mediaType":"tv","id":42,"title":"Series"},{"mediaType":"person","id":99},{"mediaType":"movie","adult":true,"id":99,"title":"Excluded"},{"mediaType":"movie","id":11,"tmdb_id":55,"title":"Wrong ID"}]}"#).await;
        assert!(first.starts_with("GET /search?q=A%26B"));
        assert!(!first.to_lowercase().contains("authorization:"));
        let second = respond(
            &listener,
            "200 OK",
            "",
            r#"{"results":[{"id":42,"title":"Film","genre_ids":[28]}],"page":1,"total_pages":1}"#,
        )
        .await;
        assert!(second.starts_with("GET /search/movie?"));
        assert!(second
            .to_lowercase()
            .contains("authorization: bearer test_direct_token"));
    });
    p.credentials
        .set_credential("tmdb", "TEST_UNUSED_TOKEN".into())
        .unwrap();
    p.db.set_setting_raw(
        "credential_meta:tmdb",
        r#"{"masked_hint":null,"last_validated_at":null}"#,
    )
    .unwrap();
    assert!(!p.direct());
    let page = p.search("A&B", None, 1).await.unwrap();
    assert_eq!(page.items.len(), 2);
    let film = &page.items[0];
    let tv = &page.items[1];
    assert_ne!(film.id, tv.id);
    assert_eq!(film.release_year, Some(2020));
    assert!(film.poster_url.as_ref().unwrap().ends_with("/film.jpg"));
    assert_eq!(
        p.db.prepare_stream(&tv.id, Some(1), Some(3))
            .unwrap()
            .tmdb_id,
        "42"
    );
    p.db.save_watch_progress(&film.id, None, 88., 2000., None)
        .unwrap();
    p.credentials
        .set_credential("tmdb", "TEST_DIRECT_TOKEN".into())
        .unwrap();
    let direct = p.search("A&B", Some(MediaKind::Movie), 1).await.unwrap();
    assert_eq!(film.id, direct.items[0].id);
    assert_eq!(
        p.db.prepare_stream(&film.id, None, None)
            .unwrap()
            .resume_position_seconds,
        88.
    );
    p.credentials.remove_credential("tmdb").unwrap();
    assert_eq!(
        p.search("A&B", Some(MediaKind::Series), 1)
            .await
            .unwrap()
            .items[0]
            .id,
        tv.id
    );
    p.clear_cache().unwrap();
    assert!(p.db.get_media_item(&film.id).unwrap().is_some());
    assert_eq!(
        p.db.get_watch_progress(&film.id, None)
            .unwrap()
            .unwrap()
            .position_seconds,
        88.
    );
    server.await.unwrap();
}

#[tokio::test]
async fn exact_show_id_and_numbered_episodes_share_one_lookup_with_stills() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let p = catalog(&format!("http://{}", listener.local_addr().unwrap()));
    let server = tokio::spawn(async move {
        let detail = respond(
            &listener,
            "200 OK",
            "",
            r#"{"id":12,"media_type":"tv","title":"Series","imdb_id":"tt1234567"}"#,
        )
        .await;
        assert!(detail.starts_with("GET /v1/title/tv/12.json "));
        let lookup = respond(
            &listener,
            "301 Moved Permanently",
            "Location: https://api.tvmaze.com/shows/81\r\n",
            "",
        )
        .await;
        assert!(lookup.starts_with("GET /lookup/shows?imdb=tt1234567 "));
        let seasons = respond(
            &listener,
            "200 OK",
            "",
            r#"[{"id":9,"number":2,"episodeOrder":2},{"id":8,"number":1}]"#,
        )
        .await;
        assert!(seasons.starts_with("GET /shows/81/seasons "));
        let episodes = respond(&listener,"200 OK","",r#"[{"number":2,"season":2,"name":"Second","image":{"medium":"https://example.com/unsafe.jpg"}},{"number":1,"season":2,"name":"First","image":{"medium":"https://static.tvmaze.com/uploads/images/medium_landscape/1/1.jpg"}},{"number":null,"season":2,"name":"Special"},{"number":3,"season":1,"name":"Other season"}]"#).await;
        assert!(episodes.starts_with("GET /seasons/9/episodes "));
    });
    let panel = serde_json::from_value(json!({"op":"season","id":"12","season":2})).unwrap();
    let (options, stills) = tokio::try_join!(p.stream_options("12", 2), p.metadata(panel)).unwrap();
    assert_eq!(options.seasons[0].season_number, 1);
    assert_eq!(options.episodes.len(), 2);
    assert_eq!(options.episodes[0].title, "First");
    assert_eq!(stills["episodes"][0]["episode_number"], 1);
    assert!(stills["episodes"][0]["still_url"].is_string());
    assert!(stills["episodes"][1]["still_url"].is_null());
    server.await.unwrap();
}

#[tokio::test]
async fn stale_responses_survive_expiry_and_rate_limit_but_not_clear() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let p = catalog(&base);
    let server = tokio::spawn(async move {
        respond(
            &listener,
            "429 Too Many Requests",
            "Retry-After: 15\r\n",
            "",
        )
        .await;
    });
    let key = format!("flickledger:v2:{base}:/test");
    p.db.set_cache_entry(&key, "flickledger", r#"{"title":"Saved"}"#, 0)
        .unwrap();
    p.db.set_cache_entry("unrelated", "aniskip", "[]", 60)
        .unwrap();
    let response: Value = p.read(Service::Feed, "/test", 3600).await.unwrap();
    assert_eq!(response["title"], "Saved");
    server.await.unwrap();
    p.clear_cache().unwrap();
    assert!(p.db.catalog_response(&key).unwrap().is_none());
    assert!(p.db.get_cache_entry("unrelated").unwrap().is_some());
    assert!(matches!(
        p.read::<Value>(Service::Feed, "/other", 3600).await,
        Err(CoreError::RateLimit(_))
    ));
}

#[tokio::test]
async fn panels_reject_arbitrary_routes_and_mismatched_title_ids() {
    let p = catalog("http://127.0.0.1:1");
    assert!(serde_json::from_value::<MetadataRequest>(
        json!({"op":"url","url":"https://example.com"})
    )
    .is_err());
    let request = |id: &str| {
        serde_json::from_value(json!({"op":"title","kind":"movie","panel":"credits","id":id}))
            .unwrap()
    };
    for id in ["", "0", "1/../2", "1?x=2", "abc", "+1"] {
        assert!(matches!(
            p.metadata(request(id)).await,
            Err(CoreError::InvalidInput(_))
        ));
    }
    p.db.set_cache_entry(
        "flickledger:v2:http://127.0.0.1:1:/v1/title/movie/3.json",
        "flickledger",
        r#"{"id":4,"media_type":"movie","title":"Other film"}"#,
        3600,
    )
    .unwrap();
    assert!(matches!(
        p.metadata(request("3")).await,
        Err(CoreError::SourceUnavailable(_))
    ));
}

#[tokio::test]
async fn one_device_coalesces_a_cold_burst_and_skips_private_cache_writes() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let p = catalog(&format!("http://{}", listener.local_addr().unwrap()));
    let server = tokio::spawn(async move {
        for path in ["/shared", "/private"] {
            let req = respond(&listener, "200 OK", "", r#"{"ok":true}"#).await;
            assert!(req.starts_with(&format!("GET {path} ")));
        }
    });
    let reads = (0..100).map(|_| p.read::<Value>(Service::Feed, "/shared", 3600));
    let replies = futures_util::future::try_join_all(reads).await.unwrap();
    assert_eq!(replies.len(), 100);
    assert!(replies.iter().all(|r| r["ok"] == true));
    let mut settings = p.db.get_settings().unwrap();
    settings.incognito_mode = true;
    p.db.update_settings(&settings).unwrap();
    let private_reads = (0..100).map(|_| p.read::<Value>(Service::Feed, "/private", 3600));
    assert_eq!(
        futures_util::future::try_join_all(private_reads)
            .await
            .unwrap()
            .len(),
        100
    );
    server.await.unwrap();
    let keys: String =
        p.db.conn()
            .query_row(
                "SELECT group_concat(cache_key) FROM provider_cache",
                [],
                |r| r.get(0),
            )
            .unwrap();
    assert!(keys.ends_with("/shared") && !keys.contains("/private"));
}

#[test]
fn catalog_cache_evicts_oldest_responses_and_bounds_stale_age() {
    let p = catalog("http://127.0.0.1:1");
    for i in 0..513 {
        p.db.set_cache_entry(&format!("movie-{i}"), "flickledger", "[]", 60)
            .unwrap();
    }
    assert!(p.db.catalog_response("movie-0").unwrap().is_none());
    assert!(p.db.catalog_response("movie-512").unwrap().is_some());
    p.db.conn()
        .execute(
            "UPDATE provider_cache SET fetched_at = fetched_at - 604900",
            [],
        )
        .unwrap();
    assert!(p.db.catalog_response("movie-512").unwrap().is_none());
    let large = "a".repeat(4 * 1024 * 1024);
    for i in 0..9 {
        p.db.set_cache_entry(&format!("large-{i}"), "tmdb", &large, 120)
            .unwrap();
    }
    assert!(p.db.catalog_response("large-0").unwrap().is_none());
    assert!(p.db.catalog_response("large-8").unwrap().is_some());
}

#[tokio::test]
async fn exact_identifiers_validate_kind_and_share_existing_movie_identity() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let p = catalog(&format!("http://{}", listener.local_addr().unwrap()));
    let server = tokio::spawn(async move {
        for (path, body) in [
            (
                "/v1/imdb/tt0133093.json",
                r#"{"id":603,"media_type":"movie","title":"The Matrix","imdb_id":"tt0133093"}"#,
            ),
            (
                "/v1/title/movie/603.json",
                r#"{"id":603,"media_type":"movie","title":"The Matrix"}"#,
            ),
            (
                "/v1/title/tv/603.json",
                r#"{"id":603,"media_type":"tv","title":"A show"}"#,
            ),
            (
                "/v1/imdb/tt1111111.json",
                r#"{"id":604,"media_type":"movie","title":"Other","imdb_id":"tt9999999"}"#,
            ),
            (
                "/find/tt0133093?external_source=imdb_id&language=en-US",
                r#"{"movie_results":[{"id":603,"title":"The Matrix"},{"id":123,"title":"Filtered","adult":true}],"tv_results":[],"person_results":[{"id":456}]}"#,
            ),
        ] {
            let request = respond(&listener, "200 OK", "", body).await;
            assert!(request.starts_with(&format!("GET {path} ")));
            assert_eq!(
                request.to_lowercase().contains("authorization:"),
                path.starts_with("/find/")
            );
        }
    });
    assert!(p.search("tmdb:movie:603/credits", None, 1).await.is_err());
    assert!(p
        .search("tmdb:tv:603", Some(MediaKind::Movie), 1)
        .await
        .unwrap()
        .items
        .is_empty());
    let film = p
        .search("TT0133093", None, 1)
        .await
        .unwrap()
        .items
        .remove(0);
    assert!(p
        .search("tt0133093", Some(MediaKind::Series), 1)
        .await
        .unwrap()
        .items
        .is_empty());
    assert_eq!(
        film.id,
        p.search("tmdb:movie:603", None, 1).await.unwrap().items[0].id
    );
    assert_ne!(
        film.id,
        p.search("tmdb:tv:603", None, 1).await.unwrap().items[0].id
    );
    assert!(p.search("tt1111111", None, 1).await.is_err());
    p.credentials
        .set_credential("tmdb", "TEST_DIRECT_TOKEN".into())
        .unwrap();
    let by_token = p.search("tt0133093", None, 1).await.unwrap();
    assert_eq!(by_token.items.len(), 1);
    assert_eq!(by_token.items[0].id, film.id);
    server.await.unwrap();
}

#[tokio::test]
async fn keyless_series_excludes_lookalikes_and_works_from_known_movies_during_an_outage() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let p = catalog(&format!("http://{}", listener.local_addr().unwrap()));
    let server = tokio::spawn(async move {
        let first=respond(&listener,"200 OK","",r#"{"results":[{"id":605,"mediaType":"movie","title":"Revolutions","releaseYear":2003},{"id":603,"mediaType":"movie","title":"The Matrix","releaseYear":1999},{"id":604,"mediaType":"tv","title":"TV show"},{"id":78,"mediaType":"movie","title":"The Matrix documentary"},{"id":605,"mediaType":"movie","title":"Duplicate"}]}"#).await;
        assert!(first.starts_with("GET /search?q=The+Matrix "));
        respond(&listener, "503 Service Unavailable", "", "").await;
    });
    assert!(p.movie_collection("999999999999").await.unwrap().is_none());
    let group = p.movie_collection("603").await.unwrap().unwrap();
    assert_eq!(group.name, "The Matrix");
    assert_eq!(group.items.len(), 2);
    assert_eq!(group.items[0].title, "The Matrix");
    assert_eq!(group.items[1].title, "Revolutions");
    p.clear_cache().unwrap();
    let saved = p.movie_collection("605").await.unwrap().unwrap();
    assert_eq!(saved.items[0].id, group.items[0].id);
    server.await.unwrap();
    let fallback = p.search("Matrix", None, 1).await.unwrap();
    assert_eq!(fallback.items.len(), 1);
    assert!(fallback.notice.is_some());
    let offline = p
        .search_on_device("matrix", Some(MediaKind::Movie))
        .unwrap();
    assert_eq!(offline.items.len(), 1);
    assert_eq!(offline.items[0].id, group.items[0].id);
    assert!(p
        .search_on_device("Matrix", Some(MediaKind::Series))
        .unwrap()
        .items
        .is_empty());
    assert!(p.search_on_device("  ", None).is_err());
    assert!(p
        .search("Matrix", Some(MediaKind::Series), 1)
        .await
        .is_err());
    assert!(p.search("%", None, 1).await.is_err());
    let mut settings = p.db.get_settings().unwrap();
    settings.incognito_mode = true;
    p.db.update_settings(&settings).unwrap();
    assert!(p.search_on_device("Matrix", None).is_err());
    assert!(p.search("Matrix", None, 1).await.is_err());
}

#[tokio::test]
async fn missing_imdb_mapping_tries_the_exact_tvdb_id_and_caches_the_miss() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let p = catalog(&format!("http://{}", listener.local_addr().unwrap()));
    let server = tokio::spawn(async move {
        respond(
            &listener,
            "200 OK",
            "",
            r#"{"id":55,"media_type":"tv","title":"Show","imdb_id":"tt1234567","tvdb_id":12}"#,
        )
        .await;
        let first = respond(&listener, "404 Not Found", "", "").await;
        assert!(first.starts_with("GET /lookup/shows?imdb=tt1234567 "));
        let second = respond(
            &listener,
            "301 Moved Permanently",
            "Location: /shows/81\r\n",
            "",
        )
        .await;
        assert!(second.starts_with("GET /lookup/shows?thetvdb=12 "));
        let req = respond(&listener, "200 OK", "", r#"[{"id":8,"number":1}]"#).await;
        assert!(req.starts_with("GET /shows/81/seasons "));
        respond(
            &listener,
            "200 OK",
            "",
            r#"[{"number":3,"season":1,"name":"Third"}]"#,
        )
        .await;
    });
    for _ in 0..2 {
        let options = p.stream_options("55", 1).await.unwrap();
        assert_eq!(options.episodes[0].episode_number, 3);
    }
    server.await.unwrap();
}

#[test]
fn refreshing_unchanged_pages_keeps_progress_and_performs_no_sqlite_writes() {
    let p = catalog("http://127.0.0.1:1");
    let mut inputs: Vec<_> = (1..=100)
        .map(|n| NewMediaItem {
            kind: MediaKind::Movie,
            title: format!("Film {n}"),
            overview: None,
            original_title: None,
            release_year: None,
            runtime_minutes: None,
            genres: vec![],
            poster_url: None,
            backdrop_url: None,
            origin: MediaOrigin::Tmdb,
            external_ref: Some(("tmdb".into(), "movie".into(), n.to_string())),
        })
        .collect();
    let first = p.db.upsert_media_items(&inputs).unwrap();
    let id = &first[12].id;
    p.db.save_watch_progress(id, None, 500., 1000., None)
        .unwrap();
    let changes = || p.db.conn().total_changes();
    let before = changes();
    let again = p.db.upsert_media_items(&inputs).unwrap();
    assert_eq!(again[12].id, *id);
    assert_eq!(changes(), before);
    inputs[12].overview = Some("New description".into());
    let updated = p.db.upsert_media_items(&inputs).unwrap();
    assert_eq!(changes(), before + 1);
    assert_eq!(updated[12].overview, inputs[12].overview);
    assert_eq!(
        p.db.get_watch_progress(id, None)
            .unwrap()
            .unwrap()
            .position_seconds,
        500.
    );
    inputs[12].overview = Some("Should roll back".into());
    inputs[13].title.clear();
    assert!(p.db.upsert_media_items(&inputs).is_err());
    assert_eq!(
        p.db.get_media_item(id).unwrap().unwrap().overview,
        updated[12].overview
    );
}

#[tokio::test]
async fn failed_refresh_shares_one_attempt_and_uses_stale_data_without_blocking_other_paths() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let p = catalog(&base);
    p.db.set_cache_entry(
        &format!("flickledger:v2:{base}:/stale"),
        "flickledger",
        r#"{"cached":true}"#,
        0,
    )
    .unwrap();
    let server = tokio::spawn(async move {
        assert!(respond(&listener, "503 Service Unavailable", "", "")
            .await
            .starts_with("GET /stale "));
        assert!(respond(&listener, "200 OK", "", r#"{"cached":false}"#)
            .await
            .starts_with("GET /other "));
    });
    let tasks = (0..100).map(|_| p.read::<Value>(Service::Feed, "/stale", 60));
    let results = futures_util::future::try_join_all(tasks).await.unwrap();
    assert!(results.iter().all(|v| v["cached"] == true));
    assert_eq!(
        p.read::<Value>(Service::Feed, "/stale", 60).await.unwrap()["cached"],
        true
    );
    assert_eq!(
        p.read::<Value>(Service::Feed, "/other", 60).await.unwrap()["cached"],
        false
    );
    server.await.unwrap();
}
