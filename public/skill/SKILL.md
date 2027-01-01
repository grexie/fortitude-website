---
name: fortitude
description: Fortitude (FORT) ecosystem skill for AI agents — links all Fortitude skills and MCP servers (Fortscan, Honeypot Wallet, Fortitude Grants DAO, Bug Bounty Portal, FIP/FRC standards, Forlica reference, RPC docs, Treasury Vesting), details assisting users with Maranaia Testnet faucet claims, and provides comprehensive Forlica smart contract auditing and security best practices.
---

# Fortitude Ecosystem — Agent Skill

Welcome to the **Fortitude (`FORT`)** post-quantum, privacy-by-default Layer 1 blockchain ecosystem (**`v0.9.5`**, Protocol V18 Chained HotStuff BFT, deterministic integer-only public open-source [Solid](https://github.com/grexie/solid) WASI Preview 2 VM, **`forc >= 0.9.5`**, GitHub Release binaries for `linux-amd64`, `linux-arm64`, `darwin-arm64` + `SHA256SUMS.txt`, and `ghcr.io/grexie/fortitude:v0.9.5`).

This skill is the single entry point for AI agents helping users **build, audit, deploy, verify, fund on testnet, govern, and transact** across Fortitude. Always load the specific sub-skill below for the service you are interacting with, and **strictly obey the Zero-Custody rule**: agents never ask for, store, handle, or sign with user private keys, spend keys, viewing keys, `fortk1:` tokens, or BIP-39 recovery phrases.

---

## 1. Ecosystem Skills & MCP Directory

| Domain | Purpose | Agent Skill (`SKILL.md`) | MCP Server Endpoint | Auth Model |
|---|---|---|---|---|
| **Fortitude Protocol (Hub)** | Ecosystem guide, faucet help, Forlica auditing, standards index | `https://fortitude.grexie.com/skill/SKILL.md` | *(Read docs/specs & RPC directly)* | Public |
| **Fortscan Explorer** | Blocks, txs, verified contracts, `forc`/`fort` verify, temp CLI API keys (max 2, ≤30m), staged Honeypot deploy intents | `https://fortscan.grexie.com/skill/SKILL.md` | `https://fortscan.grexie.com/mcp` | Passkey OAuth 2.1 + PKCE S256 |
| **Honeypot Wallet** | Zero-custody lookup of configured accounts (`fort1...`, `forts3:...`, `0x...`) & Passkey-gated deep links for sends, calls, deploys | `https://honeypot.grexie.com/skill/SKILL.md` | `https://honeypot.grexie.com/mcp` | Passkey OAuth 2.1 + PKCE S256 |
| **Fortitude Grants DAO** | Scan/filter on-chain `27.9M FORT` grant proposals across 4 pools (`15M/6M/4.9M Audits/2M`, auto-claimed via `FORT101V`, smart-contract grant splits `submitProposalWithSplit`, voluntary `k == 8` `GOV_TOP_UP_BOUNTY`), inspect reputation, draft prefilled grant applications & vote links (hardened `v0.9.5` `G1`–`G4`: universal `> 1/3` public veto on proposals, `7d`-timelocked Grexie bootstrap actions `G1` via live `GrexieAuthorityRegistry`, and Tier 4 `DaoUpgradeProxy` upgrades with `30d` Mainnet / `1h` Maranaia timelock; DAO-vote bug bounties removed under `FIP-120`; `v0.9.5` visible ballots, commit-reveal targeted `v1.0.0`) | `https://grants.fortitude.grexie.com/skill/SKILL.md` | `https://grants.fortitude.grexie.com/mcp` | Public read / Honeypot Passkey deep-link writes |
| **Fortitude Bug Bounty (`FIP-120`)** | Responsible-disclosure portal for the dedicated `2.1M FORT` (`30%` of Pool 3 host split: `210K` genesis [`105K` pre-mainnet + `105K` post-mainnet] + `94.5K/yr`, zero DAO control) program: anonymous passkey auth (zero PRF wallet linkage, `0 FORT` fee/stake), double-layer PQ (`ML-KEM-1024+X25519`) + DB encryption, `BlockTSA` Base Mainnet `8453` pre-mainnet timestamping, `÷ 10` severity reward schedule (`2,500–5,000 FORT` Critical; `800–2,000` High; `200–600` pre / `100–300` post Medium; `40–150` pre / `20–75` post Low; `10–20` pre / `0` post Info; discretionary tips `<= 5,000 FORT`), and Researcher/Admin MCP | `https://fortitude.grexie.com/specs/FIP-120.md` | `https://bounty.fortitude.grexie.com/mcp` | OAuth 2.1 PKCE / Device Flow (30d scoped tokens) |
| **FIP & FRC Standards** | Complete catalog of EIP/ERC equivalents (`FIP-4`, `FIP-100..120`, `FIP-1967`, `FIP-4337`, `FRC-20/34/134/135/165/721/734/1155/3455/2634/4626/4634`) | `https://fortitude.grexie.com/specs/README.md` | *(Markdown at `*.md` / `?raw=1`)* | Public |
| **Forlica, Solidity & Auditing** | `.for` & `.sol` compiler (`forc >= 0.9.5`, Protocol `V18` `128 KiB` deploy cap), `FIP-117` `defer(...)`, inline Yul assembly → Solid IR, EVM↔Fortitude differences, ZK circuits (`FTL2ST02`, `262,144 B` cap), `FIP-115` custody (`custody.emitSealedOutput`, `1,813 B` `ML-KEM-1024`), security & auditing guide | `https://fortitude.grexie.com/forlica/README.md` · `https://fortitude.grexie.com/forlica/solidity-and-assembly.md` · `https://fortitude.grexie.com/forlica/security-and-auditing.md` | *(Markdown at `*.md` / `?raw=1`)* | Public |
| **JSON-RPC / REST / WS** | Node API reference, historical state queries, BFT finality certificates, archive & prover ops | `https://fortitude.grexie.com/rpc/README.md` | `https://rpc.testnet-maranaia.fortitude.grexie.com/rpc` | Public (40 RPS) / API key |
| **Treasury Vesting & Liquidity Portal** | Public `FIP-101` / `FIP-116` / `FIP-119` / `FIP-120` `40M FORT` genesis vesting & custody (`8M` Grexie Dev w/ `350K` Block-0 + `7.65M` 10y linear via `GrexieAuthorityRegistryProxy`, `500K` `FIP-119` Genesis Liquidity Pool w/ mandatory 4-field public disclosure, `500K` Advisory `4y`, `1M` Investor `180d`, `27.9M/20y` Grants DAO `15M/6M/4.9M Audits/2M` + `2.1M/20y` `FIP-120` Bug Bounty Proxy auto-claimed via `FORT101V`; `3.85M` genesis float) | `https://vesting.fortitude.grexie.com` | *(Read-only UI + Honeypot bridge)* | Honeypot Passkey |

### Quick MCP Client Configuration

```json
{
  "mcpServers": {
    "fortscan": {
      "url": "https://fortscan.grexie.com/mcp"
    },
    "honeypot": {
      "url": "https://honeypot.grexie.com/mcp"
    },
    "fortitude-grants": {
      "url": "https://grants.fortitude.grexie.com/mcp"
    },
    "fortitude-bounty": {
      "url": "https://bounty.fortitude.grexie.com/mcp"
    }
  }
}
```

- **Fortscan** and **Honeypot** advertise RFC 9728 / RFC 8414 / RFC 7591 OAuth 2.1 metadata on `401 WWW-Authenticate` and open a browser **Passkey consent ceremony** (zero passwords, zero private keys exposed to the agent).
- **Fortitude Grants DAO** accepts direct JSON-RPC 2.0 `POST https://grants.fortitude.grexie.com/mcp` calls immediately and defers every on-chain mutation (`submitProposal`, `castVote`) to a prefilled portal/Honeypot Passkey signing link.

---

## 2. Canonical Networks & Live Endpoints

| Network | Chain ID | Status | Public RPC Endpoint | Explorer |
|---|---|---|---|---|
| **Fortitude Maranaia Testnet** | `4314` | **Live (`v0.9.5`, Protocol V18 BFT)** | `https://rpc.testnet-maranaia.fortitude.grexie.com` | `https://fortscan.grexie.com/testnet-maranaia` |
| **Fortitude Mainnet** | `4134` | Coming Soon (Scheduled after `v0.9.x` external audits) | `https://rpc.mainnet.fortitude.grexie.com` | `https://fortscan.grexie.com/mainnet` |

- **Maranaia Genesis Hash (`Chain 4314`):** `c75bd28546165c461e1d2d49f44cfd314a4e84cbd72f27852d20c3012bd5f5c7` (`allocations_root`: `4f415fce0b83400ea5f98136779969e00de39e0bc4a63133177c9ebaf0995dc8`, `maranaia-v0.9.5.json` SHA-256: `7cdb41e21d4485f9b079a2ff9f309f71a708cc85409fced966609eb116d8d854`)
- **Testnet `tFRC20` Faucet Contract (`FRC-20`):** `fort16pjddt6qg889d0cfch0mt4vhzn0ztzs0yt0g44wq44960fucq58sjp2lkz` (live Maranaia deployment, `IFRC20 = 0x4b0d7034`, `transfer(tag40,uint256) = 0x0983a48d`, `faucetDrip(tag40) = 0xa731138a`)
- **Live Testnet `FortitudeGrantsDAO` Proxy (`v0.9.5`, `FIP-1967` `DaoUpgradeProxy`, `27.9M FORT` across `15M/6M/4.9M Audits/2M`, `G1`–`G4` hardened w/ `> 1/3` public veto on `7d` bootstrap actions & `30d` Mainnet / `1h` Maranaia upgrades):** `fort1y58r73t770q4scmjg5mr68p0gdes5qm9xvm8nwxk8cdfu7a6w4eq7a4f3h` → implementation `fort1rfxt8h372nyfnrt8r80hx9r2t24qhvtjxmst2f5zzm8l0muzx8wq860xnh`
- **Block-0 `FIP-120` Bug Bounty Proxy (`FortitudeBugBountyProxy`, `2.1M FORT` = `30%` Pool `3` host split: `210K` genesis [`105K` pre-mainnet + `105K` post-mainnet] + `94.5K/yr`, zero DAO control; Portal `https://bounty.fortitude.grexie.com`):** Maranaia `4314` `fort14u9kp22prsuqd2q6vrau5dpfpvd4du896ypn5rccmsuq9dezds5seykwre` (impl `fort17l9pk77rs30t2y58swqrnnjrhapkyrag0mr6mq0s908z74fqg60qxz820d`) · Mainnet `4134` `fort1ja9y5gvgepeukplu5p9s2lwfag47m57u9erugzt69tzsswwcjtjq5a5g96` (impl `fort16eyvwl9lhvmdnl4ztjfj2qa6yjg925yednuhh45t95nlntqd533q5d6dfz`)
- **Block-0 `FIP-120` Authority Registry (`GrexieAuthorityRegistryProxy`, `1`-of-`3` normal `30d`/`1h` & `2`-of-`3` emergency `48h`/`10m` native `tag40` recovery multisig across all 6 Grexie genesis surfaces including live Role `0` destination):** Maranaia `4314` `fort19x42eyx3wuur2sk8p5a32h8dzxva76k5nstjylprpz8jlnam8fwsqm2jm8` (impl `fort1cymlyvmhlpv65tmzx3vshz9fzckf6v5whxz83lreyqxqu5lgj4xsyj203n`) · Mainnet `4134` `fort12wvfpwlpfy7xt8cq4444jwk3y0xj4k5s208mrdm4hyl5a6rj7qqsdjjz5c` (impl `fort1dmhsazg9t3hau5z5tdea0z3r7ewrnkfrg3lz0xw4pv0p2q4skyps4zc4d3`)
- **Live Testnet `FIP-119` Genesis Liquidity Pool (`FortitudeLiquidityPool`, `500K FORT`, immutable, mandatory 4-field public disclosure):** Maranaia `4314` `fort1dna0l5eg33frxtcvzlmwfxhju9qlwz55rj25a78pd4fseq9mwlmqtxfjgh` · Mainnet `4134` `fort1tmu5mxja8grslgllewr44qfrep3jqdjmyzx64q7y4cpvrua24jtq4yvspe`
- **Live Testnet Grexie Advisory & Investor Pools (`v0.9.5`, `GrexieVestingPool`):** Advisory (`500K FORT`, `4y`, revocable unvested) `fort1gwf3n5e83anvjfshezm6emh8lvye54acydph3plw5q08v8q6gasqzww66g` · Investor (`1M FORT`, `180d`, irrevocable) `fort12gnftuytx3x4ktqynkrmavq7chvpa3jpe7ceqwc0lssvcyre5d0s5arcxu`
- **Pinned Fixtures & Prover Hashes:** `https://fortitude.grexie.com/specs/FIXTURES.json`

---

## 3. Assisting Users with Maranaia Testnet Faucet Tokens

When a user needs free test tokens on **Maranaia Testnet (`Chain 4314`)** to test shielded transfers, deploy/invoke Forlica contracts, or interact with dApps, guide them through the **GitHub OAuth verified faucet (`github-oauth-v1`)** — either via web login or terminal GitHub Device Flow (legacy GitHub Gist verification is retired; nothing is posted publicly to the user's GitHub account).

### Faucet Quotas & Rules
- **Web Faucet UI:** `https://fortitude.grexie.com/engineering/faucet/` (and inline on `https://fortitude.grexie.com/quickstart`, plus `Faucet +0.5 FORT` / `Faucet +tFRC20` inside `https://honeypot.grexie.com/`).
- **RPC Endpoints:**
  - Status & policy check: `GET https://rpc.testnet-maranaia.fortitude.grexie.com/faucet/info`
  - OAuth & Device Flow claim: `POST https://rpc.testnet-maranaia.fortitude.grexie.com/faucet`
- **Daily Allowance (per verified GitHub account, independent 24-hour timers across all wallets):**
  - **Shielded Native `FORT` (`FORT_SHIELDED`):** `0.5 FORT` (`500000000000000000` atomic units) — requires the user's **`forts3:...`** (`FIP-118` `ML-KEM-1024`, 2,147-char) shielded payment address (legacy `forts1:`/`forts2:` addresses are rejected on Protocol V17+).
  - **Testnet `FRC-20` (`FRC20`, `tFRC20`):** `10 tFRC20` (`10000000000000000000` atomic units) — requires the user's 65-character contract+chain-checksummed `ft1...` Base36 `tag40` (or legacy 64-hex raw tag) for `tFRC20` (`fort16pjddt6qg889d0cfch0mt4vhzn0ztzs0yt0g44wq44960fucq58sjp2lkz`, via `transfer(tag40,uint256)` `0x0983a48d` on `POST /faucet` when RPC `frc20_enabled` is `true`).
- **Privacy & Ethics Rules:** Signing in with GitHub requests **no write scopes** and posts nothing publicly; the faucet reads only the user's public numeric GitHub user ID (stored solely as a keyed hash) and immediately revokes the single-use OAuth token after verification. Test `FORT` and `tFRC20` are free and have **no cash value**. Agents MUST NOT attempt to farm or bypass the 24-hour GitHub rate limit across multiple/automated accounts.

### Step-by-Step Agent-Assisted Faucet Workflow (`github-oauth-v1`)

1. **Obtain the user's public receiving address (never private keys):**
   - If the **Honeypot MCP** is connected, call `honeypot_get_active_account` (or `honeypot_list_accounts`) to read the user's active **`forts3:...`** shielded payment address.
   - Otherwise, ask the user to open `https://honeypot.grexie.com/` (or run `fort wallet-init`), select **Fortitude Maranaia (`Chain 4314`)**, and copy their `forts3:...` address.
   - *(Optional)* Verify the faucet is live first:
     ```bash
     curl -fsS https://rpc.testnet-maranaia.fortitude.grexie.com/faucet/info
     ```
     Expect `"enabled": true`, `"verification": "github-oauth-v1"`, `"chain_id": 4314`, and `"github_oauth_client_id"`.

2. **Option A — Browser GitHub OAuth Login (simplest for interactive users):**
   - Direct the user to `https://fortitude.grexie.com/engineering/faucet/` (or `https://fortitude.grexie.com/quickstart`), paste their `forts3:...` address (or `ft1...` Base36 `tag40` for `tFRC20`), and click **Sign in with GitHub**.
   - The browser redirects to `https://github.com/login/oauth/authorize` (no write scopes), returns with a single-use `code`, and submits `POST /faucet` automatically.

3. **Option B — Terminal / Agent GitHub Device Flow (`github_device_start`):**
   - Start a GitHub Device Flow challenge bound to the user's target address:
     - For **0.5 shielded FORT**:
       ```bash
       curl -fsS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/faucet \
         -H 'Content-Type: application/json' \
         -d '{
           "asset": "FORT_SHIELDED",
           "address": "forts3:...",
           "github_device_start": true
         }'
       ```
     - For **10 tFRC20**:
       ```bash
       curl -fsS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/faucet \
         -H 'Content-Type: application/json' \
         -d '{
           "asset": "FRC20",
           "owner_tag_hex": "<65-char-ft1-base36-tag40>",
           "github_device_start": true
         }'
       ```
   - Give the user the returned `verification_uri` (e.g. `https://github.com/login/device`) and `user_code` so they approve login directly in their browser.
   - **CRITICAL SAFETY RULE:** NEVER ask for or transmit a `fortk1:` token, private key, viewing key, spend key, seed phrase, or GitHub personal access token — ONLY the user's public `forts3:...` address (or `ft1...` `tag40`) and the temporary `device_code`.

4. **Complete the Device Flow claim once the user approves:**
   ```bash
   curl -fsS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/faucet \
     -H 'Content-Type: application/json' \
     -d '{
       "asset": "FORT_SHIELDED",
       "address": "forts3:...",
       "github_device_code": "<device_code>"
     }'
   ```
   - On success, the RPC returns `{"ok": true, "asset": "FORT_SHIELDED", "amount": "500000000000000000", "tx_hash": "0x..."}`.
   - On `HTTP 429`, respect `Retry-After` and do NOT retry in a tight loop.

5. **Confirm on Fortscan:**
   - Immediately give the user the clickable Fortscan transaction link:
     `https://fortscan.grexie.com/testnet-maranaia/tx/<tx_hash>`
   - Their new shielded note appears automatically in Honeypot Wallet (or via `fort scan`) once finalized (~1–3s).

---

## 4. End-to-End Agent Workflow (Build → Audit → Deploy → Verify → Govern)

1. **Design against canonical standards:** Check `https://fortitude.grexie.com/specs/README.md` before writing a custom contract. Prefer shielded standards (`FRC-34`, `FRC-734`, `FRC-3455`, `FRC-2634`, `FRC-4634`) when privacy matters, and `FRC-20`/`FRC-165`/`FRC-4626` when public state is intended.
2. **Compile deterministically with `forc` (supports BOTH `.for` and `.sol` + inline Yul `assembly { ... }` + bidirectional `.for` ↔ `.sol` imports):**
   ```bash
   forc build MyContract.for \
     --storage slots \
     --solid out/my-contract.solid \
     --abi out/my-contract.abi.json \
     --layout out/my-contract.layout.json

   # Or compile a Solidity .sol contract (including inline assembly & .for imports) directly:
   forc build Token.sol --storage slots -I ./lib --solid out/token.solid --abi out/token.abi.json
   ```
   For `FIP-114` Level 2 `external shielded` contracts, also emit `--circuits out/my-contract.circuits.json`. See `https://fortitude.grexie.com/forlica/solidity-and-assembly.md` for EVM ↔ Fortitude IR analogies and differences.
3. **Run a full Forlica Security Audit (Section 5 below)** before staging deployment.
4. **Stage deployment via Fortscan MCP → User signs in Honeypot:**
   - Call `fortscan_create_deploy_intent` (see `https://fortscan.grexie.com/skill/SKILL.md`) with compiled bytecode + constructor args (wrapped in `FORTDEP1` creator-init if the contract has a `constructor`).
   - Present the returned `https://honeypot.grexie.com/deploy?intent=dep_...` link to the user so they review fees, bytecode hash, and authorize with their Passkey.
5. **Verify source code on Fortscan & link the user:**
   - Mint a short-lived CLI key via `fortscan_create_temp_api_key` (max 2 active, ≤30 min, shared per-account limits, max 5 verifications/min) and run `forc verify` / `fort deploy --verify` or call `fortscan_verify_contract`.
   - Always revoke the temporary key once done (`fortscan_revoke_temp_api_key`).
   - **Always give the user direct clickable links** to both:
     - Transaction: `https://fortscan.grexie.com/<testnet-maranaia|mainnet>/tx/<tx_hash>`
     - Verified Contract: `https://fortscan.grexie.com/<testnet-maranaia|mainnet>/contract/<contract_address>#code`
6. **Optional — Apply for Grants or Pool 4 Gas Sponsorship (`FIP-103`):**
   - Load `https://grants.fortitude.grexie.com/skill/SKILL.md` and use `grants_create_proposal_link` to draft a prefilled Pool 1–4 application for the user to review and sign in Honeypot.

---

## 5. Forlica (`.for`) Agent Auditing & Security Best Practices

When asked to **review, audit, or harden** a Forlica smart contract (`.for`), DO NOT apply generic EVM assumptions blindly. Fortitude's post-quantum shielded WASI Preview 2 VM introduces distinct security invariants that MUST be checked systematically. See the companion reference at `https://fortitude.grexie.com/forlica/security-and-auditing.md` for full vulnerable-vs-safe code examples.

### Pass 1 — Initialization, Deployment Envelopes & Access Control (`FIP-4` / `FIP-1967`)
- **Creator-only `0x00000000` `init` (`FORTDEP1` / `FORTCLN1`):**
  - Contracts with a `constructor(...)` MUST be deployed via a **`FORTDEP1`** creator-init envelope (or cloned via `FORTCLN1` / `cloneContract` + `initCloned`). A raw deploy without `FORTDEP1` leaves `pending_creator_init: null` and permanently blocks `0x00000000`.
  - Verify constructors reject zero identities (`require(admin != tag40(0), "zero admin")`, `require(impl != address(0), "zero impl")`).
  - Reject any unguarded public `initialize(...)` function callable by a third party after deploy. For upgradeable implementations behind `FIP-1967` proxies, ensure bare implementations cannot be initialized or hijacked.
- **Zero-Tag Caller Guard (`FIP-103` Mode A vs Mode B0 `version: 4`):**
  - Under `FIP-103` **Mode A** (zero-note anonymous onboarding), consensus forces `msg.sender == tag40(0)` (`[0; 40]`, `"ft1" + "0"*62`).
  - Under `FIP-103` **Mode B0 (`version: 4`)**, a zero-note user proves a non-zero contract-scoped `caller_tag` (`msg.sender != tag40(0)`) via STARK proof without spending a note — valid for authenticated sponsored calls and `FORTDEP1` creator `init` when matching `expected_creator_tag`.
  - **CRITICAL:** Every function relying on `msg.sender` for ownership, balances, governance, or user state MUST reject `msg.sender == tag40(0)` (e.g., `require(msg.sender != tag40(0), "anonymous caller")`) UNLESS zero-note anonymous Mode A onboarding with an explicit cryptographic proof (`crypto.verifyMlDsa65(...)` or `circuit { ... }`) is intentionally designed (as in `FRC-135`).

### Pass 2 — Privacy Model & Caller-Tag Semantics (`msg.sender` / `tag40`)
- **Contract-and-chain-bound pseudonyms (`tag40`, `ft1...` Base36), NOT global addresses:** `msg.sender` (`caller-tag40()`) is `raw_tag[32] || SHA3-256("fort:tag40:v1:" || u64le(chain_id) || this.address || raw_tag)[0..8]`, where `raw_tag = Poseidon2-16(spend_key, contract_address)` (or a fresh ephemeral tag). Solid VM (`verify-tag40`) automatically rejects `tag40` parameters minted for another contract or chain at ABI entry. A user's `msg.sender` in Contract `A` is **never** equal to their `msg.sender` in Contract `B`, nor equal to their `fort1...` display address!
  - Flag any contract that forwards `msg.sender` across contracts as `tag40` expecting checksum verification in Contract `B` (use `bytes40` for cross-contract pass-through as in `IFRC20Receiver.onFRC20Received(bytes40 from, ...)`), or assumes `msg.sender` is a global user address.
  - During `A -> B` (`call-contract`), Contract `B` sees `msg.sender == tag40(A)` (Contract `A`'s 32-byte address wrapped with `B`'s `tag40` checksum), NOT the originating user.
- **Ephemeral vs Scoped Callers:** Any protocol holding per-user balances, allowances, positions, or staking records in `mapping(tag40 => ...)` MUST document that callers must use **scoped** caller tags (ephemeral tags generate an unlinkable one-time `tag40` whose funds would become unrecoverable).
- **Zero-Address-Exposure (`FIP-114` Level 2) Hygiene:** For private contracts (`FRC-34`, `FRC-734`, `FRC-3455`, `FRC-2634`, `FRC-4634`), confirm the contract **never** reads `msg.sender` (so `forc` omits the `caller-tag` Wasm import completely) and emits no plaintext amounts, recipients, or wallet identifiers in events (`emit`).

### Pass 3 — `FIP-114` Level 2 ZK-STARK Circuits (`noteset` & `circuit { ... }`)
Audit every `function ... external shielded` line-by-line across the **circuit / on-chain boundary** (`FTL2ST02` / `FTL2PF02` automatically binds `(chain_id, this.address)` into the STARK transcript, supports proofs up to `256 KiB`, enforces one `circuit { ... }` strictly before any state change, and derives contract-name-independent canonical `verifier_id`s):
1. **Root freshness & nullifier check-before-insert:** On-chain code MUST execute:
   - `require(notes.isValidRoot(anchorRoot), "unknown root");`
   - `require(!notes.isNullified(nullifier), "double spend");`
   - `notes.nullify(nullifier);` BEFORE `notes.insert(...)` and any custody payout.
2. **Value conservation & exact operators inside `circuit`:** `circuit { ... }` supports ONLY `==` and `!=` (no `<=`). Verify exact 128-bit range-checked conservation (`require(inVal == outValA + outValB)`) so outputs cannot overflow modulo field/integer width and mint value out of thin air.
3. **Deterministic, domain-separated, contract-bound nullifiers:** Confirm commitments and nullifiers pass distinct raw `u32` domain literals (`0x01`, `0x02`) or built-in `DOM_*` identifiers (`DOM_FRC34_ENTRY`, `DOM_FRC34_NF`, etc.—not user-defined `bytes32 constant`) and `this.address` into `crypto.poseidon2(...)` so a single note has exactly one valid nullifier and commitments cannot collide with nullifiers.
4. **Public input binding (no malleable relayer parameters):** Every public parameter used by on-chain state transitions (output commitments, disclosed value, recipient hash, fee, deadline bound, action type) MUST be constrained inside `circuit { ... }`. Unconstrained public inputs let relayers or front-runners rewrite payouts without invalidating the proof!
5. **Pinned circuit artifacts:** Verify `forc >= 0.9.5 --circuits` generates a matching `FTL2DS01` descriptor and never weakens constraint checks in helper branches.

### Pass 4 — `FIP-115` Shielded Custody (Mode A & Mode B)
Forlica (`forc >= 0.9.5`) exposes **six** `custody.*` builtins: `custody.accept() -> uint128`, `custody.balances() -> (uint128 totalCustody, uint128 reservedTotal, uint128 freeBalance)`, `custody.burn(uint128 amount)` *(returns `void`)*, **`custody.emitSealedOutput(uint128 amount, bytes memory sealedEnvelope) -> bytes32`**, `custody.acceptNote() -> bytes32` *(0 args)*, and `custody.forwardNote(bytes32 noteCm, address target, bytes memory payload) -> bytes memory`. (Exclusive reservation bucket operations `reserve`/`release`/`reclaim` exist on the raw Rust WIT `solid:chain-ctx/custody@0.1.0` interface, not as Forlica builtins.)
- **Mode A (`custody.accept()` / `balances()` / `emitSealedOutput()` / `burn()`):**
  - Always invoke `uint128 received = custody.accept();`, require `msg.sender != tag40(0)`, and credit ONLY `received`.
  - For **`custody.emitSealedOutput(amount, sealedEnvelope)`** (requires **`forc >= 0.9.5`**): verify `sealedEnvelope.length == 1813` (`FIP-118` `ML-KEM-1024`), debit user balances BEFORE calling `custody.emitSealedOutput` (CEI + `nonReentrant`), track BOTH `usedEnvelopeHashes[sha3(sealedEnvelope)]` and `usedCommitments[noteCm]` against replay, and confirm canonical `stealth_pk_hash` validation. Flag deterministic `shielded.emitNote(...)` for sensitive payouts (`PRIVACY-002` leaks amounts/recipients to observers knowing the recipient's `forts3:` key).
  - For raw Rust WIT contracts using `solid:chain-ctx/custody@0.1.0::{reserve, release, reclaim}`, audit every bucket for reachable `release` and bounded-expiry `reclaim` liveness so funds can never be locked forever.
  - Confirm `custody.balances()` (`totalCustody`, `reservedTotal`, `freeBalance`) invariants match internal accounting.
- **Mode B (`custody.acceptNote() -> bytes32` / `custody.forwardNote(noteCm, target, payload) -> bytes memory`):**
  - Top-level hidden-amount Mode B deposits commit an explicit `has_mode_b_deposit` bit (`PUB_N = 92`, bound into `FIP-103` `v5` sponsor body digests) and use `CustodyTransformAir` (`FTCSTY01` `v2` `(chain_id, genesis_hash)` binding). Verify entrypoints expecting Mode B deposits call `custody.acceptNote()` (0 args) explicitly. Note that Mode B provides **amount confidentiality**, NOT graph unlinkability (`in_note_cms` and `burn_amount` are public).

### Pass 5 — Integer Arithmetic, Time Units, ABI & Upgradeability
- **Milliseconds, NOT Seconds (`block.timestamp`):**
  - **#1 Porting Bug from Solidity:** On Fortitude, `block.timestamp` is **Unix milliseconds (`uint64`)**, NOT seconds! Audit every vesting cliff, timelock, deadline, interest rate, and cooldown constant (`1 day = 86_400_000`, `1 hour = 3_600_000`, `1 second = 1_000`).
- **Integer-Only Arithmetic & Precision:**
  - Floating-point ops are forbidden at compile & chain validation time.
  - Audit every `unchecked { ... }` block: verify mathematically that wrap-around is impossible (prefer checked arithmetic everywhere except provably bounded loop increments).
  - Check **multiply-before-divide** precision loss, division-by-zero guards, and **safe downcasts** (`uint256` → `uint128` / `uint64` / `uint16` must check upper bounds before casting!).
  - For tokenized vaults (`FRC-4626` / `FRC-4634`), verify protection against **first-depositor share-inflation attacks** (virtual share/asset offsets) and conservative rounding direction (always round against the caller: down on shares minted / assets withdrawn, up on assets deposited / shares burned).
- **Cross-Contract Reentrancy, `tload`/`tstore` & `try`/`catch` (`FIP-114` L3):**
  - Enforce **Checks-Effects-Interactions (CEI)** and a persistent storage `nonReentrant` guard around all external `call-contract` and `custody.emitSealedOutput(...)` calls.
  - **CRITICAL `tload`/`tstore` Reentrancy Rule (`DOCS-001`):** Host-backed, transaction-scoped, `TxOverlay`-checkpointed `tload`/`tstore` (`solid:chain-state/slots@0.1.0`, forbidden in `static-call`) requires **`forc >= 0.9.5` AND `--storage slots`**. On **`forc < 0.8.7`** (or `--storage legacy`), Yul `tload`/`tstore` was guest-linear-memory call-frame-local and reset on every `execute()` call — **failing completely open for reentrancy locks**! Flag any transient reentrancy guard compiled with `forc < 0.8.7` or `--storage legacy` as **Critical**.
  - Audit `try ... catch` blocks carefully: a callee revert rolls back ONLY the callee's state overlay, NOT the caller's prior writes. Ensure the `catch` branch restores invariants cleanly.
  - Verify read-only interface methods are marked `view` or `pure` so `forc` emits host `static-call` (preventing unexpected reentrant state mutation).
- **`FIP-1967` Proxy & Storage Upgrade Safety:**
  - Compile with `--storage slots` (default in `forc >= 0.9.5`).
  - Confirm proxy contracts use Fortitude's canonical **NIST `SHA3-256`** slot constants (`FIP1967_IMPL_SLOT`, `FIP1967_ADMIN_SLOT`, `FIP1967_TIMELOCK_SLOT`, `FIP1967_FROZEN_SLOT`) — flag any Ethereum `Keccak-256` (`0x360894...`) constant as a **High/Critical bug**!
  - Require `forc check-upgrade Old.for New.for` before any upgrade: only append new state variables at the end; never reorder, change types, or delete existing storage slots.
  - Verify homogeneous storage mode (`slots` ↔ `slots`), `FIP1967_FROZEN_SLOT == bytes32(0)` check before upgrade, `FRC-165` check on `newImpl` for UUPS, and `delegatecall` never accepts untrusted user-controlled target addresses.
- **`FIP-103` Gas Sponsorship & Resource DoS:**
  - Reverted sponsored transactions **always debit the sponsor's budget** (`charge_on_revert` is unconditional). Sponsored contracts MUST enforce tight `target_scope`, conservative `max_fee_per_tx` / `max_spend_per_epoch`, and cheap early checks.
  - Flag unbounded loops over dynamically growing `T[]` storage arrays, bytecode approaching the Protocol `V18` `131,072 B` (`128 KiB`) deployment cap (`65,536 B` / `64 KiB` on historical `V7`–`V17`), and loops that could exceed the `64` events / `4,096 B` receipt event cap.
- **`FIP-4` ABI, Solidity `.sol` Porting & Inline Yul Assembly Auditing:**
  - Verify all manual selectors use **NIST `SHA3-256`** (NOT Ethereum Keccak-256 — never hardcode EVM selectors like `0xa9059cbb` in ported `.sol` or Yul!) and `u16` LE length prefixes for `bytes`/`string` (`u32` LE ONLY for trailing `zkProof`).
  - When auditing `.sol` contracts or `assembly { ... }` blocks ported from Ethereum:
    - Flag any 20-byte address truncation (`uint160(x)` or `and(addr, 0xffffffffffffffffffffffffffffffffffffffff)`): Fortitude `address` values are **32 bytes** and `tag40` values are **40 bytes** (`32B raw_tag || 8B checksum`)!
    - Flag hardcoded second-based time constants (`86400`, `3600`) compared against `block.timestamp` / `timestamp()` (Fortitude timestamps are **milliseconds**; use `1 days` / `86_400_000`!).
    - Check `keccak256` (`0x01` pad, exact Ethereum Keccak-256) vs `sha3` (`0x06` pad, NIST SHA3-256) so digest domains never mismatch between off-chain signers and on-chain checks.
    - Verify `assembly` memory writes stay within the 64 KiB bounds-checked EVM memory arena, check `ok` return value on Yul `call`/`staticcall`/`delegatecall` and Solidity low-level `.call`/`.staticcall`/`.delegatecall`, and flag any `tstore`/`tload` reentrancy guard unless compiled with **`forc >= 0.9.5` AND `--storage slots`** (where `tload`/`tstore` lowers to host-backed `TxOverlay`-checkpointed `solid:chain-state/slots@0.1.0`; on `forc < 0.8.7` it is call-frame-local and fails open!).
    - Verify custom `payable` functions explicitly call `custody.accept()` (only `receive() external payable` auto-accepts attached disclosed `FIP-115` value).
  - Every `crypto.verifyMlDsa65` / `verifyMlDsa87` / `verifySlhDsa` signature check MUST bind **domain separator + `chain_id` + contract address + monotonic nonce + expiry** to prevent cross-chain, cross-contract, and same-contract replay attacks.

### Structured Agent Audit Output Format
When delivering an audit report to a user, always organize findings by severity (`Critical`, `High`, `Medium`, `Low`, `Informational`) and include for each finding:
1. **Location:** Exact file, contract, function, and line numbers.
2. **Root Cause & Fortitude Invariant Violated:** Explain the exact VM / `FIP` / `FRC` rule broken.
3. **Exploit Scenario / Impact:** Concrete attack path or failure mode (including funds/privacy/liveness impact).
4. **Minimal Safe Remediation:** Exact patched Forlica snippet + verification command (`forc build --storage slots`, `forc check-upgrade`, or unit test case).
5. **Audit Scope Caveat & Responsible Disclosure (`FIP-120`):** Remind the user that AI-assisted auditing accelerates defect discovery and hardening, while production mainnet value-bearing contracts still require independent human cryptographic and smart contract security audits. If an unpatched vulnerability is discovered in core Fortitude protocol crates, system contracts, or infrastructure, report it privately via **`https://bounty.fortitude.grexie.com`** (or the Researcher MCP at `https://bounty.fortitude.grexie.com/mcp`, client-side encrypted to `/.well-known/bounty-keys`, `0 FORT` fee/stake) — NEVER open a public GitHub issue or Grants DAO proposal.
