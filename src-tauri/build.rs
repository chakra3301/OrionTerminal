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
        let object = out.join("rosie_web_capture.o");
        let archive = out.join("librosie_web_capture.a");
        let arch = std::env::var("CARGO_CFG_TARGET_ARCH").unwrap();
        let arch = if arch == "aarch64" { "arm64" } else { &arch };
        let compiled = Command::new("xcrun")
            .args([
                "clang",
                "-arch",
                arch,
                "-mmacosx-version-min=11.0",
                "-fobjc-arc",
                "-c",
                "src/rosie_web_capture.m",
                "-o",
            ])
            .arg(&object)
            .status()
            .expect("run the macOS Objective-C compiler");
        assert!(compiled.success(), "compile the macOS website renderer");
        let archived = Command::new("xcrun")
            .args(["ar", "crs"])
            .arg(&archive)
            .arg(&object)
            .status()
            .expect("run the macOS archiver");
        assert!(archived.success(), "archive the macOS website renderer");
        println!("cargo:rerun-if-changed=src/rosie_web_capture.m");
        println!("cargo:rustc-link-search=native={}", out.display());
        println!("cargo:rustc-link-lib=static=rosie_web_capture");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=WebKit");
    }
    tauri_build::build();
}
