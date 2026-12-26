/* Tracked single-source release label, multi-page engineering, public claim & spec consistency check (A05, A16, A17). */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

const webRoot = path.join(__dirname, "..");
const pubDir = path.join(webRoot, "public");
const release = JSON.parse(fs.readFileSync(path.join(webRoot, "release.json"), "utf8"));
const ver = `v${release.version}`;
const chain = String(release.chain_id);
const proto = `V${release.protocol_version}`;

const engPages = {
  overview: fs.readFileSync(path.join(pubDir, "engineering", "index.html"), "utf8"),
  privacy: fs.readFileSync(path.join(pubDir, "engineering", "privacy", "index.html"), "utf8"),
  faucet: fs.readFileSync(path.join(pubDir, "engineering", "faucet", "index.html"), "utf8"),
  standards: fs.readFileSync(path.join(pubDir, "engineering", "standards", "index.html"), "utf8"),
  benchmarks: fs.readFileSync(path.join(pubDir, "engineering", "benchmarks", "index.html"), "utf8"),
  architecture: fs.readFileSync(path.join(pubDir, "engineering", "architecture", "index.html"), "utf8"),
};
const allEngHtml = Object.values(engPages).join("\n");

const brief = fs.readFileSync(path.join(pubDir, "FORTITUDE.md"), "utf8");
const catalog = fs.readFileSync(path.join(pubDir, "specs", "README.md"), "utf8");
const fip104 = fs.readFileSync(path.join(pubDir, "specs", "FIP-104.md"), "utf8");
const fip106 = fs.readFileSync(path.join(pubDir, "specs", "FIP-106.md"));
const fip107 = fs.readFileSync(path.join(pubDir, "specs", "FIP-107.md"), "utf8");
const fip110 = fs.readFileSync(path.join(pubDir, "specs", "FIP-110.md"), "utf8");
const fip1559 = fs.readFileSync(path.join(pubDir, "specs", "FIP-1559.md"), "utf8");

// 1. Content-hashed app script & stylesheet match exact SHA-256 prefix across ALL 6 engineering pages
const m = engPages.overview.match(/src="\/(app\.([a-f0-9]{12})\.js)"/);
const style = engPages.overview.match(/href="\/(styles\.([a-f0-9]{12})\.css)"/);
assert(style, "missing fingerprinted stylesheet");
assert(m, "missing hashed app script reference");
const css = fs.readFileSync(path.join(pubDir, style[1]));
assert(css.equals(fs.readFileSync(path.join(pubDir, "styles.css"))));
assert(crypto.createHash("sha256").update(css).digest("hex").startsWith(style[2]));
const js = fs.readFileSync(path.join(pubDir, m[1]));
assert(js.equals(fs.readFileSync(path.join(pubDir, "app.js"))));
assert(crypto.createHash("sha256").update(js).digest("hex").startsWith(m[2]));
assert.deepEqual(fs.readdirSync(pubDir).filter((x) => /^app\.[0-9a-f]{12}\.js$/.test(x)), [m[1]]);
assert.deepEqual(fs.readdirSync(pubDir).filter((x) => /^styles\.[0-9a-f]{12}\.css$/.test(x)), [style[1]]);

for (const [name, html] of Object.entries(engPages)) {
  assert(html.includes(`src="/${m[1]}"`), `${name} must use exact fingerprinted ${m[1]}`);
  assert(html.includes(`href="/${style[1]}"`), `${name} must use exact fingerprinted ${style[1]}`);
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  const desc = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  const ogTitle = html.match(/<meta property="og:title" content="([^"]+)"/)?.[1];
  const ribbon = html.match(/<strong>(Work in Progress · [^<]+)<\/strong>/)?.[1];
  const pill = html.match(/<span class="wip-pill">([^<]+)<\/span>/)?.[1];
  assert(title && title.includes(ver), `${name} <title> must include ${ver}`);
  assert(desc && desc.length > 40, `${name} meta description missing`);
  assert(ogTitle && ogTitle.includes(ver), `${name} og:title must include ${ver}`);
  assert(ribbon && ribbon.includes(ver) && ribbon.includes(chain), `${name} ribbon must include ${ver} & ${chain}`);
  assert.equal(pill, ver, `${name} wip-pill must equal ${ver}`);
}

// 2. Check key rendered fields across split engineering pages
const checks = [
  ["hero-badge", engPages.overview.match(/<div class="hero-badge[^"]*">[\s\S]*?<span>([^<]+)<\/span>/)?.[1]],
  ["spec button", engPages.overview.match(/>(Spec \([^)]+\))<\/a>/)?.[1]],
  ["win-title", engPages.overview.match(/<span class="win-title">([^<]+)<\/span>/)?.[1]],
  ["hero chrome-tag", engPages.overview.match(/<span class="chrome-tag">([^<]*chain[^<]*)<\/span>/)?.[1]],
  ["lab chrome-tag", engPages.privacy.match(/<span class="chrome-tag">([^<]*Lab)<\/span>/)?.[1]],
  ["faucet eyebrow", engPages.faucet.match(/<div class="eyebrow">(Fortitude [^<]*Testnet Faucet[^<]*)<\/div>/)?.[1]],
  ["hardening eyebrow", engPages.architecture.match(/<div class="eyebrow eyebrow-gold">(v\d+\.\d+\.\d+ Shielded-Only [^<]+)<\/div>/)?.[1]],
];

for (const [label, val] of checks) {
  assert(val, `missing rendered field: ${label}`);
  assert(val.includes(ver), `field ${label} does not contain ${ver}: ${val}`);
  assert(!/v0\.4\.[12345]\b/.test(val), `stale v0.4.1..5 found in ${label}: ${val}`);
}

// Brief & catalog current-release lines
const briefRel = brief.match(/^\*\*Release:\*\* (.+)$/m)?.[1] || "";
assert(briefRel.includes(`\`${ver}\``), `FORTITUDE.md Release line must use ${ver}: ${briefRel}`);
const briefStatus = brief.match(/^> \*\*Status Note:\*\* (.+)$/m)?.[1] || "";
assert(briefStatus.includes(`**\`${ver}\`**`) && briefStatus.includes(`Protocol ${proto}`), `FORTITUDE.md Status Note must use ${ver}/${proto}: ${briefStatus}`);
const catHead = catalog.match(/^## Core Protocol Standards .+$/m)?.[0] || "";
assert(catHead.includes(`\`${ver}\``) && catHead.includes(`Protocol ${proto}`), `specs/README.md active heading must use ${ver}/${proto}: ${catHead}`);
const catPosture = catalog.match(/^> \*\*Implementation Posture:\*\* (.+)$/m)?.[1] || "";
assert(catPosture.includes(`\`${ver}\``) && catPosture.includes(`Protocol ${proto}`), `specs/README.md posture must use ${ver}/${proto}: ${catPosture}`);

// 3. Qualified privacy & demo claims (A05)
assert(!allEngHtml.includes("eliminates transaction graph correlation"), "unqualified correlation claim found");
assert(!allEngHtml.includes("statistically independent and identical in size"), "unqualified demo equality claim found");
assert(!allEngHtml.includes("1,443,941"), "stale v0.5.2 fort_zk.wasm size found");
assert(!allEngHtml.includes("d4c76ccf"), "stale v0.5.2 fort_zk.wasm hash found");
assert(!allEngHtml.includes("17,249B"), "stale tFRC20 size found");
assert(engPages.faucet.includes("18,960 B") && engPages.faucet.includes("35c710215f6f55bf"), "faucet page must cite live Chain 4314 tFRC20 size & hash");
assert(engPages.faucet.includes("1,922,845 B") && engPages.benchmarks.includes("1,922,845 B"), "pages must cite current 1,922,845 B fort_zk.wasm");
assert(fip1559.includes("Proposed `FIP-103` Sponsorship (Draft"), "FIP-1559 must mark FIP-103 sponsorship proposed/inactive");

const faucetBlock = engPages.faucet.slice(
  engPages.faucet.indexOf('for="faucet-asset"'),
  engPages.faucet.indexOf('id="faucet-output"') + 500
);
assert(faucetBlock.includes("Token tags are pseudonymous") && faucetBlock.includes("amounts and call data are public"));
assert(!/\banonymous (holder|tag32|tFRC20|64-char)/i.test(faucetBlock));
assert(engPages.architecture.includes("Local archive tests.") && engPages.architecture.includes("four-sample") && engPages.architecture.includes("observation mode"));
assert(engPages.architecture.includes("Raw archive pruning remains disabled"));
assert(!/Claim private testnet|Shielded Testnet Asset|zero-clone/i.test(allEngHtml));

for (const number of [20, 721, 1155]) {
  assert(fs.readFileSync(path.join(pubDir, "specs", "FRC-" + number + ".md"), "utf8").includes("pseudonymous `tag32`"));
}
assert(fs.readFileSync(path.join(pubDir, "specs", "FIP-111.md"), "utf8").includes("fort:fip111:appeal:v3:"));

// FIP-101 publishes four draft recipients, each bound to its own allocation.
const fip101 = fs.readFileSync(path.join(pubDir, "specs", "FIP-101.md"), "utf8");
const treasuries = JSON.parse(fs.readFileSync(path.join(pubDir, "specs", "FIP-101-treasuries.json"), "utf8"));
const recipients = {
  grexie_treasury: ["Grexie Development Treasury", 10_000_000, "715998e8ebe624aaecad8b9b139284ec7d588246fc2d8f9ec6261ff68f550f52"],
  ecosystem_grants: ["Ecosystem Development", 15_000_000, "acad103abde6a10e6875d808b9e59f701e2e0306d0ccfbd3ad4d544363fd36ac"],
  community_adoption: ["Community Adoption & Fee Sponsorship", 10_000_000, "0a8012098db56f39ce362f207a81aaa5fb6315c4c098b386b8d994073c88fbdf"],
  security_research: ["Security & Research", 5_000_000, "ea1fa26f0ccddecad2f9795cc7269459e11ad412e96f85c31d2f9c60e5b94647"],
};
assert(engPages.standards.includes('href="/specs/FIP-101-treasuries.json"'));
assert.deepEqual(Object.keys(treasuries).sort(), Object.keys(recipients).sort());
for (const [role, [name, cap, digest]] of Object.entries(recipients)) {
  const pin = treasuries[role];
  const section = fip101.split("### " + name + "\n")[1].split("\n##")[0];
  assert.equal(pin.allocation_fort, cap);
  assert.equal(pin.address_sha3_256, digest);
  assert.equal(crypto.createHash("sha3-256").update(pin.address).digest("hex"), digest);
  for (const value of [role, pin.address, pin.display_id, pin.spend_pk, digest]) {
    assert(section.includes(value), "FIP-101 mismatch for " + role);
  }
}

// 4. Frozen V5 dust total (A16) and pinned FIP-106 SHA-256 in FIP-107
assert(fip104.includes("260,622,330"), "FIP-104 must state 260,622,330 frozen V5 dust");
assert(fip110.includes("260,622,330"), "FIP-110 must state 260,622,330 frozen V5 dust");
const fip106Hash = crypto.createHash("sha256").update(fip106).digest("hex");
assert.equal(fip106Hash, "12424b44438ac9b0d3e2d2c9b5e3844594123bcf1ee848d6c76628e879a9ea21", "FIP-106.md hash must stay pinned");
const inputManifest = fs.readFileSync(path.join(pubDir, "specs", "FIP-106-inputs.json"));
assert(fip107.includes(crypto.createHash("sha3-256").update(inputManifest).digest("hex")));
assert.deepEqual(JSON.parse(inputManifest).allowlist, []);
assert(fip107.includes(fip106Hash), "FIP-107 must reference exact SHA-256 of FIP-106.md");

// 5. Semantic A05 checks on FIP-102.md, FIXTURES.json, FIR1.md & engineering pages
const fip102 = fs.readFileSync(path.join(pubDir, "specs", "FIP-102.md"), "utf8");
assert(fip102.includes(`\`${ver}\` (live on Chain \`4314\`)`), `FIP-102.md Current Testnet row must state ${ver}`);
assert(fip102.includes("Protocol V9 active from height `10`"), "FIP-102.md must state V9 active from height 10");
assert(!fip102.includes("v0.4.2` (live)"), "FIP-102.md must not retain stale v0.4.2 (live)");

const fixtures = JSON.parse(fs.readFileSync(path.join(pubDir, "specs", "FIXTURES.json"), "utf8"));
assert.equal(fixtures.version, release.version, "FIXTURES.json version must match release.json");
assert.equal(fixtures.active_network.active_protocol_version, release.protocol_version);
assert.equal(fixtures.active_network.protocol_version, release.protocol_version);
assert.equal(fixtures.active_network.chain_id, release.chain_id);
assert.equal(fixtures.active_network.allow_fee_sponsorship, false);
assert.equal(fixtures.active_network.fip114_l2_verify_per_weight_fuel, 15000);
assert.equal(fixtures.active_network.proof_network_target_protocol_version, 12);
assert(fixtures.v6_chain_4080_vectors && fixtures.v6_chain_4080_vectors.state_root);
assert(String(fixtures.fip155_v3_public_tx.status || "").includes("historical"));
assert(fs.existsSync(path.join(pubDir, "specs", "FIP-115.md")), "FIP-115.md must be published");
assert(fs.existsSync(path.join(pubDir, "specs", "FIP-134.md")), "FIP-134.md must be published");
assert(engPages.standards.includes('href="/specs/FIP-115.md"') && engPages.standards.includes('href="/specs/FIP-134.md"'), "standards page must link FIP-115 and FIP-134");
assert(engPages.architecture.includes('href="/specs/FIP-115.md"') && engPages.architecture.includes('href="/specs/FIP-134.md"'), "architecture roadmap must reference FIP-115 and FIP-134 in v0.7.0");

assert(!allEngHtml.includes("16-validator handover"), "engineering must not claim 16-validator handover");
assert(engPages.architecture.includes("12-seat committee handover from 16 candidate keys"));
assert(!allEngHtml.includes("P2P gossips 8-byte short tx IDs over replay-protected ML-KEM frames."));
assert(engPages.benchmarks.includes("HTTP/JSON"));
assert(engPages.overview.includes("contract-scoped <code>caller_tag</code>"));
assert(!allEngHtml.includes("full historical 2-of-3 finality certificates"));
assert(engPages.architecture.includes("ArchiveRegistry.for"));
assert(engPages.architecture.includes("StorageSealAir"));
assert(js.toString("utf8").includes("status.certificates_count"), "hashed app script must render dynamic certificates_count");
assert(fs.existsSync(path.join(pubDir, "FIR1.md")), "FIR1.md must be published");

const reviewedSpec = (id) => fs.readFileSync(path.join(pubDir, "specs", "FIP-" + id + ".md"), "utf8");
assert(fip102.includes("/readyz") && fip102.includes("Single-host drills do not establish zone resilience"));
assert(fip107.includes("zero qualifying field hours"));
assert(reviewedSpec(108).includes("a5904e708d6274b074028ae63ac18d69d8f59709c18a835b71a8870263ca410c"));
assert(reviewedSpec(111).includes("Pruning remains disabled"));

console.log(`claims.cjs PASS (${ver}, ${Object.keys(engPages).length} engineering pages + brief + catalog + FIP-102/106/1559 + FIXTURES + FIR1 + A05 semantics):`, {
  script: m[1],
  style: style[1],
  fip106Hash,
});
