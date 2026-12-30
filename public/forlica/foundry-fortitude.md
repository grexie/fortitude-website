# Foundry for Fortitude (`foundry-fortitude`)

[`foundry-fortitude`](https://github.com/grexie/foundry-fortitude) is the official open-source, feature-gated Foundry (`forge`, `cast`, `anvil`) distribution for **Fortitude** and **Forlica (`.for`)**. It lets Ethereum developers keep their familiar Foundry workflow — `forge init`, `forge build`, `forge test`, `forge fmt`, `forge create`, `forge verify-contract`, `cast`, and `anvil` — while compiling directly to deterministic, integer-only **WASI Preview 2 (`wasm32-wasip2`)** components via `forc`, deploying through the Fortitude SDK/CLI, verifying reproducible builds on **Fortscan**, and testing shielded custody & zero-knowledge state transitions with Fortitude-specific cheatcodes.

## Architecture

```text
Foundry CLI (forge · cast · anvil)
         │
         ▼
foundry-fortitude (feature-gated `fortitude` backend)
  ├── forlica-foundry-adapter  ──▶  forc (WASI P2 .wasm, .solid, FIP-4 ABI, layout, L2 circuits)
  ├── Fortitude VM & Runner    ──▶  In-process Wasmtime WASI P2 (`fort:contract@0.1.0`) + Cheatcodes + Fuzzing
  ├── Fortitude RPC & Wallet   ──▶  Maranaia (Chain 4314) · Mainnet (Chain 4134) · Local Anvil Devnet
  └── Fortscan Verifier        ──▶  Reproducible compilation & code-commitment check (`POST /api/v1/verify`)
```

Unlike EVM-only external compiler shims, `foundry-fortitude` extends Foundry's external compiler adapter protocol to recognize **`wasm32-wasip2`** as a first-class execution target rather than disguising WebAssembly as EVM bytecode.

## 1. Installation

Install Fortitude **`v0.8.9+`** (`fort` and `forc >= 0.8.9` from [GitHub Releases](https://github.com/grexie/fortitude/releases) — prebuilt tarballs for `linux-amd64`, `linux-arm64`, and `darwin-arm64` with `SHA256SUMS.txt`), then build or install `foundry-fortitude` (Rust `1.100+`):

```bash
git clone https://github.com/grexie/foundry-fortitude.git
cd foundry-fortitude
cargo install --path crates/fortitude --bin forlica-foundry-adapter
cargo install --path crates/forge --bin forge
cargo install --path crates/cast --bin cast
cargo install --path crates/anvil --bin anvil
```

All Fortitude integrations are feature-gated behind the `fortitude` Cargo feature (enabled by default in `foundry-fortitude`; build with `--no-default-features` for stock EVM-only Foundry).

## 2. Project Setup & `foundry.toml`

Scaffold a new Fortitude project with either `--network fortitude` or the starter template:

```bash
# Built-in Fortitude scaffolding (creates foundry.toml, src/Counter.for, test/Counter.t.for, lib/fort-std/src/Test.for)
forge init my-fort-app --network fortitude

# Or clone directly from the template repository
forge init my-fort-app --template grexie/forlica-template
```

Generated `foundry.toml`:

```toml
[profile.default]
src = "src"
out = "out"
libs = ["lib"]
network = "fortitude"

[[profile.default.external_compilers]]
id = "forlica"
command = "forlica-foundry-adapter"
roots = ["src", "test"]

[profile.default.external_compilers.settings]
compiler = "forc"
target = "wasm32-wasip2"
storage = "slots"

[rpc_endpoints]
maranaia = "https://rpc.testnet-maranaia.fortitude.grexie.com"
local = "http://127.0.0.1:8545"
```

Built-in RPC aliases `maranaia` (`https://rpc.testnet-maranaia.fortitude.grexie.com`), `testnet-maranaia`, `fortitude-testnet`, and `fortitude` (`https://rpc.mainnet.fortitude.grexie.com`) work out of the box even without `[rpc_endpoints]`.

## 3. Compiling & Formatting (`forge build`, `forge fmt`)

```bash
# Build all .for contracts via forlica-foundry-adapter -> forc with SHA-256 unit caching
forge build

# Format .for (and .sol) files deterministically
forge fmt
forge fmt --check
```

`forlica-foundry-adapter` speaks Foundry's newline-delimited JSON-RPC external compiler protocol (`initialize`, `discover`, `compile`) with `"target": "wasm32-wasip2"`, tracking the complete recursive import closure for deterministic unit caching (`cache/external-compilers/forlica/`) and emitting sidecar artifacts under `out/.external/forlica/<unit>/<source>/`:

- `<Contract>.json` — Foundry-compatible ABI, canonical **FIP-4 SHA3-256** method selectors, and full Fortitude metadata (`sourceHash`, `artifactHash`, `compilerVersion`, `storage`).
- `<Contract>.wasm` — Deployable WASI Preview 2 component binary.
- `<Contract>.solid` — Portable `.solid` envelope.
- `<Contract>.layout.json` — Deterministic `forlica-slots-v1` storage layout manifest.
- `<Contract>.circuits.json` — Compiled `FIP-114` Level 2 Plonky3 STARK circuit descriptors (when the contract defines `circuit { ... }` blocks).

## 4. Testing, Fuzzing & Fortitude Cheatcodes (`forge test`)

Run native Forlica unit tests and property fuzzing directly inside the in-process WASI Preview 2 (`fort:contract@0.1.0`) test runtime — no local node required:

```bash
# Run all tests in test/*.t.for (auto-selected when network = "fortitude" in foundry.toml)
forge test --network fortitude

# Filter by test name, contract, or fuzz iteration count
forge test --network fortitude --match-test testFuzz --fuzz-runs 256 --json
```

Inherit `FortTest` from `lib/fort-std/src/Test.for` to access Fortitude-specific cheatcodes intercepted at `FORT_VM_ADDRESS` (`0x0000000000000000000000007109709ecfa91a80626ff3989d68f67f5b1dd12d`):

```forlica
pragma forlica ^0.8.4;

import "../lib/fort-std/src/Test.for";

contract VaultTest is FortTest {
    function testShieldedFlow() external {
        tag32 alice   = tag32(0x1111111111111111111111111111111111111111111111111111111111111111);
        tag32 sponsor = tag32(0x2222222222222222222222222222222222222222222222222222222222222222);
        bytes32 nf    = bytes32(0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa);

        // Fund shielded test balance & activate FIP-103 gas sponsorship
        vm.dealShielded(alice, 1000);
        vm.sponsorGas(sponsor);

        // Impersonate anonymous contract-scoped caller tag
        vm.prankCallerTag(alice);

        // Advance consensus epoch (updates height & millisecond timestamp)
        vm.advanceEpoch(1);

        // Assert nullifier consumption, shielded deposits, and deterministic state root
        vm.expectNullifierSpent(nf);
        vm.spendNullifier(nf);

        bytes32 root = vm.stateRoot();
        vm.expectStateRoot(root);
    }

    function testFuzzSetNumber(uint64 x) external {
        // Automatically fuzzed across --fuzz-runs with boundary seeds (0, max, random)
    }
}
```

### Supported Fortitude Cheatcodes (`IVm`)

| Cheatcode | Purpose |
|---|---|
| `vm.dealShielded(tag32 account, uint256 amount)` | Credits shielded FORT test balance for `account` |
| `vm.shieldedBalance(tag32 account) -> uint256` | Reads current test VM shielded balance |
| `vm.prankCallerTag(tag32 tag)` | Sets anonymous `msg.sender` (`caller-tag`) for the next external call |
| `vm.startPrankCallerTag(tag32 tag)` / `vm.stopPrankCallerTag()` | Persistently overrides `caller-tag` across calls |
| `vm.expectNullifierSpent(bytes32 nullifier)` | Fails test unless `nullifier` is spent before test completion |
| `vm.spendNullifier(bytes32 nullifier)` / `vm.isNullifierSpent(bytes32)` | Records or queries spent nullifiers |
| `vm.advanceEpoch(uint64 epochs)` / `vm.currentEpoch()` | Advances consensus epochs, block height, and millisecond timestamp |
| `vm.warp(uint64 timestampMs)` / `vm.roll(uint64 height)` | Sets deterministic block timestamp (ms) or block height |
| `vm.expectShieldedDeposit(uint256 amount)` / `vm.attachShieldedValue(uint256)` | Attaches & asserts `FIP-115` disclosed shielded deposits |
| `vm.sponsorGas(tag32 sponsor)` / `vm.activeGasSponsor()` | Simulates `FIP-103` sponsored gas accounting |
| `vm.expectStateRoot(bytes32 expectedRoot)` / `vm.stateRoot()` | Snapshots and asserts deterministic state-root invariants |
| `vm.expectRevert()` / `vm.expectRevertWithReason(string)` | Asserts that the next external call reverts |
| `vm.deployArtifact(string name, bytes initArgs) -> tag32` | Deploys another compiled project contract inside a test |

## 5. Deployment & Fortscan Verification (`forge create`, `forge verify-contract`)

Deploy compiled `.for` contracts with canonical FIP-4 constructor argument encoding (`FORTDEP1` creator-scoped `0x00000000` init + automatic L2 circuit registration):

```bash
# Dry-run deployment (compiles & encodes constructor args without broadcasting)
forge create src/Counter.for:Counter \
  --network fortitude \
  --rpc-url maranaia \
  --constructor-args 42

# Broadcast to Maranaia Testnet (Chain 4314) using ~/.fortitude/wallets/deployer.json
forge create src/Counter.for:Counter \
  --network fortitude \
  --rpc-url maranaia \
  --wallet deployer \
  --broadcast \
  --verify \
  --constructor-args 42
```

Verify any already-deployed contract on **Fortscan** (`https://fortscan.grexie.com`):

```bash
export FORTSCAN_API_KEY="fs_live_..."

forge verify-contract \
  fort1... \
  src/Counter.for:Counter \
  --network fortitude \
  --rpc-url maranaia
```

`forge verify-contract` independently compiles your Forlica source bundle using the pinned `forc` version and storage mode, checks the reproduced SHA3-256 WASM `codeHash` against live on-chain `/code/<address>` before uploading, submits the complete transitive import closure + ABI + storage layout + L2 circuits to `POST /api/v1/verify`, and prints the verified Fortscan explorer URL.

> **Note:** Source verification proves correspondence between your published Forlica source and the deployed WASI P2 code commitment; it is not a security audit. Always follow the [Forlica Security & Auditing Guide](security-and-auditing.md) before mainnet deployment.

## 6. Interactive RPC & Local Devnet (`cast`, `anvil`)

`cast` automatically enters Fortitude mode whenever `--network fortitude` is passed or the target address is a canonical `fort1...` Bech32m address:

```bash
# Compute canonical FIP-4 4-byte SHA3-256 selector (note: SHA3-256, not Ethereum Keccak-256)
cast sig --network fortitude "transfer(tag32,uint256)"

# Read-only view call with FIP-4 encoding & automatic return decoding
cast call fort1... "totalSupply()(uint256)" --rpc-url maranaia

# State-mutating shielded contract call (via ~/.fortitude/wallets/deployer.json or local Anvil)
# IMPORTANT: FRC-20 balances are keyed by 32-byte contract-scoped `tag32` (NOT raw `fort1...` display addresses!).
# Passing a raw `fort1...` display address to `FRC-20.transfer` permanently burns tokens into an unspendable tag.
cast send fort1... "transfer(tag32,uint256)" 0x<recipient_contract_scoped_tag32> 1000 \
  --network fortitude \
  --rpc-url maranaia \
  --wallet deployer \
  --scoped

# Inspect Fortitude transaction receipt
cast receipt 0x<tx-hash> --network fortitude --rpc-url maranaia
```

Launch a local Fortitude devnet backed by the same in-process WASI Preview 2 VM with 10 deterministic pre-funded `fort1...` dev accounts:

```bash
anvil --network fortitude --port 8545
```

Local `anvil --network fortitude` serves `/healthz`, `/status`, `/call`, `/deploy`, `/tx`, `/code/<addr>`, `/receipt/<hash>`, `/storage/<addr>/<slot>`, `/nullifier/<hex>`, and JSON-RPC helpers (`fort_chainId`, `fort_blockNumber`, `fort_stateRoot`, `fort_advanceEpoch`, `fort_dealShielded`, `anvil_nodeInfo`), allowing `forge create --rpc-url http://127.0.0.1:8545 --broadcast`, `cast call`, `cast send`, and `cast receipt` to run completely offline against local WASI P2 state. *(Note: `anvil --network fortitude` is a local single-node devnet simulation — its reported finalized heights do not carry multi-validator ML-DSA-65 BFT quorum certificates.)*
