use serde::Deserialize;

use crate::db::Database;
use crate::domain::SkipSegment;
use crate::error::CoreResult;
use crate::providers::url_guard::{read_bounded_bytes, safe_get_with_redirects, UrlPolicy};

const ANISKIP_TTL_SECONDS: i64 = 24 * 60 * 60;
const MAX_ANISKIP_BYTES: usize = 256 * 1024;

#[derive(Debug, Deserialize)]
struct AniSkipResponse {
    found: Option<bool>,
    results: Option<Vec<AniSkipResult>>,
}

#[derive(Debug, Deserialize)]
struct AniSkipResult {
    interval: Option<AniSkipInterval>,
    #[serde(rename = "skipType")]
    skip_type: Option<String>,
}

#[derive(Debug, Deserialize)]
struct AniSkipInterval {
    #[serde(rename = "startTime")]
    start_time: f64,
    #[serde(rename = "endTime")]
    end_time: f64,
}

pub async fn fetch_aniskip_segments(
    db: &Database,
    http: &reqwest::Client,
    url_policy: UrlPolicy,
    base_url: &str,
    mal_id: &str,
    episode_number: i32,
    episode_length: f64,
) -> CoreResult<Vec<SkipSegment>> {
    if mal_id.trim().is_empty() || episode_number <= 0 {
        return Ok(Vec::new());
    }
    let clean_mal: String = mal_id
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();
    if clean_mal.is_empty() {
        return Ok(Vec::new());
    }

    let len_int = if episode_length.is_finite() && episode_length > 0.0 {
        episode_length.round() as i64
    } else {
        0
    };
    let cache_key = format!("aniskip:{}:{}:{}", clean_mal, episode_number, len_int);
    if let Some(cached) = db.get_cache_entry(&cache_key)? {
        if let Ok(segs) = serde_json::from_str::<Vec<SkipSegment>>(&cached) {
            return Ok(segs);
        }
    }

    let endpoint = format!(
        "{}/v2/skip-times/{}/{}?types=op&types=ed&types=recap&episodeLength={}",
        base_url.trim_end_matches('/'),
        clean_mal,
        episode_number,
        len_int
    );

    let (_final_url, resp) = safe_get_with_redirects(http, &endpoint, url_policy, &[]).await?;
    if resp.status().as_u16() == 404 {
        let _ = db.set_cache_entry(&cache_key, "aniskip", "[]", ANISKIP_TTL_SECONDS);
        return Ok(Vec::new());
    }
    if !resp.status().is_success() {
        return Ok(Vec::new());
    }

    let bytes = read_bounded_bytes(resp, MAX_ANISKIP_BYTES, "AniSkip response").await?;
    let parsed: AniSkipResponse = match serde_json::from_slice(&bytes) {
        Ok(p) => p,
        Err(_) => return Ok(Vec::new()),
    };

    if !parsed.found.unwrap_or(false) {
        let _ = db.set_cache_entry(&cache_key, "aniskip", "[]", ANISKIP_TTL_SECONDS);
        return Ok(Vec::new());
    }

    let mut out = Vec::new();
    for item in parsed.results.unwrap_or_default() {
        let Some(interval) = item.interval else {
            continue;
        };
        if !interval.start_time.is_finite()
            || !interval.end_time.is_finite()
            || interval.start_time < 0.0
            || interval.end_time <= interval.start_time + 2.0
        {
            continue;
        }
        let skip_type = item.skip_type.unwrap_or_else(|| "op".to_string());
        let label = match skip_type.as_str() {
            "op" | "mixed-op" => "Skip intro",
            "ed" | "mixed-ed" => "Skip credits",
            "recap" => "Skip recap",
            _ => "Skip segment",
        }
        .to_string();
        out.push(SkipSegment {
            skip_type,
            label,
            start_seconds: interval.start_time,
            end_seconds: interval.end_time,
            source: "aniskip".to_string(),
        });
    }

    if let Ok(json) = serde_json::to_string(&out) {
        let _ = db.set_cache_entry(&cache_key, "aniskip", &json, ANISKIP_TTL_SECONDS);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::credentials::build_credential_safe_http_client;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn fetches_and_caches_aniskip_segments() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (mut sock, _) = listener.accept().await.unwrap();
                let mut buf = vec![0u8; 2048];
                let n = sock.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                if req.contains("/v2/skip-times/5114/1") {
                    let body = r#"{"found":true,"results":[{"skipType":"op","interval":{"startTime":12.0,"endTime":102.0}},{"skipType":"ed","interval":{"startTime":1320.0,"endTime":1410.0}}]}"#;
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    sock.write_all(resp.as_bytes()).await.unwrap();
                } else {
                    let body = r#"{"found":false,"results":[]}"#;
                    let resp = format!(
                        "HTTP/1.1 404 Not Found\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    sock.write_all(resp.as_bytes()).await.unwrap();
                }
            }
        });

        let db = Database::open_in_memory().unwrap();
        let http = build_credential_safe_http_client();
        let base = format!("http://{}", addr);

        let segs = fetch_aniskip_segments(
            &db,
            &http,
            UrlPolicy::loopback_for_tests(),
            &base,
            "5114",
            1,
            1420.0,
        )
        .await
        .unwrap();
        assert_eq!(segs.len(), 2);
        assert_eq!(segs[0].label, "Skip intro");
        assert_eq!(segs[1].label, "Skip credits");

        // Second call serves directly from 24h SQLite cache without hitting server again
        let cached = fetch_aniskip_segments(
            &db,
            &http,
            UrlPolicy::loopback_for_tests(),
            &base,
            "5114",
            1,
            1420.0,
        )
        .await
        .unwrap();
        assert_eq!(cached.len(), 2);

        // Missing ID handles 404 cleanly
        let empty = fetch_aniskip_segments(
            &db,
            &http,
            UrlPolicy::loopback_for_tests(),
            &base,
            "999999",
            1,
            1420.0,
        )
        .await
        .unwrap();
        assert!(empty.is_empty());

        server.await.unwrap();
    }
}
