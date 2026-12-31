#[path = "render/reader.rs"]
mod reader;
use std::env;
use std::fs;
use std::io::Write;
use std::path::Path;

const GZ_ASSETS: &[&str] = &[
    "index.html",
    "quickstart/index.html",
    "quickstart/PrivateCounter.for",
    "quickstart/create-counter.mjs",
    "quickstart/update-counter.mjs",
    "quickstart.css",
    "quickstart.js",
    "engineering/index.html",
    "engineering/privacy/index.html",
    "engineering/faucet/index.html",
    "engineering/standards/index.html",
    "engineering/benchmarks/index.html",
    "engineering/architecture/index.html",
    "tx/index.html",
    "tx.js",
    "home.css",
    "home.js",
    "console-guard.js",
    "posthog.js",
    "economics.css",
    "economics.js",
    "styles.css",
    "reader.css",
    "reader.js",
    "app.js",
    "tokens/tfrc20.svg",
    "specs/FIXTURES.json",
    "specs/FIP-101-treasuries.json",
    "specs/FIP-106-inputs.json",
    "specs/RELEASE_SIGNING_KEY.pub",
    "wit/contract.wit",
    "wit/chain-ctx.wit",
    "wit/chain-state.wit",
    "wit/crypto-pq.wit",
];

const RAW_ASSETS: &[&str] = &[
    "logo.png",
    "favicon.png",
    "favicon.ico",
    "apple-touch-icon.png",
    "og-image.jpg",
    "engineering/benchmarks/planetary5_dual_axis_chart.png",
    "engineering/benchmarks/chaos7_dual_axis_chart.png",
];

fn main() {
    let out_dir = env::var("OUT_DIR").unwrap();
    let gz_root = Path::new(&out_dir).join("gz");
    let raw_root = Path::new(&out_dir).join("raw");
    fs::create_dir_all(gz_root.join("quickstart")).unwrap();
    fs::create_dir_all(gz_root.join("engineering/privacy")).unwrap();
    fs::create_dir_all(gz_root.join("engineering/faucet")).unwrap();
    fs::create_dir_all(gz_root.join("engineering/standards")).unwrap();
    fs::create_dir_all(gz_root.join("engineering/benchmarks")).unwrap();
    fs::create_dir_all(gz_root.join("engineering/architecture")).unwrap();
    fs::create_dir_all(gz_root.join("tx")).unwrap();
    fs::create_dir_all(gz_root.join("wit")).unwrap();
    fs::create_dir_all(gz_root.join("specs")).unwrap();
    fs::create_dir_all(gz_root.join("forlica")).unwrap();
    fs::create_dir_all(gz_root.join("rpc")).unwrap();
    fs::create_dir_all(gz_root.join("skill")).unwrap();
    fs::create_dir_all(gz_root.join("tokens")).unwrap();
    fs::create_dir_all(&raw_root).unwrap();
    fs::create_dir_all(raw_root.join("engineering/benchmarks")).unwrap();

    println!("cargo:rerun-if-changed=public/specs");
    println!("cargo:rerun-if-changed=public/forlica");
    println!("cargo:rerun-if-changed=public/rpc");
    println!("cargo:rerun-if-changed=public/skill");
    println!("cargo:rerun-if-changed=release.json");
    let release = fs::read_to_string("release.json").unwrap();
    let version = release
        .split("\"version\"")
        .nth(1)
        .unwrap()
        .split('"')
        .nth(1)
        .unwrap();
    assert!(
        !version.is_empty()
            && version
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
    );
    println!("cargo:rustc-env=FORT_RELEASE={version}");
    let html = fs::read_to_string("public/engineering/index.html").unwrap();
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
    let style_hash = html.split("href=\"/styles.").nth(1).unwrap().split(".css\"").next().unwrap();
    assert!(style_hash.len() == 12 && style_hash.bytes().all(|b| b.is_ascii_hexdigit()));
    let style = format!("styles.{style_hash}.css");
    println!("cargo:rerun-if-changed=public/{style}");
    assert_eq!(fs::read(format!("public/{style}")).unwrap(), fs::read("public/styles.css").unwrap());
    println!("cargo:rustc-env=FORT_STYLE=/{style}");
    println!("cargo:rerun-if-changed=render");
    let mut files = vec![
        "FORTITUDE.md".to_owned(),
        "FIR1.md".to_owned(),
        "SECURITY.md".to_owned(),
    ];
    for section in ["specs", "forlica", "rpc", "skill"] {
        for entry in fs::read_dir(format!("public/{section}")).unwrap() {
            let name = entry.unwrap().file_name().into_string().unwrap();
            if let Some(slug) = name.strip_suffix(".md") {
                assert!(
                    !slug.is_empty() && slug.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                );
                files.push(format!("{section}/{name}"));
            }
        }
    }
    files.sort();
    let mut routes = String::from("match path {\n");
    for rel in &files {
        let source = fs::read_to_string(format!("public/{rel}")).unwrap();
        let page = reader::render(&source, rel, &files, version);
        compress(&gz_root, &format!("{rel}.html"), page.as_bytes());
        routes.push_str(&format!(
            r#""/{rel}" => Some((
            include_bytes!(concat!(env!("OUT_DIR"), "/gz/{rel}.gz")).as_slice(),
            include_bytes!(concat!(env!("OUT_DIR"), "/gz/{rel}.html.gz")).as_slice()
        )),"#
        ));
    }
    routes.push_str("_ => None }");
    fs::write(Path::new(&out_dir).join("spec_routes.rs"), routes).unwrap();

    // Generate complete static sitemap URL list (blog posts appended dynamically from S3 at runtime)
    let mut sitemap_urls: Vec<String> = vec![
        "/".into(),
        "/quickstart".into(),
        "/blog/".into(),
        "/engineering/".into(),
        "/engineering/privacy/".into(),
        "/engineering/faucet/".into(),
        "/engineering/standards/".into(),
        "/engineering/benchmarks/".into(),
        "/engineering/architecture/".into(),
        "/specs/".into(),
        "/forlica/".into(),
        "/rpc/".into(),
    ];
    for rel in &files {
        if matches!(
            rel.as_str(),
            "specs/README.md" | "forlica/README.md" | "rpc/README.md"
        ) {
            continue;
        }
        sitemap_urls.push(format!("/{rel}"));
    }
    let mut sm = String::from("&[\n");
    for u in &sitemap_urls {
        sm.push_str(&format!("    {u:?},\n"));
    }
    sm.push_str("]\n");
    fs::write(Path::new(&out_dir).join("sitemap_static.rs"), sm).unwrap();

    for rel in GZ_ASSETS
        .iter()
        .copied()
        .chain(files.iter().map(String::as_str))
    {
        let src = Path::new("public").join(rel);
        println!("cargo:rerun-if-changed={}", src.display());
        let raw = fs::read(&src).expect("read public text asset");
        compress(&gz_root, rel, &raw);
    }

    for rel in RAW_ASSETS {
        let src = Path::new("public").join(rel);
        println!("cargo:rerun-if-changed={}", src.display());
        let raw = fs::read(&src).expect("read public binary asset");
        fs::write(raw_root.join(rel), raw).unwrap();
    }
}

fn compress(root: &Path, name: &str, raw: &[u8]) {
    let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
    encoder.write_all(raw).unwrap();
    fs::write(root.join(format!("{name}.gz")), encoder.finish().unwrap()).unwrap();
}
