pub mod hls;
pub mod http;
pub mod queue;

pub use queue::{detect_image_magic, DownloadManager};
