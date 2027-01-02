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
const forceFortSync = process.argv.includes("--sync-fort");
const localOnly = process.argv.includes("--local-only");
const semverPattern = String.raw`v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?`;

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

function syncRootFile(relPath, updater) {
  const fullPath = path.join(webRoot, relPath);
  const oldContent = fs.readFileSync(fullPath, "utf8");
  const newContent = updater(oldContent);
  if (oldContent !== newContent) {
    if (checkOnly) {
      console.error(`DRIFT: ${relPath} out of sync with release.json (${ver})`);
      drift++;
    } else {
      fs.writeFileSync(fullPath, newContent, "utf8");
      console.log(`Updated ${relPath} -> ${ver}`);
    }
  }
}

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
      new RegExp(`<title>Fortitude \\(FORT\\) ${semverPattern} \\|`),
      `<title>Fortitude (FORT) ${ver} |`
    );
    out = replaceRequired(
      out,
      `${rel} og:title`,
      new RegExp(`<meta property="og:title" content="Fortitude \\(FORT\\) ${semverPattern} \\|`),
      `<meta property="og:title" content="Fortitude (FORT) ${ver} |`
    );
    out = replaceRequired(
      out,
      `${rel} twitter:title`,
      new RegExp(`<meta name="twitter:title" content="Fortitude \\(FORT\\) ${semverPattern} \\|`),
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

// Additional page-specific checks on overview, privacy, faucet, architecture, tx, skill, specs, manifests, and homepage
syncTextFile("engineering/index.html", (src) => {
  let out = src;
  out = replaceRequired(
    out,
    "overview hero-badge",
    new RegExp(`(<div class="hero-badge[^"]*">[\\s\\S]*?<span>)${semverPattern}`),
    `$1${ver}`
  );
  out = replaceRequired(
    out,
    "overview win-title",
    new RegExp(`<span class="win-title">fort ${semverPattern}:`),
    `<span class="win-title">fort ${ver}:`
  );
  out = replaceRequired(
    out,
    "overview chrome-tag",
    new RegExp(`<span class="chrome-tag">${semverPattern} · chain \\d+ · V\\d+<\\/span>`),
    `<span class="chrome-tag">${ver} · chain ${chainId} · ${protoVer}</span>`
  );
  out = replaceRequired(
    out,
    "overview docker image",
    new RegExp(`ghcr\\.io\\/grexie\\/fortitude:${semverPattern}`, "g"),
    `ghcr.io/grexie/fortitude:${ver}`
  );
  return out;
});

syncTextFile("engineering/faucet/index.html", (src) =>
  replaceRequired(
    src,
    "faucet eyebrow",
    new RegExp(`<div class="eyebrow">Fortitude ${semverPattern} \\(Maranaia Chain \\d+, Protocol V\\d+\\)<\\/div>`),
    `<div class="eyebrow">Fortitude ${ver} (Maranaia Chain ${chainId}, Protocol ${protoVer})</div>`
  )
);

syncTextFile("FORTITUDE.md", (src) =>
  replaceRequired(
    src,
    "FORTITUDE.md Release line",
    new RegExp(`^\\*\\*Release:\\*\\* \\*\\*\`${semverPattern}\`\\*\\*`, "m"),
    `**Release:** **\`${ver}\`**`
  )
);

syncTextFile("specs/README.md", (src) => {
  let out = src;
  out = replaceRequired(
    out,
    "specs/README.md active heading",
    new RegExp(`^## Core Protocol Standards \\(FIPs — \`${semverPattern}\` / Protocol \`?V\\d+\`? BFT\\)$`, "m"),
    `## Core Protocol Standards (FIPs — \`${ver}\` / Protocol \`${protoVer}\` BFT)`
  );
  out = replaceRequired(
    out,
    "specs/README.md implementation posture",
    new RegExp(`^> \\*\\*Implementation Posture \\(\`${semverPattern}\` / Protocol \`?V\\d+\`?\\):\\*\\* (\`FIP-100\`–\`FIP-1\\d\\d\` and \`FRC-134\`/\`FRC-135\` reflect \\*\\*\`)${semverPattern}(\` \\(Protocol \`?V\\d+\`?\\)\\*\\*)`, "m"),
    `> **Implementation Posture (\`${ver}\` / Protocol \`${protoVer}\`):** $1${ver}\` (Protocol \`${protoVer}\`)**`
  );
  return out;
});

syncTextFile("specs/FIXTURES.json", (src) =>
  replaceRequired(
    src,
    "specs/FIXTURES.json version",
    /"version": "\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?"/,
    `"version": "${release.version}"`
  )
);

syncTextFile("engineering/privacy/index.html", (src) =>
  replaceRequired(
    src,
    "privacy lab chrome-tag",
    new RegExp(`<span class="chrome-tag">${semverPattern} Lab<\\/span>`),
    `<span class="chrome-tag">${ver} Lab</span>`
  )
);

syncTextFile("engineering/architecture/index.html", (src) => {
  let out = src;
  out = replaceRequired(
    out,
    "architecture hardening eyebrow",
    new RegExp(`<div class="eyebrow eyebrow-gold">${semverPattern} Shielded-Only V\\d+ KoalaBear &amp; Security Remediation \\([^)]+\\)<\\/div>`),
    `<div class="eyebrow eyebrow-gold">${ver} Shielded-Only ${protoVer} KoalaBear &amp; Security Remediation (${release.handoff_ref})</div>`
  );
  out = replaceRequired(
    out,
    "architecture workspace crates heading",
    new RegExp(`<h3>Workspace Crates \\(${semverPattern}\\)<\\/h3>`),
    `<h3>Workspace Crates (${ver})</h3>`
  );
  return out;
});

syncTextFile("tx/index.html", (src) => {
  let out = src;
  out = replaceRequired(
    out,
    "tx meta description",
    new RegExp(`on Fortitude ${semverPattern} \\(Maranaia Chain \\d+, Protocol V\\d+\\)\\.`),
    `on Fortitude ${ver} (Maranaia Chain ${chainId}, Protocol ${protoVer}).`
  );
  out = replaceRequired(
    out,
    "tx eyebrow",
    new RegExp(`<div class="eyebrow">Fortitude ${semverPattern} \\(Maranaia Chain \\d+, Protocol V\\d+\\)<\\/div>`),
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
    new RegExp(`<td><strong>Fortitude<\\/strong> <span class="sub">${semverPattern}, Protocol V\\d+<\\/span><\\/td>`),
    `<td><strong>Fortitude</strong> <span class="sub">${ver}, Protocol ${protoVer}</span></td>`
  )
);

syncTextFile("skill/SKILL.md", (src) => {
  let out = src;
  out = replaceRequired(
    out,
    "SKILL.md ecosystem release",
    new RegExp(`ecosystem \\(\\*\\*\`${semverPattern}\`\\*\\*, Protocol V\\d+`),
    `ecosystem (**\`${ver}\`**, Protocol ${protoVer}`
  );
  out = replaceRequired(
    out,
    "SKILL.md forc min version",
    new RegExp(`forc >= \\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?`, "g"),
    `forc >= ${release.version}`
  );
  out = replaceRequired(
    out,
    "SKILL.md docker image",
    new RegExp(`ghcr\\.io\\/grexie\\/fortitude:${semverPattern}`, "g"),
    `ghcr.io/grexie/fortitude:${ver}`
  );
  return out;
});

syncTextFile("quickstart/index.html", (src) => {
  let out = src;
  out = replaceRequired(
    out,
    "quickstart node badge",
    new RegExp(`<li>Node ${semverPattern}<\\/li>`),
    `<li>Node ${ver}</li>`
  );
  out = replaceRequired(
    out,
    "quickstart download url",
    new RegExp(`releases\\/download\\/${semverPattern}\\/fortitude-${semverPattern}-`, "g"),
    `releases/download/${ver}/fortitude-${ver}-`
  );
  out = replaceRequired(
    out,
    "quickstart libfortitude version",
    /libfortitude@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/g,
    `libfortitude@${release.version}`
  );
  return out;
});

syncTextFile("quickstart.js", (src) => {
  let out = src;
  out = replaceRequired(
    out,
    "quickstart.js download url",
    new RegExp(`releases\\/download\\/${semverPattern}\\/fortitude-${semverPattern}-`, "g"),
    `releases/download/${ver}/fortitude-${ver}-`
  );
  out = replaceRequired(
    out,
    "quickstart.js SHA256SUMS url",
    new RegExp(`releases\\/download\\/${semverPattern}\\/SHA256SUMS\\.txt`, "g"),
    `releases/download/${ver}/SHA256SUMS.txt`
  );
  return out;
});

// Ensure no duplicate public/release.json exists (root release.json is single source of truth).
if (fs.existsSync(path.join(pubDir, "release.json"))) {
  if (checkOnly) {
    console.error("DRIFT: duplicate public/release.json must not exist (use root release.json)");
    drift++;
  } else {
    fs.unlinkSync(path.join(pubDir, "release.json"));
    console.log("Removed duplicate public/release.json");
  }
}

syncRootFile("Cargo.toml", (src) =>
  replaceRequired(
    src,
    "Cargo.toml version",
    /^version = "[^"]+"$/m,
    `version = "${release.version}"`
  )
);

syncRootFile("vesting/Cargo.toml", (src) =>
  replaceRequired(
    src,
    "vesting/Cargo.toml version",
    /^version = "[^"]+"$/m,
    `version = "${release.version}"`
  )
);

syncRootFile("docker-compose.yml", (src) =>
  replaceRequired(
    src,
    "docker-compose.yml image tag",
    /fortitude-website:[0-9A-Za-z._-]+/,
    `fortitude-website:${release.version}`
  )
);

// 3. Sync / verify Markdown docs, JSON manifests, and WIT contract interfaces byte-for-byte
//    from grexie/fort. Fail closed on version or file drift whenever a fort checkout is present
//    (or explicitly requested via FORT_SOURCE_DIR / --sync-fort); never silently skip (`DOCS-003`).
const fortReleasePath = path.join(fortRoot, "release.json");
const fortExplicit = Boolean(process.env.FORT_SOURCE_DIR) || forceFortSync;
const fortPresent = fs.existsSync(fortRoot) && fs.existsSync(path.join(fortRoot, "specs"));
if (fortExplicit && !fortPresent) {
  throw new Error(`sync-release.cjs: required fort checkout not found at ${fortRoot}`);
}
if (!localOnly && (fortExplicit || fortPresent)) {
  if (!fs.existsSync(fortReleasePath)) {
    throw new Error(`sync-release.cjs: missing required ${fortReleasePath}`);
  }
  const fortRelease = JSON.parse(fs.readFileSync(fortReleasePath, "utf8"));
  if (fortRelease.version !== release.version) {
    if (checkOnly || !forceFortSync) {
      console.error(
        `DRIFT: fort/release.json (${fortRelease.version}) != fortitude-website/release.json (${release.version}); pass --sync-fort only when intentionally syncing across versions`
      );
      drift++;
    }
  }
  const specsDir = path.join(fortRoot, "specs");
  const requiredFiles = [
    ["FORTITUDE.md", "FORTITUDE.md"],
    ["FIR1.md", "FIR1.md"],
    ["SECURITY.md", "SECURITY.md"],
    ["deploy/release/RELEASE_SIGNING_KEY.pub", "specs/RELEASE_SIGNING_KEY.pub"],
    ["specs/FIXTURES.json", "specs/FIXTURES.json"],
    ["specs/FIP-101-treasuries.json", "specs/FIP-101-treasuries.json"],
    ["specs/FIP-106-inputs.json", "specs/FIP-106-inputs.json"],
  ];
  const filePairs = [
    ...requiredFiles,
    ...fs
      .readdirSync(specsDir)
      .filter((f) => f.endsWith(".md"))
      .sort()
      .map((f) => [path.join("specs", f), path.join("specs", f)]),
  ];

  // Sync WIT files preserving BOTH canonical `wit/deps/<pkg>/<file>.wit`
  // AND flattened `wit/<file>.wit` HTTP viewer routes.
  const witRoot = path.join(fortRoot, "wit");
  if (!fs.existsSync(witRoot)) {
    throw new Error(`sync-release.cjs: missing required WIT directory at ${witRoot}`);
  }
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

  if (fortRelease.version === release.version || forceFortSync || checkOnly) {
    for (const [srcRel, dstRel] of filePairs) {
      const src = path.join(fortRoot, srcRel);
      if (!fs.existsSync(src)) {
        console.error(`DRIFT: missing required source file fort/${srcRel}`);
        drift++;
        continue;
      }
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
}

if (drift > 0) {
  process.exit(1);
}
console.log(`sync-release.cjs ${checkOnly ? "CHECK" : "APPLY"} OK (${ver}, script=${expectedApp}, style=${expectedStyle})`);
