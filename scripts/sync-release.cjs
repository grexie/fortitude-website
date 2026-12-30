#!/usr/bin/env node
/* Single-source release label synchronizer & spec/WIT copier for fortitude-website (v0.8.7+). */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const webRoot = path.resolve(__dirname, "..");
const pubDir = path.join(webRoot, "public");
const fortRoot = process.env.FORT_SOURCE_DIR
  ? path.resolve(process.env.FORT_SOURCE_DIR)
  : path.resolve(webRoot, "..", "fort");
if (process.env.FORT_SOURCE_DIR && !fs.existsSync(path.join(fortRoot, "specs"))) {
  throw new Error("FORT_SOURCE_DIR must point at a Fortitude checkout");
}

const releasePath = path.join(webRoot, "release.json");
const release = JSON.parse(fs.readFileSync(releasePath, "utf8"));
const ver = `v${release.version}`;
const protoVer = `V${release.protocol_version}`;
const chainId = String(release.chain_id);
const checkOnly = process.argv.includes("--check");

const FIP106_PINNED_SHA256 =
  "12424b44438ac9b0d3e2d2c9b5e3844594123bcf1ee848d6c76628e879a9ea21";

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function replaceRequired(src, label, regex, replacement) {
  if (!regex.test(src)) {
    throw new Error(`sync-release.cjs: required pattern "${label}" matched 0 times!`);
  }
  return src.replace(regex, replacement);
}

let drift = 0;

function syncTextFile(relPath, updater) {
  const fullPath = path.join(pubDir, relPath);
  const oldContent = fs.readFileSync(fullPath, "utf8");
  const newContent = updater(oldContent);
  if (oldContent !== newContent) {
    if (checkOnly) {
      console.error(`DRIFT: public/${relPath} out of sync with release.json (${ver})`);
      drift++;
    } else {
      fs.writeFileSync(fullPath, newContent, "utf8");
      console.log(`Updated public/${relPath} -> ${ver}`);
    }
  }
}

// 1. Verify / sync content-hashed app.<12hex>.js and styles.<12hex>.css
const appBuf = fs.readFileSync(path.join(pubDir, "app.js"));
const styleBuf = fs.readFileSync(path.join(pubDir, "styles.css"));
const expectedApp = `app.${sha256(appBuf).slice(0, 12)}.js`;
const expectedStyle = `styles.${sha256(styleBuf).slice(0, 12)}.css`;

for (const [prefixRe, expectedName, rawBuf] of [
  [/^app\.[0-9a-f]{12}\.js$/, expectedApp, appBuf],
  [/^styles\.[0-9a-f]{12}\.css$/, expectedStyle, styleBuf],
]) {
  const existing = fs.readdirSync(pubDir).filter((f) => prefixRe.test(f));
  const targetPath = path.join(pubDir, expectedName);
  const matches =
    existing.length === 1 &&
    existing[0] === expectedName &&
    fs.existsSync(targetPath) &&
    fs.readFileSync(targetPath).equals(rawBuf);
  if (!matches) {
    if (checkOnly) {
      console.error(`DRIFT: fingerprinted asset mismatch; expected public/${expectedName}`);
      drift++;
    } else {
      for (const oldFile of existing) {
        if (oldFile !== expectedName) fs.unlinkSync(path.join(pubDir, oldFile));
      }
      fs.writeFileSync(targetPath, rawBuf);
      console.log(`Updated fingerprinted asset -> public/${expectedName}`);
    }
  }
}

// 2. Sync release version labels & fingerprinted script/style across all 6 engineering pages
const engRelPaths = [
  "engineering/index.html",
  "engineering/privacy/index.html",
  "engineering/faucet/index.html",
  "engineering/standards/index.html",
  "engineering/benchmarks/index.html",
  "engineering/architecture/index.html",
];

for (const rel of engRelPaths) {
  syncTextFile(rel, (src) => {
    let out = src;
    out = replaceRequired(
      out,
      `${rel} <title>`,
      /<title>Fortitude \(FORT\) v\d+\.\d+\.\d+ \|/,
      `<title>Fortitude (FORT) ${ver} |`
    );
    out = replaceRequired(
      out,
      `${rel} og:title`,
      /<meta property="og:title" content="Fortitude \(FORT\) v\d+\.\d+\.\d+ \|/,
      `<meta property="og:title" content="Fortitude (FORT) ${ver} |`
    );
    out = replaceRequired(
      out,
      `${rel} twitter:title`,
      /<meta name="twitter:title" content="Fortitude \(FORT\) v\d+\.\d+\.\d+ \|/,
      `<meta name="twitter:title" content="Fortitude (FORT) ${ver} |`
    );
    out = replaceRequired(
      out,
      `${rel} app script`,
      /src="\/app\.[0-9a-f]{12}\.js"/,
      `src="/${expectedApp}"`
    );
    out = replaceRequired(
      out,
      `${rel} styles link`,
      /href="\/styles\.[0-9a-f]{12}\.css"/,
      `href="/${expectedStyle}"`
    );
    return out;
  });
}

// Additional page-specific checks on overview, privacy, architecture, tx, and homepage
syncTextFile("engineering/index.html", (src) => {
  let out = src;
  out = replaceRequired(
    out,
    "overview win-title",
    /<span class="win-title">fort v\d+\.\d+\.\d+:/,
    `<span class="win-title">fort ${ver}:`
  );
  out = replaceRequired(
    out,
    "overview chrome-tag",
    /<span class="chrome-tag">v\d+\.\d+\.\d+ · chain \d+ · V\d+<\/span>/,
    `<span class="chrome-tag">${ver} · chain ${chainId} · ${protoVer}</span>`
  );
  out = replaceRequired(
    out,
    "overview docker image",
    /ghcr\.io\/grexie\/fortitude:v\d+\.\d+\.\d+/g,
    `ghcr.io/grexie/fortitude:${ver}`
  );
  return out;
});

syncTextFile("engineering/privacy/index.html", (src) =>
  replaceRequired(
    src,
    "privacy lab chrome-tag",
    /<span class="chrome-tag">v\d+\.\d+\.\d+ Lab<\/span>/,
    `<span class="chrome-tag">${ver} Lab</span>`
  )
);

syncTextFile("engineering/architecture/index.html", (src) => {
  let out = src;
  out = replaceRequired(
    out,
    "architecture hardening eyebrow",
    /<div class="eyebrow eyebrow-gold">v\d+\.\d+\.\d+ Shielded-Only V\d+ KoalaBear &amp; Security Remediation \([^)]+\)<\/div>/,
    `<div class="eyebrow eyebrow-gold">${ver} Shielded-Only ${protoVer} KoalaBear &amp; Security Remediation (${release.handoff_ref})</div>`
  );
  out = replaceRequired(
    out,
    "architecture workspace crates heading",
    /<h3>Workspace Crates \(v\d+\.\d+\.\d+\)<\/h3>/,
    `<h3>Workspace Crates (${ver})</h3>`
  );
  return out;
});

syncTextFile("tx/index.html", (src) => {
  let out = src;
  out = replaceRequired(
    out,
    "tx eyebrow",
    /<div class="eyebrow">Fortitude v\d+\.\d+\.\d+ \(Maranaia Chain \d+, Protocol V\d+\)<\/div>/,
    `<div class="eyebrow">Fortitude ${ver} (Maranaia Chain ${chainId}, Protocol ${protoVer})</div>`
  );
  out = replaceRequired(
    out,
    "tx styles link",
    /href="\/styles\.[0-9a-f]{12}\.css"/,
    `href="/${expectedStyle}"`
  );
  return out;
});

syncTextFile("index.html", (src) =>
  replaceRequired(
    src,
    "home fort row",
    /<td><strong>Fortitude<\/strong> <span class="sub">v\d+\.\d+\.\d+, Protocol V\d+<\/span><\/td>/,
    `<td><strong>Fortitude</strong> <span class="sub">${ver}, Protocol ${protoVer}</span></td>`
  )
);

// 3. Sync Markdown docs, JSON manifests, and WIT contract interfaces byte-for-byte from grexie/fort
if (fs.existsSync(fortRoot)) {
  const filePairs = [
    ["FORTITUDE.md", "FORTITUDE.md"],
    ["FIR1.md", "FIR1.md"],
    ["SECURITY.md", "SECURITY.md"],
    ["deploy/release/RELEASE_SIGNING_KEY.pub", "specs/RELEASE_SIGNING_KEY.pub"],
    ...fs
      .readdirSync(path.join(fortRoot, "specs"))
      .filter(
        (f) =>
          f.endsWith(".md") ||
          ["FIXTURES.json", "FIP-101-treasuries.json", "FIP-106-inputs.json"].includes(f)
      )
      .sort()
      .map((f) => [path.join("specs", f), path.join("specs", f)]),
  ];

  // Sync WIT files preserving BOTH canonical `wit/deps/<pkg>/<file>.wit`
  // AND flattened `wit/<file>.wit` HTTP viewer routes.
  const witRoot = path.join(fortRoot, "wit");
  if (fs.existsSync(witRoot)) {
    const collectWit = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          collectWit(full);
        } else if (entry.isFile() && entry.name.endsWith(".wit")) {
          const relSrc = path.relative(fortRoot, full);
          const flatDst = path.join("wit", entry.name);
          filePairs.push([relSrc, flatDst]);
          if (relSrc !== flatDst) {
            filePairs.push([relSrc, relSrc]);
          }
        }
      }
    };
    collectWit(witRoot);
  }

  for (const [srcRel, dstRel] of filePairs) {
    const src = path.join(fortRoot, srcRel);
    const dst = path.join(pubDir, dstRel);
    const srcBuf = fs.readFileSync(src);
    const dstBuf = fs.existsSync(dst) ? fs.readFileSync(dst) : null;
    if (!dstBuf || sha256(srcBuf) !== sha256(dstBuf)) {
      if (checkOnly) {
        console.error(`DRIFT: public/${dstRel} differs from fort/${srcRel}`);
        drift++;
      } else {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(dst, srcBuf);
        console.log(`Synced public/${dstRel} <- fort/${srcRel}`);
      }
    }
  }
}

if (drift > 0) {
  process.exit(1);
}
console.log(`sync-release.cjs ${checkOnly ? "CHECK" : "APPLY"} OK (${ver}, script=${expectedApp}, style=${expectedStyle})`);
