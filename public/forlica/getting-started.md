# Getting Started with Forlica

This walkthrough takes you from zero to compiling, deploying, and calling a Forlica smart contract on **Fortitude Testnet Maranaia** (`Chain 4314`).

## 1. Install `forc` and `fort` (`v0.9.5+`)

Download the **`v0.9.5`** (or newer) release bundle from [GitHub Releases](https://github.com/grexie/fortitude/releases) — prebuilt binaries for **`linux-amd64`**, **`linux-arm64`**, and **`darwin-arm64`** verified with **`SHA256SUMS.txt`** (and container image `ghcr.io/grexie/fortitude:v0.9.5`), or build from source:

```bash
cargo install --path crates/forc
forc --version
```

> **Minimum Compiler Requirement (`forc >= 0.9.5`):** Use **`forc >= 0.9.5`** for Protocol `V18` semantics (`128 KiB` deploy / `512 KiB` delegate-call limits, native `tag40` contract-scoped identities, `FIP-118` `ML-KEM-1024` / `forts3:` `1,813` B sealed outputs, `FIP-117` Option 1 `defer(...)` funded-from-custody 100% burn on timer expiry, and `MAX_L2_PROOF_BYTES = 262,144` B), alongside earlier `v0.8.7+` / `v0.8.9+` features: `FIP-115` `custody.emitSealedOutput(...)`, host-backed `TxOverlay`-checkpointed `tload`/`tstore` under `--storage slots`, `FTL2ST02` automatic `(chain_id, this.address)` circuit domain binding, big-endian `bytes32`/`tag32`, and exact non-power-of-2 integer widths.

## 2. Write Your First Contract

Create `Counter.for`. Notice how closely the syntax mirrors Solidity `0.8.x`, while using `tag32` for privacy-preserving contract-scoped caller identities:

```forlica
// Counter.for
contract Counter {
    tag32 public owner;
    uint256 public count;

    error Unauthorized(tag32 caller, tag32 expected);
    error StepMustBePositive();

    event Incremented(tag32 indexed actor, uint256 delta, uint256 newValue);

    modifier onlyOwner() {
        if (msg.sender != owner) {
            revert Unauthorized(msg.sender, owner);
        }
        _;
    }

    constructor(uint256 initialValue) {
        owner = msg.sender;
        count = initialValue;
    }

    function increment(uint256 delta) external returns (uint256) {
        if (delta == 0) {
            revert StepMustBePositive();
        }
        count += delta;
        emit Incremented(msg.sender, delta, count);
        return count;
    }

    function reset(uint256 nextValue) external onlyOwner {
        count = nextValue;
    }

    function current() external view returns (uint256) {
        return count;
    }
}
```

## 3. Compile with `forc`

`forc build` (`v0.9.5+`) defaults to `--storage slots` (Protocol V7–V18 on `Chain 4314` and Mainnet), targeting `solid:chain-state/slots@0.1.0` (including host-backed EIP-1153 `tload`/`tstore`), enabling receipt events, and writing a deterministic storage layout manifest (pass `--storage legacy` only when reproducing historical V6 KV layouts):

```bash
forc build Counter.for \
  --storage slots \
  --out counter.wasm \
  --solid counter.solid \
  --abi counter.abi.json \
  --layout counter.layout.json
```

Inspect the generated FIP-4 4-byte `SHA3-256` selectors:

```bash
forc selectors Counter.for
```

Example output:

```text
Counter
  init(uint256)           0x00000000  (reserved creator-only constructor)
  owner()                 0xbe0e67a3
  count()                 0x2d7d47f2
  increment(uint256)      0xa2eefe69
  reset(uint256)          0x5018ce5a
  current()               0x3f24a8de
```

> **Note:** FIP-4 selectors are the first 4 bytes of **NIST SHA3-256** (`SHA3-256(signature)[0..4]`), **not** Ethereum Keccak-256. On Protocol V12+, selector `0x00000000` is reserved exclusively for one-time creator-only initialization (`constructor` / `init`), so no third party can front-run or re-run your constructor after deployment. Deploy contracts with a `constructor` using a `FORTDEP1` creator-init envelope (or a creator-locked `FORTCLN1` clone).

## 4. Call & Inspect Contracts with `libfortitude`

Install the official TypeScript/JavaScript SDK (`npm install libfortitude`) and connect to the public Maranaia RPC (`https://rpc.testnet-maranaia.fortitude.grexie.com`):

```ts
import fs from "node:fs";
import {
  FortitudeRpcClient,
  initFortZk,
  fip4Selector,
  concatBytes,
  u256le,
  decodeU256Le,
  buildShieldedDeployTx,
  buildShieldedContractCallTx,
} from "libfortitude";

const rpc = new FortitudeRpcClient("https://rpc.testnet-maranaia.fortitude.grexie.com");

// 1. Read-only view call (free, no STARK proof required)
const currentCall = fip4Selector("current()"); // 0x3f24a8de (SHA3-256)
const out = await rpc.callContract("fort1...", currentCall);
console.log("Current count:", decodeU256Le(out));

// 2. Encode FIP-4 arguments for increment(uint256) (0xa2eefe69)
const incrementData = concatBytes(fip4Selector("increment(uint256)"), u256le(5n));

// 3. Shielded deployment & mutating calls use buildShieldedDeployTx / buildShieldedContractCallTx
await initFortZk();
const solidBytes = fs.readFileSync("counter.solid");
// Pass your scanned shielded input note, Merkle path, spend key & fee to buildShieldedDeployTx(...)
// or buildShieldedContractCallTx(...), then broadcast via:
// const { tx_hash } = await rpc.submitTx(envelope);
// const receipt = await rpc.waitForReceipt(tx_hash);
```

## 5. Query Contract State & Historical Blocks

You can read live contract state directly via [Fortitude RPC](/rpc/contracts-and-state.md):

```bash
# Latest view call for current() (SHA3-256 selector 0x3f24a8de)
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/call \
  -H 'content-type: application/json' \
  -d '{"to":"fort1...","data_hex":"3f24a8de"}'

# Historical view call at an earlier finalized block height (Protocol V18 Archive RPC)
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/call \
  -H 'content-type: application/json' \
  -d '{"to":"fort1...","data_hex":"3f24a8de","height":500}'
```

## Next Steps

- Learn every supported type, array, mapping, struct, and slot-packing rule in [Types & Storage](types-and-storage.md).
- Explore modifiers, events, and custom errors in [Functions, Events & Errors](functions-and-control-flow.md).
- Build multi-contract protocols with [Inheritance & Cross-Contract Calls](contracts-and-composability.md).
- Prefer a full Foundry workflow (`forge build`, `forge test` with shielded cheatcodes, `forge create`, `forge verify-contract`, `cast`, and `anvil --network fortitude`)? See [Foundry for Fortitude (`foundry-fortitude`)](foundry-fortitude.md).
