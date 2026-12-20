/* Tracked public claim & spec consistency check for fortitude-website (A05, A16, A17). */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

const pubDir = path.join(__dirname, "..", "public");
const html = fs.readFileSync(path.join(pubDir, "index.html"), "utf8");
const brief = fs.readFileSync(path.join(pubDir, "FORTITUDE.md"), "utf8");
const fip104 = fs.readFileSync(path.join(pubDir, "specs", "FIP-104.md"), "utf8");
const fip106 = fs.readFileSync(path.join(pubDir, "specs", "FIP-106.md"));
const fip107 = fs.readFileSync(path.join(pubDir, "specs", "FIP-107.md"), "utf8");
const fip110 = fs.readFileSync(path.join(pubDir, "specs", "FIP-110.md"), "utf8");

// 1. Content-hashed app script matches exact SHA-256 prefix
const m = html.match(/src="\/(app\.([a-f0-9]+)\.js)"/);
assert(m, "missing hashed app script reference");
const jsHash = crypto.createHash("sha256").update(fs.readFileSync(path.join(pubDir, m[1]))).digest("hex");
assert(jsHash.startsWith(m[2]), `script hash prefix mismatch: ${jsHash} vs ${m[2]}`);

// 2. Qualified privacy & demo claims (A05)
assert(!html.includes("eliminates transaction graph correlation"), "unqualified correlation claim found");
assert(!html.includes("statistically independent and identical in size"), "unqualified demo equality claim found");
assert(!brief.includes("Live testnet **`v0.4.1`**"), "stale v0.4.1 status note found in FORTITUDE.md");
assert(brief.includes("v0.4.3") && brief.includes("Protocol V6"), "FORTITUDE.md must state v0.4.3 / Protocol V6");
assert(html.includes("v0.4.3") && html.includes("Protocol V6"), "index.html must state v0.4.3 / Protocol V6");

// 3. Frozen V5 dust total (A16) and pinned FIP-106 SHA-256 in FIP-107
assert(fip104.includes("260,622,330"), "FIP-104 must state 260,622,330 frozen V5 dust");
assert(fip110.includes("260,622,330"), "FIP-110 must state 260,622,330 frozen V5 dust");
const fip106Hash = crypto.createHash("sha256").update(fip106).digest("hex");
assert(fip107.includes(fip106Hash), "FIP-107 must reference exact SHA-256 of FIP-106.md");

console.log("claims.cjs PASS:", { script: m[1], fip106Hash });
