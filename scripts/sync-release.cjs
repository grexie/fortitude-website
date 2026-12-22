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
const checkOnly = process.argv.includes("--check");

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function updateIndexHtml(src) {
  let out = src;
  // Stamp current-release fields from release.json while preserving historical milestones (v0.4.0, v0.4.1 forc, v0.1.2 URL).
  out = out.replace(
    /<title>Fortitude \(FORT\) v\d+\.\d+\.\d+ Testnet —/,
    `<title>Fortitude (FORT) ${ver} Testnet —`
  );
  out = out.replace(
    /<meta name="description" content="Work in Progress \(v\d+\.\d+\.\d+ Testnet · Chain \d+/,
    `<meta name="description" content="Work in Progress (${ver} Testnet · Chain ${release.chain_id}`
  );
  out = out.replace(
    /<meta property="og:title" content="Fortitude \(FORT\) v\d+\.\d+\.\d+ —/,
    `<meta property="og:title" content="Fortitude (FORT) ${ver} —`
  );
  out = out.replace(
    /<meta property="og:description" content="Work in Progress \(v\d+\.\d+\.\d+ Testnet · Chain \d+/,
    `<meta property="og:description" content="Work in Progress (${ver} Testnet · Chain ${release.chain_id}`
  );
  out = out.replace(
    /<strong>Work in Progress · v\d+\.\d+\.\d+ Testnet \(Chain \d+ · Shielded-Only V5\/V6\)<\/strong>/,
    `<strong>Work in Progress · ${ver} Testnet (Chain ${release.chain_id} · Shielded-Only V5/V6)</strong>`
  );
  out = out.replace(
    /<span class="wip-pill">v\d+\.\d+\.\d+<\/span>/,
    `<span class="wip-pill">${ver}</span>`
  );
  out = out.replace(
    /<span>v\d+\.\d+\.\d+ Testnet · Chain \d+ · Shielded-Only V5\/V6/,
    `<span>${ver} Testnet · Chain ${release.chain_id} · Shielded-Only V5/V6`
  );
  out = out.replace(
    />Spec \(v\d+\.\d+\.\d+\)<\/a>/,
    `>Spec (${ver})</a>`
  );
  out = out.replace(
    /<span class="win-title">fort v\d+\.\d+\.\d+ —/,
    `<span class="win-title">fort ${ver} —`
  );
  out = out.replace(
    /<span class="chrome-tag">v\d+\.\d+\.\d+ · chain \d+<\/span>/,
    `<span class="chrome-tag">${ver} · chain ${release.chain_id}</span>`
  );
  out = out.replace(
    /<span class="chrome-tag">v\d+\.\d+\.\d+ Lab<\/span>/,
    `<span class="chrome-tag">${ver} Lab</span>`
  );
  out = out.replace(
    /<div class="eyebrow">Fortitude v\d+\.\d+\.\d+ Testnet \(Chain \d+\) · Testnet Faucet/,
    `<div class="eyebrow">Fortitude ${ver} Testnet (Chain ${release.chain_id}) · Testnet Faucet`
  );
  out = out.replace(
    /<h2>Get shielded FORT or testnet FRC-20\.<br \/>Explore verifiable v\d+\.\d+\.\d+ standards\.<\/h2>/,
    `<h2>Get shielded FORT or testnet FRC-20.<br />Explore verifiable ${ver} standards.</h2>`
  );
  out = out.replace(
    /<strong>Chain \d+ Continuity \(v0\.4\.0 → v\d+\.\d+\.\d+\):<\/strong>/,
    `<strong>Chain ${release.chain_id} Continuity (v0.4.0 → ${ver}):</strong>`
  );
  out = out.replace(
    /<div class="eyebrow eyebrow-gold">v\d+\.\d+\.\d+ Shielded-Only V6 &amp; Audit Remediation \([^)]+\)<\/div>/,
    `<div class="eyebrow eyebrow-gold">${ver} Shielded-Only V6 &amp; Audit Remediation (${release.handoff_ref})</div>`
  );
  out = out.replace(
    /<p>Release <strong>v\d+\.\d+\.\d+<\/strong> upgrades Chain <code>\d+<\/code> in place/,
    `<p>Release <strong>${ver}</strong> upgrades Chain <code>${release.chain_id}</code> in place`
  );
  out = out.replace(
    /<h3>Workspace Crates \(v\d+\.\d+\.\d+\)<\/h3>/,
    `<h3>Workspace Crates (${ver})</h3>`
  );
  out = out.replace(
    /are shipping live in <strong>v\d+\.\d+\.\d+ Testnet \(Chain \d+\)<\/strong>\./,
    `are shipping live in <strong>${ver} Testnet (Chain ${release.chain_id})</strong>.`
  );
  out = out.replace(
    /<div class="phase-tag phase-wip">Phase 1 · v\d+\.\d+\.\d+ Live on Testnet<\/div>/,
    `<div class="phase-tag phase-wip">Phase 1 · ${ver} Live on Testnet</div>`
  );
  out = out.replace(
    /<span><strong>Fortitude \(FORT\)<\/strong> · v\d+\.\d+\.\d+ Testnet \(Chain \d+ · Shielded-Only V5\/V6\)/,
    `<span><strong>Fortitude (FORT)</strong> · ${ver} Testnet (Chain ${release.chain_id} · Shielded-Only V5/V6)`
  );
  return out;
}

const htmlPath = path.join(pubDir, "engineering", "index.html");
const oldHtml = fs.readFileSync(htmlPath, "utf8");
const newHtml = updateIndexHtml(oldHtml);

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

// Sync the Markdown docs and public manifests byte-for-byte from grexie/fort
if (fs.existsSync(fortRoot)) {
  const rels = [
    "FORTITUDE.md",
    "FIR1.md",
    ...fs.readdirSync(path.join(fortRoot, "specs"))
      .filter((f) => f.endsWith(".md") || ["FIXTURES.json", "FIP-101-treasuries.json", "FIP-106-inputs.json"].includes(f))
      .sort()
      .map((f) => path.join("specs", f)),
  ];
  for (const rel of rels) {
    const src = path.join(fortRoot, rel);
    const dst = path.join(pubDir, rel);
    const srcBuf = fs.readFileSync(src);
    const dstBuf = fs.existsSync(dst) ? fs.readFileSync(dst) : null;
    if (!dstBuf || sha256(srcBuf) !== sha256(dstBuf)) {
      if (checkOnly) {
        console.error(`DRIFT: public/${rel} differs from fortitude/${rel}`);
        drift++;
      } else {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(dst, srcBuf);
        console.log(`Synced public/${rel}`);
      }
    }
  }
}

if (drift > 0) {
  process.exit(1);
}
console.log(`sync-release.cjs ${checkOnly ? "CHECK" : "APPLY"} OK (${ver})`);
