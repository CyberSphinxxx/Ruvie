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
    raw.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
        .trim()
        .to_string()
}

fn extract_tag(xml: &str, tag: &str) -> Option<String> {
    let open = format!("<{}>", tag);
    let close = format!("</{}>", tag);
    let start = xml.find(&open)? + open.len();
    let end = xml[start..].find(&close)? + start;
    let val = unescape_xml(&xml[start..end]);
    if val.is_empty() {
        None
    } else {
        Some(val)
    }
}

fn extract_attr(attrs: &str, name: &str) -> Option<String> {
    let dq = format!("{}=\"", name);
    if let Some(pos) = attrs.find(&dq) {
        let rest = &attrs[pos + dq.len()..];
        if let Some(end) = rest.find('"') {
            return Some(unescape_xml(&rest[..end]));
        }
    }
    let sq = format!("{}='", name);
    if let Some(pos) = attrs.find(&sq) {
        let rest = &attrs[pos + sq.len()..];
        if let Some(end) = rest.find('\'') {
            return Some(unescape_xml(&rest[..end]));
        }
    }
    None
}

/// Parses standard `ComicInfo.xml` embedded inside `.cbz` archives or folders (no network/DTD resolution).
pub fn parse_comic_info_xml(raw: &str) -> ComicInfoMetadata {
    if raw.len() > MAX_COMIC_INFO_BYTES {
        return ComicInfoMetadata::default();
    }
    let xml = raw.trim_start_matches('\u{feff}');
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
        let Some(end) = rest.find('>') else {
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
    }
}
