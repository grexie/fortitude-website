# Security & Agent Auditing Guide

Companion to the [Fortitude Agent Skill](/skill/SKILL.md), [FIP-4](/specs/FIP-4.md), [FIP-103](/specs/FIP-103.md), [FIP-114](/specs/FIP-114.md), [FIP-115](/specs/FIP-115.md), and [FIP-1967](/specs/FIP-1967.md).

Forlica shares familiar Solidity syntax, but executes inside Fortitude's **post-quantum, privacy-first, integer-only Solid WASI Preview 2 VM**. Many subtle bugs arise when developers or AI agents carry over Ethereum assumptions (seconds timestamps, global `msg.sender` addresses, Keccak-256 proxy slots, or unconstrained public inputs alongside ZK proofs).

This guide provides concrete **vulnerable vs. safe** patterns for both human engineers and AI auditing agents.

## 1. Guard Against `tag32(0)` Under `FIP-103` Mode A & Understand Mode B0 (`version: 4`)

Under `FIP-103` **Mode A** (zero-note anonymous sponsored onboarding), consensus enforces `msg.sender == tag32(0)` (`0x00...00`). If a contract stores user balances or checks `owner` without rejecting `tag32(0)`, a zero-value initialization bug or Mode A sponsored call can collide with the zero slot.

Under `FIP-103` **Mode B0 (`version: 4`)**, a zero-note user proves ownership of a non-zero contract-scoped `caller_tag` (`msg.sender != tag32(0)`) via a dedicated STARK proof without spending a note — valid for authenticated sponsored calls and `FORTDEP1` creator `init` when `caller_tag` matches `expected_creator_tag`. Always audit whether an entrypoint expects:
- **Authenticated caller (`msg.sender != tag32(0)`):** satisfies Mode B0, Mode B, and self-funded calls.
- **Anonymous Mode A onboarding (`msg.sender == tag32(0)`):** MUST authenticate the caller explicitly via domain-separated, nonce-protected `crypto.verifyMlDsa65(...)` or an `FIP-114` Level 2 `circuit { ... }` proof.

```forlica
// VULNERABLE: accepts anonymous zero-tag callers under FIP-103 Mode A
function registerProfile(string memory handle) external {
    handles[msg.sender] = handle;
}

// SAFE: require an authenticated shielded caller tag (Mode B0, Mode B, or self-funded)
function registerProfile(string memory handle) external {
    require(msg.sender != tag32(0), "authenticated caller required");
    require(bytes(handle).length > 0 && bytes(handle).length <= 64, "invalid handle");
    handles[msg.sender] = handle;
}
```

## 2. `block.timestamp` Is Milliseconds (`uint64`), Not Seconds

On Ethereum, `block.timestamp` is Unix seconds. On Fortitude, `block.timestamp` is **Unix milliseconds (`uint64`)**. Treating milliseconds as seconds makes cliffs, timelocks, and expiries **1,000× shorter** than intended!

```forlica
// VULNERABLE: 86_400 ms is 86.4 seconds, NOT 1 day!
uint64 constant BAD_TIMELOCK = 86_400;

// SAFE: explicit millisecond time constants
uint64 constant ONE_SECOND_MS = 1_000;
uint64 constant ONE_HOUR_MS   = 3_600_000;
uint64 constant ONE_DAY_MS    = 86_400_000;
uint64 constant TIMELOCK_MS   = 2 * ONE_DAY_MS;
```

## 3. Contract-Scoped `msg.sender` Semantics

In Fortitude, `msg.sender` (`msg.callerTag`) is a **contract-scoped pseudonym** (`Poseidon2-16(spend_key, contract)`), or an unlinkable ephemeral tag if the wallet chooses ephemeral mode.

- **Never assume `msg.sender` matches across two different contracts:** User Alice's `msg.sender` in `Router` is completely different from Alice's `msg.sender` in `Token`.
- **Cross-contract calls (`A -> B`):** Inside `B`, `msg.sender` is Contract `A`'s 32-byte contract address (`A`), NOT Alice's tag.
- **Zero-address-exposure (`FIP-114` Level 2) contracts:** Private tokens (`FRC-34`), NFTs (`FRC-734`), and vaults (`FRC-4634`) MUST NOT reference `msg.sender` at all — `forc` then strips the `caller-tag` import entirely.

## 4. `FIP-114` Level 2 Circuit & Nullifier Safety

Every `function ... external shielded` splits into a client-proved `circuit { ... }` (enforced strictly one per function and strictly before any state change) and an on-chain state update. Under **`FTL2ST02` / `FTL2PF02`** (`v0.8.7+` / `v0.9.0`, `MAX_L2_PROOF_BYTES = 262_144` / `<= 256 KiB`), the host automatically binds `(chain_id, this.address)` into every Level 2 STARK transcript and derives contract-name-independent `verifier_id`s. Audit four mandatory invariants:

1. **Bind EVERY public argument inside `circuit { ... }`** so a relayer cannot mutate outputs or recipients after proving.
2. **Use exact `uint128` addition constraints (`==` / `!=` only):** `circuit { ... }` supports `==` and `!=` (NOT `<=`); `require(inVal == outValA + outValB)` lowers to exact range-checked `U128LinearEq` conservation with zero wrap-around.
3. **Make commitments and nullifiers domain-separated and contract-bound:** The first argument of `crypto.poseidon2(dom, ...)` inside `circuit { ... }` MUST be a raw `u32` integer literal (`< 0x7f000001`, e.g., `0x01` / `0x02`) or a built-in `DOM_*` identifier (`DOM_FRC34_ENTRY`, `DOM_FRC34_NF`, etc.)—never a user-defined `bytes32 constant`. Pass distinct domain tags and `this.address` so a single note has exactly one valid nullifier and commitments cannot collide with nullifiers.
4. **Verify root freshness and nullifier uniqueness before mutating state:**

```forlica
// SAFE FIP-114 Level 2 spend pattern (verified with forc >= 0.8.9 --circuits)
contract SpendNoteExample {
    noteset private notes;

    function spendNote(
        bytes32 anchorRoot,
        bytes32 nullifier,
        bytes32 outCmA,
        bytes32 outCmB,
        private uint128 inVal,
        private bytes32 inSecret,
        private merkle20 inPath,
        private uint128 outValA,
        private bytes32 outSecretA,
        private uint128 outValB,
        private bytes32 outSecretB,
        bytes memory zkProof
    ) external shielded {
        circuit {
            // 1. Exact range-bounded 128-bit conservation (U128LinearEq; circuit supports == / !=)
            require(inVal == outValA + outValB);
            // 2. Domain-separated (0x01), contract-bound membership in anchorRoot
            bytes32 inCm = crypto.poseidon2(0x01, this.address, inVal, inSecret);
            require(merkleRoot(inCm, inPath) == anchorRoot);
            // 3. Deterministic, domain-separated (0x02) nullifier tied to inCm and inSecret
            require(crypto.poseidon2(0x02, this.address, inCm, inSecret) == nullifier);
            // 4. Bind every public output commitment
            require(crypto.poseidon2(0x01, this.address, outValA, outSecretA) == outCmA);
            require(crypto.poseidon2(0x01, this.address, outValB, outSecretB) == outCmB);
        }

        // On-chain checks BEFORE effects
        require(notes.isValidRoot(anchorRoot), "unknown root");
        require(!notes.isNullified(nullifier), "double spend");
        notes.nullify(nullifier);
        notes.insert(outCmA);
        notes.insert(outCmB);
    }
}
```

## 5. `FIP-115` Shielded Custody (Mode A & Mode B)

Forlica exposes six `custody.*` builtins (`forc >= 0.8.7`): `custody.accept() -> uint128`, `custody.balances() -> (uint128 totalCustody, uint128 reservedTotal, uint128 freeBalance)`, `custody.burn(uint128 amount)` *(returns `void`)*, **`custody.emitSealedOutput(uint128 amount, bytes memory sealedEnvelope) -> bytes32`**, `custody.acceptNote() -> bytes32` *(0 args)*, and `custody.forwardNote(bytes32 noteCm, tag32 target, bytes memory payload) -> bytes memory`. Exclusive reservation bucket operations (`reserve`, `release`, `reclaim`) exist on the raw Rust WIT `solid:chain-ctx/custody@0.1.0` interface (not as Forlica builtins).

- **Always call `custody.accept()`** in `payable` Mode A functions, guard `msg.sender != tag32(0)`, and credit ONLY the returned `received` amount.
- **Audit `custody.emitSealedOutput(amount, sealedEnvelope)` (`forc >= 0.8.7`):** Verify `sealedEnvelope.length == 1813` (`FIP-118` `ML-KEM-1024`), debit per-user balances BEFORE calling `custody.emitSealedOutput` (CEI + `nonReentrant`), track both `usedEnvelopeHashes[sha3(sealedEnvelope)]` and `usedCommitments[noteCm]` against replay, and confirm canonical `stealth_pk_hash` validation is respected. Avoid deterministic `shielded.emitNote(...)` for sensitive payouts as it leaks amounts/recipients to observers knowing the recipient's `forts3:` key.
- **Explicit Mode B (`PUB_N = 92`) & privacy boundary:** Top-level Mode B hidden-amount deposits set `has_mode_b_deposit` in the STARK proof (bound into `FIP-103` `v5` sponsor body digests) and use `CustodyTransformAir` (`FTCSTY01` `v2` `(chain_id, genesis_hash)` binding). Entrypoints expecting hidden deposits MUST call `custody.acceptNote()` (0 args, returning `bytes32`) explicitly or consensus reverts. Note that Mode B provides **amount confidentiality**, NOT graph unlinkability (`in_note_cms` and `burn_amount` are public).
- **Rust WIT bucket liveness:** For raw Rust WIT contracts using `solid:chain-ctx/custody@0.1.0::{reserve, release, reclaim}`, every reserved bucket must define a reachable `release` and bounded-expiry `reclaim` path so escrowed FORT can never be locked forever.

## 6. Creator-Locked Constructors (`0x00000000` / `FORTDEP1`) & `FIP-1967` Upgrades

- **Always deploy constructors inside `FORTDEP1`:** Raw bytecode deployment without `FORTDEP1` leaves `pending_creator_init: null` and disables `0x00000000`.
- **Use Fortitude `SHA3-256` proxy slots — NEVER Ethereum Keccak slots:** Always reference `FIP1967_IMPL_SLOT`, `FIP1967_ADMIN_SLOT`, `FIP1967_TIMELOCK_SLOT`, and `FIP1967_FROZEN_SLOT`.
- **Check upgrade compatibility mechanically before every upgrade:**
  ```bash
  forc check-upgrade OldImpl.for NewImpl.for
  ```
  Only append new storage variables at the end. Keep `--storage slots` homogeneous between proxy and implementation, and verify `sload(FIP1967_FROZEN_SLOT) == bytes32(0)` before updating `FIP1967_IMPL_SLOT`.

## 7. Reentrancy, `tload`/`tstore`, `try`/`catch` & Checked Arithmetic

- Apply **Checks-Effects-Interactions (CEI)** and a persistent storage `nonReentrant` modifier on every function that performs cross-contract `call-contract` or `custody.emitSealedOutput(...)`.
- **CRITICAL `tload`/`tstore` Reentrancy Warning (`DOCS-001`):** Host-backed, transaction-scoped, `TxOverlay`-checkpointed `tload`/`tstore` (`solid:chain-state/slots@0.1.0`, forbidden in `static-call`) requires **`forc >= 0.8.7` AND `--storage slots`**. On **`forc < 0.8.7`** (or `--storage legacy`), Yul `tload`/`tstore` was lowered to guest-linear-memory storage that reset on every `execute()` call — **failing completely open for reentrancy locks**! Flag any transient reentrancy guard compiled with `forc < 0.8.7` or `--storage legacy` as **Critical**; prefer persistent `nonReentrant` unless the build strictly enforces `forc >= 0.8.7` + `--storage slots`.
- When using `try ITarget(target).fn() { ... } catch { ... }`, remember that a callee revert rolls back **only the callee's overlay**. Never mutate optimistic state before `try` without restoring it in `catch`.
- Mark all read-only external interfaces `view` or `pure` so `forc` emits host `static-call`.
- Audit every `unchecked { ... }` block and every narrowing integer cast (`uint256 -> uint128/uint64/uint16`). Always multiply before dividing and round in favor of the protocol/vault.

## 8. `FIP-103` Gas Sponsorship & Resource Bounds

- **Reverted sponsored transactions still burn sponsor budget** (`charge_on_revert` is unconditional). Always bind a narrow `target_scope`, strict `max_fee_per_tx` and `max_spend_per_epoch` caps, and fail cheaply on invalid inputs.
- **Avoid unbounded loops** over storage arrays (`T[]`) that can hit slot fuel limits or exceed the `64`-event / `4,096`-byte per-transaction receipt cap.
- **Bytecode ceiling:** Keep compiled `.solid` / `.wasm` components strictly `<= 131,072 B` (`128 KiB`) on Protocol `V18` (`<= 65,536 B` / `64 KiB` on historical `V7`–`V17`).
- **Replay protection for PQ signatures:** Every `crypto.verifyMlDsa65`, `verifyMlDsa87`, or `verifySlhDsa` verification MUST include a domain prefix, `chain_id`, contract address, monotonic nonce (consumed before external calls), and millisecond expiry timestamp.

## 9. Auditing Ported Solidity (`.sol`) & Inline Yul Assembly (`assembly { ... }`)

`forc` compiles `.sol` files, bidirectional `.for` ↔ `.sol` imports, and inline `assembly { ... }` blocks directly to Solid IR (see [Solidity (`.sol`) & Inline Assembly](solidity-and-assembly.md)). When auditing ported Solidity or inline assembly:

- **Never truncate 32-byte addresses to 20 bytes:** Flag `uint160(addr)` or `and(addr, 0xffffffffffffffffffffffffffffffffffffffff)` — Fortitude `address`/`tag32` values are full 32-byte post-quantum identifiers.
- **Never hardcode EVM Keccak selectors:** Use `IFRC20.transfer.selector` or `abi.encodeCall(...)` (FIP-4 uses NIST `SHA3-256`, NOT Keccak-256).
- **Check `keccak256` vs `sha3`:** In `forc`, `keccak256(...)` computes bit-exact Ethereum Keccak-256 (`0x01` pad, matching V7 mapping slots) while `sha3(...)` calls host NIST SHA3-256 (`0x06` pad). Confirm off-chain tooling and on-chain checks agree on the exact hash function.
- **Check low-level call return values:** Always inspect `ok` returned by `(bool ok, bytes memory ret) = target.call(...)` and Yul `call`/`staticcall`/`delegatecall`; propagate reverts via `revert(0, returndatasize())` when appropriate.
- **Verify `payable` custody acceptance:** `receive() external payable` auto-accepts attached `FIP-115` disclosed value, whereas regular `payable` functions MUST invoke `custody.accept()` explicitly.
- **Check `tload`/`tstore` compiler & storage mode:** Verify `tload`/`tstore` transient reentrancy locks are ONLY used when compiled with **`forc >= 0.8.7` AND `--storage slots`** (host-backed `solid:chain-state/slots@0.1.0::{tload, tstore}`). Flag any `tstore`/`tload` lock under `forc < 0.8.7` or `--storage legacy` as **Critical** (guest-linear-memory table resets on every reentrant `execute()` call).
- **Check `assembly` memory bounds & `FIP-1967` slots:** Virtual EVM memory is bounded to 64 KiB; always use `FIP1967_IMPL_SLOT` / `FIP1967_ADMIN_SLOT` (`SHA3-256`) rather than Ethereum's `0x360894...` Keccak constant.

## 10. Deterministic Verification & Zero-Custody Deployment

1. Build reproducibly:
   ```bash
   forc build Contract.for --storage slots --solid out.solid --abi out.abi.json --layout out.layout.json
   ```
2. Never pass private keys or seed phrases to an AI agent. Stage compiled bytecode via Fortscan MCP (`fortscan_create_deploy_intent`) so the user authorizes deployment with their **Honeypot Passkey** at `https://honeypot.grexie.com/deploy?intent=...`.
3. Verify source immediately on Fortscan (`forc verify` with a temporary ≤30-min API key from `fortscan_create_temp_api_key`, or `fortscan_verify_contract`) and link the user directly to `https://fortscan.grexie.com/<testnet-maranaia|mainnet>/tx/<tx_hash>` and `https://fortscan.grexie.com/<testnet-maranaia|mainnet>/contract/<address>#code`.
