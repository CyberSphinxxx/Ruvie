pub mod chapters;
pub mod comic_info;
pub mod manga;
pub mod playback;
pub mod range;
pub mod registry;
pub mod storage;
pub mod subtitles;

pub use chapters::{
    detect_skip_segments_from_chapters, parse_mp4_chapters, parse_sidecar_chapters,
};
pub use comic_info::{parse_comic_info_xml, ComicInfoMetadata};
pub use manga::{
    import_local_manga, open_manga_chapter, prune_orphaned_manga_temp_dirs, ImportMangaRequest,
    MangaChapterNavItem, MangaChapterView, MangaPage,
};
pub use playback::{
    build_scoped_scheme_url, resolve_playback_descriptor, resolve_source_chapters, save_png_export,
};
pub use range::{parse_byte_range, ByteRangeOutcome};
pub use registry::{detect_allowed_mime, validate_safe_relative_path, ScopedMediaRegistry};
pub use storage::{compute_storage_summary, list_missing_local_sources};
pub use subtitles::{
    convert_subtitle_text_to_vtt, discover_sidecar_subtitles, ensure_vtt_cache_file,
};
