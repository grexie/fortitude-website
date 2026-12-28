# Getting Started with Forlica

This walkthrough takes you from zero to compiling, deploying, and calling a Forlica smart contract on **Fortitude Testnet Maranaia** (`Chain 4314`).

## 1. Install `forc` and `fort`

Download the latest release bundle from [GitHub Releases](https://github.com/grexie/fortitude/releases) (includes both `fort` and `forc` for macOS ARM64, Linux x86-64, and Linux ARM64), or build from source:

```bash
cargo install --path crates/forc
forc --version
```

## 2. Write Your First Contract

Create `Counter.for`. Notice how closely the syntax mirrors Solidity `0.8.x`, while using `tag32` for privacy-preserving contract-scoped caller identities:

```solidity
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

Always pass `--storage slots` for new contracts on Protocol V7+ (`Chain 4314` and Mainnet). This targets `solid:chain-state/slots@0.1.0`, enables receipt events, and writes a deterministic storage layout manifest:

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
  owner()                 0x8da5cb5b
  count()                 0x06661abd
  increment(uint256)      0x7cf5dab0
  reset(uint256)          0x109a3c42
  current()               0x9fa6a6e3
```

> **Note:** On Protocol V12+, selector `0x00000000` is reserved exclusively for one-time creator-only initialization (`constructor` / `init`). No third party can front-run or re-run your constructor after deployment.

## 4. Deploy and Call with `libfortitude`

Install the official TypeScript/JavaScript SDK (`npm install libfortitude`) and connect to the public Maranaia RPC (`https://rpc.testnet-maranaia.fortitude.grexie.com`):

```ts
import fs from "node:fs";
import { FortitudeClient, ShieldedWallet, encodeFip4Call } from "libfortitude";

const rpc = new FortitudeClient("https://rpc.testnet-maranaia.fortitude.grexie.com");
const wallet = ShieldedWallet.fromSeed(process.env.FORT_SEED_HEX!);

// 1. Deploy the compiled .solid component (shielded deploy transaction)
const solidBytes = fs.readFileSync("counter.solid");
const deploy = await rpc.deployContract(wallet, solidBytes, {
  initArgs: encodeFip4Call("0x00000000", [{ type: "uint256", value: 10n }]),
});
console.log("Deployed Counter at:", deploy.contractAddress);

// 2. Read-only view call (free, no STARK proof required)
const before = await rpc.call({
  to: deploy.contractAddress,
  dataHex: encodeFip4Call("current()"),
});
console.log("Initial count:", before.outputHex); // 10 (32-byte little-endian uint256)

// 3. State-mutating shielded call
const tx = await rpc.callContract(wallet, deploy.contractAddress, {
  dataHex: encodeFip4Call("increment(uint256)", [{ type: "uint256", value: 5n }]),
});
console.log("Finalised in block:", tx.blockHeight, "events:", tx.receipt.events);
```

## 5. Query Contract State & Historical Blocks

You can read live or historical contract state directly via [Fortitude RPC](/rpc/contracts-and-state.md):

```bash
# Latest view call
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/call \
  -H 'content-type: application/json' \
  -d '{"to":"fort1...","data_hex":"9fa6a6e3"}'

# Historical view call at an earlier finalized block height (archive nodes)
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/call \
  -H 'content-type: application/json' \
  -d '{"to":"fort1...","data_hex":"9fa6a6e3","height":1200}'
```

## Next Steps

- Learn every supported type, array, mapping, struct, and slot-packing rule in [Types & Storage](types-and-storage.md).
- Explore modifiers, events, and custom errors in [Functions, Events & Errors](functions-and-control-flow.md).
- Build multi-contract protocols with [Inheritance & Cross-Contract Calls](contracts-and-composability.md).
