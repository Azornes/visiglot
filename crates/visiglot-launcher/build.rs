// Embeds the Visiglot icon and clear VERSIONINFO metadata into visiglot-launcher.exe.
// Unlike Velopack's prebuilt execution stub (which is patched in place during packing and
// frequently triggers AV false positives), this launcher is compiled directly from source
// and explicitly identifies itself as the Visiglot launcher.
fn main() {
    #[cfg(windows)]
    resources();
}

#[cfg(windows)]
fn resources() {
    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR not set"));
    let ver = std::env::var("CARGO_PKG_VERSION").expect("CARGO_PKG_VERSION not set");
    let parts: Vec<u32> = ver
        .split(['.', '-', '+'])
        .take(3)
        .map(|p| p.parse().unwrap_or(0))
        .collect();
    let commas = format!(
        "{},{},{},0",
        parts.first().copied().unwrap_or(0),
        parts.get(1).copied().unwrap_or(0),
        parts.get(2).copied().unwrap_or(0),
    );
    let icon = std::path::Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap())
        .join("../../src-tauri/icons/icon.ico");
    println!("cargo:rerun-if-changed={}", icon.display());
    let icon_escaped = icon.display().to_string().replace('\\', "/");
    let rc = format!(
        "1 ICON \"{icon_escaped}\"\n\
         1 VERSIONINFO\n\
         FILEVERSION {commas}\n\
         PRODUCTVERSION {commas}\n\
         FILEOS 0x40004\n\
         FILETYPE 0x1\n\
         BEGIN\n\
           BLOCK \"StringFileInfo\"\n\
           BEGIN\n\
             BLOCK \"040904B0\"\n\
             BEGIN\n\
               VALUE \"CompanyName\", \"Azornes\"\n\
               VALUE \"FileDescription\", \"Visiglot launcher\"\n\
               VALUE \"ProductName\", \"Visiglot\"\n\
               VALUE \"FileVersion\", \"{ver}\"\n\
               VALUE \"ProductVersion\", \"{ver}\"\n\
               VALUE \"OriginalFilename\", \"visiglot-launcher.exe\"\n\
               VALUE \"LegalCopyright\", \"MIT License\"\n\
             END\n\
           END\n\
           BLOCK \"VarFileInfo\"\n\
           BEGIN\n\
             VALUE \"Translation\", 0x0409, 0x04B0\n\
           END\n\
         END\n"
    );
    let rc_path = out.join("launcher.rc");
    std::fs::write(&rc_path, rc).expect("write launcher.rc");
    embed_resource::compile(&rc_path, embed_resource::NONE)
        .manifest_optional()
        .expect("embed Visiglot launcher resources");
}
