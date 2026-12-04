use std::collections::HashSet;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::error::{CoreError, CoreResult};

const MAX_SUBTITLE_INPUT_BYTES: usize = 10 * 1024 * 1024;
const MAX_SIDECAR_SUBTITLES: usize = 16;

/// Strips `<script>` / `<style>` HTML blocks safely in a fixed-point loop so nested tags cannot bypass.
fn sanitize_cue_text(raw: &str) -> String {
    let mut current = raw.to_string();
    for _ in 0..8 {
        let mut out = String::with_capacity(current.len());
        let mut rest = current.as_str();
        let mut changed = false;
        loop {
            let lower = rest.to_ascii_lowercase();
            let next_script = lower.find("<script");
            let next_style = lower.find("<style");
            let pos = match (next_script, next_style) {
                (Some(a), Some(b)) => Some(a.min(b)),
                (Some(a), None) => Some(a),
                (None, Some(b)) => Some(b),
                (None, None) => None,
            };
            let Some(start) = pos else {
                out.push_str(rest);
                break;
            };
            changed = true;
            out.push_str(&rest[..start]);
            let after = &lower[start..];
            let close_prefix = if after.starts_with("<script") {
                "</script"
            } else {
                "</style"
            };
            if let Some(close_rel) = after.find(close_prefix) {
                let tail = &after[close_rel + close_prefix.len()..];
                if let Some(gt_rel) = tail.find('>') {
                    rest = &rest[start + close_rel + close_prefix.len() + gt_rel + 1..];
                    continue;
                }
            }
            // No matching closing tag: drop only the opening `<tag...>` or tail safely
            if let Some(gt_rel) = after.find('>') {
                rest = &rest[start + gt_rel + 1..];
            } else {
                break;
            }
        }
        if !changed {
            return out;
        }
        current = out;
    }
    current
}

fn normalize_srt_timestamp(raw: &str) -> Option<String> {
    let cleaned = raw.trim().replace(',', ".");
    let (time_part, millis_part) = if let Some((t, m)) = cleaned.split_once('.') {
        let digits: String = m
            .chars()
            .take_while(|c| c.is_ascii_digit())
            .take(3)
            .collect();
        let ms = format!("{:0<3}", digits);
        (t, ms)
    } else {
        (cleaned.as_str(), "000".to_string())
    };
    let parts: Vec<&str> = time_part.split(':').collect();
    match parts.len() {
        2 => {
            let mm: u32 = parts[0].trim().parse().ok()?;
            let ss: u32 = parts[1].trim().parse().ok()?;
            if mm >= 60 || ss >= 60 {
                return None;
            }
            Some(format!("00:{:02}:{:02}.{}", mm, ss, millis_part))
        }
        3 => {
            let hh: u32 = parts[0].trim().parse().ok()?;
            let mm: u32 = parts[1].trim().parse().ok()?;
            let ss: u32 = parts[2].trim().parse().ok()?;
            if mm >= 60 || ss >= 60 {
                return None;
            }
            Some(format!("{:02}:{:02}:{:02}.{}", hh, mm, ss, millis_part))
        }
        _ => None,
    }
}

/// Converts SubRip (`.srt`) text into valid `WEBVTT` output.
pub fn convert_srt_to_vtt(input: &str) -> String {
    let normalized: String = input
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .lines()
        .map(|l| if l.trim().is_empty() { "" } else { l })
        .collect::<Vec<_>>()
        .join("\n");

    let mut out = String::from("WEBVTT\n\n");
    for block in normalized.split("\n\n") {
        let lines: Vec<&str> = block
            .lines()
            .map(str::trim_end)
            .filter(|l| !l.trim().is_empty())
            .collect();
        if lines.is_empty() {
            continue;
        }
        let Some(ts_idx) = lines.iter().position(|l| l.contains("-->")) else {
            continue;
        };
        let time_line = lines[ts_idx];
        let Some((start_raw, rest)) = time_line.split_once("-->") else {
            continue;
        };
        let mut end_tokens = rest.split_whitespace();
        let Some(end_raw) = end_tokens.next() else {
            continue;
        };
        let settings: Vec<&str> = end_tokens.collect();
        let (Some(start), Some(end)) = (
            normalize_srt_timestamp(start_raw),
            normalize_srt_timestamp(end_raw),
        ) else {
            continue;
        };
        if end <= start {
            continue;
        }

        if settings.is_empty() {
            out.push_str(&format!("{} --> {}\n", start, end));
        } else {
            out.push_str(&format!("{} --> {} {}\n", start, end, settings.join(" ")));
        }

        let body_lines: Vec<String> = lines[ts_idx + 1..]
            .iter()
            .filter(|l| !l.trim().is_empty())
            .map(|l| l.replace("-->", "->"))
            .collect();
        let body = body_lines.join("\n");
        let sanitized = sanitize_cue_text(&body);
        if !sanitized.trim().is_empty() {
            out.push_str(sanitized.trim_end());
            out.push('\n');
        }
        out.push('\n');
    }
    out
}

fn parse_ass_timestamp_ms(raw: &str) -> Option<u64> {
    let trimmed = raw.trim();
    let (hms, frac) = trimmed.split_once('.').unwrap_or((trimmed, "0"));
    let parts: Vec<&str> = hms.split(':').collect();
    if parts.len() != 3 {
        return None;
    }
    let h: u64 = parts[0].trim().parse().ok()?;
    let m: u64 = parts[1].trim().parse().ok()?;
    let s: u64 = parts[2].trim().parse().ok()?;
    if m >= 60 || s >= 60 {
        return None;
    }
    let frac_digits: String = frac
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .take(3)
        .collect();
    let ms = match frac_digits.len() {
        0 => 0,
        1 => frac_digits.parse::<u64>().ok()?.checked_mul(100)?,
        2 => frac_digits.parse::<u64>().ok()?.checked_mul(10)?,
        _ => frac_digits.parse::<u64>().ok()?,
    };
    let total_secs = h
        .checked_mul(60)?
        .checked_add(m)?
        .checked_mul(60)?
        .checked_add(s)?;
    total_secs.checked_mul(1000)?.checked_add(ms)
}

fn format_vtt_timestamp(total_ms: u64) -> String {
    let ms = total_ms % 1000;
    let total_secs = total_ms / 1000;
    let s = total_secs % 60;
    let m = (total_secs / 60) % 60;
    let h = total_secs / 3600;
    format!("{:02}:{:02}:{:02}.{:03}", h, m, s, ms)
}

fn has_ass_drawing_mode(tag_block: &str) -> Option<bool> {
    let bytes = tag_block.as_bytes();
    let mut active: Option<bool> = None;
    let mut i = 0;
    while i + 2 <= bytes.len() {
        if bytes[i] == b'\\' && (bytes[i + 1] == b'p' || bytes[i + 1] == b'P') {
            if let Some(&digit) = bytes.get(i + 2) {
                if digit.is_ascii_digit() {
                    let prev_alpha = i + 3 < bytes.len() && bytes[i + 3].is_ascii_alphabetic();
                    if !prev_alpha {
                        active = Some(digit != b'0');
                    }
                }
            }
        }
        i += 1;
    }
    active
}

fn strip_ass_override_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_braces = false;
    let mut drawing_active = false;
    let mut tag_buf = String::new();

    for ch in raw.chars() {
        if ch == '{' && !in_braces {
            in_braces = true;
            tag_buf.clear();
        } else if ch == '}' && in_braces {
            in_braces = false;
            if let Some(next_drawing) = has_ass_drawing_mode(&tag_buf) {
                drawing_active = next_drawing;
            }
            tag_buf.clear();
        } else if in_braces {
            tag_buf.push(ch);
        } else if !drawing_active {
            out.push(ch);
        }
    }
    if in_braces && !drawing_active && !tag_buf.is_empty() {
        out.push('{');
        out.push_str(&tag_buf);
    }
    let replaced = out
        .replace("\\N", "\n")
        .replace("\\n", "\n")
        .replace("\\h", " ")
        .replace("-->", "->");
    let collapsed = replaced
        .lines()
        .map(str::trim_end)
        .filter(|l| !l.trim().is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    sanitize_cue_text(&collapsed).trim().to_string()
}

fn strip_ascii_prefix_ci<'a>(line: &'a str, prefix: &str) -> Option<&'a str> {
    let head = line.get(..prefix.len())?;
    if head.eq_ignore_ascii_case(prefix) {
        Some(&line[prefix.len()..])
    } else {
        None
    }
}

/// Converts SubStation Alpha / Advanced SubStation Alpha (`.ass` / `.ssa`) into chronological `WEBVTT`.
pub fn convert_ass_to_vtt(input: &str) -> String {
    let normalized = input
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .replace('\r', "\n");

    let mut in_events = false;
    let mut format_cols: Vec<String> = vec![
        "layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    let mut cues: Vec<(u64, u64, String)> = Vec::new();

    for line in normalized.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            in_events = trimmed.eq_ignore_ascii_case("[Events]");
            continue;
        }
        if !in_events {
            continue;
        }
        if let Some(fmt_raw) = strip_ascii_prefix_ci(trimmed, "Format:") {
            format_cols = fmt_raw
                .split(',')
                .map(|c| c.trim().to_ascii_lowercase())
                .collect();
            continue;
        }
        if let Some(diag_raw) = strip_ascii_prefix_ci(trimmed, "Dialogue:") {
            let col_count = format_cols.len().max(1);
            let fields: Vec<&str> = diag_raw.splitn(col_count, ',').collect();
            if fields.len() < col_count {
                continue;
            }
            let start_idx = format_cols.iter().position(|c| c == "start").unwrap_or(1);
            let end_idx = format_cols.iter().position(|c| c == "end").unwrap_or(2);
            let text_idx = format_cols
                .iter()
                .position(|c| c == "text")
                .unwrap_or(col_count - 1);

            let Some(start_ms) = fields
                .get(start_idx)
                .and_then(|s| parse_ass_timestamp_ms(s))
            else {
                continue;
            };
            let Some(end_ms) = fields.get(end_idx).and_then(|s| parse_ass_timestamp_ms(s)) else {
                continue;
            };
            if end_ms <= start_ms {
                continue;
            }
            let text = strip_ass_override_tags(fields.get(text_idx).copied().unwrap_or(""));
            if text.is_empty() {
                continue;
            }
            cues.push((start_ms, end_ms, text));
        }
    }

    cues.sort_by_key(|c| (c.0, c.1));

    let mut out = String::from("WEBVTT\n\n");
    for (start_ms, end_ms, text) in cues {
        out.push_str(&format!(
            "{} --> {}\n{}\n\n",
            format_vtt_timestamp(start_ms),
            format_vtt_timestamp(end_ms),
            text
        ));
    }
    out
}

pub fn convert_subtitle_text_to_vtt(format_hint: &str, raw: &str) -> CoreResult<String> {
    if raw.len() > MAX_SUBTITLE_INPUT_BYTES {
        return Err(CoreError::InvalidInput(
            "Subtitle file exceeds 10 MiB limit".to_string(),
        ));
    }
    let ext = format_hint
        .trim()
        .trim_start_matches('.')
        .to_ascii_lowercase();
    match ext.as_str() {
        "vtt" => {
            let clean = raw.trim_start_matches('\u{feff}');
            let sanitized = sanitize_cue_text(clean);
            if sanitized.trim_start().starts_with("WEBVTT") {
                Ok(sanitized)
            } else {
                Ok(format!("WEBVTT\n\n{}", sanitized))
            }
        }
        "srt" => Ok(convert_srt_to_vtt(raw)),
        "ass" | "ssa" => Ok(convert_ass_to_vtt(raw)),
        _ => Err(CoreError::UnsupportedFormat(format!(
            "Unsupported subtitle format '.{}'. Supported: .vtt, .srt, .ass, .ssa",
            ext
        ))),
    }
}

pub fn is_supported_subtitle_ext(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some("vtt" | "srt" | "ass" | "ssa")
    )
}

const CP1252_HIGH_MAP: [char; 32] = [
    '\u{20AC}', '\u{FFFD}', '\u{201A}', '\u{0192}', '\u{201E}', '\u{2026}', '\u{2020}', '\u{2021}',
    '\u{02C6}', '\u{2030}', '\u{0160}', '\u{2039}', '\u{0152}', '\u{FFFD}', '\u{017D}', '\u{FFFD}',
    '\u{FFFD}', '\u{2018}', '\u{2019}', '\u{201C}', '\u{201D}', '\u{2022}', '\u{2013}', '\u{2014}',
    '\u{02DC}', '\u{2122}', '\u{0161}', '\u{203A}', '\u{0153}', '\u{FFFD}', '\u{017E}', '\u{0178}',
];

fn decode_subtitle_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let units: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&[a, b]| u16::from_le_bytes([a, b]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let units: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&[a, b]| u16::from_be_bytes([a, b]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return utf8.to_string();
    }
    let mut out = String::with_capacity(bytes.len());
    for &b in bytes {
        match b {
            0x00..=0x7F => out.push(b as char),
            0x80..=0x9F => out.push(CP1252_HIGH_MAP[(b - 0x80) as usize]),
            0xA0..=0xFF => out.push(char::from(b)),
        }
    }
    out
}

fn write_atomic_vtt(
    target: &Path,
    sub_cache_dir: &Path,
    key: &str,
    content: &str,
) -> CoreResult<()> {
    let tmp = sub_cache_dir.join(format!("{}.{}.tmp.vtt", key, uuid::Uuid::new_v4()));
    std::fs::write(&tmp, content.as_bytes())?;
    if let Err(err) = std::fs::rename(&tmp, target) {
        let _ = std::fs::remove_file(&tmp);
        if !target.is_file() {
            return Err(err.into());
        }
    }
    Ok(())
}

/// Converts `.srt` / `.ass` / `.ssa` into cached `.vtt` files cleanly and returns a playable `.vtt` path.
pub fn ensure_vtt_cache_file(sub_path: &Path, sub_cache_dir: &Path) -> CoreResult<PathBuf> {
    let canonical = std::fs::canonicalize(sub_path)
        .map_err(|_| CoreError::SourceUnavailable("Subtitle file not found".to_string()))?;
    let meta = std::fs::metadata(&canonical)?;
    if !meta.is_file() {
        return Err(CoreError::InvalidInput(
            "Subtitle path is not a file".to_string(),
        ));
    }
    if meta.len() as usize > MAX_SUBTITLE_INPUT_BYTES {
        return Err(CoreError::InvalidInput(
            "Subtitle file exceeds 10 MiB limit".to_string(),
        ));
    }
    let ext = canonical
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    std::fs::create_dir_all(sub_cache_dir)?;
    let mut hasher = Sha256::new();
    hasher.update(canonical.to_string_lossy().as_bytes());
    hasher.update(meta.len().to_le_bytes());
    let modified_ns = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    hasher.update(modified_ns.to_le_bytes());
    let key = hex::encode(&hasher.finalize()[..12]);
    let target = sub_cache_dir.join(format!("{}.vtt", key));

    if target.is_file() {
        return Ok(target);
    }

    let raw_bytes = std::fs::read(&canonical)?;
    let raw = decode_subtitle_bytes(&raw_bytes);

    if ext == "vtt" {
        let lower = raw.to_ascii_lowercase();
        let clean = !raw.starts_with('\u{feff}')
            && !raw_bytes.starts_with(&[0xFF, 0xFE])
            && !raw_bytes.starts_with(&[0xFE, 0xFF])
            && std::str::from_utf8(&raw_bytes).is_ok()
            && raw.trim_start().starts_with("WEBVTT")
            && !lower.contains("<script")
            && !lower.contains("<style");
        if clean {
            return Ok(canonical);
        }
        let converted = convert_subtitle_text_to_vtt(&ext, &raw)?;
        write_atomic_vtt(&target, sub_cache_dir, &key, &converted)?;
        return Ok(target);
    }

    let converted = convert_subtitle_text_to_vtt(&ext, &raw)?;
    write_atomic_vtt(&target, sub_cache_dir, &key, &converted)?;
    Ok(target)
}

fn language_display_name(code: &str) -> &'static str {
    match code {
        "en" | "eng" => "English",
        "ja" | "jpn" | "jp" => "Japanese",
        "es" | "spa" => "Spanish",
        "fr" | "fre" | "fra" => "French",
        "de" | "ger" | "deu" => "German",
        "ko" | "kor" => "Korean",
        "zh" | "chi" | "zho" | "chs" | "cht" => "Chinese",
        "pt" | "por" => "Portuguese",
        "it" | "ita" => "Italian",
        "id" | "ind" => "Indonesian",
        _ => "",
    }
}

pub fn parse_subtitle_language_and_label(sub_path: &Path, video_stem: &str) -> (String, String) {
    let sub_stem = sub_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Captions");
    let ext = sub_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_uppercase())
        .unwrap_or_else(|| "VTT".to_string());

    let suffix = if sub_stem
        .to_ascii_lowercase()
        .starts_with(&video_stem.to_ascii_lowercase())
    {
        sub_stem
            .get(video_stem.len()..)
            .unwrap_or("")
            .trim_matches(['.', '_', '-', ' '])
    } else {
        sub_stem
    };

    let lower_tokens: Vec<&str> = suffix
        .split(['.', '_', '-', ' '])
        .filter(|s| !s.is_empty())
        .collect();

    for token in lower_tokens.iter().rev() {
        let low = token.to_ascii_lowercase();
        let name = language_display_name(&low);
        if !name.is_empty() {
            let lang = match low.as_str() {
                "eng" => "en",
                "jpn" | "jp" => "ja",
                "spa" => "es",
                "fre" | "fra" => "fr",
                "ger" | "deu" => "de",
                "kor" => "ko",
                "chi" | "zho" | "chs" | "cht" => "zh",
                "por" => "pt",
                "ita" => "it",
                "ind" => "id",
                other => other,
            };
            return (lang.to_string(), format!("{} ({})", name, ext));
        }
    }

    if suffix.is_empty() {
        ("en".to_string(), format!("Subtitles ({})", ext))
    } else {
        ("und".to_string(), format!("{} ({})", suffix, ext))
    }
}

fn is_video_ext(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some("mp4" | "m4v" | "webm" | "m3u8" | "mkv" | "mov" | "avi")
    )
}

fn stem_matches(file_stem_low: &str, stem_low: &str) -> bool {
    file_stem_low == stem_low
        || file_stem_low.starts_with(&format!("{}.", stem_low))
        || file_stem_low.starts_with(&format!("{}_", stem_low))
        || file_stem_low.starts_with(&format!("{}-", stem_low))
        || file_stem_low.starts_with(&format!("{} ", stem_low))
}

/// Discovers matching sidecar subtitle files in the video directory, `Subs`/`Subtitles`, and `<sub_dir>/<video_stem>`.
pub fn discover_sidecar_subtitles(video_path: &Path) -> Vec<PathBuf> {
    let Some(parent) = video_path.parent() else {
        return Vec::new();
    };
    let Some(video_stem) = video_path.file_stem().and_then(|s| s.to_str()) else {
        return Vec::new();
    };
    let stem_low = video_stem.to_ascii_lowercase();

    let mut video_count_in_parent = 0usize;
    if let Ok(entries) = std::fs::read_dir(parent) {
        for entry in entries.flatten() {
            if is_video_ext(&entry.path()) {
                video_count_in_parent += 1;
                if video_count_in_parent > 1 {
                    break;
                }
            }
        }
    }
    let single_video_folder = video_count_in_parent <= 1;

    let mut seen: HashSet<PathBuf> = HashSet::new();
    let mut found: Vec<PathBuf> = Vec::new();

    // 1. Same directory as video: strict stem prefix match
    if let Ok(entries) = std::fs::read_dir(parent) {
        for entry in entries.flatten() {
            if found.len() >= MAX_SIDECAR_SUBTITLES {
                found.sort();
                return found;
            }
            let p = entry.path();
            let Ok(meta) = std::fs::symlink_metadata(&p) else {
                continue;
            };
            if meta.file_type().is_symlink() || !meta.is_file() || !is_supported_subtitle_ext(&p) {
                continue;
            }
            let file_stem = p
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if stem_matches(&file_stem, &stem_low) {
                if let Ok(canon) = std::fs::canonicalize(&p) {
                    if seen.insert(canon.clone()) {
                        found.push(canon);
                    }
                }
            }
        }
    }

    // 2. Sibling Subs / Subtitles folders + stem-named nested subfolders
    for sub_dir_name in ["Subs", "subs", "Subtitles", "subtitles"] {
        let sub_dir = parent.join(sub_dir_name);
        let Ok(sub_meta) = std::fs::symlink_metadata(&sub_dir) else {
            continue;
        };
        if sub_meta.file_type().is_symlink() || !sub_meta.is_dir() {
            continue;
        }
        let mut fallback_generic_subs: Vec<PathBuf> = Vec::new();
        let mut matched_in_sub_dir = false;

        if let Ok(entries) = std::fs::read_dir(&sub_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                let Ok(meta) = std::fs::symlink_metadata(&p) else {
                    continue;
                };
                if meta.file_type().is_symlink() {
                    continue;
                }
                if meta.is_dir() {
                    let dir_name = p
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    if dir_name == stem_low {
                        if let Ok(nested) = std::fs::read_dir(&p) {
                            for sub_entry in nested.flatten() {
                                if found.len() >= MAX_SIDECAR_SUBTITLES {
                                    break;
                                }
                                let sp = sub_entry.path();
                                let Ok(sm) = std::fs::symlink_metadata(&sp) else {
                                    continue;
                                };
                                if !sm.file_type().is_symlink()
                                    && sm.is_file()
                                    && is_supported_subtitle_ext(&sp)
                                {
                                    if let Ok(canon) = std::fs::canonicalize(&sp) {
                                        if seen.insert(canon.clone()) {
                                            found.push(canon);
                                            matched_in_sub_dir = true;
                                        }
                                    }
                                }
                            }
                        }
                    }
                    continue;
                }

                if !meta.is_file() || !is_supported_subtitle_ext(&p) {
                    continue;
                }
                let file_stem = p
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if stem_matches(&file_stem, &stem_low) {
                    if found.len() < MAX_SIDECAR_SUBTITLES {
                        if let Ok(canon) = std::fs::canonicalize(&p) {
                            if seen.insert(canon.clone()) {
                                found.push(canon);
                                matched_in_sub_dir = true;
                            }
                        }
                    }
                } else if single_video_folder {
                    fallback_generic_subs.push(p);
                }
            }
        }

        // Preserve single-movie `Movie/Movie.mp4` + `Movie/Subs/English.srt` layouts without
        // leaking unrelated episode subtitles in multi-episode folders.
        if !matched_in_sub_dir && single_video_folder {
            for p in fallback_generic_subs {
                if found.len() >= MAX_SIDECAR_SUBTITLES {
                    break;
                }
                if let Ok(canon) = std::fs::canonicalize(&p) {
                    if seen.insert(canon.clone()) {
                        found.push(canon);
                    }
                }
            }
        }
    }

    found.sort();
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_srt_and_ass_to_valid_vtt() {
        let srt = "\u{feff}1\r\n00:00:01,250 --> 00:00:03,500\r\nHello <script>alert(1)</script>World\r\n\r\n2\r\n01:02.500 --> 01:05.000\r\nSecond line\r\n";
        let vtt = convert_srt_to_vtt(srt);
        assert!(vtt.starts_with("WEBVTT"));
        assert!(vtt.contains("00:00:01.250 --> 00:00:03.500"));
        assert!(vtt.contains("Hello World"));
        assert!(!vtt.contains("<script"));
        assert!(vtt.contains("00:01:02.500 --> 00:01:05.000"));

        let ass = "[Script Info]\nTitle: Demo\n\n[Events]\nformat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\ndialogue: 0,0:00:05.50,0:00:08.00,Default,,0,0,0,,{\\pos(10,20)}First\\NLine{\\p1}m 0 0 l 100 0{\\p0}\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Earlier line\n";
        let ass_vtt = convert_ass_to_vtt(ass);
        let first_pos = ass_vtt.find("Earlier line").unwrap();
        let second_pos = ass_vtt.find("First\nLine").unwrap();
        assert!(first_pos < second_pos, "ASS cues must sort chronologically");
        assert!(!ass_vtt.contains("\\pos"));
        assert!(
            !ass_vtt.contains("m 0 0 l 100 0"),
            "ASS drawing vector commands must be stripped"
        );

        // Spaces on blank lines between SRT cues must not break cue parsing
        let spaced_srt =
            "1\n00:00:01,000 --> 00:00:02,000\nOne\n   \n2\n00:00:03,000 --> 00:00:04,000\nTwo\n";
        let spaced_vtt = convert_srt_to_vtt(spaced_srt);
        assert!(spaced_vtt.contains("One"));
        assert!(spaced_vtt.contains("Two"));
    }

    #[test]
    fn discovers_sidecar_subtitles_and_caches_converted_vtt() {
        let tmp = tempfile::tempdir().unwrap();
        let video = tmp.path().join("spirited_film.mp4");
        let en_srt = tmp.path().join("spirited_film.en.srt");
        let ja_ass = tmp.path().join("Subtitles").join("spirited_film.ja.ass");
        let unrelated = tmp.path().join("other_movie.vtt");
        std::fs::create_dir_all(tmp.path().join("Subtitles")).unwrap();
        std::fs::write(&video, b"mp4").unwrap();
        std::fs::write(&en_srt, "1\n00:00:00,000 --> 00:00:02,000\nHi\n").unwrap();
        std::fs::write(
            &ja_ass,
            "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,こんにちは\n",
        )
        .unwrap();
        std::fs::write(&unrelated, "WEBVTT\n").unwrap();

        let sidecars = discover_sidecar_subtitles(&video);
        assert_eq!(sidecars.len(), 2);

        let cache = tmp.path().join("sub_cache");
        for sc in &sidecars {
            let vtt_path = ensure_vtt_cache_file(sc, &cache).unwrap();
            assert_eq!(vtt_path.extension().and_then(|e| e.to_str()), Some("vtt"));
            assert!(std::fs::read_to_string(&vtt_path)
                .unwrap()
                .starts_with("WEBVTT"));
        }

        let (lang, label) = parse_subtitle_language_and_label(&en_srt, "spirited_film");
        assert_eq!(lang, "en");
        assert_eq!(label, "English (SRT)");

        // Multi-episode folder: Subs/ep02.en.srt must NOT attach to ep01.mp4,
        // while Subs/ep01/SubTrack.srt MUST be discovered.
        let ep_dir = tmp.path().join("anime_season");
        let ep_subs = ep_dir.join("Subs");
        let ep1_nested = ep_subs.join("ep01");
        std::fs::create_dir_all(&ep1_nested).unwrap();
        let ep1 = ep_dir.join("ep01.mp4");
        let ep2 = ep_dir.join("ep02.mp4");
        std::fs::write(&ep1, b"mp4").unwrap();
        std::fs::write(&ep2, b"mp4").unwrap();
        std::fs::write(
            ep_subs.join("ep02.en.srt"),
            "1\n00:00:00,000 --> 00:00:01,000\nEp2\n",
        )
        .unwrap();
        std::fs::write(
            ep1_nested.join("English.srt"),
            "1\n00:00:00,000 --> 00:00:01,000\nEp1\n",
        )
        .unwrap();
        let ep1_found = discover_sidecar_subtitles(&ep1);
        assert_eq!(ep1_found.len(), 1);
        assert!(ep1_found[0].ends_with("English.srt"));

        // Windows-1252 non-UTF-8 .srt file converts cleanly & returns cached VTT on repeat calls
        let cp1252_srt = ep_dir.join("legacy.srt");
        let mut raw_1252 = b"1\r\n00:00:01,000 --> 00:00:02,000\r\nCaf".to_vec();
        raw_1252.push(0xE9); // 'é' in Windows-1252 / Latin-1
        raw_1252.extend_from_slice(b"\r\n");
        std::fs::write(&cp1252_srt, &raw_1252).unwrap();
        let vtt1 = ensure_vtt_cache_file(&cp1252_srt, &cache).unwrap();
        let vtt2 = ensure_vtt_cache_file(&cp1252_srt, &cache).unwrap();
        assert_eq!(vtt1, vtt2);
        assert!(std::fs::read_to_string(&vtt1).unwrap().contains("Café"));
    }

    #[test]
    fn strips_nested_script_and_style_tags_across_passes() {
        let srt = "1\n00:00:01,000 --> 00:00:03,000\nHi <scr<script>evil</script>ipt>alert(1)</script>there <sty<style>x</style>le>body{}</style>ok\n";
        let vtt = convert_srt_to_vtt(srt);
        assert!(!vtt.to_lowercase().contains("<script"));
        assert!(!vtt.to_lowercase().contains("<style"));
        assert!(vtt.contains("Hi there ok"));
    }
}
