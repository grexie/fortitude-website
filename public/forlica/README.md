# Forlica Reference

Forlica (`.for`) is Fortitude's Solidity-familiar, statically typed, **deterministic integer-only** smart contract language. Its standalone compiler `forc` compiles **both `.for` and Solidity `.sol` source files** (including **inline Yul `assembly { ... }` blocks** and bidirectional `.for` ↔ `.sol` imports) directly into validated WASI Preview 2 `.wasm` components and `.solid` envelopes — with zero floating-point opcodes, native post-quantum cryptography, privacy-preserving `tag32` caller identities, and first-class `FIP-114` zero-knowledge circuits and `FIP-115` shielded custody.

## Guide Index

| Page | Topics Covered |
|---|---|
| [Getting Started](getting-started.md) | Installing `forc`, writing your first contract, compiling to `--storage slots`, inspecting FIP-4 selectors & ABI, deploying to Maranaia (`Chain 4314`), and calling methods |
| [Types & Storage](types-and-storage.md) | Integer-only scalars (`uint8..256`, `int8..256`), `bool`, `bytes1..32`, `tag32`/`address`, `string`/`bytes`, `enum`, UDVTs, `struct`, fixed `T[N]` & dynamic `T[]` arrays, `mapping`, `delete`, checked vs `unchecked` math, and slot layout rules |
| [Functions, Events & Errors](functions-and-control-flow.md) | Visibility, mutability (`view`/`pure`/`payable`), `constructor` & creator-only `0x00000000` `init`, multi-return tuples, `modifier`s, receipt `event`s, `require`/`assert`/`revert`/custom `error`s, and control flow |
| [Inheritance & Cross-Contract Calls](contracts-and-composability.md) | Multi-file `import`, `abstract contract`, C3 inheritance (`virtual`/`override`/`super`), `library` + `using`, typed interface casting (`FIP-114` Level 3 `call-contract`/`static-call`), `try`/`catch`, `delegatecall` (`FIP-1967`), `cloneContract` (`FORTCLN1`), and `sload`/`sstore` |
| [ABI, Context & PQ Crypto](abi-and-crypto.md) | Canonical `FIP-4` 4-byte `SHA3-256` selectors, `abi.encode*`/`abi.decode`, `bytes.concat`/`string.concat`, `msg.sender` (`tag32`), `msg.sig`, `block.*`, `gasleft()`, `sha3`, `crypto.blake3`, `crypto.poseidon2`, `crypto.verifyMlDsa65/87`, and `crypto.verifySlhDsa` |
| [Shielded ZK & Custody](shielded-zk-and-custody.md) | `FIP-114` Level 2 `noteset`, `merkle20`, `function ... external shielded` + `circuit { ... }`, `zk.verify`, and `FIP-115` Mode A & Mode B host-enforced shielded custody |
| [Deferred Execution (`FIP-117`)](deferred-execution.md) | Native `defer(timestamp, gasLimit?) if (guard?) { ... }`, reserved 1s consensus slots, bounded catch-up batches, self-funding custody recurrence, proxy scope, and Foundry `vm.warp()`/`vm.processDeferred()` testing |
| [Solidity (`.sol`) & Inline Assembly](solidity-and-assembly.md) | Compiling `.sol` files directly with `forc`, bidirectional `.for` ↔ `.sol` imports, inline Yul `assembly { ... }` lowered to Solid IR (WAT), `keccak256`, `tload`/`tstore`, and EVM vs. Fortitude IR analogies & differences |
| [Foundry for Fortitude (`foundry-fortitude`)](foundry-fortitude.md) | Using `forge`, `cast`, and `anvil` with Forlica (`forlica-foundry-adapter`, `wasm32-wasip2` artifacts, native testing & fuzzing, Fortitude cheatcodes like `vm.dealShielded`/`vm.prankCallerTag`, Fortscan verification, and `anvil --network fortitude`) |
| [Security & Agent Auditing](security-and-auditing.md) | Fortitude-specific auditing checklist, `tag32(0)` Mode A guards, millisecond timestamps, ZK circuit binding, `FIP-115` custody liveness, `FIP-1967` SHA3 slots, and zero-custody deployment |

## Key Design Invariants

- **Strictly integer-only:** Floating-point types (`f32`, `f64`, `float`, `fixed`) and literals (`1.5`) are rejected at compile time and at the `FortVm` validation gate to guarantee bit-identical consensus execution across ARM64 and x86-64 validators.
- **Privacy by default:** `msg.sender` is a 32-byte contract-scoped `tag32` derived per caller and per contract — never the user's persistent `fort1...` address. There is no `tx.origin`.
- **Compact `FIP-4` ABI:** Selectors are the first 4 bytes of `SHA3-256(canonicalSignature)` (`0x00000000` is reserved for creator-only `init`). Integers are little-endian on the wire; dynamic `bytes` and `string` values use compact `u16` little-endian length prefixes.
- **Checked math by default:** `+`, `-`, `*`, `/`, `%`, `**`, and unary `-` revert atomically on overflow, underflow, or division by zero. Wrap explicitly with `unchecked { ... }` when modular arithmetic is intended.
- **Zero external toolchain:** `forc` emits ready-to-deploy WASI Preview 2 `.wasm` components and `.solid` envelopes (up to `131,072` bytes / `128 KiB` in Protocol `V18`; `64 KiB` on historical `V7`–`V17`) without invoking `rustc` or `llvm`.

## `forc` CLI Quick Reference

```bash
# Compile a contract (defaults to V7+ --storage slots in forc v0.8.9+)
forc build Counter.for \
  --out counter.wasm \
  --solid counter.solid \
  --abi counter.abi.json \
  --layout counter.layout.json

# Compile a FIP-114 Level 2 shielded ZK contract + FTL2ST02 circuit manifest
forc build PrivateToken.for \
  --out token.wasm \
  --solid token.solid \
  --abi token.abi.json \
  --circuits token.circuits.json

# Resolve multi-file imports from additional include paths (-I works on build, selectors, abi & check-upgrade)
forc build Vault.for -I ./lib --solid vault.solid

# Verify storage-layout upgrade compatibility for FIP-1967 proxies
forc check-upgrade VaultV1.for VaultV2.for -I ./lib

# Print deterministic FIP-4 selectors & FRC-165 interface IDs
forc selectors Counter.for

# Print canonical FIP-4 JSON ABI to stdout
forc abi Counter.for
```

## Related Specifications

- [FORLICA.md](/specs/FORLICA.md) — Normative language specification and Solidity `0.8.x` feature-parity matrix
- [FIP-4.md](/specs/FIP-4.md) — Canonical ABI wire encoding and selector derivation
- [FIP-114.md](/specs/FIP-114.md) — Recursive STARKs, Level 2 `circuit` blocks, and Level 3 cross-contract composability
- [FIP-115.md](/specs/FIP-115.md) — Host-enforced shielded contract custody (Mode A & Mode B)
- [FIP-101.md](/specs/FIP-101.md), [FIP-116.md](/specs/FIP-116.md), [FIP-119.md](/specs/FIP-119.md), & [FIP-120.md](/specs/FIP-120.md) — `40M` genesis allocation (`27.9M` 4-pool Grants DAO + `2.1M` Fortitude Bounty + `8M` Grexie Dev + `500K` Liquidity Pool + `500K` Advisory + `1M` Investor) & transparent `FORT101V` DAO vesting auto-claim
- [FIP-117.md](/specs/FIP-117.md) — Native deferred execution (`defer(...)`, reserved consensus slots, V16 hardening, and defer-context-only opcodes)
- [RPC Reference](/rpc/) — Deploying, calling, and inspecting contracts via Fortitude RPC
- [Fortitude Agent Skill](/skill/SKILL.md) — Ecosystem skill directory (Fortscan, Honeypot, Grants MCP), testnet faucet assistance, and Forlica agent auditing guidelines
