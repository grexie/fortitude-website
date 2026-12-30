# Native Deferred Execution (`FIP-117`, Protocol V15)

Starting in **`v0.8.8` / Protocol V15**, Forlica supports **native, consensus-enforced deferred execution** via the `defer(...)` statement — enabling autonomous, self-funding smart contracts with zero off-chain keepers, cron jobs, or external relayers.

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

## Autonomous Self-Funding Recurrence

Each `defer(...)` entry is strictly **one-shot**. Recurrence is achieved by scheduling the next execution from inside the deferred body:

```solidity
pragma forlica ^0.8.0;

contract AutonomousRebalancer {
    bool public paused;
    uint64 public cycles;

    function start() external {
        _scheduleNext();
    }

    function setPaused(bool p) external {
        this.paused = p;
    }

    function _scheduleNext() internal {
        defer(block.timestamp + 1 hours, 300000) if (!this.paused) {
            this.cycles += 1;
            _rebalance();
            _scheduleNext();
        }
    }

    function _rebalance() internal {
        // Autonomous contract logic funded by the contract's own FIP-115 free custody
    }
}
```

## Captures, Scope & Proxies (`FIP-1967`)

- **By-value local capture:** Outer local variables referenced in the guard or body are captured **by value** at scheduling time into canonical FIP-4 `parameters` (up to `4,096` bytes). Mutating an outer local after `defer(...)` does not affect the scheduled continuation.
- **Effective contract scope:** State variables (`this.<stateVar>`), contract address (`this.address`), storage, and `FIP-115` custody balance resolve against the **effective contract**. When scheduled through a `FIP-1967` proxy, the deferred execution runs in the proxy's scope — never the implementation's.
- **Defer-context-only opcodes:** `forc` generates hidden continuation opcodes excluded from the public ABI and gated by `solid:chain-ctx/deferred@0.1.0::enter-deferred-opcode(opcode)`. External transactions, `call-contract`, `static-call`, and replay `delegatecall` attempts revert unconditionally with `"unauthorized deferred opcode invocation"`.

## Gas Accounting & Consensus Slots

- **Inline execution (`timestamp <= block.timestamp`):** Executes immediately on the active transaction's gas meter (`MAX_DEFERRED_INLINE_DEPTH = 4`).
- **Wallet-originated future `defer`:** Deducts `25_000` scheduling overhead + `gasLimit` upfront from the outer transaction's fuel meter (trapping `OutOfFuel` and reverting transactionally if insufficient) and escrows `gasLimit * 1_000_000` atomic FORT into `deferred_escrow_total`. The originating wallet has zero future gas liability.
- **Settlement at execution (Phase 0):** Actual fuel consumed (`guard + body`) is burned; unused escrowed FORT is credited back to the effective contract's `FIP-115` free custody balance.
- **Nested future `defer` inside Phase 0:** Self-funds directly from the effective contract's `FIP-115` free custody balance.
- **Reserved consensus slots & bounded catch-up:** Future timestamps map to `target_slot = ceil(timestamp / 1000)` (`MAX_DEFERRED_PER_SLOT = 32`, `MAX_DEFERRED_GAS_PER_SLOT = 16_000_000`, `MAX_PENDING_DEFERRED_PER_CONTRACT = 256`, `MAX_TOTAL_PENDING_DEFERRED = 65_536`). Phase 0 runs at the start of every block before user transactions, draining up to `MAX_DEFERRED_PER_BLOCK = 64` entries / `32_000_000` gas in strict `(target_slot, seq)` order.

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
