use std::ops::Deref;
use std::path::PathBuf;
use std::sync::Arc;

use ruvie_core::error::CoreResult;
use ruvie_core::MediaCore;

pub struct AppState {
    pub core: Arc<MediaCore>,
    pub dev_origins: Arc<Vec<String>>,
}

impl AppState {
    pub fn new(app_data_override: Option<PathBuf>, dev_origins: Vec<String>) -> CoreResult<Self> {
        Ok(Self {
            core: Arc::new(MediaCore::new(app_data_override)?),
            dev_origins: Arc::new(dev_origins),
        })
    }
}

impl Deref for AppState {
    type Target = MediaCore;

    fn deref(&self) -> &Self::Target {
        &self.core
    }
}
