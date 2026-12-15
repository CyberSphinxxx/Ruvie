use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    InvalidInput,
    AuthRequired,
    RateLimit,
    Offline,
    SourceUnavailable,
    DownloadNotAllowed,
    UnsupportedFormat,
    DiskFull,
    Cancelled,
    Internal,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ApiError {
    pub code: ErrorCode,
    pub message: String,
    pub retryable: bool,
}

impl ApiError {
    pub fn new(code: ErrorCode, message: impl Into<String>, retryable: bool) -> Self {
        Self {
            code,
            message: redact_sensitive_text(&message.into()),
            retryable,
        }
    }
}

#[derive(Debug, Clone, Error)]
pub enum CoreError {
    #[error("{0}")]
    InvalidInput(String),
    #[error("{0}")]
    AuthRequired(String),
    #[error("{0}")]
    RateLimit(String),
    #[error("{0}")]
    Offline(String),
    #[error("{0}")]
    SourceUnavailable(String),
    #[error("{0}")]
    DownloadNotAllowed(String),
    #[error("{0}")]
    UnsupportedFormat(String),
    #[error("{0}")]
    DiskFull(String),
    #[error("{0}")]
    Cancelled(String),
    #[error("{0}")]
    Internal(String),
}

impl CoreError {
    pub fn code(&self) -> ErrorCode {
        match self {
            Self::InvalidInput(_) => ErrorCode::InvalidInput,
            Self::AuthRequired(_) => ErrorCode::AuthRequired,
            Self::RateLimit(_) => ErrorCode::RateLimit,
            Self::Offline(_) => ErrorCode::Offline,
            Self::SourceUnavailable(_) => ErrorCode::SourceUnavailable,
            Self::DownloadNotAllowed(_) => ErrorCode::DownloadNotAllowed,
            Self::UnsupportedFormat(_) => ErrorCode::UnsupportedFormat,
            Self::DiskFull(_) => ErrorCode::DiskFull,
            Self::Cancelled(_) => ErrorCode::Cancelled,
            Self::Internal(_) => ErrorCode::Internal,
        }
    }

    pub fn retryable(&self) -> bool {
        matches!(self, Self::RateLimit(_) | Self::Offline(_))
    }

    pub fn to_api_error(&self) -> ApiError {
        ApiError::new(self.code(), self.to_string(), self.retryable())
    }
}

impl From<CoreError> for ApiError {
    fn from(err: CoreError) -> Self {
        err.to_api_error()
    }
}

impl From<rusqlite::Error> for CoreError {
    fn from(err: rusqlite::Error) -> Self {
        log::error!("SQLite error: {}", err);
        Self::Internal("Local database operation failed".to_string())
    }
}

impl From<std::io::Error> for CoreError {
    fn from(err: std::io::Error) -> Self {
        let msg = err.to_string();
        let is_disk_full_errno = {
            #[cfg(windows)]
            {
                matches!(err.raw_os_error(), Some(112) | Some(39))
            }
            #[cfg(unix)]
            {
                err.raw_os_error() == Some(28)
            }
            #[cfg(not(any(windows, unix)))]
            {
                false
            }
        };
        if msg.to_lowercase().contains("no space")
            || msg.to_lowercase().contains("not enough space")
            || is_disk_full_errno
        {
            return Self::DiskFull("Insufficient disk space to complete operation".to_string());
        }
        Self::Internal(format!("File operation failed: {}", err.kind()))
    }
}

/// Redacts Bearer tokens, api_key query parameters, and common secret patterns from error/log text.
pub fn redact_sensitive_text(input: &str) -> String {
    let mut out = input.to_string();
    // Redact every `Bearer <token>` occurrence using ASCII-only case folding so byte offsets
    // stay 1:1 aligned with `out` even when multi-byte Unicode characters precede the token.
    let mut search_from = 0usize;
    loop {
        let lower = out.to_ascii_lowercase();
        let Some(rel) = lower[search_from..].find("bearer ") else {
            break;
        };
        let after_bearer = search_from + rel + 7;
        let ws_skip = out[after_bearer..]
            .find(|c: char| !c.is_whitespace())
            .unwrap_or(out.len() - after_bearer);
        let start = after_bearer + ws_skip;
        let end = out[start..]
            .find(|c: char| c.is_whitespace() || c == '"' || c == '\'' || c == ',')
            .map(|o| start + o)
            .unwrap_or(out.len());
        if end > start && &out[start..end] != "[REDACTED]" {
            out.replace_range(start..end, "[REDACTED]");
            search_from = start + "[REDACTED]".len();
        } else {
            search_from = end.max(start);
        }
    }
    // Redact query params like api_key=..., token=..., access_token=..., authorization=...
    for key in ["api_key=", "token=", "access_token=", "authorization="] {
        let mut key_from = 0usize;
        loop {
            let lower = out.to_ascii_lowercase();
            let Some(rel) = lower[key_from..].find(key) else {
                break;
            };
            let start = key_from + rel + key.len();
            let end = out[start..]
                .find(|c: char| c == '&' || c.is_whitespace() || c == '"' || c == '\'')
                .map(|o| start + o)
                .unwrap_or(out.len());
            if end > start && &out[start..end] != "[REDACTED]" {
                out.replace_range(start..end, "[REDACTED]");
                key_from = start + "[REDACTED]".len();
            } else {
                key_from = end.max(start);
            }
        }
    }
    out
}

pub type CoreResult<T> = Result<T, CoreError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_bearer_and_query_tokens() {
        let raw = "HTTP 401 for https://api.themoviedb.org/3/movie?api_key=supersecret123&page=1 with Bearer eyJhbGciOi.payload.sig";
        let redacted = redact_sensitive_text(raw);
        assert!(!redacted.contains("supersecret123"));
        assert!(!redacted.contains("eyJhbGciOi"));
        assert!(redacted.contains("api_key=[REDACTED]"));
        assert!(redacted.contains("Bearer [REDACTED]"));
    }

    #[test]
    fn redacts_multiple_bearers_and_handles_unicode_without_panicking() {
        // Turkish dotted capital İ (U+0130) expands byte length under Unicode to_lowercase()
        let raw = "İstanbul proxy failed: Bearer first_secret_123, retry Bearer second_secret_456 & token=tok_789";
        let redacted = redact_sensitive_text(raw);
        assert!(!redacted.contains("first_secret_123"));
        assert!(!redacted.contains("second_secret_456"));
        assert!(!redacted.contains("tok_789"));
        assert_eq!(redacted.matches("[REDACTED]").count(), 3);
    }

    #[test]
    fn redacts_bearer_with_multiple_spaces_or_tabs() {
        let raw = "Authorization: Bearer   \t  super_secret_token_xyz next=ok";
        let redacted = redact_sensitive_text(raw);
        assert!(!redacted.contains("super_secret_token_xyz"));
        assert!(redacted.contains("[REDACTED] next=ok"));
    }
}
