//! Installation-local coordination for public metadata. Callers keep control of
//! which payloads may go to disk. No URL, query or credential is kept here.
use crate::error::{CoreError, CoreResult};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};
use tokio::sync::OnceCell;

type Pending = OnceCell<CoreResult<Arc<str>>>;

enum Entry {
    Loading(Weak<Pending>),
    RetryAt(Instant),
}

#[derive(Default)]
pub(super) struct Requests(Mutex<HashMap<[u8; 32], Entry>>);

impl Requests {
    // Dropping a caller cannot strand other waiters. OnceCell allows another
    // waiter to take over when the initializing future is cancelled.
    pub async fn share(
        &self,
        key: [u8; 32],
        load: impl AsyncFnOnce() -> CoreResult<String>,
    ) -> CoreResult<Arc<str>> {
        let pending = {
            let mut calls = self.0.lock().unwrap_or_else(|e| e.into_inner());
            calls.retain(|_, entry| match entry {
                Entry::Loading(task) => task.strong_count() > 0,
                Entry::RetryAt(time) => *time > Instant::now(),
            });
            match calls.get(&key) {
                Some(Entry::RetryAt(_)) => {
                    return Err(CoreError::Offline(
                        "This lookup is temporarily unavailable. Try again shortly.".into(),
                    ))
                }
                Some(Entry::Loading(task)) => task.upgrade(),
                None => None,
            }
            .map(Ok)
            .unwrap_or_else(|| {
                if calls.len() >= 64 {
                    return Err(CoreError::RateLimit(
                        "Too many catalog requests. Please try again shortly.".into(),
                    ));
                }
                let cell = Arc::new(OnceCell::new());
                calls.insert(key, Entry::Loading(Arc::downgrade(&cell)));
                Ok(cell)
            })?
        };
        pending
            .get_or_init(|| async {
                let result = load().await;
                if matches!(result, Err(CoreError::Offline(_))) {
                    self.0
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .insert(key, Entry::RetryAt(Instant::now() + Duration::from_secs(5)));
                }
                result.map(Arc::from)
            })
            .await
            .clone()
    }
}

#[derive(Default)]
pub(super) struct Cooldown(Mutex<Option<Instant>>);

fn retry_seconds(value: &str, now: i64) -> Option<u64> {
    value.trim().parse().ok().or_else(|| {
        let timestamp = chrono::DateTime::parse_from_rfc2822(value.trim())
            .ok()?
            .timestamp();
        Some(timestamp.saturating_sub(now).max(1) as u64)
    })
}

impl Cooldown {
    pub fn check(&self) -> CoreResult<()> {
        if self
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_some_and(|until| Instant::now() < until)
        {
            return Err(CoreError::RateLimit(
                "The catalog is busy. Please try again later.".into(),
            ));
        }
        Ok(())
    }

    pub fn observe(&self, response: &reqwest::Response) -> CoreResult<()> {
        let status = response.status().as_u16();
        if !matches!(status, 429 | 503) {
            return Ok(());
        }
        let now = chrono::Utc::now().timestamp();
        let delay = response
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| retry_seconds(v, now));
        if status == 503 && delay.is_none() {
            return Ok(());
        }
        let until = Instant::now() + Duration::from_secs(delay.unwrap_or(60).clamp(1, 86400));
        {
            let mut paused = self.0.lock().unwrap_or_else(|e| e.into_inner());
            *paused = Some(paused.map_or(until, |previous| previous.max(until)));
        }
        self.check()
    }
}

#[test]
fn accepts_delta_seconds_and_http_dates() {
    assert_eq!(retry_seconds("25", 0), Some(25));
    assert_eq!(
        retry_seconds("Wed, 21 Oct 2015 07:28:00 GMT", 1445412450),
        Some(30)
    );
    assert_eq!(retry_seconds("unknown", 0), None);
}
