fn main() {
    println!("cargo:rustc-check-cfg=cfg(xdesign_app)");
    println!("cargo:rustc-check-cfg=cfg(orion_app)");
    println!("cargo:rerun-if-env-changed=ORION_APP_TARGET");
    match std::env::var("ORION_APP_TARGET").as_deref() {
        Ok("xdesign") => println!("cargo:rustc-cfg=xdesign_app"),
        Ok("orion") => println!("cargo:rustc-cfg=orion_app"),
        _ => {}
    }
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        use std::process::Command;
        let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
        let archive = out.join("liborion_webkit.a");
        let arch = std::env::var("CARGO_CFG_TARGET_ARCH").unwrap();
        let arch = if arch == "aarch64" { "arm64" } else { &arch };
        let mut objects = Vec::new();
        for name in ["rosie_web_capture", "orion_browser", "studio_window_chrome"] {
            let source = format!("src/{name}.m");
            let object = out.join(format!("{name}.o"));
            let compiled = Command::new("xcrun")
                .args([
                    "clang",
                    "-arch",
                    arch,
                    "-mmacosx-version-min=11.0",
                    "-fobjc-arc",
                    "-c",
                ])
                .arg(&source)
                .arg("-o")
                .arg(&object)
                .status()
                .expect("run the macOS Objective-C compiler");
            assert!(compiled.success(), "compile {source}");
            objects.push(object);
            println!("cargo:rerun-if-changed={source}");
        }
        let archived = Command::new("xcrun")
            .args(["ar", "crs"])
            .arg(&archive)
            .args(&objects)
            .status()
            .expect("run the macOS archiver");
        assert!(archived.success(), "archive the macOS WebKit objects");
        println!("cargo:rustc-link-search=native={}", out.display());
        println!("cargo:rustc-link-lib=static=orion_webkit");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=QuartzCore");
        println!("cargo:rustc-link-lib=framework=WebKit");
    }
    tauri_build::build();
}
