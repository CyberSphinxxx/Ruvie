pub mod hls;
pub mod http;
pub mod queue;
mod remux;

pub use queue::{detect_image_magic, DownloadManager};
