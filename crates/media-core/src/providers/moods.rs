use serde::{Deserialize, Serialize};

/// Transparent, deterministic mood-to-genre definitions (R16).
/// Explicitly maps moods to real TMDB/local genre tags — never claims AI inference.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoodDefinition {
    pub id: String,
    pub label: String,
    pub description: String,
    pub genres: Vec<String>,
    pub tmdb_movie_genre_ids: Vec<u32>,
    pub tmdb_tv_genre_ids: Vec<u32>,
}

pub fn all_mood_definitions() -> Vec<MoodDefinition> {
    vec![
        MoodDefinition {
            id: "exciting".to_string(),
            label: "High Energy".to_string(),
            description: "Filtered by Action & Adventure genres".to_string(),
            genres: vec![
                "Action".into(),
                "Adventure".into(),
                "Action & Adventure".into(),
            ],
            tmdb_movie_genre_ids: vec![28, 12],
            tmdb_tv_genre_ids: vec![10759],
        },
        MoodDefinition {
            id: "cozy".to_string(),
            label: "Cozy & Light".to_string(),
            description: "Filtered by Comedy, Family & Animation genres".to_string(),
            genres: vec![
                "Comedy".into(),
                "Family".into(),
                "Animation".into(),
                "Slice of Life".into(),
            ],
            tmdb_movie_genre_ids: vec![35, 10751, 16],
            tmdb_tv_genre_ids: vec![35, 10751, 16],
        },
        MoodDefinition {
            id: "dark".to_string(),
            label: "Dark & Tense".to_string(),
            description: "Filtered by Thriller, Crime & Mystery genres".to_string(),
            genres: vec!["Thriller".into(), "Crime".into(), "Mystery".into()],
            tmdb_movie_genre_ids: vec![53, 80, 9648],
            tmdb_tv_genre_ids: vec![80, 9648],
        },
        MoodDefinition {
            id: "thoughtful".to_string(),
            label: "Thoughtful".to_string(),
            description: "Filtered by Drama, Sci-Fi & Documentary genres".to_string(),
            genres: vec![
                "Drama".into(),
                "Sci-Fi".into(),
                "Documentary".into(),
                "Sci-Fi & Fantasy".into(),
            ],
            tmdb_movie_genre_ids: vec![18, 878, 99],
            tmdb_tv_genre_ids: vec![18, 10765, 99],
        },
        MoodDefinition {
            id: "romantic".to_string(),
            label: "Romantic".to_string(),
            description: "Filtered by Romance & Drama genres".to_string(),
            genres: vec!["Romance".into(), "Drama".into()],
            tmdb_movie_genre_ids: vec![10749, 18],
            tmdb_tv_genre_ids: vec![18],
        },
        MoodDefinition {
            id: "spooky".to_string(),
            label: "Spooky".to_string(),
            description: "Filtered by Horror & Mystery genres".to_string(),
            genres: vec!["Horror".into(), "Mystery".into(), "Supernatural".into()],
            tmdb_movie_genre_ids: vec![27, 9648],
            tmdb_tv_genre_ids: vec![9648],
        },
        MoodDefinition {
            id: "fantasy".to_string(),
            label: "Fantasy Worlds".to_string(),
            description: "Filtered by Fantasy, Sci-Fi & Adventure genres".to_string(),
            genres: vec![
                "Fantasy".into(),
                "Sci-Fi & Fantasy".into(),
                "Adventure".into(),
            ],
            tmdb_movie_genre_ids: vec![14, 12],
            tmdb_tv_genre_ids: vec![10765],
        },
    ]
}

pub fn find_mood(id: &str) -> Option<MoodDefinition> {
    all_mood_definitions()
        .into_iter()
        .find(|m| m.id.eq_ignore_ascii_case(id.trim()))
}

pub fn tmdb_movie_genre_name(id: u32) -> Option<&'static str> {
    match id {
        28 => Some("Action"),
        12 => Some("Adventure"),
        16 => Some("Animation"),
        35 => Some("Comedy"),
        80 => Some("Crime"),
        99 => Some("Documentary"),
        18 => Some("Drama"),
        10751 => Some("Family"),
        14 => Some("Fantasy"),
        36 => Some("History"),
        27 => Some("Horror"),
        10402 => Some("Music"),
        9648 => Some("Mystery"),
        10749 => Some("Romance"),
        878 => Some("Sci-Fi"),
        10770 => Some("TV Movie"),
        53 => Some("Thriller"),
        10752 => Some("War"),
        37 => Some("Western"),
        _ => None,
    }
}

pub fn tmdb_tv_genre_name(id: u32) -> Option<&'static str> {
    match id {
        10759 => Some("Action & Adventure"),
        16 => Some("Animation"),
        35 => Some("Comedy"),
        80 => Some("Crime"),
        99 => Some("Documentary"),
        18 => Some("Drama"),
        10751 => Some("Family"),
        10762 => Some("Kids"),
        9648 => Some("Mystery"),
        10763 => Some("News"),
        10764 => Some("Reality"),
        10765 => Some("Sci-Fi & Fantasy"),
        10766 => Some("Soap"),
        10767 => Some("Talk"),
        10768 => Some("War & Politics"),
        37 => Some("Western"),
        _ => None,
    }
}
