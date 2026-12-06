//! Export an already validated, fully local HLS download as a regular MP4.
use super::http::ControlSignal;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tokio::sync::watch;

pub async fn offline_mp4(
    manifest: &Path,
    control: watch::Receiver<ControlSignal>,
) -> Option<PathBuf> {
    let manifest = manifest.to_path_buf();
    tokio::task::spawn_blocking(move || {
        let filename = if cfg!(windows) {
            "ruvie-ffmpeg.exe"
        } else {
            "ruvie-ffmpeg"
        };
        let executable = std::env::current_exe().ok()?.parent()?.join(filename);
        #[cfg(debug_assertions)]
        let executable = if executable.is_file() {
            executable
        } else {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../node_modules/ffmpeg-static")
                .join(if cfg!(windows) {
                    "ffmpeg.exe"
                } else {
                    "ffmpeg"
                })
        };
        if !executable.is_file() {
            return None;
        }
        let output = manifest.parent()?.parent()?.join("media.mp4");
        let partial = output.with_extension("mp4.part");
        let mut command = Command::new(executable);
        command
            .args([
                "-nostdin",
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-protocol_whitelist",
                "file",
                "-allowed_extensions",
                "ALL",
                "-i",
            ])
            .arg(manifest.file_name()?)
            .current_dir(manifest.parent()?)
            .args([
                "-map",
                "0:v:0",
                "-map",
                "0:a?",
                "-map",
                "0:s?",
                "-c",
                "copy",
                "-c:s",
                "mov_text",
                "-movflags",
                "+faststart",
                "-f",
                "mp4",
            ])
            .arg(&partial)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command.spawn().ok()?;
        let started = Instant::now();
        let success = loop {
            if *control.borrow() != ControlSignal::Run
                || started.elapsed() > Duration::from_secs(300)
            {
                let _ = child.kill();
                let _ = child.wait();
                break false;
            }
            match child.try_wait() {
                Ok(Some(status)) => break status.success(),
                Err(_) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    break false;
                }
                Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            }
        };
        if success
            && std::fs::metadata(&partial)
                .ok()
                .is_some_and(|meta| meta.len() > 0)
            && std::fs::rename(&partial, &output).is_ok()
        {
            Some(output)
        } else {
            let _ = std::fs::remove_file(partial);
            None
        }
    })
    .await
    .ok()
    .flatten()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn local_fmp4_hls_exports_to_a_decodable_mp4() {
        let executable = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../node_modules/ffmpeg-static")
            .join(if cfg!(windows) {
                "ffmpeg.exe"
            } else {
                "ffmpeg"
            });
        assert!(
            executable.is_file(),
            "Run npm ci before the media integration test"
        );
        let directory = tempfile::tempdir().unwrap();
        let hls = directory.path().join("hls");
        std::fs::create_dir(&hls).unwrap();
        let manifest = hls.join("index.m3u8");
        let status = Command::new(&executable)
            .current_dir(&hls)
            .args([
                "-nostdin",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=blue:s=96x54:r=10",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440",
                "-t",
                "1",
                "-c:v",
                "libx264",
                "-c:a",
                "aac",
                "-hls_time",
                "1",
                "-hls_segment_type",
                "fmp4",
                "-hls_playlist_type",
                "vod",
            ])
            .arg(&manifest)
            .status()
            .unwrap();
        assert!(status.success());
        let (_sender, receiver) = watch::channel(ControlSignal::Run);
        let mp4 = offline_mp4(&manifest, receiver)
            .await
            .expect("Valid offline HLS should export as MP4");
        assert_eq!(mp4.file_name().unwrap(), "media.mp4");
        let status = Command::new(executable)
            .args(["-nostdin", "-hide_banner", "-loglevel", "error", "-i"])
            .arg(mp4)
            .args(["-frames:v", "1", "-f", "null", "-"])
            .stdout(Stdio::null())
            .status()
            .unwrap();
        assert!(
            status.success(),
            "The MP4 must decode, not just have an mp4 extension"
        );
    }
}
