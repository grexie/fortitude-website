#!/usr/bin/env node
/* Single-source release label synchronizer & spec copier for fortitude-website (A05). */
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
const minorVer = `v${release.version.split(".").slice(0, 2).join(".")}`;
const protoVer = `V${release.protocol_version}`;
const checkOnly = process.argv.includes("--check");

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function replaceRequired(src, label, regex, replacement) {
  if (!regex.test(src)) {
    throw new Error(`sync-release.cjs: required pattern "${label}" matched 0 times!`);
  }
  return src.replace(regex, replacement);
}

function updateEngineeringHtml(src) {
  let out = src;
  // Stamp current-release fields from release.json while preserving historical milestones (v0.4.0, v0.4.1 forc, v0.4.14).
  out = replaceRequired(
    out,
    "<title>",
    /<title>Fortitude \(FORT\) v\d+\.\d+\.\d+ Testnet —/,
    `<title>Fortitude (FORT) ${ver} Testnet —`
  );
  out = replaceRequired(
    out,
    "meta description",
    /<meta name="description" content="Work in Progress \(v\d+\.\d+\.\d+ Testnet · Chain \d+ · Shielded-Only V\d+ KoalaBear\):/,
    `<meta name="description" content="Work in Progress (${ver} Testnet · Chain ${release.chain_id} · Shielded-Only ${protoVer} KoalaBear):`
  );
  out = replaceRequired(
    out,
    "og:title",
    /<meta property="og:title" content="Fortitude \(FORT\) v\d+\.\d+\.\d+ —/,
    `<meta property="og:title" content="Fortitude (FORT) ${ver} —`
  );
  out = replaceRequired(
    out,
    "og:description",
    /<meta property="og:description" content="Work in Progress \(v\d+\.\d+\.\d+ Testnet · Chain \d+/,
    `<meta property="og:description" content="Work in Progress (${ver} Testnet · Chain ${release.chain_id}`
  );
  out = replaceRequired(
    out,
    "wip-ribbon",
    /<strong>Work in Progress · v\d+\.\d+\.\d+ Testnet \(Chain \d+ · Shielded-Only V\d+ KoalaBear\)<\/strong>/,
    `<strong>Work in Progress · ${ver} Testnet (Chain ${release.chain_id} · Shielded-Only ${protoVer} KoalaBear)</strong>`
  );
  out = replaceRequired(
    out,
    "wip-pill",
    /<span class="wip-pill">v\d+\.\d+\.\d+<\/span>/,
    `<span class="wip-pill">${ver}</span>`
  );
  out = replaceRequired(
    out,
    "hero-badge",
    /<span>v\d+\.\d+\.\d+ Testnet · Chain \d+ · Shielded-Only V\d+ · KoalaBear/,
    `<span>${ver} Testnet · Chain ${release.chain_id} · Shielded-Only ${protoVer} · KoalaBear`
  );
  out = replaceRequired(
    out,
    "spec button",
    />Spec \(v\d+\.\d+\.\d+\)<\/a>/,
    `>Spec (${ver})</a>`
  );
  out = replaceRequired(
    out,
    "win-title",
    /<span class="win-title">fort v\d+\.\d+\.\d+ —/,
    `<span class="win-title">fort ${ver} —`
  );
  out = replaceRequired(
    out,
    "hero chrome-tag",
    /<span class="chrome-tag">v\d+\.\d+\.\d+ · chain \d+<\/span>/,
    `<span class="chrome-tag">${ver} · chain ${release.chain_id}</span>`
  );
  out = replaceRequired(
    out,
    "lab chrome-tag",
    /<span class="chrome-tag">v\d+\.\d+\.\d+ Lab<\/span>/,
    `<span class="chrome-tag">${ver} Lab</span>`
  );
  out = replaceRequired(
    out,
    "faucet eyebrow",
    /<div class="eyebrow">Fortitude v\d+\.\d+\.\d+ Testnet \(Chain \d+\) · Testnet Faucet/,
    `<div class="eyebrow">Fortitude ${ver} Testnet (Chain ${release.chain_id}) · Testnet Faucet`
  );
  out = replaceRequired(
    out,
    "faucet h2",
    /<h2>Get shielded FORT or testnet FRC-20\.<br \/>Explore verifiable v\d+\.\d+\.\d+ standards\.<\/h2>/,
    `<h2>Get shielded FORT or testnet FRC-20.<br />Explore verifiable ${ver} standards.</h2>`
  );
  out = replaceRequired(
    out,
    "faucet genesis reset",
    /<strong>Chain \d+ Genesis Reset \(v\d+\.\d+\.\d+\):<\/strong>/,
    `<strong>Chain ${release.chain_id} Genesis Reset (${ver}):</strong>`
  );
  out = replaceRequired(
    out,
    "faucet s3 prefix",
    /S3 prefix <code>testnet-v\d+\.\d+\.\d+<\/code>/,
    `S3 prefix <code>${release.s3_archive_prefix}</code>`
  );
  out = replaceRequired(
    out,
    "hardware eyebrow",
    /<div class="eyebrow">v\d+\.\d+\.\d+ Proof Network &amp; Node Hardware Targets<\/div>/,
    `<div class="eyebrow">${ver} Proof Network &amp; Node Hardware Targets</div>`
  );
  out = replaceRequired(
    out,
    "hardware lead",
    /<p>Live <strong>v\d+\.\d+\.\d+<\/strong> \(<strong>Testnet Chain <code>\d+<\/code><\/strong>;/,
    `<p>Live <strong>${ver}</strong> (<strong>Testnet Chain <code>${release.chain_id}</code></strong>;`
  );
  out = replaceRequired(
    out,
    "hardware comparison row",
    /<td><strong>Fortitude<\/strong> \(v\d+\.\d+\.\d+ Live\)<\/td>/,
    `<td><strong>Fortitude</strong> (${ver} Live)</td>`
  );
  out = replaceRequired(
    out,
    "hardening eyebrow",
    /<div class="eyebrow eyebrow-gold">v\d+\.\d+\.\d+ Shielded-Only V\d+ KoalaBear &amp; Audit Remediation \([^)]+\)<\/div>/,
    `<div class="eyebrow eyebrow-gold">${ver} Shielded-Only ${protoVer} KoalaBear &amp; Audit Remediation (${release.handoff_ref})</div>`
  );
  out = replaceRequired(
    out,
    "hardening intro",
    /<p>Release <strong>v\d+\.\d+\.\d+<\/strong> launches fresh Chain <code>\d+<\/code>/,
    `<p>Release <strong>${ver}</strong> launches fresh Chain <code>${release.chain_id}</code>`
  );
  out = replaceRequired(
    out,
    "workspace crates heading",
    /<h3>Workspace Crates \(v\d+\.\d+\.\d+\)<\/h3>/,
    `<h3>Workspace Crates (${ver})</h3>`
  );
  out = replaceRequired(
    out,
    "roadmap intro",
    /are shipping live in <strong>v\d+\.\d+\.\d+ Testnet \(Chain \d+\)<\/strong>/,
    `are shipping live in <strong>${ver} Testnet (Chain ${release.chain_id})</strong>`
  );
  out = replaceRequired(
    out,
    "phase 1 tag",
    /<div class="phase-tag phase-wip">Phase 1 · v\d+\.\d+\.\d+ Live on Testnet \(Chain \d+\)<\/div>/,
    `<div class="phase-tag phase-wip">Phase 1 · ${ver} Live on Testnet (Chain ${release.chain_id})</div>`
  );
  out = replaceRequired(
    out,
    "footer brand",
    /<span><strong>Fortitude \(FORT\)<\/strong> · v\d+\.\d+\.\d+ Testnet \(Chain \d+ · Shielded-Only V\d+ KoalaBear\)/,
    `<span><strong>Fortitude (FORT)</strong> · ${ver} Testnet (Chain ${release.chain_id} · Shielded-Only ${protoVer} KoalaBear)`
  );
  return out;
}

function updateHomeHtml(src) {
  let out = src;
  out = replaceRequired(
    out,
    "home cmp caption",
    /<caption>How Fortitude compares with major networks \(typical ranges &amp; v\d+\.\d+ local simulation targets\)<\/caption>/,
    `<caption>How Fortitude compares with major networks (typical ranges &amp; ${minorVer} local simulation targets)</caption>`
  );
  out = replaceRequired(
    out,
    "home fort row",
    /<td><strong>Fortitude<\/strong> <span class="sub">v\d+\.\d+ target<\/span><\/td>/,
    `<td><strong>Fortitude</strong> <span class="sub">${minorVer} target</span></td>`
  );
  out = replaceRequired(
    out,
    "home speed note",
    /Fortitude’s v+\d+\.\d+(?:\.\d+)? throughput,/,
    `Fortitude’s ${ver} throughput,`
  );
  return out;
}

const htmlPath = path.join(pubDir, "engineering", "index.html");
const oldHtml = fs.readFileSync(htmlPath, "utf8");
const newHtml = updateEngineeringHtml(oldHtml);

let drift = 0;
if (oldHtml !== newHtml) {
  if (checkOnly) {
    console.error("DRIFT: public/engineering/index.html out of sync with release.json");
    drift++;
  } else {
    fs.writeFileSync(htmlPath, newHtml, "utf8");
    console.log("Updated public/engineering/index.html ->", ver);
  }
}

const homePath = path.join(pubDir, "index.html");
const oldHome = fs.readFileSync(homePath, "utf8");
const newHome = updateHomeHtml(oldHome);
if (oldHome !== newHome) {
  if (checkOnly) {
    console.error("DRIFT: public/index.html out of sync with release.json");
    drift++;
  } else {
    fs.writeFileSync(homePath, newHome, "utf8");
    console.log("Updated public/index.html ->", minorVer);
  }
}

// Sync the Markdown docs, public manifests, and WIT contract interfaces byte-for-byte from grexie/fort
if (fs.existsSync(fortRoot)) {
  const filePairs = [
    ["FORTITUDE.md", "FORTITUDE.md"],
    ["FIR1.md", "FIR1.md"],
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

  // Sync WIT files preserving BOTH the canonical `wit/deps/<pkg>/<file>.wit` package layout
  // (for wit-parser / wit-bindgen tooling) AND the flattened `wit/<file>.wit` HTTP viewer routes.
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
console.log(`sync-release.cjs ${checkOnly ? "CHECK" : "APPLY"} OK (${ver})`);
