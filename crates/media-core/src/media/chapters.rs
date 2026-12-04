use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use crate::domain::{SkipSegment, VideoChapter};

const MAX_CHPL_BYTES: u64 = 512 * 1024;
const MAX_CHAPTERS: usize = 256;

fn read_be_u32<R: Read>(r: &mut R) -> Option<u32> {
    let mut b = [0u8; 4];
    r.read_exact(&mut b).ok()?;
    Some(u32::from_be_bytes(b))
}

fn read_be_u64<R: Read>(r: &mut R) -> Option<u64> {
    let mut b = [0u8; 8];
    r.read_exact(&mut b).ok()?;
    Some(u64::from_be_bytes(b))
}

fn find_child_box(file: &mut File, start: u64, end: u64, target: &[u8; 4]) -> Option<(u64, u64)> {
    let mut pos = start;
    while pos.checked_add(8).is_some_and(|h| h <= end) {
        file.seek(SeekFrom::Start(pos)).ok()?;
        let size32 = read_be_u32(file)? as u64;
        let mut kind = [0u8; 4];
        file.read_exact(&mut kind).ok()?;

        let (header_len, box_size) = if size32 == 1 {
            let size64 = read_be_u64(file)?;
            (16u64, size64)
        } else if size32 == 0 {
            (8u64, end.saturating_sub(pos))
        } else {
            (8u64, size32)
        };

        let box_end = pos.checked_add(box_size)?;
        let payload_start = pos.checked_add(header_len)?;
        if box_size < header_len || box_end > end {
            break;
        }
        if &kind == target {
            return Some((payload_start, box_end));
        }
        pos = box_end;
    }
    None
}

/// Parses Nero `chpl` chapters (`moov -> udta -> chpl`, v0 and v1) from MP4/M4V containers using bounded reads.
pub fn parse_mp4_chapters(path: &Path) -> Vec<VideoChapter> {
    let Ok(mut file) = File::open(path) else {
        return Vec::new();
    };
    let Ok(meta) = file.metadata() else {
        return Vec::new();
    };
    let file_len = meta.len();
    let Some((moov_s, moov_e)) = find_child_box(&mut file, 0, file_len, b"moov") else {
        return Vec::new();
    };
    let Some((udta_s, udta_e)) = find_child_box(&mut file, moov_s, moov_e, b"udta") else {
        return Vec::new();
    };
    let Some((chpl_s, chpl_e)) = find_child_box(&mut file, udta_s, udta_e, b"chpl") else {
        return Vec::new();
    };
    let payload_len = chpl_e.saturating_sub(chpl_s);
    if !(5..=MAX_CHPL_BYTES).contains(&payload_len) {
        return Vec::new();
    }
    if file.seek(SeekFrom::Start(chpl_s)).is_err() {
        return Vec::new();
    }
    let mut buf = vec![0u8; payload_len as usize];
    if file.read_exact(&mut buf).is_err() || buf.len() < 5 {
        return Vec::new();
    }

    // Nero `chpl` full-box:
    //   version 0: version(1), flags(3), count(1)
    //   version 1: version(1), flags(3), reserved(4), count(1)
    let version = buf[0];
    let (count, mut cursor) = if version == 0 {
        ((buf[4] as usize).min(MAX_CHAPTERS), 5usize)
    } else {
        if buf.len() < 9 {
            return Vec::new();
        }
        ((buf[8] as usize).min(MAX_CHAPTERS), 9usize)
    };
    let mut parsed: Vec<(f64, String)> = Vec::new();

    for _ in 0..count {
        if cursor + 9 > buf.len() {
            break;
        }
        let ticks = u64::from_be_bytes([
            buf[cursor],
            buf[cursor + 1],
            buf[cursor + 2],
            buf[cursor + 3],
            buf[cursor + 4],
            buf[cursor + 5],
            buf[cursor + 6],
            buf[cursor + 7],
        ]);
        cursor += 8;
        let title_len = buf[cursor] as usize;
        cursor += 1;
        if cursor + title_len > buf.len() {
            break;
        }
        let title = String::from_utf8_lossy(&buf[cursor..cursor + title_len])
            .trim()
            .to_string();
        cursor += title_len;
        let start_seconds = (ticks as f64) / 10_000_000.0;
        let label = if title.is_empty() {
            format!("Chapter {}", parsed.len() + 1)
        } else {
            title
        };
        parsed.push((start_seconds, label));
    }

    parsed.sort_by(|a, b| a.0.total_cmp(&b.0));
    finalize_chapters(parsed)
}

fn parse_vtt_seconds(raw: &str) -> Option<f64> {
    let trimmed = raw.trim();
    let (hms, ms_str) = trimmed.split_once('.').unwrap_or((trimmed, "0"));
    let parts: Vec<&str> = hms.split(':').collect();
    let total_whole_secs: u64 = match parts.len() {
        2 => {
            let mm: u64 = parts[0].trim().parse().ok()?;
            let ss: u64 = parts[1].trim().parse().ok()?;
            if mm >= 60 || ss >= 60 {
                return None;
            }
            mm.checked_mul(60)?.checked_add(ss)?
        }
        3 => {
            let hh: u64 = parts[0].trim().parse().ok()?;
            let mm: u64 = parts[1].trim().parse().ok()?;
            let ss: u64 = parts[2].trim().parse().ok()?;
            if mm >= 60 || ss >= 60 {
                return None;
            }
            hh.checked_mul(3600)?
                .checked_add(mm.checked_mul(60)?)?
                .checked_add(ss)?
        }
        _ => return None,
    };
    let frac_digits: String = ms_str
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .take(3)
        .collect();
    let ms = if frac_digits.is_empty() {
        0.0
    } else {
        let val = frac_digits.parse::<f64>().ok()?;
        let divisor = match frac_digits.len() {
            1 => 10.0,
            2 => 100.0,
            _ => 1000.0,
        };
        val / divisor
    };
    Some(total_whole_secs as f64 + ms)
}

fn read_bounded_sidecar_text(path: &Path) -> Option<String> {
    let meta = std::fs::symlink_metadata(path).ok()?;
    if meta.file_type().is_symlink() || !meta.is_file() || meta.len() > 512 * 1024 {
        return None;
    }
    std::fs::read_to_string(path)
        .ok()
        .filter(|raw| raw.len() <= 512 * 1024)
}

/// Parses optional sibling `<stem>.chapters.vtt` or `<stem>.chapters.json`.
pub fn parse_sidecar_chapters(video_path: &Path) -> Vec<VideoChapter> {
    let Some(parent) = video_path.parent() else {
        return Vec::new();
    };
    let Some(stem) = video_path.file_stem().and_then(|s| s.to_str()) else {
        return Vec::new();
    };

    let json_path = parent.join(format!("{}.chapters.json", stem));
    if let Some(raw) = read_bounded_sidecar_text(&json_path) {
        if let Ok(mut list) = serde_json::from_str::<Vec<VideoChapter>>(&raw) {
            list.retain(|c| c.start_seconds.is_finite() && c.start_seconds >= 0.0);
            for c in &mut list {
                if c.end_seconds
                    .is_some_and(|e| !e.is_finite() || e <= c.start_seconds)
                {
                    c.end_seconds = None;
                }
            }
            list.sort_by(|a, b| a.start_seconds.total_cmp(&b.start_seconds));
            list.truncate(MAX_CHAPTERS);
            return list;
        }
    }

    let vtt_path = parent.join(format!("{}.chapters.vtt", stem));
    if let Some(raw) = read_bounded_sidecar_text(&vtt_path) {
        let norm: String = raw
            .trim_start_matches('\u{feff}')
            .replace("\r\n", "\n")
            .replace('\r', "\n")
            .lines()
            .map(|l| if l.trim().is_empty() { "" } else { l })
            .collect::<Vec<_>>()
            .join("\n");
        let mut out: Vec<VideoChapter> = Vec::new();
        for block in norm.split("\n\n") {
            let lines: Vec<&str> = block
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .collect();
            let Some(ts_idx) = lines.iter().position(|l| l.contains("-->")) else {
                continue;
            };
            let Some((s_raw, e_raw)) = lines[ts_idx].split_once("-->") else {
                continue;
            };
            let Some(start) = parse_vtt_seconds(s_raw) else {
                continue;
            };
            if !start.is_finite() || start < 0.0 {
                continue;
            }
            let end = parse_vtt_seconds(e_raw.split_whitespace().next().unwrap_or(""))
                .filter(|&e| e.is_finite() && e > start);
            let title = lines[ts_idx + 1..].join(" ").trim().to_string();
            out.push(VideoChapter {
                title: if title.is_empty() {
                    format!("Chapter {}", out.len() + 1)
                } else {
                    title
                },
                start_seconds: start,
                end_seconds: end,
            });
            if out.len() >= MAX_CHAPTERS {
                break;
            }
        }
        if !out.is_empty() {
            out.sort_by(|a, b| a.start_seconds.total_cmp(&b.start_seconds));
            return out;
        }
    }

    Vec::new()
}

fn finalize_chapters(raw: Vec<(f64, String)>) -> Vec<VideoChapter> {
    let mut out = Vec::with_capacity(raw.len());
    for i in 0..raw.len() {
        let end = raw.get(i + 1).map(|next| next.0);
        out.push(VideoChapter {
            title: raw[i].1.clone(),
            start_seconds: raw[i].0,
            end_seconds: end,
        });
    }
    out
}

/// Offline deterministic intro/outro/recap segment detection from chapter names.
pub fn detect_skip_segments_from_chapters(
    chapters: &[VideoChapter],
    duration_seconds: f64,
) -> Vec<SkipSegment> {
    let mut segments = Vec::new();
    for (idx, ch) in chapters.iter().enumerate() {
        let low = ch.title.trim().to_ascii_lowercase();
        let end = ch
            .end_seconds
            .or_else(|| chapters.get(idx + 1).map(|n| n.start_seconds))
            .unwrap_or(duration_seconds);
        if !end.is_finite() || end <= ch.start_seconds + 3.0 {
            continue;
        }
        if low == "op" || low.starts_with("op ") || low.contains("opening") || low.contains("intro")
        {
            segments.push(SkipSegment {
                skip_type: "op".to_string(),
                label: "Skip intro".to_string(),
                start_seconds: ch.start_seconds,
                end_seconds: end,
                source: "chapters".to_string(),
            });
        } else if low == "ed"
            || low.starts_with("ed ")
            || low.contains("ending")
            || low.contains("credits")
            || low.contains("outro")
        {
            segments.push(SkipSegment {
                skip_type: "ed".to_string(),
                label: "Skip credits".to_string(),
                start_seconds: ch.start_seconds,
                end_seconds: end,
                source: "chapters".to_string(),
            });
        } else if low.contains("recap") || low.contains("previously") {
            segments.push(SkipSegment {
                skip_type: "recap".to_string(),
                label: "Skip recap".to_string(),
                start_seconds: ch.start_seconds,
                end_seconds: end,
                source: "chapters".to_string(),
            });
        }
    }
    segments
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_atom(kind: &[u8; 4], payload: &[u8]) -> Vec<u8> {
        let total = (8 + payload.len()) as u32;
        let mut out = Vec::with_capacity(total as usize);
        out.extend_from_slice(&total.to_be_bytes());
        out.extend_from_slice(kind);
        out.extend_from_slice(payload);
        out
    }

    #[test]
    fn parses_mp4_chpl_chapters_and_detects_skip_intro() {
        let tmp = tempfile::tempdir().unwrap();
        let mp4 = tmp.path().join("ep01.mp4");

        // Build Nero `chpl` atom inside `udta` inside `moov`
        let mut chpl_payload = vec![1u8, 0, 0, 0, 0, 0, 0, 0, 2]; // version=1, reserved, count=2
        for (sec, title) in [(0u64, "Opening"), (90u64, "Part A")] {
            let ticks = sec * 10_000_000;
            chpl_payload.extend_from_slice(&ticks.to_be_bytes());
            chpl_payload.push(title.len() as u8);
            chpl_payload.extend_from_slice(title.as_bytes());
        }
        let chpl = make_atom(b"chpl", &chpl_payload);
        let udta = make_atom(b"udta", &chpl);
        let moov = make_atom(b"moov", &udta);
        std::fs::write(&mp4, &moov).unwrap();

        let chapters = parse_mp4_chapters(&mp4);
        assert_eq!(chapters.len(), 2);
        assert_eq!(chapters[0].title, "Opening");
        assert!((chapters[0].end_seconds.unwrap() - 90.0).abs() < 0.01);

        let skips = detect_skip_segments_from_chapters(&chapters, 1440.0);
        assert_eq!(skips.len(), 1);
        assert_eq!(skips[0].skip_type, "op");
        assert_eq!(skips[0].label, "Skip intro");
    }

    #[test]
    fn parses_sidecar_chapters_vtt() {
        let tmp = tempfile::tempdir().unwrap();
        let video = tmp.path().join("movie.mp4");
        let ch_vtt = tmp.path().join("movie.chapters.vtt");
        std::fs::write(&video, b"mp4").unwrap();
        std::fs::write(
            &ch_vtt,
            "WEBVTT\n\n00:00:00.000 --> 00:01:25.000\nIntro\n\n00:01:25.000 --> 00:10:00.000\nAct I\n",
        )
        .unwrap();

        let chapters = parse_sidecar_chapters(&video);
        assert_eq!(chapters.len(), 2);
        assert_eq!(chapters[0].title, "Intro");
        assert_eq!(chapters[1].title, "Act I");
    }

    #[test]
    fn parses_mp4_chpl_v0_and_guards_malformed_size64() {
        let tmp = tempfile::tempdir().unwrap();
        let mp4_v0 = tmp.path().join("v0.mp4");

        // Nero chpl v0: version(1)=0, flags(3), count(1)=2
        let mut chpl_v0_payload = vec![0u8, 0, 0, 0, 2];
        for (sec, title) in [(0u64, "Prologue"), (60u64, "Main")] {
            let ticks = sec * 10_000_000;
            chpl_v0_payload.extend_from_slice(&ticks.to_be_bytes());
            chpl_v0_payload.push(title.len() as u8);
            chpl_v0_payload.extend_from_slice(title.as_bytes());
        }
        let chpl = make_atom(b"chpl", &chpl_v0_payload);
        let udta = make_atom(b"udta", &chpl);
        let moov = make_atom(b"moov", &udta);
        std::fs::write(&mp4_v0, &moov).unwrap();

        let parsed = parse_mp4_chapters(&mp4_v0);
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].title, "Prologue");
        assert!((parsed[0].end_seconds.unwrap() - 60.0).abs() < 0.01);

        // Malformed size32=1 with size64=u64::MAX must safely return empty without integer overflow
        let evil_mp4 = tmp.path().join("overflow.mp4");
        let mut evil_bytes = Vec::new();
        evil_bytes.extend_from_slice(&1u32.to_be_bytes());
        evil_bytes.extend_from_slice(b"moov");
        evil_bytes.extend_from_slice(&u64::MAX.to_be_bytes());
        std::fs::write(&evil_mp4, &evil_bytes).unwrap();
        assert!(parse_mp4_chapters(&evil_mp4).is_empty());
    }
}
