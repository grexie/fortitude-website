/* Tracked single-source release label, multi-page engineering, doc-lint & spec consistency check (v0.8.9). */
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
const homeHtml = fs.readFileSync(path.join(pubDir, "index.html"), "utf8");
const txHtml = fs.readFileSync(path.join(pubDir, "tx", "index.html"), "utf8");
const txJs = fs.readFileSync(path.join(pubDir, "tx.js"), "utf8");
const econJs = fs.readFileSync(path.join(pubDir, "economics.js"), "utf8");
const skillMd = fs.readFileSync(path.join(pubDir, "skill", "SKILL.md"), "utf8");

const brief = fs.readFileSync(path.join(pubDir, "FORTITUDE.md"), "utf8");
const catalog = fs.readFileSync(path.join(pubDir, "specs", "README.md"), "utf8");
const fip101 = fs.readFileSync(path.join(pubDir, "specs", "FIP-101.md"), "utf8");
const fip102 = fs.readFileSync(path.join(pubDir, "specs", "FIP-102.md"), "utf8");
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
  assert(title && title.includes(ver), `${name} <title> must include ${ver}: ${title}`);
  assert(desc && desc.length > 40, `${name} meta description missing`);
  assert(ogTitle && ogTitle.includes(ver), `${name} og:title must include ${ver}: ${ogTitle}`);
}

// 2. Check key rendered fields across split engineering pages
const checks = [
  ["hero-badge", engPages.overview.match(/<div class="hero-badge[^"]*">[\s\S]*?<span>([^<]+)<\/span>/)?.[1]],
  ["win-title", engPages.overview.match(/<span class="win-title">([^<]+)<\/span>/)?.[1]],
  ["hero chrome-tag", engPages.overview.match(/<span class="chrome-tag">([^<]*chain[^<]*)<\/span>/)?.[1]],
  ["lab chrome-tag", engPages.privacy.match(/<span class="chrome-tag">([^<]*Lab)<\/span>/)?.[1]],
  ["faucet eyebrow", engPages.faucet.match(/<div class="eyebrow">(Fortitude [^<]+)<\/div>/)?.[1]],
  ["hardening eyebrow", engPages.architecture.match(/<div class="eyebrow eyebrow-gold">(v\d+\.\d+\.\d+ Shielded-Only [^<]+)<\/div>/)?.[1]],
];

for (const [label, val] of checks) {
  assert(val, `missing rendered field: ${label}`);
  assert(val.includes(ver), `field ${label} does not contain ${ver}: ${val}`);
}

// Brief & catalog current-release lines
const briefRel = brief.match(/^\*\*Release:\*\* (.+)$/m)?.[1] || "";
assert(briefRel.includes(`\`${ver}\``), `FORTITUDE.md Release line must use ${ver}: ${briefRel}`);
const catHead = catalog.match(/^## Core Protocol Standards .+$/m)?.[0] || "";
assert(catHead.includes(`\`${ver}\``) && catHead.includes(`Protocol ${proto}`), `specs/README.md active heading must use ${ver}/${proto}: ${catHead}`);
const catPosture = catalog.match(/^> \*\*Implementation Posture[^:]*:\*\* (.+)$/m)?.[1] || "";
assert(catPosture.includes(`\`${ver}\``) && catPosture.includes(`Protocol ${proto}`), `specs/README.md posture must use ${ver}/${proto}: ${catPosture}`);

// 3. Audit remediation & honest benchmark / security claims (BENCH-001/002/006, DOCS-001..015)
assert(!allEngHtml.includes("eliminates transaction graph correlation"), "unqualified correlation claim found");
assert(!allEngHtml.includes("statistically independent and identical in size"), "unqualified demo equality claim found");
assert(!allEngHtml.includes("1,443,941"), "stale v0.5.2 fort_zk.wasm size found");
assert(!allEngHtml.includes("d4c76ccf"), "stale v0.5.2 fort_zk.wasm hash found");
assert(!allEngHtml.includes("eth_blockNumber"), "nonexistent eth_blockNumber found in benchmarks");
assert(!allEngHtml.includes("single-operator validator voting-weight cap"), "must use per-validator-key voting-weight cap");
assert(!econJs.includes("single-operator"), "economics.js must use per-validator-key cap");
assert(!homeHtml.includes("19,787") && !homeHtml.includes("19.8k"), "retired 19.8k burst claim leaked onto homepage");
assert(!engPages.benchmarks.includes("267.5 TPS"), "retired linear 64-vCPU extrapolation leaked into benchmarks");
assert(!engPages.benchmarks.includes("3,937.4") && !engPages.benchmarks.includes("2,097.3"), "retired off-by-one >=5s window burst numbers leaked into benchmarks");
assert(!engPages.benchmarks.includes("$1.45"), "retired microbench floor $1.45 leaked into benchmarks");
assert(!engPages.benchmarks.includes("<th>Typical Throughput</th>"), "benchmarks comparison column must be Throughput (scope noted)");
assert(engPages.benchmarks.includes("fort_blockNumber"), "benchmarks must cite fort_blockNumber");
assert(engPages.benchmarks.includes("105.75 TPS/node"), "benchmarks must cite observed 64-vCPU folding");
assert(engPages.benchmarks.includes("4.34–4.80 s"), "benchmarks must cite real 4.34–4.80 s SQLite commit");
assert(!js.toString("utf8").includes("120-bit PQ"), "app.js must not overstate FRI soundness as 120-bit PQ");
assert(js.toString("utf8").includes("custody.emitSealedOutput"), "app.js must reference custody.emitSealedOutput");
assert(js.toString("utf8").includes("status.certificates_count"), "hashed app script must render dynamic certificates_count");

// Ensure zero stray literal Markdown backticks inside rendered HTML pages (DOCS-009)
for (const [name, html] of [...Object.entries(engPages), ["home", homeHtml], ["tx", txHtml]]) {
  assert(!html.includes("`"), `literal Markdown backtick found in HTML page: ${name}`);
}

const faucetBlock = engPages.faucet.slice(
  engPages.faucet.indexOf('for="faucet-asset"'),
  engPages.faucet.indexOf('id="faucet-output"') + 500
);
assert(faucetBlock.includes("Token tags are pseudonymous") && faucetBlock.includes("amounts and call data are public"));
assert(!/\banonymous (holder|tag32|tFRC20|64-char)/i.test(faucetBlock));
assert(engPages.architecture.includes("Local archive tests.") && engPages.architecture.includes("observation mode"));
assert(engPages.architecture.includes("Raw archive pruning remains disabled"));
assert(engPages.architecture.includes("KoalaSdrSealAir") && engPages.architecture.includes("FTSEAL03"));
assert(engPages.privacy.includes("80") && engPages.privacy.includes("96–98") && engPages.privacy.includes("72") && engPages.privacy.includes("86"));
assert(engPages.standards.includes("15M/6M/7M/2M") && engPages.standards.includes("FORT101V") && !engPages.standards.includes("15M/5M/5M/5M"));
assert(fip101.includes("FORT101V"), "FIP-101.md must document FORT101V transparent DAO vesting auto-claim");
assert(fs.readFileSync(path.join(pubDir, "specs", "FIP-116.md"), "utf8").includes("FORT101V"), "FIP-116.md must document FORT101V transparent DAO vesting auto-claim");
assert(brief.includes("FORT101V") && !brief.includes("5M (`5%`) Community"), "FORTITUDE.md must document FORT101V and 6M/7M/2M monetary policy");
assert(engPages.privacy.includes("Classical Edge Boundary"));
assert(engPages.privacy.includes("PRIVACY-004") && engPages.privacy.includes("AAAccount"));
assert(!fs.readFileSync(path.join(webRoot, "blog", "README.txt"), "utf8").includes("is also supported inline or as a block"));

for (const number of [20, 721, 1155]) {
  const txt = fs.readFileSync(path.join(pubDir, "specs", "FRC-" + number + ".md"), "utf8");
  assert(/pseudonymous/i.test(txt) && txt.includes("`tag32`"), `FRC-${number}.md must document pseudonymous tag32`);
}
assert(fs.readFileSync(path.join(pubDir, "specs", "FIP-111.md"), "utf8").includes("fort:fip111:appeal:v3:"));
assert(fip1559.includes("FIP-103") && fip1559.includes("strict single-payer invariant"), "FIP-1559 must document reconciled FIP-103 single-payer invariant");

// 4. Canonical 5-pool 40M FORT DAO v2 FIP-101 manifest verification (MONETARY-012, DOCS-009)
const treasuries = JSON.parse(fs.readFileSync(path.join(pubDir, "specs", "FIP-101-treasuries.json"), "utf8"));
assert.equal(treasuries.schedule_version, "fip101-dao-v2");
assert.equal(treasuries.total_allocation_fort, 40_000_000);
assert.deepEqual(Object.keys(treasuries.pools).sort(), [
  "community_adoption",
  "ecosystem_grants",
  "grexie_treasury",
  "security_research",
  "sponsored_transactions",
]);
const poolSum = Object.values(treasuries.pools).reduce((a, p) => a + p.allocation_fort, 0);
assert.equal(poolSum, 40_000_000);
const grexiePin = treasuries.pools.grexie_treasury;
assert.equal(grexiePin.allocation_fort, 10_000_000);
assert.equal(grexiePin.vesting_years, 10);
assert.equal(
  crypto.createHash("sha3-256").update(grexiePin.address).digest("hex"),
  grexiePin.address_sha3_256
);
for (const value of [grexiePin.address, grexiePin.display_id, grexiePin.spend_pk, grexiePin.address_sha3_256]) {
  assert(fip101.includes(value), "FIP-101.md missing grexie_treasury pin: " + value);
}
assert(engPages.standards.includes('href="/specs/FIP-101-treasuries.json"'));
assert(engPages.standards.includes('href="/specs/FIP-115.md"') && engPages.standards.includes('href="/specs/FIP-116.md"'));
assert(engPages.standards.includes('href="/specs/FRC-134.md"'));

// 5. Frozen V5 dust total & FIP-106 / FIP-107 consistency
assert(fip104.includes("260,622,330"), "FIP-104 must state 260,622,330 frozen V5 dust");
assert(fip110.includes("260,622,330"), "FIP-110 must state 260,622,330 frozen V5 dust");
const fip106Hash = crypto.createHash("sha256").update(fip106).digest("hex");
assert(
  fip106.toString("utf8").includes("KoalaSdrSealAir") && fip106.toString("utf8").includes("FTSEAL03"),
  "FIP-106.md must document v0.8.7 KoalaSdrSealAir (FTSEAL03)"
);
const inputManifest = fs.readFileSync(path.join(pubDir, "specs", "FIP-106-inputs.json"));
assert(fip107.includes(crypto.createHash("sha3-256").update(inputManifest).digest("hex")));
assert.deepEqual(JSON.parse(inputManifest).allowlist, []);

// 6. FIXTURES.json, WIT parity & Doc-lint checks (DOCS-001..015)
const fixtures = JSON.parse(fs.readFileSync(path.join(pubDir, "specs", "FIXTURES.json"), "utf8"));
assert.equal(fixtures.active_network.active_protocol_version, release.protocol_version);
assert.equal(fixtures.active_network.chain_id, release.chain_id);
assert(
  fixtures.version === release.version || String(fixtures.active_network.note || "").includes(ver),
  "FIXTURES.json must reference current release version"
);
assert.equal(fixtures.frc165_interface_ids.IFRC134Settlement_v2, "0xb198c790");
assert.equal(fixtures.frc165_interface_ids.IFRC4634_v2, "0xd01e70db");
assert(fs.existsSync(path.join(pubDir, "FIR1.md")), "FIR1.md must be published");

// Flat /wit/*.wit must stay byte-identical to /wit/deps/<pkg>/*.wit (DOCS-009)
for (const [flat, nested] of [
  ["wit/chain-ctx.wit", "wit/deps/chain-ctx/chain-ctx.wit"],
  ["wit/chain-state.wit", "wit/deps/chain-state/chain-state.wit"],
  ["wit/crypto-pq.wit", "wit/deps/crypto-pq/crypto-pq.wit"],
]) {
  assert(
    fs.readFileSync(path.join(pubDir, flat)).equals(fs.readFileSync(path.join(pubDir, nested))),
    `WIT drift between public/${flat} and public/${nested}`
  );
}
assert(fs.readFileSync(path.join(pubDir, "wit/chain-ctx.wit"), "utf8").includes("call-contract"));
assert(fs.readFileSync(path.join(pubDir, "wit/chain-state.wit"), "utf8").includes("tload"));

// Forlica & SKILL.md doc-lint checks
const forlicaDir = path.join(pubDir, "forlica");
const forlicaAll = fs
  .readdirSync(forlicaDir)
  .filter((f) => f.endsWith(".md"))
  .map((f) => fs.readFileSync(path.join(forlicaDir, f), "utf8"))
  .join("\n");
assert(!forlicaAll.includes("custody.pushPayout"), "nonexistent custody.pushPayout found in forlica docs");
assert(!skillMd.includes("custody.pushPayout"), "nonexistent custody.pushPayout found in SKILL.md");
assert(!forlicaAll.includes("custody.acceptNote(...)"), "custody.acceptNote takes 0 args");
assert(!skillMd.includes("custody.acceptNote(...)"), "custody.acceptNote takes 0 args in SKILL.md");
assert(!forlicaAll.includes("https://fortscan.grexie.com/tx/"), "Fortscan tx link missing network prefix");
assert(!forlicaAll.includes("https://fortscan.grexie.com/contract/"), "Fortscan contract link missing network prefix");
assert(!forlicaAll.includes("https://rpc.fortitude.grexie.com"), "wrong mainnet RPC URL in forlica docs");
assert(!forlicaAll.includes('"transfer(address,uint256)" fort1recipient'), "fund-burning cast send example found");
assert(
  fs.readFileSync(path.join(forlicaDir, "solidity-and-assembly.md"), "utf8").includes("forc < 0.8.7"),
  "solidity-and-assembly.md must warn against tload/tstore on forc < 0.8.7"
);
assert(
  fs.readFileSync(path.join(forlicaDir, "security-and-auditing.md"), "utf8").includes("forc < 0.8.7"),
  "security-and-auditing.md must warn against tload/tstore on forc < 0.8.7"
);
assert(
  skillMd.includes("forc < 0.8.7"),
  "SKILL.md must warn against tload/tstore on forc < 0.8.7"
);
assert(
  fs.readFileSync(path.join(forlicaDir, "contracts-and-composability.md"), "utf8").includes("cloneContract(sourceImpl, salt, initPayload)"),
  "contracts-and-composability.md must document 3-arg cloneContract"
);
const custodyDoc = fs.readFileSync(path.join(forlicaDir, "shielded-zk-and-custody.md"), "utf8");
assert(
  custodyDoc.includes("usedEnvelopeHashes") && custodyDoc.includes("usedCommitments") && custodyDoc.includes("nonReentrant"),
  "WrappedFortExample must include balance accounting, replay protection, and nonReentrant"
);

// tx.js & tx/index.html checks (DOCS-004, DOCS-014)
assert(!txJs.includes("receipt.error"), "tx.js must not read nonexistent receipt.error");
assert(txJs.includes("redirect: \"error\""), "tx.js must set redirect: error");
assert(!txHtml.includes("741b7653de0e8a62"), "tx/index.html must not link dead 404 sample tx");

// RPC schema checks (DOCS-007)
const rpcBlocks = fs.readFileSync(path.join(pubDir, "rpc/blocks-transactions-and-logs.md"), "utf8");
assert(!rpcBlocks.includes("mempool_len") && rpcBlocks.includes('"body"'), "RPC blocks doc must match TxEnvelope body & submit response");
const rpcNotes = fs.readFileSync(path.join(pubDir, "rpc/shielded-and-finality.md"), "utf8");
assert(rpcNotes.includes("max `1000`") && rpcNotes.includes("computeLocalNoteMerklePath"), "RPC shielded doc must state max 1000 and bulk sync privacy");

assert(fip102.includes("/readyz") && fip102.includes("Single-host drills do not establish zone resilience"));
assert(fip107.includes("zero qualifying field hours"));
assert(fs.readFileSync(path.join(pubDir, "specs/FIP-108.md"), "utf8").includes("a5904e708d6274b074028ae63ac18d69d8f59709c18a835b71a8870263ca410c"));
assert(fs.readFileSync(path.join(pubDir, "specs/FIP-111.md"), "utf8").includes("Pruning remains disabled"));

console.log(`claims.cjs PASS (${ver}, chain=${chain}, proto=${proto}, script=${m[1]}, style=${style[1]}, fip106=${fip106Hash.slice(0, 12)})`);
