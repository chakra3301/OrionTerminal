fn main() {
    println!("cargo:rustc-check-cfg=cfg(xdesign_app)");
    println!("cargo:rustc-check-cfg=cfg(orion_app)");
    println!("cargo:rerun-if-env-changed=ORION_APP_TARGET");
    match std::env::var("ORION_APP_TARGET").as_deref() {
        Ok("xdesign") => println!("cargo:rustc-cfg=xdesign_app"),
        Ok("orion") => println!("cargo:rustc-cfg=orion_app"),
        _ => {}
    }
    println!("cargo:rustc-check-cfg=cfg(studio_daw)");
    let studio_daw = std::env::var("PROFILE").as_deref() == Ok("debug")
        && std::env::var("ORION_APP_TARGET").unwrap_or_default().is_empty();
    if studio_daw {
        println!("cargo:rustc-cfg=studio_daw");
    }
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        use std::process::Command;
        let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
        let archive = out.join("liborion_webkit.a");
        let arch = std::env::var("CARGO_CFG_TARGET_ARCH").unwrap();
        let arch = if arch == "aarch64" { "arm64" } else { &arch };
        let mut objects = Vec::new();
        for name in ["rosie_web_capture", "orion_browser", "studio_window_chrome", "daw_midi", "daw_midi_out", "daw_au", "daw_capture", "daw_au_plugins"] {
            if !studio_daw && name.starts_with("daw_") {
                continue;
            }
            let cpp = name == "daw_au_plugins";
            let source = format!("src/{name}.{}", if cpp { "mm" } else { "m" });
            let object = out.join(format!("{name}.o"));
            let mut compiler = Command::new("xcrun");
            if cpp {
                compiler.args(["clang++", "-std=c++17"]);
            } else {
                compiler.arg("clang");
            }
            let compiled = compiler.args([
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
        // ar replaces named members but retains omitted ones on incremental builds.
        if archive.exists() {
            std::fs::remove_file(&archive).expect("replace the native object archive");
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
        if studio_daw {
            for header in ["daw_pitch.h", "daw_au_plugins.h", "daw_au_vst3.hpp", "daw_au_clap.hpp"] {
                println!("cargo:rerun-if-changed=src/{header}");
            }
            println!("cargo:rustc-link-lib=c++");
        }
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=QuartzCore");
        println!("cargo:rustc-link-lib=framework=WebKit");
        println!("cargo:rustc-link-lib=framework=CoreMIDI");
        println!("cargo:rustc-link-lib=framework=AudioToolbox");
        println!("cargo:rustc-link-lib=framework=AudioUnit");
        println!("cargo:rustc-link-lib=framework=CoreAudio");
        println!("cargo:rustc-link-lib=framework=AVFoundation");
        println!("cargo:rustc-link-lib=framework=Foundation");
    }
    tauri_build::build();
}
