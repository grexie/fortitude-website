# Native Deferred Execution (`FIP-117`, Protocol V15–V17)

Introduced in `v0.8.8` / Protocol V15, hardened in `v0.8.9` / Protocol V16, and settlement-hardened in **`v0.9.0` / Protocol V17** (`DEFERRED-001` Option 1), Forlica supports **native, consensus-enforced deferred execution** via the `defer(...)` statement — enabling autonomous, self-funding smart contracts with zero off-chain keepers, cron jobs, or external relayers.

## Syntax

```solidity
// Basic one-shot deferred execution (uses DEFAULT_DEFERRED_GAS_LIMIT = 500_000)
defer(timestamp) {
    rebalance();
}

// Conditional deferred execution with a VM-enforced `view` guard
defer(timestamp) if (!this.paused) {
    rebalance();
}

// Explicit fuel budget (`50_000` ..= `8_000_000`)
defer(timestamp, 300000) if (!this.paused) {
    rebalance();
    distributeFees();
}
```

- `timestamp` is a Unix timestamp in **milliseconds** (matching `block.timestamp`; Solidity duration literals like `1 hours` automatically scale to milliseconds, so `block.timestamp + 1 hours` is exact).
- `gasLimit` *(optional)* reserves fuel for both guard evaluation and body execution (`DEFAULT_DEFERRED_GAS_LIMIT = 500_000`, `MIN = 50_000`, `MAX = 8_000_000`).
- `if (guard)` *(optional)* must evaluate to `bool` and runs at execution time in a strict VM-enforced `view` (`read_only = true`) context. If it returns `false` or reverts, the body is discarded and the entry is still consumed once.

## First-Class `timer` Type, `.cancel()`, & Live Truthiness

`defer(...)` returns a first-class 32-byte **`timer`** handle usable as standalone state variables, locals, mappings, struct fields, and arrays:

```solidity
pragma forlica ^0.8.0;

contract AutonomousRebalancer {
    bool public paused;
    uint64 public cycles;
    mapping(tag32 => timer) public timers;

    function start(tag32 _address) external {
        require(!timers[_address], "timer already set");
        _scheduleNext(_address);
    }

    function stop(tag32 _address) external {
        timers[_address].cancel();
    }

    function setPaused(bool p) external {
        this.paused = p;
    }

    function _scheduleNext(tag32 _address) internal {
        timers[_address] = defer(
            block.timestamp + 1 hours,
            300000
        ) if (!this.paused) {
            this.cycles += 1;
            _rebalance(_address);
            _scheduleNext(_address);
        };
    }

    function _rebalance(tag32 _address) internal {
        // Autonomous contract logic funded by
        // the contract's own FIP-115 free custody.
    }
}
```

- **Live consensus truthiness (`if (_timer)`, `require(!_timer, ...)`, `bool(_timer)`):** Dynamically checks live consensus queue state (`view`-safe via `is-deferred-pending`). Evaluates to **`true`** iff the timer is still pending and owned by `this`, and **`false`** once fired (whether succeeded, guard-false, reverted, OR **out of gas**), cancelled, uninitialized (`bytes32(0)`), inline-executed, or owned by another contract.
- **Public views return `bool`:** Auto-generated getters for `timer public`, `mapping(K => timer) public`, `timer[] public`, `timer[N] public`, and `timer` fields in `public` structs return **`bool`** (live active status). Inside the contract, `bytes32(_timer)` reads the raw 32-byte `defer_id`.
- **Never-reverting `.cancel()`:** Calling `t.cancel()` on a state var, local, mapping entry (`_timers[msg.sender].cancel()`), struct field (`_jobs[msg.sender].t.cancel()`), or array element (`_arr[i].cancel()`) **never reverts** — null, already-cancelled, already-fired, or foreign handles safely no-op returning `false`. Cancelling an active timer owned by `this` removes it immediately from the consensus queue, frees its reserved slot, zeroes writable storage, and **100% burns** `prepaid_fort` (never siphoning wallet gas into contract custody).

## Captures, Scope & Proxies (`FIP-1967`)

- **By-value local capture:** Outer local variables referenced in the guard or body are captured **by value** at scheduling time into canonical FIP-4 `parameters` (up to `4,096` bytes). Mutating an outer local after `defer(...)` does not affect the scheduled continuation. Note: `parameters` is stored in plaintext in consensus state and snapshots — **never capture secrets**.
- **`msg.sender` and `msg.value` inside `defer`:** Inside a deferred guard or body, `msg.sender` evaluates dynamically to **`this.address`** (the effective contract itself, NOT the original transaction caller!) and `msg.value` is **`0`**. `msg.sender` is never implicitly captured — if your deferred logic needs the original caller, capture it explicitly into a local variable:
  ```solidity
  tag32 caller = msg.sender;
  defer(block.timestamp + 1 hours) {
      // `caller` holds the original scheduling caller; `msg.sender` here is `this.address`!
      this.pendingByCaller[caller] = 0;
  }
  ```
- **Effective contract scope & `FIP-1967` upgrade safety (`FORLICA-006`):** State variables (`this.<stateVar>`), contract address (`this.address`), storage, and `FIP-115` custody balance resolve against the **effective contract**. Continuation opcodes hash the contract name, enclosing function name, canonical captured parameter type signature, and function-local index (`"fort:defer:" || kind || ":v2:" || ...`) and are emitted in `abi.deferred_opcodes` so inserting a new `defer` in another function during a `FIP-1967` upgrade never misroutes pending continuations. Always verify `abi.deferred_opcodes` compatibility before upgrading an active proxy with pending entries.
- **Defer-context-only opcodes & host-only `in-deferred-context()`:** `forc` generates hidden continuation opcodes excluded from `abi.entries` and gated by `solid:chain-ctx/deferred@0.1.0::enter-deferred-opcode(opcode)`. External transactions, `call-contract`, `static-call`, and replay `delegatecall` attempts revert unconditionally with `"unauthorized deferred opcode invocation"`. The low-level WIT import `in-deferred-context() -> bool` is a host-level primitive and is not exposed as a Forlica keyword.

## Gas Accounting, V16 Hardening & Consensus Slots

- **Inline execution (`timestamp <= block.timestamp`):** Executes immediately on the active transaction's gas meter (`MAX_DEFERRED_INLINE_DEPTH = 4`). Starting in Protocol V16 (`v0.8.9`, `FORLICA-007`), an explicit `gasLimit > 0` is validated against `[50_000, 8_000_000]` and enforced as a hard fuel cap on the inline guard+body so inline execution cannot drain the outer transaction's remaining gas.
- **Wallet-originated future `defer`:** Deducts `25_000` scheduling overhead + V16 holding-horizon/occupancy surcharge (`CONSENSUS-010`) + `gasLimit` upfront from the outer transaction's fuel meter (trapping `OutOfFuel` and reverting transactionally if insufficient) and escrows `gasLimit * 1_000_000` atomic FORT into `deferred_escrow_total`. In Protocol V16+ (`MONETARY-008`), future `defer` is disallowed inside `FIP-103` sponsored transactions and restricted to the root contract scope (`this == root_contract`, preserving `FIP-1967` proxies while blocking untrusted cross-contract callees from siphoning outer tx gas).
- **Settlement at execution (Phase 0, Protocol V17 `DEFERRED-001` Option 1):**
  - **Wallet-funded and sponsor-funded timers (`funded_from_custody == false`):** **100% of `prepaid_fort` is burned** on settlement (actual execution fuel plus any unused remainder — zero unused wallet gas or sponsor budget ever enters `FIP-115` contract custody or caller balances).
  - **Nested timers funded from contract custody (`funded_from_custody == true`):** Actual fuel consumed (`guard + body`) is burned, and unused remainder refunds back to the effective contract's `FIP-115` free custody balance (or burns for immutable `FIP-101` vesting contracts and ineligible accounts).
  - **Cancellation (`.cancel()`):** Continues to burn 100% of `prepaid_fort` on both wallet-funded and custody-funded timers.
  - Phase 0 `DeferredExecutionReceipt`s and emitted `DeferredEventLog`s are persisted and queryable via `/deferred/{defer_id}`, `/block/{h}/receipts`, and `/logs` (`CONSENSUS-011`).
- **Nested future `defer` inside Phase 0:** Self-funds directly from the root effective contract's `FIP-115` free custody balance.
- **Reserved consensus slots, V16 overflow spill & bounded catch-up:** Future timestamps map to `base_slot = ceil(timestamp / 1000)` (`MAX_DEFERRED_PER_SLOT = 32`, `MAX_DEFERRED_GAS_PER_SLOT = 16_000_000`, `MAX_PENDING_DEFERRED_PER_CONTRACT = 256`, `MAX_TOTAL_PENDING_DEFERRED = 65_536`). Starting in Protocol V16 (`CONSENSUS-010`), if `base_slot` is full, scheduling deterministically spills into the earliest open slot within `[base_slot, base_slot + 60]` (`MAX_DEFERRED_OVERFLOW_SLOTS = 60`), and non-refundable surcharges scale with holding horizon (`500 fuel/hr`) and global queue occupancy (`> 25%` quadratic). Phase 0 drains up to `MAX_DEFERRED_PER_BLOCK = 64` entries / `32_000_000` gas in strict `(target_slot, seq)` order.

## Testing with `foundry-fortitude`

`foundry-fortitude` (`v0.8.8+`) natively executes due deferred entries on `vm.warp(timestampMs)` and exposes explicit helpers in `fort-std/src/Test.for`:

```solidity
vm.dealShielded(address(vault), 1 ether); // seed FIP-115 custody for recurrence
vault.start();
assertEq(vm.pendingDeferredCount(), 1);

vm.warp(block.timestamp + 1 hours); // executes due Phase 0 entries deterministically
assertEq(vault.cycles(), 1);
assertEq(vm.pendingDeferredCount(), 1); // rescheduled next cycle!
```

See the normative specification in [FIP-117](/specs/FIP-117.md).
