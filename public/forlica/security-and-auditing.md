# Security & Agent Auditing Guide

Companion to the [Overarching Fortitude Agent Skill](/skill/SKILL.md), [FIP-4](/specs/FIP-4.md), [FIP-103](/specs/FIP-103.md), [FIP-114](/specs/FIP-114.md), [FIP-115](/specs/FIP-115.md), and [FIP-1967](/specs/FIP-1967.md).

Forlica shares familiar Solidity syntax, but executes inside Fortitude's **post-quantum, privacy-first, integer-only Solid WASI Preview 2 VM**. Many subtle bugs arise when developers or AI agents carry over Ethereum assumptions (seconds timestamps, global `msg.sender` addresses, Keccak-256 proxy slots, or unconstrained public inputs alongside ZK proofs).

This guide provides concrete **vulnerable vs. safe** patterns for both human engineers and AI auditing agents.

## 1. Guard Against `tag32(0)` Under `FIP-103` Mode A Sponsorship

Under `FIP-103` Mode A (zero-note sponsored onboarding), consensus enforces `msg.sender == tag32(0)` (`0x00...00`). If a contract stores user balances or checks `owner` without rejecting `tag32(0)`, a zero-value initialization bug or Mode A sponsored call can collide with the zero slot.

```forlica
// VULNERABLE: accepts anonymous zero-tag callers under FIP-103 Mode A
function registerProfile(string memory handle) external {
    handles[msg.sender] = handle;
}

// SAFE: require an authenticated shielded caller tag (Mode B or self-funded)
function registerProfile(string memory handle) external {
    require(msg.sender != tag32(0), "authenticated caller required");
    require(bytes(handle).length > 0 && bytes(handle).length <= 64, "invalid handle");
    handles[msg.sender] = handle;
}
```

If an entrypoint **intentionally** supports Mode A zero-note onboarding (like `FRC-135`), authenticate the caller explicitly inside the function with a domain-separated, nonce-protected `crypto.verifyMlDsa65(...)` signature or a `FIP-114` Level 2 `circuit { ... }` proof.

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

Every `shielded external` function splits into a client-proved `circuit { ... }` and an on-chain state update. Audit four mandatory invariants:

1. **Bind EVERY public argument inside `circuit { ... }`** so a relayer cannot mutate outputs or recipients after proving.
2. **Prevent arithmetic overflow in conservation equations** (`outValueA + outValueB == inValue` must stay strictly within `uint128` range).
3. **Make nullifiers deterministic and domain-separated** from the note secret and note commitment so a single note has exactly one valid nullifier.
4. **Verify root freshness and nullifier uniqueness before mutating state:**

```forlica
// SAFE FIP-114 Level 2 spend pattern
shielded external function spendNote(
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
) {
    circuit {
        // 1. Strict conservation (range-bounded uint128)
        require(outValA <= inVal);
        require(outValB == inVal - outValA);
        // 2. Membership in anchorRoot
        bytes32 inCm = crypto.poseidon2Compress(bytes32(inVal), inSecret);
        require(merkleRoot(inCm, inPath) == anchorRoot);
        // 3. Deterministic nullifier tied to inCm and inSecret
        require(crypto.poseidon2Compress(inCm, inSecret) == nullifier);
        // 4. Bind every public output commitment
        require(crypto.poseidon2Compress(bytes32(outValA), outSecretA) == outCmA);
        require(crypto.poseidon2Compress(bytes32(outValB), outSecretB) == outCmB);
    }

    // On-chain checks BEFORE effects
    require(notes.isValidRoot(anchorRoot), "unknown root");
    require(!notes.isNullified(nullifier), "double spend");
    notes.nullify(nullifier);
    notes.insert(outCmA);
    notes.insert(outCmB);
}
```

## 5. `FIP-115` Shielded Custody (Mode A & Mode B)

- **Always call `custody.accept()`** in `payable` Mode A functions and credit ONLY the returned `received` amount.
- **Explicit Mode B (`v0.8.3` `PUB_N = 92`):** Top-level Mode B hidden-amount deposits set `has_mode_b_deposit` in the STARK proof. Entrypoints expecting hidden deposits MUST call `custody.acceptNote(...)` explicitly; otherwise consensus reverts the transaction to prevent trapped hidden notes.
- **Reservation liveness:** Every `custody.reserve(...)` bucket must define a reachable `release(...)` and bounded-expiry `reclaim(...)` path so escrowed FORT can never be frozen forever.
- **Recipient checksum validation:** Validate `forts2:` (`spendPk`, `viewingEk`, 4-byte checksum) upon registration before ever invoking `custody.pushPayout(...)`.

## 6. Creator-Locked Constructors (`0x00000000` / `FORTDEP1`) & `FIP-1967` Upgrades

- **Always deploy constructors inside `FORTDEP1`:** Raw bytecode deployment without `FORTDEP1` leaves `pending_creator_init: null` and disables `0x00000000`.
- **Use Fortitude `SHA3-256` proxy slots — NEVER Ethereum Keccak slots:** Always reference `FIP1967_IMPL_SLOT`, `FIP1967_ADMIN_SLOT`, `FIP1967_TIMELOCK_SLOT`, and `FIP1967_FROZEN_SLOT`.
- **Check upgrade compatibility mechanically before every upgrade:**
  ```bash
  forc check-upgrade OldImpl.for NewImpl.for
  ```
  Only append new storage variables at the end. Keep `--storage slots` homogeneous between proxy and implementation, and verify `sload(FIP1967_FROZEN_SLOT) == bytes32(0)` before updating `FIP1967_IMPL_SLOT`.

## 7. Reentrancy, `try`/`catch` & Checked Arithmetic

- Apply **Checks-Effects-Interactions (CEI)** and a `nonReentrant` modifier on every function that performs cross-contract `call-contract` or `custody.pushPayout`.
- When using `try ITarget(target).fn() { ... } catch { ... }`, remember that a callee revert rolls back **only the callee's overlay**. Never mutate optimistic state before `try` without restoring it in `catch`.
- Mark all read-only external interfaces `view` or `pure` so `forc` emits host `static-call`.
- Audit every `unchecked { ... }` block and every narrowing integer cast (`uint256 -> uint128/uint64/uint16`). Always multiply before dividing and round in favor of the protocol/vault.

## 8. `FIP-103` Gas Sponsorship & Resource Bounds

- **Reverted sponsored transactions still burn sponsor budget** (`charge_on_revert` is unconditional). Always bind a narrow `target_scope`, strict `max_fee_per_tx` and `max_spend_per_epoch` caps, and fail cheaply on invalid inputs.
- **Avoid unbounded loops** over storage arrays (`T[]`) that can hit slot fuel limits or exceed the `64`-event / `4,096`-byte per-transaction receipt cap.
- **Bytecode ceiling:** Keep compiled `.solid` / `.wasm` components strictly `<= 65,536 B` (`64 KiB`).
- **Replay protection for PQ signatures:** Every `crypto.verifyMlDsa65`, `verifyMlDsa87`, or `verifySlhDsa` verification MUST include a domain prefix, `chain_id`, contract address, monotonic nonce (consumed before external calls), and millisecond expiry timestamp.

## 9. Auditing Ported Solidity (`.sol`) & Inline Yul Assembly (`assembly { ... }`)

`forc` compiles `.sol` files, bidirectional `.for` ↔ `.sol` imports, and inline `assembly { ... }` blocks directly to Solid IR (see [Solidity (`.sol`) & Inline Assembly](solidity-and-assembly.md)). When auditing ported Solidity or inline assembly:

- **Never truncate 32-byte addresses to 20 bytes:** Flag `uint160(addr)` or `and(addr, 0xffffffffffffffffffffffffffffffffffffffff)` — Fortitude `address`/`tag32` values are full 32-byte post-quantum identifiers.
- **Never hardcode EVM Keccak selectors:** Use `IFRC20.transfer.selector` or `abi.encodeCall(...)` (FIP-4 uses NIST `SHA3-256`, NOT Keccak-256).
- **Check `keccak256` vs `sha3`:** In `forc`, `keccak256(...)` computes bit-exact Ethereum Keccak-256 (`0x01` pad, matching V7 mapping slots) while `sha3(...)` calls host NIST SHA3-256 (`0x06` pad). Confirm off-chain tooling and on-chain checks agree on the exact hash function.
- **Check low-level call return values:** Always inspect `ok` returned by `(bool ok, bytes memory ret) = target.call(...)` and Yul `call`/`staticcall`/`delegatecall`; propagate reverts via `revert(0, returndatasize())` when appropriate.
- **Verify `payable` custody acceptance:** `receive() external payable` auto-accepts attached `FIP-115` disclosed value, whereas regular `payable` functions MUST invoke `custody.accept()` explicitly.
- **Check `assembly` memory bounds & `FIP-1967` slots:** Virtual EVM memory is bounded to 64 KiB; always use `FIP1967_IMPL_SLOT` / `FIP1967_ADMIN_SLOT` (`SHA3-256`) rather than Ethereum's `0x360894...` Keccak constant.

## 10. Deterministic Verification & Zero-Custody Deployment

1. Build reproducibly:
   ```bash
   forc build Contract.for --storage slots --solid out.solid --abi out.abi.json --layout out.layout.json
   ```
2. Never pass private keys or seed phrases to an AI agent. Stage compiled bytecode via Fortscan MCP (`fortscan_create_deploy_intent`) so the user authorizes deployment with their **Honeypot Passkey** at `https://honeypot.grexie.com/deploy?intent=...`.
3. Verify source immediately on Fortscan (`forc verify` with a temporary ≤30-min API key from `fortscan_create_temp_api_key`, or `fortscan_verify_contract`) and link the user directly to `https://fortscan.grexie.com/tx/<tx_hash>` and `https://fortscan.grexie.com/contract/<address>#code`.
