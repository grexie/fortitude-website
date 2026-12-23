/* Tracked single-source release label, public claim & spec consistency check (A05, A16, A17). */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

const webRoot = path.join(__dirname, "..");
const pubDir = path.join(webRoot, "public");
const release = JSON.parse(fs.readFileSync(path.join(webRoot, "release.json"), "utf8"));
const ver = `v${release.version}`;
const chain = String(release.chain_id);

const html = fs.readFileSync(path.join(pubDir, "engineering", "index.html"), "utf8");
const brief = fs.readFileSync(path.join(pubDir, "FORTITUDE.md"), "utf8");
const catalog = fs.readFileSync(path.join(pubDir, "specs", "README.md"), "utf8");
const fip104 = fs.readFileSync(path.join(pubDir, "specs", "FIP-104.md"), "utf8");
const fip106 = fs.readFileSync(path.join(pubDir, "specs", "FIP-106.md"));
const fip107 = fs.readFileSync(path.join(pubDir, "specs", "FIP-107.md"), "utf8");
const fip110 = fs.readFileSync(path.join(pubDir, "specs", "FIP-110.md"), "utf8");
const fip1559 = fs.readFileSync(path.join(pubDir, "specs", "FIP-1559.md"), "utf8");

// 1. Content-hashed app script matches exact SHA-256 prefix
const m = html.match(/src="\/(app\.([a-f0-9]+)\.js)"/);
const style = html.match(/href="\/(styles\.([a-f0-9]{12})\.css)"/);
assert(style, "missing fingerprinted stylesheet");
const css = fs.readFileSync(path.join(pubDir, style[1]));
assert(css.equals(fs.readFileSync(path.join(pubDir, "styles.css"))));
assert(crypto.createHash("sha256").update(css).digest("hex").startsWith(style[2]));
assert(m, "missing hashed app script reference");
const jsHash = crypto.createHash("sha256").update(fs.readFileSync(path.join(pubDir, m[1]))).digest("hex");
assert(jsHash.startsWith(m[2]), `script hash prefix mismatch: ${jsHash} vs ${m[2]}`);

// 2. Check EVERY individual current-release field matches release.json (A05)!
const checks = [
  ["<title>", html.match(/<title>([^<]+)<\/title>/)?.[1]],
  ["meta description", html.match(/<meta name="description" content="([^"]+)"/)?.[1]],
  ["og:title", html.match(/<meta property="og:title" content="([^"]+)"/)?.[1]],
  ["og:description", html.match(/<meta property="og:description" content="([^"]+)"/)?.[1]],
  ["wip-ribbon", html.match(/<strong>(Work in Progress · [^<]+)<\/strong>/)?.[1]],
  ["wip-pill", html.match(/<span class="wip-pill">([^<]+)<\/span>/)?.[1]],
  ["hero-badge", html.match(/<div class="hero-badge[^"]*">[\s\S]*?<span>([^<]+)<\/span>/)?.[1]],
  ["spec button", html.match(/>(Spec \([^)]+\))<\/a>/)?.[1]],
  ["win-title", html.match(/<span class="win-title">([^<]+)<\/span>/)?.[1]],
  ["hero chrome-tag", html.match(/<span class="chrome-tag">([^<]*chain[^<]*)<\/span>/)?.[1]],
  ["lab chrome-tag", html.match(/<span class="chrome-tag">([^<]*Lab)<\/span>/)?.[1]],
  ["faucet eyebrow", html.match(/<div class="eyebrow">(Fortitude [^<]*Testnet Faucet[^<]*)<\/div>/)?.[1]],
  ["faucet h2", html.match(/<h2>(Get shielded FORT or testnet FRC-20[^<]*<br \/>Explore verifiable [^<]+)<\/h2>/)?.[1]],
  ["continuity line", html.match(/<strong>(Chain \d+ Genesis Reset \([^)]+\):)<\/strong>/)?.[1]],
  ["hardening eyebrow", html.match(/<div class="eyebrow eyebrow-gold">(v\d+\.\d+\.\d+ Shielded-Only [^<]+)<\/div>/)?.[1]],
  ["hardening intro", html.match(/<p>(Release <strong>[^<]+<\/strong> launches fresh Chain <code>\d+<\/code>)/)?.[1]],
];

for (const [label, val] of checks) {
  assert(val, `missing rendered field: ${label}`);
  assert(val.includes(ver), `field ${label} does not contain ${ver}: ${val}`);
  assert(!/v0\.4\.[12345]\b/.test(val), `stale v0.4.1..5 found in ${label}: ${val}`);
  if (!["<title>", "wip-pill", "spec button", "lab chrome-tag", "faucet h2", "win-title", "og:title", "hardening eyebrow"].includes(label)) {
    assert(val.includes(chain), `field ${label} does not reference chain ${chain}: ${val}`);
  }
}

// Brief & catalog current-release lines
const briefRel = brief.match(/^\*\*Release:\*\* (.+)$/m)?.[1] || "";
assert(briefRel.includes(`\`${ver}\``), `FORTITUDE.md Release line must use ${ver}: ${briefRel}`);
const briefStatus = brief.match(/^> \*\*Status Note:\*\* (.+)$/m)?.[1] || "";
assert(briefStatus.includes(`**\`${ver}\`**`) && briefStatus.includes("Protocol V8"), `FORTITUDE.md Status Note must use ${ver}/V8: ${briefStatus}`);
const catHead = catalog.match(/^## Core Protocol Standards .+$/m)?.[0] || "";
assert(catHead.includes(`\`${ver}\``), `specs/README.md active heading must use ${ver}: ${catHead}`);
const catPosture = catalog.match(/^> \*\*Implementation Posture:\*\* (.+)$/m)?.[1] || "";
assert(catPosture.includes(`\`${ver}\``) && catPosture.includes("Protocol V8"), `specs/README.md posture must use ${ver}/V8: ${catPosture}`);

// 3. Qualified privacy & demo claims (A05)
assert(!html.includes("eliminates transaction graph correlation"), "unqualified correlation claim found");
assert(!html.includes("statistically independent and identical in size"), "unqualified demo equality claim found");
assert(fip1559.includes("Proposed `FIP-103` Sponsorship (Draft"), "FIP-1559 must mark FIP-103 sponsorship proposed/inactive");

const faucet = html.slice(html.indexOf('for="faucet-asset"'), html.indexOf('id="faucet-output"') + 500);
assert(faucet.includes("Token tags are pseudonymous") && faucet.includes("amounts and call data are public"));
assert(!/\banonymous (holder|tag32|tFRC20|64-char)/i.test(faucet));
assert(html.includes("Local archive tests.") && html.includes("four-sample") && html.includes("observation mode"));
assert(html.includes("Raw archive pruning remains disabled"));
assert(fs.readFileSync(path.join(pubDir, m[1])).equals(fs.readFileSync(path.join(pubDir, "app.js"))));

assert(!/Claim private testnet|Shielded Testnet Asset|Private (Non-)?Fungible Token|zero-clone/i.test(html));
assert.deepEqual(fs.readdirSync(pubDir).filter(x => /^app\.[0-9a-f]{12}\.js$/.test(x)), [m[1]]);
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
assert(html.includes('href="/specs/FIP-101-treasuries.json"'));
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

// 5. Semantic A05 checks on FIP-102.md, FIXTURES.json, FIR1.md & index.html
const fip102 = fs.readFileSync(path.join(pubDir, "specs", "FIP-102.md"), "utf8");
assert(fip102.includes(`\`${ver}\` (live)`), `FIP-102.md Current Testnet row must state ${ver} (live)`);
assert(fip102.includes("Protocol V8 active from height `1`"), "FIP-102.md must state V8 active from height 1");
assert(!fip102.includes("v0.4.2` (live)"), "FIP-102.md must not retain stale v0.4.2 (live)");

const fixtures = JSON.parse(fs.readFileSync(path.join(pubDir, "specs", "FIXTURES.json"), "utf8"));
assert.equal(fixtures.version, release.version, "FIXTURES.json version must match release.json");
assert.equal(fixtures.active_network.active_protocol_version, release.protocol_version, "FIXTURES.json active_protocol_version must match release.json");
assert.equal(fixtures.active_network.protocol_version, release.protocol_version, "FIXTURES.json protocol_version must match release.json");
assert.equal(fixtures.active_network.chain_id, release.chain_id, "FIXTURES.json chain_id must match release.json");
assert.equal(fixtures.active_network.allow_fee_sponsorship, false, "FIXTURES.json allow_fee_sponsorship must be false on V8");
assert(fixtures.v6_chain_4080_vectors && fixtures.v6_chain_4080_vectors.state_root, "FIXTURES.json must publish v6_chain_4080_vectors");
assert(String(fixtures.fip155_v3_public_tx.status || "").includes("historical"), "FIXTURES.json fip155_v3_public_tx must be labeled historical");

assert(!html.includes("16-validator handover"), "index.html must not claim 16-validator handover");
assert(html.includes("12-seat committee handover from 16 candidate keys"), "index.html must distinguish 16 candidate keys from 12 capped seats");
assert(!html.includes("P2P gossips 8-byte short tx IDs over replay-protected ML-KEM frames."), "index.html must not claim ML-KEM mesh gossip as live deployed transport");
assert(html.includes("HTTP/JSON") && html.includes("Phase 2"), "index.html must distinguish deployed HTTP/JSON transport from Phase 2 ML-KEM mesh");
assert(!html.includes("zero identifiers, zero public addresses, zero reused signing keys, and identical 144B ciphertext sizes"), "index.html #principles card 03 must include calldata/caller_tag/RPC caveats");
assert(html.includes("contract-scoped <code>caller_tag</code>"), "index.html #principles card 03 must qualify contract-scoped caller_tag");
assert(!html.includes("full historical 2-of-3 finality certificates"), "index.html must not claim full historical 2-of-3 finality certificates");
assert(html.includes("21</code> published checkpoint heights") && html.includes("3, 10, 20–38"), "show the sparse block 38 snapshot");
for (const milestone of ["v0.4.14","v0.5.2","v1.0.0"]) {
  assert(html.includes(milestone) && fip102.includes(milestone), "missing milestone "+milestone);
}
assert(html.includes("ArchiveRegistry.for"), "index.html must describe replayable ArchiveRegistry.for");
assert(html.includes("StorageSealAir"), "index.html must describe Winterfell StorageSealAir observation profile");
assert(fs.readFileSync(path.join(pubDir, m[1]), "utf8").includes("status.certificates_count"), "hashed app script must render dynamic certificates_count");
assert(fs.existsSync(path.join(pubDir, "FIR1.md")), "FIR1.md must be published (31/31 shared docs)");

console.log(`claims.cjs PASS (${ver}, ${checks.length} HTML fields + brief + catalog + FIP-102/106/1559 + FIXTURES + FIR1 + A05 semantics):`, {
  script: m[1],
  fip106Hash,
});

const reviewedSpec = id => fs.readFileSync(path.join(pubDir, "specs", "FIP-" + id + ".md"), "utf8");
assert(fip102.includes("/readyz") && fip102.includes("Single-host drills do not establish zone resilience"));
assert(fip107.includes("zero qualifying field hours"));
assert(reviewedSpec(108).includes("a5904e708d6274b074028ae63ac18d69d8f59709c18a835b71a8870263ca410c"));
assert(reviewedSpec(111).includes("Pruning remains disabled"));
