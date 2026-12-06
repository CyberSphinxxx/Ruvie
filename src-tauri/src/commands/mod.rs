pub mod catalog;
pub mod credentials;
pub mod downloads;
pub mod library;
pub mod manga;
pub mod novels;
pub mod playback;
#[cfg(any(debug_assertions, feature = "smoke"))]
pub mod smoke;
pub mod sources;
pub mod storage;
pub mod streaming;
pub mod system;
pub mod updater;

pub mod activity;
pub mod content;

pub mod discovery;

pub mod discord;
