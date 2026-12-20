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

    for rel in GZ_ASSETS {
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
