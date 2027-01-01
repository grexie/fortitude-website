# Solidity (`.sol`) & Inline Yul Assembly on Fortitude

`forc` natively compiles **both Forlica (`.for`) and Solidity (`.sol`)** source files — including **inline Yul `assembly { ... }` blocks** — directly into deterministic, integer-only Fortitude WASI Preview 2 (`.wasm` / `.solid`) components with zero external toolchain dependencies (`solc`, `rustc`, and `llvm` are not required).

`.for` files can freely `import` `.sol` files, and `.sol` files can freely `import` `.for` files, allowing Ethereum developers to reuse existing Solidity libraries and contracts immediately while adopting Fortitude's post-quantum cryptography, `FIP-114` zero-knowledge circuits, and `FIP-115` shielded custody incrementally.

## 1. Compiling `.sol` Files & Bidirectional `.for` ↔ `.sol` Imports

Every `forc` subcommand (`build`, `selectors`, `abi`, `check-upgrade`, `verify`) accepts `.sol` and `.for` inputs interchangeably:

```bash
# Compile a Solidity (.sol) contract directly to Fortitude WASI P2 .wasm + .solid + FIP-4 ABI
forc build Token.sol \
  --storage slots \
  --out token.wasm \
  --solid token.solid \
  --abi token.abi.json \
  --layout token.layout.json

# Inspect FIP-4 SHA3-256 selectors & FRC-165 interface IDs
forc selectors Token.sol

# Verify storage-layout upgrade compatibility across .sol or .for implementations
forc check-upgrade VaultV1.sol VaultV2.for -I ./lib

# Verify multi-file .sol / .for source bundles on Fortscan
forc verify fort1... Token.sol -I ./lib --api-key "$FORTSCAN_API_KEY"
```

### Bidirectional Imports

Both `.for` and `.sol` files share the same cycle-safe import resolver (with `-I <dir>` search paths, double or single quotes, wildcard imports, selective imports, symbol aliases `as`, and automatic `.for`/`.sol` extension resolution if omitted):

```forlica
// HybridVault.for — Forlica contract importing a Solidity library with inline assembly
pragma forlica ^0.8.0;
import {BitMath as BM} from './BitMath.sol';

contract HybridVault {
    using BM for uint256;

    function scaled(uint256 a, uint256 b) external pure returns (uint256) {
        return a.addTwice(b);
    }
}
```

```solidity
// HybridRouter.sol — Solidity contract importing a Forlica PQ-crypto library
pragma solidity ^0.8.20;
import "./FortHash.for";

contract HybridRouter {
    function domainTag(uint256 a, uint256 b) external pure returns (bytes32 tag) {
        tag = FortHash.tagPair(a, b);
    }
}
```

Supported Solidity `.sol` syntax includes:
- `pragma solidity ...;`, `pragma abicoder v2;`, and `pragma forlica ...;`
- Single-quoted (`'...'`) and double-quoted (`"..."`) string literals, plus `hex"..."`
- Non-fractional scientific integer literals (`1e18`, `25e6`; fractional/negative exponents like `1.5` or `1e-3` remain rejected by the integer-only gate)
- Currency & Fortitude millisecond time denominations (`wei`, `gwei`, `ether`, `seconds`, `minutes`, `hours`, `days`, `weeks`)
- All 8-bit integer widths (`uint8..uint256`, `int8..int256`), `address payable`, `payable(x)`, `address(this)`, `address(this).balance`, `msg.value`, `new bytes(n)`, `new T[](n)`, `type(C).name`, `anonymous` events, `override(A, B)`
- Named return parameters with implicit return (`function f() external pure returns (uint256 out) { assembly { out := 42 } }`)
- `receive() external payable` and `fallback(bytes calldata input) external returns (bytes memory)`
- Low-level `(bool ok, bytes memory ret) = target.call{value: v}(data)`, `target.staticcall(data)`, and `target.delegatecall(data)`
- Bit-exact Ethereum `keccak256(...)` alongside Fortitude's native host `sha3(...)`

## 2. Inline Yul Assembly (`assembly { ... }`) → Solid IR

`forc` parses `assembly { ... }` and `assembly ("memory-safe") { ... }` blocks and lowers every Yul statement and EVM opcode directly into deterministic, integer-only **Solid IR (WASI P2 WAT)** — emitted strictly on demand so contracts without inline assembly pay zero bytes of overhead.

### Supported Yul Language Constructs
- **Variables & multi-return:** `let x := expr`, `let x`, `let a, b := fn()`, `x := expr`, `a, b := fn()` (all Yul values are 256-bit words)
- **Control flow:** nested `{ ... }` scopes, `if cond { ... }`, `switch expr case lit { ... } default { ... }`, `for { init } cond { post } { body }`, `break`, `continue`
- **Local Yul functions:** `function f(a, b) -> r1, r2 { ... leave }` (supports recursion, forward calls, and multi-value returns)
- **Outer Solidity / Forlica variable interop:**
  - Read and write outer `uint*`, `int*`, `bool`, `bytes4`, `bytes1..32`, `address`/`tag32`, and `bytes`/`string` locals cleanly with automatic endianness bridging
  - Outer `bytes` / `string` variables are automatically bridged into EVM linear memory as `[u256_be(len) || payload]`, so standard patterns like `mload(data)` (length) and `mload(add(data, 0x20))` (first 32 bytes) work identically to `solc`
  - Access state variable V7 storage slots and packed byte offsets directly via `myVar.slot` and `myVar.offset`
  - Reference `constant` variables and canonical `FIP1967_*_SLOT` constants directly inside `assembly`

### Example: OpenZeppelin-Style Yul Proxy on Fortitude

```solidity
pragma solidity ^0.8.20;

contract YulTransparentProxy {
    // Canonical Fortitude FIP-1967 SHA3-256 implementation slot
    bytes32 private constant IMPL_SLOT = FIP1967_IMPL_SLOT;

    constructor(address initialImpl) {
        assembly {
            sstore(IMPL_SLOT, initialImpl)
        }
    }

    fallback() external payable {
        assembly {
            let impl := sload(IMPL_SLOT)
            calldatacopy(0, 0, calldatasize())
            let ok := delegatecall(gas(), impl, 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            switch ok
            case 0 { revert(0, returndatasize()) }
            default { return(0, returndatasize()) }
        }
    }
}
```

### Yul Opcode → Fortitude Solid IR Lowering Reference

| Category | Supported Yul Opcodes | Solid IR Lowering & Semantics |
|---|---|---|
| **256-bit Arithmetic** | `add`, `sub`, `mul`, `div`, `sdiv`, `mod`, `smod`, `addmod`, `mulmod`, `exp`, `signextend` | Wrapping `mod 2^256`; **`div(x, 0) == 0`**, **`mod(x, 0) == 0`**, `sdiv(INT256_MIN, -1) == INT256_MIN`; exact 257-bit `addmod` and O(256) 512-bit `mulmod` |
| **Logic & Bitwise** | `lt`, `gt`, `slt`, `sgt`, `eq`, `iszero`, `and`, `or`, `xor`, `not`, `byte`, `shl`, `shr`, `sar` | Exact EVM argument order (`shl(shift, value)`, `byte(msbIdx, x)`) |
| **Virtual Memory** | `mload`, `mstore`, `mstore8`, `msize`, `mcopy` (EIP-5656) | Bounds-checked 64 KiB big-endian virtual EVM memory arena lazily allocated in Wasm linear memory (`0x40` initialized to `0x80`) |
| **Persistent Storage** | `sload`, `sstore` | Lowered to `solid:chain-state/slots` (`V7+`) or `kv`, converting Yul LE 256-bit words ↔ V7 big-endian 32-byte slot words so `var.slot` / `var.offset` match 1-for-1 |
| **Transient Storage** | `tload`, `tstore` (EIP-1153) | **Requires `forc >= 0.8.7` + `--storage slots`:** lowers to host-backed `solid:chain-state/slots@0.1.0::{tload, tstore}`, scoped per `(tx, contract_address)`, rolled back on subcall revert/trap via `TxOverlay`, and forbidden in `static-call` frames. **WARNING:** On **`forc < 0.8.7`** (or `--storage legacy`), `tload`/`tstore` was call-frame-local in guest linear memory (reset on every `execute()` invocation) and **fails completely open for reentrancy locks** — NEVER use `tload`/`tstore` locks on `forc < 0.8.7`! |
| **Calldata & Return** | `calldataload`, `calldatasize`, `calldatacopy`, `returndatasize`, `returndatacopy`, `return`, `revert`, `stop`, `invalid`, `pop` | Zero-padded reads beyond `calldatasize()`; `return(p, n)` returns raw bytes verbatim from `execute` without extra FIP-4 wrapping |
| **Cross-Contract Calls** | `call`, `staticcall`, `delegatecall` | Lowered to Fortitude `call-contract`, `static-call`, and `delegate-call` host primitives with 32-byte contract addresses and full return/revert buffer capture |
| **Hashing** | `keccak256(p, n)` + Fortitude `sha3(p, n)`, `poseidon2(p, n)` | `keccak256` executes pure integer-only bit-exact Ethereum `Keccak-256` (`0x01` pad); `sha3` and `poseidon2` call host-accelerated `solid:crypto-pq/primitives` |
| **Context** | `caller`, `address`, `callvalue`, `number`, `timestamp`, `gas`, `selfbalance` | `caller()` = 32B contract-scoped `caller_tag`, `address()` = 32B contract addr, `callvalue()` = `FIP-115` disclosed value, `timestamp()` = Unix **ms**, `gas()` = remaining fuel, `selfbalance()` = `FIP-115` free custody |
| **Events** | `log0`, `log1`, `log2`, `log3`, `log4` | Emits structured receipt events via `solid:chain-state/slots::emit-event` (`--storage slots`) |

## 3. EVM vs. Fortitude Solid IR — Critical Analogies & Differences

When porting `.sol` contracts or auditing mixed `.sol`/`.for` codebases, pay close attention to these deliberate protocol differences:

| Area | Ethereum EVM | Fortitude Solid IR (`forc`) | Action Required When Porting `.sol` |
|---|---|---|---|
| **Addresses & `msg.sender`** | 20-byte global EOA / contract `address` | **32-byte** `tag32` (contract-scoped pseudonym `Poseidon2-16(spend_key, contract)` for callers; 32-byte `fort1...` payload for contracts) | Never mask addresses with `uint160(...)` or `0x0000...ffff` (20-byte truncation corrupts 32-byte Fortitude tags!). Never assume `msg.sender` is identical across two different contracts. |
| **`tx.origin` / `origin()`** | Exposes EOA origin | **Compile-time error (forbidden)** | Fortitude is shielded-only and never exposes a user's persistent origin address. Use `msg.sender` or explicit PQ signatures / `FIP-114` ZK proofs. |
| **`block.timestamp` & Time Units** | Unix **seconds** (`1 days == 86_400`) | Unix **milliseconds** (`uint64`); `forc` scales `1 seconds = 1_000`, `1 days = 86_400_000`, `1 weeks = 604_800_000` | Prefer `1 days` / `1 hours` unit suffixes instead of hardcoded numeric `86400` constants! Replace raw second constants with millisecond values (`× 1_000`). |
| **Native Value & `receive()`** | `msg.value` auto-credited to `address(this).balance`; `addr.transfer` sends plaintext ETH | **`FIP-115` shielded custody:** `msg.value` maps to `msg.disclosedValue`; `address(this).balance` maps to `custody.balances().freeBalance`. `receive() external payable` auto-accepts disclosed value; regular `payable` functions MUST call `custody.accept()` when positive disclosed value is attached. Outbound shielded payouts use **`custody.emitSealedOutput(amount, sealedEnvelope)`** (requires **`forc >= 0.8.7`**, CSPRNG off-chain-sealed 1,813-byte `FIP-118` ML-KEM-1024 envelope; avoid deterministic `shielded.emitNote(...)` for sensitive payouts as it leaks amounts/recipients to observers knowing the recipient's `forts3:` key). | Call `custody.accept()` in custom `payable` functions; use `custody.emitSealedOutput(...)` (`forc >= 0.8.7`) with CEI + envelope/commitment replay tracking; never query `other.balance`. |
| **Hashing (`keccak256` vs `sha3`)** | `keccak256` everywhere (selectors, storage, EIP-712) | **`keccak256(...)`** computes bit-exact Ethereum `Keccak-256` (`0x01` pad, matching V7 mapping slot hashing); **`sha3(...)`** calls host NIST `SHA3-256` (`0x06` pad); **FIP-4 method selectors ALWAYS use NIST `SHA3-256`!** | Do NOT hardcode Ethereum 4-byte Keccak selectors (`0xa9059cbb`) when calling Fortitude contracts — use `IFRC20.transfer.selector` or `abi.encodeWithSignature(...)` / `abi.encodeCall(...)`! |
| **ABI Wire Encoding** | 32-byte word-padded big-endian ABI | Compact **FIP-4** binary ABI (4-byte `SHA3-256` selectors, little-endian integers, `u16` LE length prefixes for `bytes`/`string`; `0x00000000` reserved for creator-only `init`) | Always use `abi.encode*` / `abi.decode` (or `libfortitude`) rather than hand-crafting 32-byte-padded EVM calldata for Fortitude contract calls. |
| **Proxy Storage Slots** | `EIP-1967` `Keccak-256(...) - 1` (`0x360894...`) | **`FIP-1967`** NIST `SHA3-256("fort:proxy:*:v1:")` built-ins (`FIP1967_IMPL_SLOT`, `FIP1967_ADMIN_SLOT`, `FIP1967_TIMELOCK_SLOT`, `FIP1967_FROZEN_SLOT`) | Replace Ethereum `0x360894...` constants with `FIP1967_IMPL_SLOT` so Fortscan and tooling recognize your proxy cleanly. |
| **Contract Factories (`CREATE`/`CREATE2`)** | Dynamic EVM initcode deployment | **`create` / `create2` rejected** (integer-only Wasm cannot compile dynamic bytecode on-chain) | Use Fortitude's native **`cloneContract(sourceImpl, salt, initPayload)`** (`FORTCLN1`) + `initCloned(...)` or deploy via `FORTDEP1`. |
| **`selfdestruct`, `extcode*`, `prevrandao`, `basefee`** | EVM-specific opcodes | **Rejected with clear diagnostics** | Fortitude has no `selfdestruct` (use `FIP-1967` `freezeImplementation()`), uses `FRC-165` `supportsInterface` instead of `extcodesize`, and uses `FIP-100` fixed resource fees. |
| **Gas Stipends vs Deterministic Fuel** | Mutable gas forwarding in `call(g, ...)` | Deterministic host fuel metering; `gas()` returns remaining VM fuel (`gasleft()`); `gas` arg in Yul `call`/`staticcall`/`delegatecall` is accepted and bounded by host fuel | Do not depend on 2300-gas reentrancy stipends — always use Checks-Effects-Interactions (CEI) + persistent `nonReentrant` (or `tstore`/`tload` transient locks **strictly** when compiled with **`forc >= 0.8.7` AND `--storage slots`**; NEVER on `forc < 0.8.7` or `--storage legacy`!). |
| **Deployment Bytecode Cap** | `24,576 B` (`EIP-170`) | **`131,072 B` (`128 KiB`)** WASI P2 component & `.solid` envelope in Protocol `V18` (`64 KiB` on historical `V7`–`V17`) | All runtime helpers (`keccak256`, Yul memory/calls, wide shifts/bitwise) are emitted strictly on demand to stay well below the `128 KiB` Protocol `V18` cap. |

## 4. Keep Your Foundry Workflow

Ethereum developers migrating `.sol` projects can continue using `forge`, `cast`, and `anvil` with Fortitude via [`foundry-fortitude`](foundry-fortitude.md) (`forge build`, `forge test --network fortitude` with shielded cheatcodes & fuzzing, `forge create`, `forge verify-contract`, `cast`, and `anvil --network fortitude`).
