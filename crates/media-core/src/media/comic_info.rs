use serde::{Deserialize, Serialize};

const MAX_COMIC_INFO_BYTES: usize = 512 * 1024;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ComicInfoMetadata {
    pub title: Option<String>,
    pub series: Option<String>,
    pub volume: Option<String>,
    pub number: Option<String>,
    pub summary: Option<String>,
    pub writer: Option<String>,
    pub genres: Vec<String>,
    pub is_manga_rtl: Option<bool>,
    pub double_page_indices: Vec<usize>,
}

fn unescape_xml(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(amp_idx) = rest.find('&') {
        out.push_str(&rest[..amp_idx]);
        let after_amp = &rest[amp_idx + 1..];
        if let Some(semi_idx) = after_amp.find(';') {
            let entity = &after_amp[..semi_idx];
            let decoded_char = match entity {
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                "amp" => Some('&'),
                _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                    u32::from_str_radix(&entity[2..], 16)
                        .ok()
                        .and_then(char::from_u32)
                }
                _ if entity.starts_with('#') => {
                    entity[1..].parse::<u32>().ok().and_then(char::from_u32)
                }
                _ => None,
            };
            if let Some(ch) = decoded_char {
                out.push(ch);
                rest = &after_amp[semi_idx + 1..];
                continue;
            }
        }
        out.push('&');
        rest = after_amp;
    }
    out.push_str(rest);
    out.trim().to_string()
}

fn strip_xml_comments(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(start) = rest.find("<!--") {
        out.push_str(&rest[..start]);
        if let Some(end) = rest[start + 4..].find("-->") {
            rest = &rest[start + 4 + end + 3..];
        } else {
            return out;
        }
    }
    out.push_str(rest);
    out
}

fn decode_cdata_and_unescape(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.contains("<![CDATA[") {
        let mut out = String::with_capacity(trimmed.len());
        let mut rest = trimmed;
        while let Some(start) = rest.find("<![CDATA[") {
            let before = &rest[..start];
            if !before.trim().is_empty() {
                out.push_str(&unescape_xml(before));
            }
            let after_start = &rest[start + 9..];
            if let Some(end) = after_start.find("]]>") {
                out.push_str(&after_start[..end]);
                rest = &after_start[end + 3..];
            } else {
                out.push_str(after_start);
                rest = "";
                break;
            }
        }
        if !rest.trim().is_empty() {
            out.push_str(&unescape_xml(rest));
        }
        return out.trim().to_string();
    }
    unescape_xml(trimmed)
}

fn find_tag_close_gt(slice: &str) -> Option<usize> {
    let mut quote: Option<char> = None;
    for (idx, ch) in slice.char_indices() {
        match quote {
            Some(q) if ch == q => quote = None,
            Some(_) => {}
            None if ch == '"' || ch == '\'' => quote = Some(ch),
            None if ch == '>' => return Some(idx),
            None => {}
        }
    }
    None
}

fn extract_tag(xml: &str, tag: &str) -> Option<String> {
    let open_prefix = format!("<{}", tag);
    let close_tag = format!("</{}>", tag);
    let mut search_from = 0usize;
    while let Some(rel) = xml[search_from..].find(&open_prefix) {
        let tag_start = search_from + rel;
        let after_name = &xml[tag_start + open_prefix.len()..];
        let Some(next_ch) = after_name.chars().next() else {
            break;
        };
        if next_ch != '>' && !next_ch.is_whitespace() && next_ch != '/' {
            search_from = tag_start + open_prefix.len();
            continue;
        }
        let Some(gt_rel) = find_tag_close_gt(after_name) else {
            break;
        };
        let header_inner = &after_name[..gt_rel];
        if header_inner.trim_end().ends_with('/') {
            search_from = tag_start + open_prefix.len() + gt_rel + 1;
            continue;
        }
        let content_start = tag_start + open_prefix.len() + gt_rel + 1;
        let content_end = xml[content_start..].find(&close_tag)? + content_start;
        let val = decode_cdata_and_unescape(&xml[content_start..content_end]);
        return if val.is_empty() { None } else { Some(val) };
    }
    None
}

fn parse_xml_attributes(attrs: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let bytes = attrs.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        while i < bytes.len() && (bytes[i].is_ascii_whitespace() || bytes[i] == b'/') {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let name_start = i;
        while i < bytes.len() && !bytes[i].is_ascii_whitespace() && bytes[i] != b'=' {
            i += 1;
        }
        let name = attrs[name_start..i].trim().to_string();
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || bytes[i] != b'=' {
            continue;
        }
        i += 1; // skip '='
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let quote = bytes[i];
        if quote == b'"' || quote == b'\'' {
            i += 1;
            let val_start = i;
            while i < bytes.len() && bytes[i] != quote {
                i += 1;
            }
            let val = unescape_xml(&attrs[val_start..i]);
            if !name.is_empty() {
                out.push((name, val));
            }
            if i < bytes.len() {
                i += 1;
            }
        }
    }
    out
}

fn extract_attr(attrs: &str, name: &str) -> Option<String> {
    parse_xml_attributes(attrs)
        .into_iter()
        .find(|(k, _)| k == name)
        .map(|(_, v)| v)
}

/// Parses standard `ComicInfo.xml` embedded inside `.cbz` archives or folders (no network/DTD resolution).
pub fn parse_comic_info_xml(raw: &str) -> ComicInfoMetadata {
    if raw.len() > MAX_COMIC_INFO_BYTES {
        return ComicInfoMetadata::default();
    }
    let cleaned = strip_xml_comments(raw.trim_start_matches('\u{feff}'));
    let xml = cleaned.as_str();
    let genres = extract_tag(xml, "Genre")
        .map(|g| {
            g.split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let is_manga_rtl = extract_tag(xml, "Manga").and_then(|val| {
        let low = val.trim().to_ascii_lowercase();
        match low.as_str() {
            "yes" | "yesandrighttoleft" => Some(true),
            "no" => Some(false),
            _ => None,
        }
    });

    let mut double_page_indices = Vec::new();
    let mut scan = xml;
    while let Some(pos) = scan.find("<Page") {
        let after_tag = &scan[pos + 5..];
        let Some(first_ch) = after_tag.chars().next() else {
            break;
        };
        if !matches!(first_ch, ' ' | '\t' | '\r' | '\n') {
            scan = after_tag;
            continue;
        }
        let rest = &after_tag[first_ch.len_utf8()..];
        let Some(end) = find_tag_close_gt(rest) else {
            break;
        };
        let attrs = &rest[..end];
        let page_type = extract_attr(attrs, "Type").unwrap_or_default();
        let double_attr = extract_attr(attrs, "DoublePage").unwrap_or_default();
        if page_type.eq_ignore_ascii_case("DoublePage") || double_attr.eq_ignore_ascii_case("true")
        {
            if let Some(idx_str) = extract_attr(attrs, "Image") {
                if let Ok(idx) = idx_str.parse::<usize>() {
                    if !double_page_indices.contains(&idx) {
                        double_page_indices.push(idx);
                    }
                }
            }
        }
        scan = &rest[end + 1..];
    }
    double_page_indices.sort_unstable();

    ComicInfoMetadata {
        title: extract_tag(xml, "Title"),
        series: extract_tag(xml, "Series"),
        volume: extract_tag(xml, "Volume"),
        number: extract_tag(xml, "Number"),
        summary: extract_tag(xml, "Summary"),
        writer: extract_tag(xml, "Writer"),
        genres,
        is_manga_rtl,
        double_page_indices,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_comic_info_rtl_genres_and_double_pages() {
        let xml = r#"
        <?xml version="1.0" encoding="utf-8"?>
        <ComicInfo>
          <Series>Dusk Chronicles</Series>
          <Title>Arrival at Dawn</Title>
          <Volume>2</Volume>
          <Number>14</Number>
          <Summary>Hero &amp; ally cross the gate.</Summary>
          <Writer>K. Sato</Writer>
          <Genre>Action, Fantasy</Genre>
          <Manga>YesAndRightToLeft</Manga>
          <Pages>
            <Page Image="0" Type="FrontCover" />
            <Page Image="4" Type="DoublePage" />
            <Page Image="9" DoublePage="true" />
          </Pages>
        </ComicInfo>
        "#;

        let parsed = parse_comic_info_xml(xml);
        assert_eq!(parsed.series.as_deref(), Some("Dusk Chronicles"));
        assert_eq!(parsed.title.as_deref(), Some("Arrival at Dawn"));
        assert_eq!(parsed.number.as_deref(), Some("14"));
        assert_eq!(
            parsed.summary.as_deref(),
            Some("Hero & ally cross the gate.")
        );
        assert_eq!(parsed.genres, vec!["Action", "Fantasy"]);
        assert_eq!(parsed.is_manga_rtl, Some(true));
        assert_eq!(parsed.double_page_indices, vec![4, 9]);

        // Double-escaped XML entities must unescape only once, and multi-line <Page> tags must parse
        let multiline_xml = "<ComicInfo><Summary>A &amp;lt; B</Summary><Manga>No</Manga><Pages><Page\n  Image=\"2\" DoublePage=\"true\" /></Pages></ComicInfo>";
        let parsed2 = parse_comic_info_xml(multiline_xml);
        assert_eq!(parsed2.summary.as_deref(), Some("A &lt; B"));
        assert_eq!(parsed2.is_manga_rtl, Some(false));
        assert_eq!(parsed2.double_page_indices, vec![2]);

        let rich_xml = r#"
        <ComicInfo version="2">
          <!-- <Manga>No</Manga> commented out -->
          <Series attr="x>y"><![CDATA[Edge <Series> & Co]]></Series>
          <Summary>Test &#65; &#x42; &apos;ok&apos;</Summary>
          <Manga>Yes</Manga>
        </ComicInfo>"#;
        let parsed3 = parse_comic_info_xml(rich_xml);
        assert_eq!(parsed3.series.as_deref(), Some("Edge <Series> & Co"));
        assert_eq!(parsed3.summary.as_deref(), Some("Test A B 'ok'"));
        assert_eq!(parsed3.is_manga_rtl, Some(true));
    }
}
