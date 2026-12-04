/// RFC 9110 single byte-range parser for scoped local media responses.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ByteRangeOutcome {
    Full,
    Partial { start: u64, end: u64 },
    Unsatisfiable,
}

/// Parses an HTTP `Range` header against `file_size` with a per-response chunk cap.
pub fn parse_byte_range(
    range_header: Option<&str>,
    file_size: u64,
    max_chunk_bytes: u64,
) -> ByteRangeOutcome {
    let Some(raw) = range_header.map(str::trim).filter(|s| !s.is_empty()) else {
        return ByteRangeOutcome::Full;
    };

    if file_size == 0 {
        return ByteRangeOutcome::Unsatisfiable;
    }

    let Some(spec) = raw.strip_prefix("bytes=") else {
        return ByteRangeOutcome::Unsatisfiable;
    };

    // Only single byte range supported; reject multi-range specs cleanly.
    if spec.contains(',') {
        return ByteRangeOutcome::Unsatisfiable;
    }
    let first = spec.trim();
    let Some((start_str, end_str)) = first.split_once('-') else {
        return ByteRangeOutcome::Unsatisfiable;
    };

    let start_str = start_str.trim();
    let end_str = end_str.trim();

    // Suffix byte range: bytes=-500 (strictly bounded by max_chunk_bytes while anchoring to EOF)
    if start_str.is_empty() {
        let Ok(raw_suffix) = end_str.parse::<u64>() else {
            return ByteRangeOutcome::Unsatisfiable;
        };
        if raw_suffix == 0 || max_chunk_bytes == 0 {
            return ByteRangeOutcome::Unsatisfiable;
        }
        let suffix_len = raw_suffix.min(file_size).min(max_chunk_bytes);
        let start = file_size - suffix_len;
        let end = file_size - 1;
        return ByteRangeOutcome::Partial { start, end };
    }

    let Ok(start) = start_str.parse::<u64>() else {
        return ByteRangeOutcome::Unsatisfiable;
    };
    if start >= file_size {
        return ByteRangeOutcome::Unsatisfiable;
    }

    let max_end = (start.saturating_add(max_chunk_bytes.saturating_sub(1))).min(file_size - 1);
    if end_str.is_empty() {
        return ByteRangeOutcome::Partial {
            start,
            end: max_end,
        };
    }

    let Ok(requested_end) = end_str.parse::<u64>() else {
        return ByteRangeOutcome::Unsatisfiable;
    };
    if requested_end < start {
        return ByteRangeOutcome::Unsatisfiable;
    }

    let end = requested_end.min(file_size - 1).min(max_end);
    ByteRangeOutcome::Partial { start, end }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_open_closed_suffix_and_invalid_ranges() {
        let cap = 4 * 1024 * 1024;
        assert_eq!(parse_byte_range(None, 1000, cap), ByteRangeOutcome::Full);
        assert_eq!(
            parse_byte_range(Some("bytes=0-99"), 1000, cap),
            ByteRangeOutcome::Partial { start: 0, end: 99 }
        );
        assert_eq!(
            parse_byte_range(Some("bytes=900-2000"), 1000, cap),
            ByteRangeOutcome::Partial {
                start: 900,
                end: 999
            }
        );
        assert_eq!(
            parse_byte_range(Some("bytes=0-"), 10_000_000, cap),
            ByteRangeOutcome::Partial {
                start: 0,
                end: cap - 1
            }
        );
        assert_eq!(
            parse_byte_range(Some("bytes=-200"), 1000, cap),
            ByteRangeOutcome::Partial {
                start: 800,
                end: 999
            }
        );
        // Oversized suffix range must be capped to max_chunk_bytes and reach EOF
        assert_eq!(
            parse_byte_range(Some("bytes=-99999999"), 10_000_000, cap),
            ByteRangeOutcome::Partial {
                start: 10_000_000 - cap,
                end: 9_999_999
            }
        );
        // Multi-range requests are rejected cleanly
        assert_eq!(
            parse_byte_range(Some("bytes=0-10, 20-30"), 10_000_000, cap),
            ByteRangeOutcome::Unsatisfiable
        );
        // Out of bounds -> 416 Unsatisfiable
        assert_eq!(
            parse_byte_range(Some("bytes=1000-1100"), 1000, cap),
            ByteRangeOutcome::Unsatisfiable
        );
        assert_eq!(
            parse_byte_range(Some("bytes=500-400"), 1000, cap),
            ByteRangeOutcome::Unsatisfiable
        );
        assert_eq!(
            parse_byte_range(Some("items=0-10"), 1000, cap),
            ByteRangeOutcome::Unsatisfiable
        );
    }
}
