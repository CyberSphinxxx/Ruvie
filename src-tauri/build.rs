fn main() {
    let target = std::env::var("TARGET").expect("Rust target");
    let status = std::process::Command::new("node")
        .arg("../scripts/prepare-sidecars.mjs")
        .arg(target)
        .status()
        .expect("Node is required to prepare the bundled media helper");
    assert!(status.success(), "Could not prepare the FFmpeg sidecar");
    println!("cargo:rerun-if-changed=../scripts/prepare-sidecars.mjs");
    tauri_build::build()
}
