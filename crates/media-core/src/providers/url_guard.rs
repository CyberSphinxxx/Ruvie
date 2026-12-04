use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

use url::Url;

use crate::error::{CoreError, CoreResult};

pub const MAX_REDIRECT_HOPS: usize = 5;

#[derive(Debug, Clone, Copy)]
pub struct UrlPolicy {
    pub allow_loopback_http: bool,
}

impl UrlPolicy {
    /// Production policy: HTTPS only, no private/loopback/link-local IPs.
    pub const fn strict_https() -> Self {
        Self {
            allow_loopback_http: false,
        }
    }

    /// Explicit loopback test harness policy (only constructed inside Rust tests/harnesses).
    pub const fn loopback_for_tests() -> Self {
        Self {
            allow_loopback_http: true,
        }
    }
}

pub fn is_forbidden_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_forbidden_ipv4(v4),
        IpAddr::V6(v6) => is_forbidden_ipv6(v6),
    }
}

fn is_forbidden_ipv4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_multicast()
        || ip.is_unspecified()
        || ip.is_documentation()
        // IETF Protocol Assignments 192.0.0.0/24
        || (o[0] == 192 && o[1] == 0 && o[2] == 0)
        // Benchmarking 198.18.0.0/15
        || (o[0] == 198 && (o[1] & 0xfe) == 18)
        // CGNAT 100.64.0.0/10
        || (o[0] == 100 && (o[1] & 0b1100_0000) == 64)
        // 6to4 relay anycast 192.88.99.0/24
        || (o[0] == 192 && o[1] == 88 && o[2] == 99)
        // Reserved 0.0.0.0/8 & 240.0.0.0/4
        || o[0] == 0
        || o[0] >= 240
}

fn is_forbidden_ipv6(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_forbidden_ipv4(v4);
    }
    #[allow(deprecated)]
    if let Some(v4) = ip.to_ipv4() {
        if is_forbidden_ipv4(v4) {
            return true;
        }
    }
    let segs = ip.segments();
    // NAT64 well-known prefix 64:ff9b::/96 wrapping an IPv4 address
    if segs[0] == 0x0064
        && segs[1] == 0xff9b
        && segs[2] == 0
        && segs[3] == 0
        && segs[4] == 0
        && segs[5] == 0
    {
        let embedded = Ipv4Addr::new(
            (segs[6] >> 8) as u8,
            (segs[6] & 0xff) as u8,
            (segs[7] >> 8) as u8,
            (segs[7] & 0xff) as u8,
        );
        if is_forbidden_ipv4(embedded) {
            return true;
        }
    }
    // NAT64 local-use prefix 64:ff9b:1::/48 (RFC 8215)
    if segs[0] == 0x0064 && segs[1] == 0xff9b && segs[2] == 0x0001 {
        return true;
    }
    // IPv4-translated / SIIT ::ffff:0:0:0/96 (RFC 2765)
    if segs[0] == 0
        && segs[1] == 0
        && segs[2] == 0
        && segs[3] == 0
        && segs[4] == 0xffff
        && segs[5] == 0
    {
        return true;
    }
    // 6to4 prefix 2002::/16 embedding an IPv4 address
    if segs[0] == 0x2002 {
        let embedded = Ipv4Addr::new(
            (segs[1] >> 8) as u8,
            (segs[1] & 0xff) as u8,
            (segs[2] >> 8) as u8,
            (segs[2] & 0xff) as u8,
        );
        if is_forbidden_ipv4(embedded) {
            return true;
        }
    }
    ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        // Unique local fc00::/7
        || (segs[0] & 0xfe00) == 0xfc00
        // Link-local fe80::/10
        || (segs[0] & 0xffc0) == 0xfe80
        // Deprecated site-local fec0::/10
        || (segs[0] & 0xffc0) == 0xfec0
        // Teredo 2001:0000::/32
        || (segs[0] == 0x2001 && segs[1] == 0)
        // Benchmarking 2001:0002::/48
        || (segs[0] == 0x2001 && segs[1] == 0x0002 && segs[2] == 0)
        // Documentation 2001:db8::/32
        || (segs[0] == 0x2001 && segs[1] == 0x0db8)
        // Discard prefix 100::/64
        || (segs[0] == 0x0100 && segs[1] == 0 && segs[2] == 0 && segs[3] == 0)
}

/// Validates URL syntax, scheme, embedded credentials, literal IP hosts, and resolved DNS IPs,
/// returning the validated socket addresses so callers can pin DNS resolution against TOCTOU rebinding.
pub async fn validate_and_resolve_remote_url(
    raw: &str,
    policy: UrlPolicy,
) -> CoreResult<(Url, Vec<SocketAddr>)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err(CoreError::InvalidInput(
            "URL is empty or too long".to_string(),
        ));
    }

    let parsed = Url::parse(trimmed)
        .map_err(|_| CoreError::InvalidInput("Malformed source URL".to_string()))?;

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(CoreError::InvalidInput(
            "Embedded URL credentials (user:pass@host) are forbidden".to_string(),
        ));
    }

    let scheme = parsed.scheme();
    let host_str = parsed
        .host_str()
        .ok_or_else(|| CoreError::InvalidInput("URL is missing a valid host".to_string()))?;

    let is_loopback_host = host_str.eq_ignore_ascii_case("localhost")
        || host_str == "127.0.0.1"
        || host_str == "::1"
        || host_str == "[::1]";

    match scheme {
        "https" => {}
        "http" if policy.allow_loopback_http && is_loopback_host => {}
        _ => {
            return Err(CoreError::InvalidInput(format!(
                "Forbidden URL scheme '{}'; only HTTPS remote sources are permitted",
                scheme
            )));
        }
    }

    let mut resolved_addrs = Vec::new();
    if !policy.allow_loopback_http {
        let normalized_host = host_str.trim_end_matches('.').to_ascii_lowercase();
        if normalized_host == "localhost"
            || normalized_host.ends_with(".localhost")
            || normalized_host.ends_with(".local")
            || normalized_host.ends_with(".internal")
        {
            return Err(CoreError::InvalidInput(
                "Local/private hostnames are rejected by default".to_string(),
            ));
        }

        let clean_host = host_str.trim_start_matches('[').trim_end_matches(']');
        if let Ok(ip) = clean_host.parse::<IpAddr>() {
            if is_forbidden_ip(ip) {
                return Err(CoreError::InvalidInput(
                    "Private, loopback, or link-local IP addresses are rejected".to_string(),
                ));
            }
            return Ok((parsed, resolved_addrs));
        }

        let port = parsed.port_or_known_default().unwrap_or(443);
        let addrs = tokio::net::lookup_host((clean_host, port))
            .await
            .map_err(|_| {
                CoreError::Offline(format!("Unable to resolve remote host '{}'", clean_host))
            })?;

        for sock_addr in addrs {
            if is_forbidden_ip(sock_addr.ip()) {
                return Err(CoreError::InvalidInput(
                    "Remote host resolved to a forbidden private/loopback IP".to_string(),
                ));
            }
            resolved_addrs.push(sock_addr);
        }
        if resolved_addrs.is_empty() {
            return Err(CoreError::Offline(
                "Remote host returned no DNS addresses".to_string(),
            ));
        }
    }

    Ok((parsed, resolved_addrs))
}

/// Validates URL syntax, scheme, embedded credentials, literal IP hosts, and resolved DNS IPs.
pub async fn validate_remote_url(raw: &str, policy: UrlPolicy) -> CoreResult<Url> {
    validate_and_resolve_remote_url(raw, policy)
        .await
        .map(|(url, _)| url)
}

#[derive(Debug, Clone, Copy)]
pub enum TimeoutMode {
    Metadata,
    Streaming,
}

fn build_pinned_hop_client(
    host: &str,
    addrs: &[SocketAddr],
    mode: TimeoutMode,
) -> CoreResult<reqwest::Client> {
    let builder = reqwest::Client::builder()
        .user_agent(format!("Ruvie/{}", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::none())
        .resolve_to_addrs(host, addrs);
    let builder = match mode {
        TimeoutMode::Metadata => builder.timeout(std::time::Duration::from_secs(20)),
        TimeoutMode::Streaming => builder
            .connect_timeout(std::time::Duration::from_secs(20))
            .read_timeout(std::time::Duration::from_secs(30)),
    };
    builder
        .build()
        .map_err(|_| CoreError::Internal("Failed to construct DNS-pinned HTTP client".to_string()))
}

/// Performs an HTTP GET with manual redirect following so every redirect hop
/// is re-validated against `UrlPolicy`, pinned against DNS rebinding, and sensitive headers are stripped on cross-origin hops.
pub async fn safe_get_with_redirects(
    client: &reqwest::Client,
    initial_url: &str,
    policy: UrlPolicy,
    extra_headers: &[(reqwest::header::HeaderName, reqwest::header::HeaderValue)],
) -> CoreResult<(Url, reqwest::Response)> {
    safe_get_with_redirects_mode(
        client,
        initial_url,
        policy,
        extra_headers,
        TimeoutMode::Metadata,
    )
    .await
}

/// Performs an HTTP GET configured for long-running streaming transfers (connect + idle read timeout, no 20s total deadline).
pub async fn safe_get_streaming_with_redirects(
    client: &reqwest::Client,
    initial_url: &str,
    policy: UrlPolicy,
    extra_headers: &[(reqwest::header::HeaderName, reqwest::header::HeaderValue)],
) -> CoreResult<(Url, reqwest::Response)> {
    safe_get_with_redirects_mode(
        client,
        initial_url,
        policy,
        extra_headers,
        TimeoutMode::Streaming,
    )
    .await
}

async fn safe_get_with_redirects_mode(
    client: &reqwest::Client,
    initial_url: &str,
    policy: UrlPolicy,
    extra_headers: &[(reqwest::header::HeaderName, reqwest::header::HeaderValue)],
    mode: TimeoutMode,
) -> CoreResult<(Url, reqwest::Response)> {
    let (mut current, mut resolved_addrs) =
        validate_and_resolve_remote_url(initial_url, policy).await?;
    let initial_origin = current.origin();
    let mut left_initial_origin = false;

    for hop in 0..=MAX_REDIRECT_HOPS {
        let pinned_client = if !policy.allow_loopback_http {
            let clean_host = current
                .host_str()
                .ok_or_else(|| CoreError::InvalidInput("URL is missing a valid host".to_string()))?
                .trim_start_matches('[')
                .trim_end_matches(']');
            if clean_host.parse::<IpAddr>().is_err() {
                if resolved_addrs.is_empty() {
                    return Err(CoreError::Offline(
                        "Remote host returned no DNS addresses".to_string(),
                    ));
                }
                Some(build_pinned_hop_client(clean_host, &resolved_addrs, mode)?)
            } else {
                None
            }
        } else {
            None
        };
        let active_client = pinned_client.as_ref().unwrap_or(client);
        let mut req = active_client.get(current.clone());
        if current.origin() != initial_origin {
            left_initial_origin = true;
        }
        let allow_sensitive = !left_initial_origin;
        for (name, val) in extra_headers {
            let is_sensitive = name == reqwest::header::AUTHORIZATION
                || name == reqwest::header::COOKIE
                || name == reqwest::header::PROXY_AUTHORIZATION;
            if !is_sensitive || allow_sensitive {
                req = req.header(name.clone(), val.clone());
            }
        }

        let resp = req.send().await.map_err(|_| {
            CoreError::Offline("Failed to connect to remote media source".to_string())
        })?;

        if matches!(resp.status().as_u16(), 301 | 302 | 303 | 307 | 308) {
            if hop == MAX_REDIRECT_HOPS {
                return Err(CoreError::SourceUnavailable(
                    "Too many redirects while resolving source".to_string(),
                ));
            }
            let loc = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| {
                    CoreError::SourceUnavailable("Redirect missing Location header".to_string())
                })?;
            let next_url = current
                .join(loc)
                .map_err(|_| CoreError::InvalidInput("Invalid redirect URL".to_string()))?;
            let (next_validated, next_addrs) =
                validate_and_resolve_remote_url(next_url.as_str(), policy).await?;
            if next_validated.origin() != initial_origin {
                left_initial_origin = true;
            }
            current = next_validated;
            resolved_addrs = next_addrs;
            continue;
        }

        return Ok((current, resp));
    }

    Err(CoreError::SourceUnavailable(
        "Redirect limit exceeded".to_string(),
    ))
}

/// Streams an HTTP response body into memory while enforcing a hard upper byte bound
/// BEFORE buffering unbounded remote payloads (prevents memory exhaustion from huge responses).
pub async fn read_bounded_bytes(
    mut resp: reqwest::Response,
    max_bytes: usize,
    label: &str,
) -> CoreResult<Vec<u8>> {
    if let Some(cl) = resp.content_length() {
        if cl > max_bytes as u64 {
            return Err(CoreError::InvalidInput(format!(
                "{} exceeds maximum allowed size",
                label
            )));
        }
    }
    let cap = resp
        .content_length()
        .map(|cl| (cl as usize).min(max_bytes))
        .unwrap_or(0);
    let mut buf = Vec::with_capacity(cap);
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|_| CoreError::Offline(format!("Failed reading {}", label)))?
    {
        if buf.len().saturating_add(chunk.len()) > max_bytes {
            return Err(CoreError::InvalidInput(format!(
                "{} exceeds maximum allowed size",
                label
            )));
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(buf)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn rejects_forbidden_schemes_credentials_and_private_ips() {
        let policy = UrlPolicy::strict_https();
        for bad in [
            "file:///C:/Windows/win.ini",
            "ftp://example.com/video.mp4",
            "javascript:alert(1)",
            "http://example.com/video.mp4",
            "https://user:pass@example.com/video.mp4",
            "https://127.0.0.1/video.mp4",
            "https://localhost/video.mp4",
            "https://localhost./video.mp4",
            "https://app.localhost/video.mp4",
            "https://10.0.0.5/video.mp4",
            "https://192.168.1.10/video.mp4",
            "https://169.254.169.254/latest/meta-data/",
            "https://[::1]/video.mp4",
            "https://[::ffff:127.0.0.1]/video.mp4",
            "https://[64:ff9b::127.0.0.1]/video.mp4",
            "https://192.0.0.1/video.mp4",
            "https://198.18.0.1/video.mp4",
            "https://[fec0::1]/video.mp4",
            "https://[2001:db8::1]/video.mp4",
            "https://[100::1]/video.mp4",
            "https://[2002:7f00:0001::1]/video.mp4",
        ] {
            let err = validate_remote_url(bad, policy).await.unwrap_err();
            assert_eq!(
                err.code(),
                ErrorCode::InvalidInput,
                "Expected InvalidInput for {}",
                bad
            );
        }
    }

    #[tokio::test]
    async fn strips_authorization_header_on_cross_origin_redirect() {
        let target_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let target_addr = target_listener.local_addr().unwrap();

        let origin_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin_addr = origin_listener.local_addr().unwrap();

        let target_task = tokio::spawn(async move {
            let (mut sock, _) = target_listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let n = sock.read(&mut buf).await.unwrap();
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok")
                .await
                .unwrap();
            req
        });

        let origin_task = tokio::spawn(async move {
            let (mut sock, _) = origin_listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let _ = sock.read(&mut buf).await.unwrap();
            let resp = format!(
                "HTTP/1.1 302 Found\r\nLocation: http://{}/final.mp4\r\nContent-Length: 0\r\n\r\n",
                target_addr
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
        });

        let client = crate::credentials::build_credential_safe_http_client();
        let headers = vec![(
            reqwest::header::AUTHORIZATION,
            reqwest::header::HeaderValue::from_static("Bearer TOP_SECRET_KEY"),
        )];

        let (_, resp) = safe_get_with_redirects(
            &client,
            &format!("http://{}/start.mp4", origin_addr),
            UrlPolicy::loopback_for_tests(),
            &headers,
        )
        .await
        .unwrap();
        assert_eq!(resp.status().as_u16(), 200);

        origin_task.await.unwrap();
        let target_req = target_task.await.unwrap();
        assert!(
            !target_req.to_lowercase().contains("top_secret_key"),
            "Authorization header leaked across redirect origin: {}",
            target_req
        );
    }

    #[tokio::test]
    async fn rejects_additional_transition_and_benchmark_ip_blocks() {
        let policy = UrlPolicy::strict_https();
        for bad in [
            "https://[64:ff9b:1::1]/video.mp4",
            "https://[::ffff:127.0.0.1]/video.mp4",
            "https://[2001:0::1]/video.mp4",
            "https://[2001:2::1]/video.mp4",
            "https://192.88.99.1/video.mp4",
        ] {
            let err = validate_remote_url(bad, policy).await.unwrap_err();
            assert_eq!(
                err.code(),
                ErrorCode::InvalidInput,
                "expected rejection for {bad}"
            );
        }
    }
}
