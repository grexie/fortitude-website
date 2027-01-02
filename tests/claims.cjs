/* Tracked single-source release label, multi-page engineering, doc-lint & spec consistency check (v0.8.9). */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const vm = require("node:vm");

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
  ["hardening eyebrow", engPages.architecture.match(/<div class="eyebrow eyebrow-gold">(v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)? Shielded-Only [^<]+)<\/div>/)?.[1]],
];

for (const [label, val] of checks) {
  assert(val, `missing rendered field: ${label}`);
  assert(val.includes(ver), `field ${label} does not contain ${ver}: ${val}`);
}

// Brief & catalog current-release lines
const briefRel = brief.match(/^\*\*Release:\*\* (.+)$/m)?.[1] || "";
assert(briefRel.includes(`\`${ver}\``), `FORTITUDE.md Release line must use ${ver}: ${briefRel}`);
const catHead = catalog.match(/^## Core Protocol Standards .+$/m)?.[0] || "";
assert(catHead.includes(`\`${ver}\``) && new RegExp(`Protocol \`?${proto}\`?`).test(catHead), `specs/README.md active heading must use ${ver}/${proto}: ${catHead}`);
const catPosture = catalog.match(/^> \*\*Implementation Posture[^:]*:\*\* (.+)$/m)?.[1] || "";
assert(catPosture.includes(`\`${ver}\``) && new RegExp(`Protocol \`?${proto}\`?`).test(catPosture), `specs/README.md posture must use ${ver}/${proto}: ${catPosture}`);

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
assert(
  engPages.architecture.includes("q=54") &&
  engPages.architecture.includes("q=65") &&
  engPages.architecture.includes("lookup_proof_of_work_bits"),
  "architecture page must document Protocol V17 FRI parameters (q=54 leaf / q=65 recursive + lookup_proof_of_work_bits)"
);
assert(
  !skillMd.includes("github-gist-v1") &&
  !skillMd.includes("gist_url") &&
  !skillMd.includes("gh gist create") &&
  skillMd.includes("github-oauth-v1") &&
  skillMd.includes("github_device_start"),
  "SKILL.md must document live github-oauth-v1 (web login + device flow), not retired GitHub Gist flow"
);
assert(
  !/github gist|public gist/i.test(homeHtml) && /sign in with github/i.test(homeHtml),
  "public/index.html must document live GitHub OAuth faucet login, not retired GitHub Gist flow"
);
assert(engPages.privacy.includes("110.92") && engPages.privacy.includes("100.39"));
assert(engPages.standards.includes("15M/6M/4.9M Audits/2M") && engPages.standards.includes("FORT101V") && !engPages.standards.includes("15M/5M/5M/5M"));
assert(fip101.includes("FORT101V"), "FIP-101.md must document FORT101V transparent DAO vesting auto-claim");
assert(fs.readFileSync(path.join(pubDir, "specs", "FIP-116.md"), "utf8").includes("FORT101V"), "FIP-116.md must document FORT101V transparent DAO vesting auto-claim");
assert(brief.includes("FORT101V") && !brief.includes("5M (`5%`) Community"), "FORTITUDE.md must document FORT101V and 6M/4.9M/2.1M/2M monetary policy");
assert(engPages.privacy.includes("Classical Edge Boundary"));
assert(engPages.privacy.includes("PRIVACY-004") && engPages.privacy.includes("AAAccount"));
assert(!fs.readFileSync(path.join(webRoot, "blog", "README.txt"), "utf8").includes("is also supported inline or as a block"));

for (const number of [20, 721, 1155]) {
  const txt = fs.readFileSync(path.join(pubDir, "specs", "FRC-" + number + ".md"), "utf8");
  assert(txt.includes("`tag40`") && txt.includes("ft1..."), `FRC-${number}.md must document native tag40 (ft1...)`);
}
assert(
  fs.readFileSync(path.join(pubDir, "specs", "FRC-20.md"), "utf8").includes("0x4b0d7034") &&
  fs.readFileSync(path.join(pubDir, "specs", "FRC-20.md"), "utf8").includes("0x0983a48d"),
  "FRC-20.md must document v0.9.4 tag40 interface ID 0x4b0d7034 and transfer selector 0x0983a48d"
);
assert(
  engPages.faucet.includes("0x4b0d7034") &&
  engPages.faucet.includes("0x0983a48d") &&
  engPages.faucet.includes("tag40") &&
  engPages.faucet.includes("DaoUpgradeProxy") &&
  engPages.faucet.includes("FortitudeLiquidityPool") &&
  engPages.faucet.includes("FortitudeBugBountyProxy") &&
  engPages.faucet.includes("GrexieAuthorityRegistryProxy") &&
  engPages.faucet.includes("GrexieAdvisoryPool") &&
  engPages.faucet.includes("GrexieInvestorPool") &&
  engPages.faucet.includes("128 KiB") &&
  engPages.faucet.includes("bounty.fortitude.grexie.com") &&
  !engPages.faucet.includes("0xb03c3088") &&
  !engPages.faucet.includes("0x3b1f033a"),
  "engineering/faucet/index.html must use v0.9.5 tag40 selectors, 128 KiB cap, DaoUpgradeProxy, FortitudeLiquidityPool, FortitudeBugBountyProxy, GrexieAuthorityRegistryProxy, and Grexie pools"
);
assert(
  engPages.standards.includes("0x4b0d7034") &&
  engPages.standards.includes("tag40") &&
  engPages.standards.includes("DaoUpgradeProxy") &&
  engPages.standards.includes("FortitudeLiquidityPool") &&
  engPages.standards.includes("FortitudeBugBountyProxy") &&
  engPages.standards.includes("GrexieAuthorityRegistryProxy") &&
  engPages.standards.includes("FIP-119") &&
  engPages.standards.includes("FIP-120") &&
  engPages.standards.includes("bounty.fortitude.grexie.com") &&
  engPages.standards.includes("27.9M") &&
  engPages.standards.includes("2.1M") &&
  engPages.standards.includes("0x6f8e3f01") &&
  engPages.standards.includes("128 KiB") &&
  engPages.standards.includes("3.85M") &&
  engPages.standards.includes("GrexieAdvisoryPool") &&
  engPages.standards.includes("GrexieInvestorPool") &&
  !engPages.standards.includes("0xb03c3088") &&
  !engPages.standards.includes("8.5M") &&
  !engPages.standards.includes("850K"),
  "engineering/standards/index.html must use v0.9.5 V18 128 KiB, FIP-119 Liquidity Pool, FIP-120 Bug Bounty & Authority Registry, 27.9M/2.1M/8M/350K/500K/500K/1M, tag40 IDs, and DaoUpgradeProxy"
);
assert(
  skillMd.includes("FIP-119") &&
  skillMd.includes("FIP-120") &&
  skillMd.includes("bounty.fortitude.grexie.com") &&
  skillMd.includes("FortitudeBugBountyProxy") &&
  skillMd.includes("GrexieAuthorityRegistryProxy") &&
  skillMd.includes("27.9M") &&
  skillMd.includes("2.1M") &&
  skillMd.includes("128 KiB") &&
  skillMd.includes("350K") &&
  skillMd.includes("3.85M") &&
  skillMd.includes("G1") &&
  !skillMd.includes("10M/10y"),
  "SKILL.md must document v0.9.5 V18 (128 KiB, FIP-119, FIP-120, 27.9M/2.1M, 8M/350K/500K/500K/1M, G1-G4) without stale 10M/10y"
);
assert(
  homeHtml.includes("https://bounty.fortitude.grexie.com") &&
  homeHtml.includes("27.9M FORT") &&
  homeHtml.includes("2.1M FORT") &&
  fs.readFileSync(path.join(pubDir, "SECURITY.md"), "utf8").includes("https://bounty.fortitude.grexie.com"),
  "homepage and SECURITY.md must link https://bounty.fortitude.grexie.com and reflect FIP-120 Pool 3 70/30 split"
);
assert(
  !engPages.overview.includes("3b1f033a") && engPages.overview.includes("0983a48d"),
  "engineering/index.html CLI call example must use v0.9.5 transfer(tag40,uint256) selector 0983a48d"
);
assert(fs.readFileSync(path.join(pubDir, "specs", "FIP-111.md"), "utf8").includes("fort:fip111:appeal:v3:"));
assert(fip1559.includes("FIP-103") && fip1559.includes("strict single-payer invariant"), "FIP-1559 must document reconciled FIP-103 single-payer invariant");

// 4. Canonical 8-account / 3-custody-pool 40M FORT DAO v2 + FIP-119 Liquidity + Grexie Advisory/Investor manifest verification
const treasuries = JSON.parse(fs.readFileSync(path.join(pubDir, "specs", "FIP-101-treasuries.json"), "utf8"));
assert.equal(treasuries.schedule_version, "fip101-dao-v2");
assert.equal(treasuries.total_allocation_fort, 40_000_000);
assert.deepEqual(Object.keys(treasuries.pools).sort(), [
  "community_adoption",
  "ecosystem_grants",
  "grexie_advisory_pool",
  "grexie_investor_pool",
  "grexie_liquidity_pool",
  "grexie_treasury",
  "security_research",
  "sponsored_transactions",
]);
const poolSum = Object.values(treasuries.pools).reduce((a, p) => a + p.allocation_fort, 0);
assert.equal(poolSum, 40_000_000);
const grexiePin = treasuries.pools.grexie_treasury;
assert.equal(grexiePin.allocation_fort, 8_000_000);
assert.equal(grexiePin.initial_release_fort, 350_000);
assert.equal(treasuries.pools.grexie_liquidity_pool.allocation_fort, 500_000);
assert.equal(treasuries.pools.grexie_advisory_pool.allocation_fort, 500_000);
assert.equal(treasuries.pools.grexie_investor_pool.allocation_fort, 1_000_000);
const p3Split = treasuries.pools.security_research.fip120_host_split;
assert(p3Split, "FIP-101-treasuries.json security_research must define fip120_host_split");
assert.equal(p3Split.dao_audits_split_bps, 7000);
assert.equal(p3Split.bug_bounty_split_bps, 3000);
assert.equal(p3Split.dao_audits_allocation_fort, 4_900_000);
assert.equal(p3Split.bug_bounty_allocation_fort, 2_100_000);
assert.equal(p3Split.genesis_dao_audits_fort, 490_000);
assert.equal(p3Split.genesis_bug_bounty_fort, 210_000);
assert.equal(p3Split.genesis_bug_bounty_pre_mainnet_fort, 105_000);
assert.equal(p3Split.genesis_bug_bounty_post_mainnet_fort, 105_000);
assert.equal(grexiePin.vesting_years, 10);
assert.equal(
  crypto.createHash("sha3-256").update(grexiePin.address).digest("hex"),
  grexiePin.address_sha3_256
);
for (const value of [grexiePin.address, grexiePin.display_id, grexiePin.spend_pk, grexiePin.address_sha3_256]) {
  assert(fip101.includes(value), "FIP-101.md missing grexie_treasury pin: " + value);
}
assert(fs.existsSync(path.join(pubDir, "specs", "FIP-119.md")), "FIP-119.md must be published");
assert(fs.existsSync(path.join(pubDir, "specs", "FIP-120.md")), "FIP-120.md must be published");
assert(engPages.standards.includes('href="/specs/FIP-101-treasuries.json"'));
assert(
  engPages.standards.includes('href="/specs/FIP-115.md"') &&
  engPages.standards.includes('href="/specs/FIP-116.md"') &&
  engPages.standards.includes('href="/specs/FIP-119.md"') &&
  engPages.standards.includes('href="/specs/FIP-120.md"')
);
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
assert.equal(fixtures.frc165_interface_ids.IFRC20, "0x4b0d7034");
assert.equal(fixtures.fip4_selectors["transfer(tag40,uint256)"], "0x0983a48d");
assert.equal(fixtures.frc165_interface_ids.IFRC134Settlement_v2, "0xb198c790");
assert.equal(fixtures.frc165_interface_ids.IFRC4634_v2, "0xd01e70db");
assert.equal(fixtures.frc165_interface_ids.IFortitudeLiquidityPool, "0x6f8e3f01");
assert.equal(fixtures.active_network.max_deploy_code_bytes_v18, 131072);
assert.equal(fixtures.active_network.genesis_hash, "c75bd28546165c461e1d2d49f44cfd314a4e84cbd72f27852d20c3012bd5f5c7");
assert.equal(fixtures.active_network.allocations_root, "4f415fce0b83400ea5f98136779969e00de39e0bc4a63133177c9ebaf0995dc8");
assert.equal(fixtures.active_network.genesis_file_sha256, "7cdb41e21d4485f9b079a2ff9f309f71a708cc85409fced966609eb116d8d854");
assert.equal(fixtures.active_network.v095_genesis_contracts?.FortitudeGrantsDAO?.code_hash, "9d8d394e5be7689b06d2b5e1c95f0be132b4db63555f38043a998269e1f65006");
assert.equal(fixtures.active_network.v095_genesis_contracts?.FortitudeBugBountyPayout?.code_hash, "c8e0660bc4ede90f850ff7746280727c967d8a4b1a6ec4a3f4fe3df50a3ed20f");
assert.equal(fixtures.active_network.v095_genesis_contracts?.GrexieAuthorityRegistry?.code_hash, "8f87dcfb5bb3458775bf46404f094bfe8a15ba3e6f71f3e4d4961e588edaffe7");
assert.equal(fixtures.active_network.v095_genesis_contracts?.FortitudeLiquidityPool?.code_hash, "eb988468b3f761c4b1d80679e823c2cf080fc22c641125b26f435aa354981f5e");
assert.equal(fixtures.active_network.v095_genesis_contracts?.GrexieVestingPool?.code_hash, "0b9b7b1b6361832ff0497d22af0299a35163c0c177f8b6fbf8151f67b95999ba");
assert.equal(fixtures.active_network.live_grants_dao?.proxy_standard, "FIP-1967");
assert.equal(fixtures.active_network.live_advisory_pool?.admin_tag40, "ft1bpbohigc6fh1t8wd9njfrlaao6lpcky4k1w04xnlsmymqbb3pup75k0j7swsse");
assert.equal(fixtures.active_network.live_investor_pool?.admin_tag40, "ft1al93qwhnh1bds8r2crxpxftq9h9lr4twirbslp6rp8t1z05wi4y338yk7ij8hc");
assert.equal(fixtures.active_network.live_liquidity_pool?.address, "fort1dna0l5eg33frxtcvzlmwfxhju9qlwz55rj25a78pd4fseq9mwlmqtxfjgh");
assert.equal(fixtures.active_network.live_liquidity_pool?.issuer_tag40, "ft14byuwcpn8011ul4hgp8ri52iy5pujfy2z1ls9mkge3t14n8hp5sw28619uaoqf");
assert.equal(fixtures.active_network.mainnet_liquidity_pool?.address, "fort1tmu5mxja8grslgllewr44qfrep3jqdjmyzx64q7y4cpvrua24jtq4yvspe");
assert.equal(fixtures.active_network.mainnet_liquidity_pool?.issuer_tag40, "ft14y2nm15gv4mzs959juyrus1k0bx5zqghc2mvjdn6odrx50a91pcd0qmc7s2ern");
const fip120Fix = fixtures.active_network.fip120_constants;
assert(fip120Fix, "FIXTURES.json must define fip120_constants");
assert.equal(fip120Fix.dao_total_governed_fort, 27_900_000);
assert.equal(fip120Fix.bounty_lifetime_cap_fort, 2_100_000);
assert.equal(fip120Fix.total_genesis_float_fort, 3_850_000);
assert.equal(fip120Fix.portal_origin, "https://bounty.fortitude.grexie.com");
assert.deepEqual(fip120Fix.reward_bands_fort.pre_mainnet.critical, [2500, 5000]);
assert.equal(fip120Fix.mainnet_4134.bug_bounty_proxy, "fort1ja9y5gvgepeukplu5p9s2lwfag47m57u9erugzt69tzsswwcjtjq5a5g96");
assert.equal(fip120Fix.mainnet_4134.grexie_authority_registry_proxy, "fort12wvfpwlpfy7xt8cq4444jwk3y0xj4k5s208mrdm4hyl5a6rj7qqsdjjz5c");
assert.equal(fip120Fix.maranaia_4314.bug_bounty_proxy, "fort14u9kp22prsuqd2q6vrau5dpfpvd4du896ypn5rccmsuq9dezds5seykwre");
assert.equal(fip120Fix.maranaia_4314.grexie_authority_registry_proxy, "fort19x42eyx3wuur2sk8p5a32h8dzxva76k5nstjylprpz8jlnam8fwsqm2jm8");
assert(fs.existsSync(path.join(pubDir, "FIR1.md")), "FIR1.md must be published");

// FIP-119 policy: zero hardcoded exchange venue names anywhere across published website or vesting assets
const forbiddenVenueRe = /\b(?:okx|binance|kraken|bybit|hyperliquid)\b/i;
const scanFilesForVenues = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) scanFilesForVenues(full);
    else if (/\.(?:html|js|mjs|cjs|md|json|css)$/i.test(entry.name)) {
      const content = fs.readFileSync(full, "utf8");
      assert(!forbiddenVenueRe.test(content), `FIP-119 violation: hardcoded exchange venue found in ${path.relative(webRoot, full)}`);
    }
  }
};
scanFilesForVenues(pubDir);
scanFilesForVenues(path.join(webRoot, "vesting", "public"));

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
const chainCtxWit = fs.readFileSync(path.join(pubDir, "wit/chain-ctx.wit"), "utf8");
assert(chainCtxWit.includes("call-contract") && chainCtxWit.includes("caller-tag40") && chainCtxWit.includes("verify-tag40"));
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

// W4-M6 & v0.9.5 checks: final Maranaia Chain 4314 v0.9.5 genesis hash & tag40 parity
const newGenesisHash = "c75bd28546165c461e1d2d49f44cfd314a4e84cbd72f27852d20c3012bd5f5c7";
const rpcGettingStarted = fs.readFileSync(path.join(pubDir, "rpc/getting-started.md"), "utf8");
const deferredDoc = fs.readFileSync(path.join(forlicaDir, "deferred-execution.md"), "utf8");
const secDoc = fs.readFileSync(path.join(forlicaDir, "security-and-auditing.md"), "utf8");
const vestingChainJs = fs.readFileSync(path.join(webRoot, "vesting/public/chain.js"), "utf8");
for (const [label, text] of [
  ["FORTITUDE.md", brief],
  ["SKILL.md", skillMd],
  ["engineering/faucet/index.html", engPages.faucet],
  ["rpc/getting-started.md", rpcGettingStarted],
  ["vesting/public/chain.js", vestingChainJs],
]) {
  assert(text.includes(newGenesisHash), `${label} must use v0.9.5 Maranaia genesis hash ${newGenesisHash}`);
  assert(
    !text.includes("79c5bed5") &&
    !text.includes("fa972c8c") &&
    !text.includes("9052935d") &&
    !text.includes("c04d81db") &&
    !text.includes("1e9e7072"),
    `${label} must not contain stale genesis hash or allocations root`
  );
}
// Every static HTML page & template footer must include "Security Bounties" -> https://bounty.fortitude.grexie.com,
// and every <title> tag must exclude raw hostnames and em-dashes (—).
const allHtmlPagesAndTemplates = [
  ...Object.entries(engPages),
  ["home", homeHtml],
  ["tx", txHtml],
  ["quickstart", fs.readFileSync(path.join(pubDir, "quickstart", "index.html"), "utf8")],
  ["reader.html", fs.readFileSync(path.join(webRoot, "render", "reader.html"), "utf8")],
  ["src/blog.rs", fs.readFileSync(path.join(webRoot, "src", "blog.rs"), "utf8")],
  ["src/lib.rs", fs.readFileSync(path.join(webRoot, "src", "lib.rs"), "utf8")],
  ["vesting/public/index.html", fs.readFileSync(path.join(webRoot, "vesting", "public", "index.html"), "utf8")],
];
for (const [label, src] of allHtmlPagesAndTemplates) {
  assert(
    src.includes('<a href="https://bounty.fortitude.grexie.com">Security Bounties</a>'),
    `${label} footer must include Security Bounties link to https://bounty.fortitude.grexie.com`
  );
  for (const mTitle of src.matchAll(/<title>([^<]+)<\/title>/g)) {
    const titleVal = mTitle[1];
    assert(!/fortitude\.grexie\.com/i.test(titleVal), `${label} <title> must not contain raw hostname: ${titleVal}`);
    assert(!titleVal.includes("\u2014"), `${label} <title> must not contain em-dash: ${titleVal}`);
  }
}
for (const [label, text] of [
  ["SKILL.md", skillMd],
  ["forlica/shielded-zk-and-custody.md", custodyDoc],
  ["forlica/security-and-auditing.md", secDoc],
]) {
  assert(text.includes("forts3:"), `${label} must document forts3:`);
  assert(text.includes("1,813") || text.includes("1813"), `${label} must document 1,813 B sealed envelope`);
  assert(!text.includes("1,332") && !text.includes("1332 B"), `${label} must not use stale 1,332 B envelope size`);
}
assert(
  deferredDoc.includes("funded_from_custody") && deferredDoc.includes("100%"),
  "deferred-execution.md must document DEFERRED-001 Option 1 funded_from_custody & 100% burn"
);
assert(
  engPages.faucet.includes("2486bdae") &&
  engPages.faucet.includes("1,999,242 B") &&
  engPages.faucet.includes("4c2f15c523508dffb59af3c3183c78d28ec56125d8eb0b1569d94ee49fc6c0ec") &&
  !engPages.faucet.includes("7924d1dd") &&
  !engPages.faucet.includes("524,544"),
  "engineering/faucet/index.html must use finalized V17 2486bdae leaf VK, 4c2f15c5 fort_zk.wasm (1,999,242 B), and 262,144 L2 proof cap"
);
assert(
  brief.includes("4c2f15c523508dffb59af3c3183c78d28ec56125d8eb0b1569d94ee49fc6c0ec") &&
  brief.includes("1,999,242") &&
  brief.includes("110.92") &&
  brief.includes("100.39"),
  "FORTITUDE.md must include finalized fort_zk_wasm_sha256 (4c2f15c5, 1,999,242 bytes) and V17 FRI/LogUp constants"
);
assert(
  !/W2-M5|W4-M2|W4-M7a|8062dff4|2,016,399|30f29a77|2,010,320/.test(allEngHtml + "\n" + homeHtml),
  "public engineering/home HTML must contain zero pre-finalization placeholders or stale fort_zk hashes"
);
const readerJs = fs.readFileSync(path.join(pubDir, "reader.js"), "utf8");
assert(readerJs.includes("forts[123]:"), "reader.js must auto-link forts[123]:");
assert(txJs.includes("kem_alg"), "tx.js must read dynamic kem_alg");
const composeYml = fs.readFileSync(path.join(webRoot, "docker-compose.yml"), "utf8");
assert(composeYml.includes(`fortitude-website:${release.version}`), "docker-compose.yml tag must match release.json");
const cargoToml = fs.readFileSync(path.join(webRoot, "Cargo.toml"), "utf8");
const vestingCargoToml = fs.readFileSync(path.join(webRoot, "vesting/Cargo.toml"), "utf8");
assert(cargoToml.includes(`version = "${release.version}"`) && vestingCargoToml.includes(`version = "${release.version}"`), "Cargo manifests must match release.json");
const srcLibRs = fs.readFileSync(path.join(webRoot, "src/lib.rs"), "utf8");
const defaultCsp = srcLibRs.match(/^const DEFAULT_CSP: &str = "([^"]+)";$/m)?.[1] || "";
assert(defaultCsp && !defaultCsp.includes("rpc.testnet.fortitude.grexie.com"), "Grok NETWORK-001: stale rpc.testnet.fortitude.grexie.com must not be in DEFAULT_CSP");
assert(srcLibRs.includes('"/release.json"') && srcLibRs.includes('"/wit/"') && srcLibRs.includes("default-src 'none'; sandbox"), "src/lib.rs must serve /release.json, /wit/, and sandbox SVG CSP");
assert(!fs.existsSync(path.join(pubDir, "release.json")), "duplicate public/release.json must not exist (root release.json is canonical)");
assert(fs.readFileSync(path.join(pubDir, "quickstart", "index.html"), "utf8").includes(`libfortitude@${release.version}`), `quickstart/index.html must reference libfortitude@${release.version}`);
assert(fs.readFileSync(path.join(pubDir, "quickstart.js"), "utf8").includes(`fortitude-${ver}-linux-amd64.tar.gz`), `quickstart.js must reference ${ver} release tarballs`);
assert(econJs.includes("v0.8.3") && econJs.includes("5600"), "economics.js must include FIP-118 5,600 B and v0.8.3 prover labels");
assert(engPages.benchmarks.includes("v0.8.3") && homeHtml.includes("5.6"), "homepage and benchmarks must reflect FIP-118 +960 B/tx and v0.8.3 historical labels");
assert(rpcNotes.includes("ML-KEM-1024") && rpcNotes.includes("X25519MLKEM768"), "rpc/shielded-and-finality.md must distinguish ML-KEM-1024 from X25519MLKEM768 TLS");

// PostHog Web Analytics (no session replay, env-driven, strict CSP without unsafe-inline/blob:)
const posthogJs = fs.readFileSync(path.join(pubDir, "posthog.js"), "utf8");
const vestingPosthogJs = fs.readFileSync(path.join(webRoot, "vesting/public/posthog.js"), "utf8");
assert.equal(posthogJs, vestingPosthogJs, "public/posthog.js and vesting/public/posthog.js must match");
assert(posthogJs.includes("disable_session_recording: true"), "posthog.js must disable session recording");
assert(posthogJs.includes("disable_external_dependency_loading: true"), "posthog.js must disable external dependency loading");
assert(posthogJs.includes("disable_surveys: true"), "posthog.js must disable surveys");
assert(posthogJs.includes("enable_recording_console_log: false"), "posthog.js must disable recording console logs");
assert(posthogJs.includes('maskTextSelector: "*"'), "posthog.js must default maskTextSelector to '*'");
assert(posthogJs.includes("recordConsoleLogs: false"), "posthog.js must default recordConsoleLogs to false");
assert(posthogJs.includes("mask_all_text: true"), "posthog.js must mask all text");
assert(posthogJs.includes("mask_all_element_attributes: true"), "posthog.js must mask all element attributes");
assert(posthogJs.includes("mask_personal_data_properties: true"), "posthog.js must mask personal data properties");
assert(posthogJs.includes('defaults: "2026-08-30"'), "posthog.js must set defaults: 2026-08-30");
assert(posthogJs.includes("capture_performance: { web_vitals: true }"), "posthog.js must enable web_vitals");
assert(posthogJs.includes('person_profiles: "identified_only"'), "posthog.js must restrict person_profiles");
assert(posthogJs.includes('`${posthogHost}/static/array.js`'), "posthog.js must load array.js from posthogHost");
assert(!posthogJs.includes("us-assets.i.posthog.com") && !posthogJs.includes("us.i.posthog.com"), "posthog.js must route via POSTHOG_HOST, not hardcode posthog origins");
assert(!posthogJs.includes("$pageview") && !posthogJs.includes(".identify(") && !/phc_[A-Za-z0-9]/.test(posthogJs) && !posthogJs.includes("p.grexie.com") && !posthogJs.includes("us.posthog.com"), "posthog.js must not hardcode tokens/hosts, identify, or stack manual $pageview");

for (const envPath of [".env.example", "vesting/.env.example"]) {
  const envSrc = fs.readFileSync(path.join(webRoot, envPath), "utf8");
  assert(
    /^POSTHOG_PROJECT_TOKEN=$/m.test(envSrc) && /^POSTHOG_HOST=$/m.test(envSrc) && /^POSTHOG_UI_HOST=$/m.test(envSrc),
    `${envPath} must define empty PostHog env placeholders`
  );
}
const vestingCsp = fs.readFileSync(path.join(webRoot, "vesting/src/lib.rs"), "utf8").match(/^const VESTING_CSP: &str = "([^"]+)";$/m)?.[1] || "";
assert(defaultCsp.includes("style-src 'self' https://hello.grexie.com;"), "DEFAULT_CSP must allow https://hello.grexie.com in style-src");
assert(defaultCsp.includes("script-src 'self' https://hello.grexie.com;"), "DEFAULT_CSP must allow only 'self' and https://hello.grexie.com in script-src (L-3)");
assert(!defaultCsp.includes("script-src 'self' https://p.grexie.com"), "DEFAULT_CSP must exclude https://p.grexie.com from script-src (L-3)");
assert(defaultCsp.includes("connect-src 'self' https://rpc.testnet-maranaia.fortitude.grexie.com https://rpc.mainnet.fortitude.grexie.com https://p.grexie.com"), "DEFAULT_CSP must allow https://p.grexie.com in connect-src");
assert(defaultCsp.includes("https://hello.grexie.com") && defaultCsp.includes("wss://hello.grexie.com"), "DEFAULT_CSP must allow https://hello.grexie.com and wss://hello.grexie.com in connect-src");
assert(defaultCsp.includes("worker-src 'self' blob:;"), "DEFAULT_CSP must allow worker-src 'self' blob: for opt-in replay worker");
assert(!defaultCsp.includes("us.i.posthog.com") && !defaultCsp.includes("us-assets.i.posthog.com"), "DEFAULT_CSP must not reference direct PostHog hosts");
assert(!defaultCsp.includes("unsafe-inline") && !defaultCsp.includes("script-src 'self' https://hello.grexie.com blob:"), "DEFAULT_CSP must not allow unsafe-inline or blob: in script-src");

// WALLET-003 FULL REMEDIATION: vesting enforces strict script-src 'self' & style-src 'self' with zero third-origin scripts
assert(vestingCsp.includes("style-src 'self';"), "VESTING_CSP must enforce strict style-src 'self'");
assert(vestingCsp.includes("script-src 'self';"), "VESTING_CSP must enforce strict script-src 'self'");
assert(!vestingCsp.includes("hello.grexie.com"), "VESTING_CSP must not include hello.grexie.com");
assert(!vestingCsp.includes("p.grexie.com"), "VESTING_CSP must not include p.grexie.com");
assert(vestingCsp.includes("worker-src 'self';") && !vestingCsp.includes("blob:"), "VESTING_CSP must disallow blob: workers");
assert(!vestingCsp.includes("us.i.posthog.com") && !vestingCsp.includes("us-assets.i.posthog.com") && !vestingCsp.includes("unsafe-inline"), "VESTING_CSP must stay strict");
const vestingIndexHtml = fs.readFileSync(path.join(webRoot, "vesting/public/index.html"), "utf8");
assert(vestingIndexHtml.includes('<meta name="posthog-disable-replay" content="true">'), "vesting/public/index.html must include posthog-disable-replay meta");
assert(vestingIndexHtml.includes('<script src="/console-guard.js"></script>'), "vesting/public/index.html must load /console-guard.js early");
assert(vestingIndexHtml.includes('<script defer src="/posthog.js"></script>'), "vesting/public/index.html must include /posthog.js");
assert(!vestingIndexHtml.includes("hello.grexie.com/support.js"), "vesting/public/index.html must not load external support.js");
assert(vestingIndexHtml.includes('<a href="https://hello.grexie.com" target="_blank" rel="noopener noreferrer">Support</a>'), "vesting/public/index.html must use plain Support link");
for (const [tag] of vestingIndexHtml.matchAll(/<script\b[^>]*>/gi)) {
  const srcMatch = tag.match(/\bsrc="([^"]+)"/i);
  assert(srcMatch && srcMatch[1].startsWith("/") && !srcMatch[1].startsWith("//"), `vesting/public/index.html must have zero third-origin script tags: ${tag}`);
}
const consoleGuardJs = fs.readFileSync(path.join(pubDir, "console-guard.js"), "utf8");
assert.equal(consoleGuardJs, fs.readFileSync(path.join(webRoot, "vesting/public/console-guard.js"), "utf8"), "console-guard.js must match between main site and vesting");
for (const [label, html] of [
  ...Object.entries(engPages),
  ["home", homeHtml],
  ["quickstart", fs.readFileSync(path.join(pubDir, "quickstart", "index.html"), "utf8")],
  ["tx", txHtml],
  ["reader.html", fs.readFileSync(path.join(webRoot, "render/reader.html"), "utf8")],
]) {
  assert(html.includes('<script src="/console-guard.js"></script>'), `${label} must load /console-guard.js early`);
  assert(html.includes('<script defer src="/posthog.js"></script>'), `${label} must include /posthog.js`);
  assert(html.includes('<script defer src="https://hello.grexie.com/support.js"></script>'), `${label} must include hello.grexie.com/support.js`);
}
for (const needId of ['id="faucet-target"', 'id="faucet-output"']) {
  const tag = engPages.faucet.split("\n").find((l) => l.includes(needId)) || "";
  assert(tag.includes("ph-no-capture") && tag.includes('data-pii="true"'), `faucet ${needId} must carry ph-no-capture and data-pii="true"`);
}
const quickstartHtml = fs.readFileSync(path.join(pubDir, "quickstart", "index.html"), "utf8");
for (const needId of ['id="qs-faucet-address"', 'id="qs-faucet-output"', 'id="qs-contract-address"']) {
  const tag = quickstartHtml.split("\n").find((l) => l.includes(needId)) || "";
  assert(tag.includes("ph-no-capture") && tag.includes('data-pii="true"'), `quickstart ${needId} must carry ph-no-capture and data-pii="true"`);
}
for (const needId of ['id="tx-input"', 'id="tx-message"', 'id="tx-details"', 'id="tx-events-card"']) {
  const tag = txHtml.split("\n").find((l) => l.includes(needId)) || "";
  assert(tag.includes("ph-no-capture") && tag.includes('data-pii="true"'), `/tx/ ${needId} must carry ph-no-capture and data-pii="true"`);
}
{
  // Console guard idempotency + PII/secret scrubbing + diagnostic preservation
  const calls = [];
  const fakeConsole = {
    log: (...a) => calls.push(["log", ...a]),
    info: (...a) => calls.push(["info", ...a]),
    debug: (...a) => calls.push(["debug", ...a]),
    warn: (...a) => calls.push(["warn", ...a]),
    error: (...a) => calls.push(["error", ...a]),
  };
  const g = { console: fakeConsole, URL, globalThis: {} };
  g.globalThis = g;
  vm.runInNewContext(consoleGuardJs, g);
  const firstErrorWrapper = fakeConsole.error;
  vm.runInNewContext(consoleGuardJs, g);
  assert.equal(fakeConsole.error, firstErrorWrapper, "console-guard.js must be idempotent");

  const causeErr = new TypeError("failed https://alice:s3cr3t@rpc.example.com/tx/" + "a".repeat(64) + "?token=xyz#wc:topic1@2");
  const outerErr = new Error("user alice@example.com phone 415-555-0199 IP 10.20.30.40 ssn 123-45-6789 card 4111-2222-3333-4444 forts3:" + "b".repeat(30));
  outerErr.cause = causeErr;
  outerErr.code = -32005;
  outerErr.status = 502;
  outerErr.method = "fort_sendRawTransaction";
  outerErr.address = "fort1secretaddress12345678901234567890";
  const cyc = { ok: true, status: 400, secret: "my-secret", jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig12345", wallet: "0x" + "c".repeat(40) };
  cyc.self = cyc;
  fakeConsole.error("[fortitude:faucet] claim failed", outerErr, cyc);
  assert.equal(calls.length, 1);
  const [lvl, tag, errOut, metaOut] = calls[0];
  assert.equal(lvl, "error");
  assert.equal(tag, "[fortitude:faucet] claim failed");
  assert.equal(errOut.name, "Error");
  assert.equal(errOut.code, -32005);
  assert.equal(errOut.status, 502);
  assert.equal(errOut.method, "fort_sendRawTransaction");
  assert.equal(errOut.address, "[redacted]");
  assert(typeof errOut.stack === "string" && errOut.stack.includes("claims.cjs"), "Error stack frames preserved");
  assert(!/alice@example\.com|415-555-0199|10\.20\.30\.40|123-45-6789|4111-2222|forts3:|s3cr3t|xyz|wc:topic|fort1secret/i.test(JSON.stringify(calls[0])), "console-guard leaked PII/secret");
  assert(errOut.cause.message.includes("https://rpc.example.com/tx/[redacted]?token=[redacted]"), `redacted URL path lost: ${errOut.cause.message}`);
  assert.equal(metaOut.status, 400);
  assert.equal(metaOut.secret, "[redacted]");
  assert.equal(metaOut.jwt, "[redacted]");
  assert.equal(metaOut.wallet, "[redacted]");
  assert.equal(metaOut.self, "[circular]");
}
{
  // No-op when meta tags are unset; support bridge is frozen & returns unsupported cleanly
  let appended = [];
  const winUnset = {};
  const docUnset = { querySelector: () => null, createElement: () => ({ addEventListener() {} }), head: { appendChild: (el) => appended.push(el) } };
  vm.runInNewContext(posthogJs, { document: docUnset, window: winUnset, URL, URLSearchParams });
  assert.equal(appended.length, 0, "posthog.js must be a clean no-op when unconfigured");
  assert.equal(Object.isFrozen(winUnset.__grexieSupportReplay), true, "__grexieSupportReplay must be frozen");
  assert.deepEqual({ ...winUnset.__grexieSupportReplay.optInSessionReplay() }, {
    supported: false,
    active: false,
    sessionId: null,
    replayUrl: null,
  });
  assert.equal(winUnset.__grexieSupportReplay.isSessionReplayActive(), false);
  assert.equal(winUnset.__grexieSupportReplay.getSessionId(), null);

  // Initializes cleanly with exact config + session_recording opt-in readiness + frozen bridge + before_send scrubber
  appended = [];
  let initCalls = [];
  let recStarted = false;
  let startArgs = null;
  const win = {
    posthog: {
      init: (t, cfg) => initCalls.push([t, cfg]),
      startSessionRecording: (opts) => { startArgs = opts; recStarted = true; },
      stopSessionRecording: () => { recStarted = false; },
      sessionRecordingStarted: () => recStarted,
      get_session_id: () => "sess_123",
      get_session_replay_url: () => "https://us.posthog.com/project/1/replay/sess_123",
    },
  };
  const docSet = {
    querySelector: (sel) => {
      if (sel.includes("posthog-token")) return { getAttribute: () => "phc_test_token_123" };
      if (sel.includes("posthog-ui-host")) return { getAttribute: () => "https://us.posthog.com" };
      if (sel.includes("posthog-host")) return { getAttribute: () => "https://p.grexie.com" };
      return null;
    },
    createElement: () => ({ listeners: {}, addEventListener(ev, fn) { this.listeners[ev] = fn; } }),
    head: { appendChild: (el) => appended.push(el) },
  };
  vm.runInNewContext(posthogJs, { document: docSet, window: win, URL, URLSearchParams });
  assert.equal(appended.length, 1);
  assert.equal(appended[0].src, "https://p.grexie.com/static/array.js");
  appended[0].listeners.load();
  assert.equal(initCalls.length, 1);
  const [initTok, initCfg] = initCalls[0];
  assert.equal(initTok, "phc_test_token_123");
  assert.equal(initCfg.api_host, "https://p.grexie.com");
  assert.equal(initCfg.ui_host, "https://us.posthog.com");
  assert.equal(initCfg.defaults, "2026-08-30");
  assert.equal(initCfg.disable_session_recording, true);
  assert.equal(initCfg.disable_external_dependency_loading, true);
  assert.equal(initCfg.disable_surveys, true);
  assert.equal(initCfg.enable_recording_console_log, false);
  assert.equal(initCfg.capture_performance?.web_vitals, true);
  assert.equal(initCfg.person_profiles, "identified_only");
  assert.equal(typeof initCfg.person_profiles, "string");
  assert.equal(initCfg.mask_all_text, true);
  assert.equal(initCfg.mask_all_element_attributes, true);
  assert.equal(initCfg.mask_personal_data_properties, true);
  assert.equal(typeof initCfg.before_send, "function");

  const sr = initCfg.session_recording;
  assert.equal(sr.maskAllInputs, true);
  assert(sr.blockSelector.includes(".ph-no-capture") && sr.blockSelector.includes("[data-pii]") && sr.blockSelector.includes("[data-qr]"));
  assert.equal(sr.maskTextSelector, "*");
  assert.equal(sr.recordConsoleLogs, false);
  assert.equal(sr.recordHeaders, false);
  assert.equal(sr.recordBody, false);
  assert.equal(sr.recordCrossOriginIframes, false);
  assert.equal(sr.maskTextFn("sent to alice@example.com forts3:" + "z".repeat(25)), "sent to [redacted-email] [redacted-address]");
  assert.equal(sr.maskAttributeFn("data-wallet", "fort1xyz"), "[redacted]");
  assert.equal(sr.maskAttributeFn("href", "https://fortitude.grexie.com/tx/" + "a".repeat(64) + "?token=1#frag"), "https://fortitude.grexie.com/tx/[redacted-hash]");
  const netReq = sr.maskCapturedNetworkRequestFn({
    isInitial: true,
    name: "https://fortitude.grexie.com/forts3:secret1234567890123456?utm_source=x&secret=y#hash",
    requestHeaders: { Authorization: "Bearer secret" },
    responseBody: "{\"secret\":1}",
  });
  assert.equal(netReq.name, "https://fortitude.grexie.com/[redacted-address]?utm_source=x");
  assert.equal(netReq.requestHeaders, undefined);
  assert.equal(netReq.responseBody, undefined);

  assert.equal(win.__grexieSupportReplay.isSessionReplayActive(), false);
  const optRes = win.__grexieSupportReplay.optInSessionReplay();
  assert.deepEqual({ ...startArgs }, { sampling: true, linked_flag: true, url_trigger: true, event_trigger: true });
  assert.deepEqual({ ...optRes }, {
    supported: true,
    active: true,
    sessionId: "sess_123",
    replayUrl: "https://us.posthog.com/project/1/replay/sess_123",
  });
  assert.equal(win.__grexieSupportReplay.getSessionId(), "sess_123");
  win.__grexieSupportReplay.optOutSessionReplay();
  assert.equal(win.__grexieSupportReplay.isSessionReplayActive(), false);

  const scrubbed = initCfg.before_send({
    event: "$pageview",
    properties: {
      token: "phc_test_token_123",
      $raw_user_agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      $session_id: "019b72a1-2345-7678-9012-345678901234",
      utm_source: "aads",
      utm_medium: "text",
      utm_campaign: "test1",
      $session_entry_utm_source: "aads",
      $session_entry_utm_campaign: "test1",
      $session_entry_url: "https://fortitude.grexie.com/?utm_source=aads&utm_medium=text&utm_campaign=test1&secret=drop",
      $current_url: "https://fortitude.grexie.com/tx/" + "a".repeat(64) + "?utm_source=docs&address=fort1secretaddr12345678901234567890&token=secret#wc:123@2?symKey=abc",
      $pathname: "/wallet/fort1qqqqqqqqqqqqqqqqqqqqqqqqqqq/0x1234567890abcdef1234/550e8400-e29b-41d4-a716-446655440000",
      $referrer: "https://vesting.fortitude.grexie.com/forts3:secretKeyMaterial123456789012345?network=maranaia&secret=leak#frag",
      $initial_referrer: "https://example.com/cb?code=oauthsecret&utm_medium=web#hash",
      $prev_pageview_pathname: "/engineering/faucet/?tab=claims&gist=abc",
      $elements: [{ tag_name: "button", $el_text: "Secret Balance", attr__value: "fort1abc", text: "raw" }],
      note: "user alice@example.com from 192.168.1.42 / 2001:0db8:85a3:0000:0000:8a2e:0370:7334 sent forts3:" + "x".repeat(30) + " wc:topic123@2?relay=foo Bearer tok_abc.123 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig12345 phc_AbCdEfGhIjKlMnOpQrStUvWxYz 0x" + "f".repeat(40),
    },
  });
  const p = scrubbed.properties;
  assert.equal(p.token, "phc_test_token_123", "before_send must preserve configured project token");
  assert.equal(p.$raw_user_agent, "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "before_send must preserve $raw_user_agent");
  assert.equal(p.utm_source, "aads");
  assert.equal(p.utm_medium, "text");
  assert.equal(p.utm_campaign, "test1");
  assert.equal(p.$session_entry_utm_source, "aads");
  assert.equal(p.$session_entry_utm_campaign, "test1");
  assert.equal(p.$session_entry_url, "https://fortitude.grexie.com/?utm_source=aads&utm_medium=text&utm_campaign=test1");
  assert.equal(p.$current_url, "https://fortitude.grexie.com/tx/[redacted-hash]?utm_source=docs");
  assert.equal(p.$pathname, "/wallet/[redacted-address]/[redacted-hex]/[redacted-uuid]");
  assert.equal(p.$referrer, "https://vesting.fortitude.grexie.com/[redacted-address]?network=maranaia");
  assert.equal(p.$initial_referrer, "https://example.com/cb?utm_medium=web");
  assert.equal(p.$prev_pageview_pathname, "/engineering/faucet/?tab=claims");
  assert.equal(p.$elements[0].$el_text, undefined);
  assert.equal(p.$elements[0].attr__value, undefined);
  assert.equal(p.$elements[0].text, undefined);
  assert(!/alice@example\.com|192\.168\.1\.42|2001:0db8|forts3:|wc:topic|tok_abc|eyJhbGci|phc_AbCd|0xffffff/i.test(p.note), `secret leaked in scrubbed note: ${p.note}`);

  // Outbound click and support chat open custom events (category only, no URL/PII)
  // Also verifies DOCS-004: loading reader.js BEFORE posthog.js must NOT block outbound_click or support_chat_open
  // and must NOT double-open GrexieSupport on [contact] clicks!
  const captured = [];
  const docClickHandlers = [];
  const winHandlers = {};
  const appended2 = [];
  let openNewChatCalls = 0;
  const win2 = {
    location: { href: "https://fortitude.grexie.com/?utm_source=aads&utm_campaign=test1", hostname: "fortitude.grexie.com", pathname: "/" },
    addEventListener: (ev, fn) => { winHandlers[ev] = fn; },
    GrexieSupport: {
      openNewChat: () => {
        openNewChatCalls++;
        if (winHandlers["grexie-support:open"]) winHandlers["grexie-support:open"]();
      },
    },
    posthog: {
      init: () => {},
      capture: (ev, props, opts) => captured.push({ ev, props, opts }),
    },
  };
  const doc2 = {
    documentElement: { scrollHeight: 1000 },
    querySelector: (sel) => {
      if (sel.includes("posthog-token")) return { getAttribute: () => "phc_test_token_12345678901234567890" };
      if (sel.includes("posthog-host")) return { getAttribute: () => "https://p.grexie.com" };
      return null;
    },
    querySelectorAll: () => [],
    getElementById: () => null,
    addEventListener: (ev, fn) => { if (ev === "click") docClickHandlers.push(fn); },
    createElement: () => ({ listeners: {}, addEventListener(ev, fn) { this.listeners[ev] = fn; } }),
    head: { appendChild: (el) => appended2.push(el) },
  };
  const sharedSandbox = {
    document: doc2,
    window: win2,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    requestAnimationFrame() {},
    innerHeight: 800,
    scrollY: 0,
    URL,
    URLSearchParams,
    Date,
  };
  // Load reader.js FIRST, then posthog.js (exact script order on /specs/, /forlica/, /rpc/, /blog/)
  vm.runInNewContext(readerJs, sharedSandbox);
  vm.runInNewContext(posthogJs, sharedSandbox);
  appended2[0].listeners.load();
  const dispatchClick = (evObj) => {
    for (const h of docClickHandlers) h(evObj);
  };
  for (const [href, expected] of [
    ["https://fortscan.grexie.com/tx/0xabc", "fortscan"],
    ["https://honeypot.grexie.com/", "honeypot"],
    ["https://grants.fortitude.grexie.com/proposals", "grants"],
    ["https://vesting.fortitude.grexie.com/", "vesting"],
    ["/engineering/faucet/", "faucet"],
    ["https://github.com/grexie/fortitude", "github"],
  ]) {
    dispatchClick({
      target: {
        closest: (sel) => (sel === "a[href]" ? { getAttribute: () => href } : null),
      },
      preventDefault() {},
    });
    const last = captured[captured.length - 1];
    assert.equal(last.ev, "outbound_click");
    assert.deepEqual({ ...last.props }, { target: expected });
    assert.equal(last.opts?.transport, "sendBeacon");
  }
  const beforeChat = captured.length;
  dispatchClick({
    target: {
      closest: (sel) => (sel.includes("data-grexie-support-action") ? {} : null),
    },
    preventDefault() {},
  });
  assert.equal(openNewChatCalls, 1, "GrexieSupport.openNewChat must be invoked exactly once when both reader.js and posthog.js are loaded");
  assert.equal(captured.length, beforeChat + 1, "support_chat_open must fire once (deduped across click + open event)");
  assert.equal(captured[captured.length - 1].ev, "support_chat_open");

  // WALLET-003: vesting host or posthog-disable-replay meta disables replay bridge & external PostHog script loading
  for (const [desc, host, hasMeta] of [
    ["vesting hostname", "vesting.fortitude.grexie.com", false],
    ["posthog-disable-replay meta", "preview.example.com", true],
  ]) {
    const vestAppended = [];
    const vestWin = { location: { hostname: host, href: `https://${host}/`, pathname: "/" } };
    const vestDoc = {
      querySelector: (sel) => {
        if (hasMeta && sel.includes("posthog-disable-replay")) return { getAttribute: () => "true" };
        if (sel.includes("posthog-token")) return { getAttribute: () => "phc_vesting_blocked_123" };
        if (sel.includes("posthog-host")) return { getAttribute: () => "https://p.grexie.com" };
        return null;
      },
      createElement: () => ({ addEventListener() {} }),
      head: { appendChild: (el) => vestAppended.push(el) },
    };
    vm.runInNewContext(posthogJs, { document: vestDoc, window: vestWin, URL, URLSearchParams });
    assert.equal(vestWin.__grexieSupportReplay, undefined, `${desc} must disable window.__grexieSupportReplay`);
    assert.equal(vestAppended.length, 0, `${desc} must not load external PostHog array.js script`);
  }
}

console.log(`claims.cjs PASS (${ver}, chain=${chain}, proto=${proto}, script=${m[1]}, style=${style[1]}, fip106=${fip106Hash.slice(0, 12)})`);
