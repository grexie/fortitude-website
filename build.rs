use std::env;
use std::fs;
use std::io::Write;
use std::path::Path;

const GZ_ASSETS: &[&str] = &[
    "index.html",
    "styles.css",
    "app.js",
    "FORTITUDE.md",
    "FIR1.md",
    "tokens/tfrc20.svg",
    "specs/README.md",
    "specs/FORLICA.md",
    "specs/FIXTURES.json",
    "specs/FIP-101-treasuries.json",
    "specs/FIP-106-inputs.json",
    "specs/FIP-1.md",
    "specs/FIP-4.md",
    "specs/FIP-155.md",
    "specs/FIP-1559.md",
    "specs/FIP-2930.md",
    "specs/FIP-4337.md",
    "specs/FRC-20.md",
    "specs/FRC-165.md",
    "specs/FRC-721.md",
    "specs/FRC-1155.md",
    "specs/FRC-2612.md",
    "specs/FRC-4626.md",
    "wit/contract.wit",
    "wit/chain-ctx.wit",
    "wit/chain-state.wit",
    "wit/crypto-pq.wit",
];

const RAW_ASSETS: &[&str] = &["logo.png", "favicon.png", "apple-touch-icon.png"];

fn main() {
    let out_dir = env::var("OUT_DIR").unwrap();
    let gz_root = Path::new(&out_dir).join("gz");
    let raw_root = Path::new(&out_dir).join("raw");
    fs::create_dir_all(gz_root.join("wit")).unwrap();
    fs::create_dir_all(gz_root.join("specs")).unwrap();
    fs::create_dir_all(gz_root.join("tokens")).unwrap();
    fs::create_dir_all(&raw_root).unwrap();

    // Mirror the static site's fingerprinted bundle and every published FIP.
    // Generate literal routes at build time. No request path reaches the filesystem.
    println!("cargo:rerun-if-changed=public/specs");
    println!("cargo:rerun-if-changed=release.json");
    let release = fs::read_to_string("release.json").unwrap();
    let version = release
        .split("\"version\"")
        .nth(1)
        .unwrap()
        .split('"')
        .nth(1)
        .unwrap();
    assert!(version.bytes().all(|b| b.is_ascii_digit() || b == b'.'));
    println!("cargo:rustc-env=FORT_RELEASE={version}");
    let html = fs::read_to_string("public/index.html").unwrap();
    let bundle = html
        .split("src=\"/app.")
        .nth(1)
        .unwrap()
        .split(".js\"")
        .next()
        .unwrap();
    assert!(bundle.len() == 12 && bundle.bytes().all(|b| b.is_ascii_hexdigit()));
    let script = format!("app.{bundle}.js");
    println!("cargo:rerun-if-changed=public/{script}");
    assert_eq!(
        fs::read(format!("public/{script}")).unwrap(),
        fs::read("public/app.js").unwrap()
    );
    println!("cargo:rustc-env=FORT_SCRIPT=/{script}");
    let mut routes = String::from("match path {\n");
    let mut files = Vec::new();
    for entry in fs::read_dir("public/specs").unwrap() {
        let name = entry.unwrap().file_name().into_string().unwrap();
        let rel = format!("specs/{name}");
        if name.starts_with("FIP-") && name.ends_with(".md") && !GZ_ASSETS.contains(&rel.as_str()) {
            assert!(name[4..name.len() - 3].bytes().all(|b| b.is_ascii_digit()));
            files.push(rel);
        }
    }
    files.sort();
    for rel in &files {
        routes.push_str(&format!(r#""/{rel}" => Some(("text/markdown; charset=utf-8", include_bytes!(concat!(env!("OUT_DIR"), "/gz/{rel}.gz")).as_slice())),"#));
    }
    routes.push_str("_ => None }");
    fs::write(Path::new(&out_dir).join("spec_routes.rs"), routes).unwrap();
    for rel in GZ_ASSETS
        .iter()
        .copied()
        .chain(files.iter().map(String::as_str))
    {
        let src = Path::new("public").join(rel);
        println!("cargo:rerun-if-changed={}", src.display());
        let raw = fs::read(&src).expect("read public text asset");
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
        encoder.write_all(&raw).unwrap();
        let gz = encoder.finish().unwrap();
        fs::write(gz_root.join(format!("{rel}.gz")), gz).unwrap();
    }

    for rel in RAW_ASSETS {
        let src = Path::new("public").join(rel);
        println!("cargo:rerun-if-changed={}", src.display());
        let raw = fs::read(&src).expect("read public binary asset");
        fs::write(raw_root.join(rel), raw).unwrap();
    }
}
