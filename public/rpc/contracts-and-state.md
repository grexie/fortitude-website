# Contracts, Historical Archive State, Custody & Proofs

Fortitude **`v0.8.9`** (Protocol V16 on Maranaia Chain `4314`) supports **arbitrary-height historical archive state queries** directly on archive/full nodes — with full EVM parity for `fort_call`, `fort_getStorageAt`, `fort_getAccount`, `fort_getCode`, and `GET /custody` at any historical finalized block height `H` (from `earliest_historical_state_height` up to `finalized_height`).

## Read-Only Contract Calls (`fort_call` / `POST /call`)

Executes a contract call inside `FortVm` without mutating ledger state. When a historical block height is provided, `FortVm` executes against a read-only `HistoricalStateView` pinned to block `H` (matching block `H`'s `block.number`, `block.timestamp`, active protocol version, cross-contract calls, and `FIP-115` custody state).

### JSON-RPC (`fort_call`)

Accepts either an EVM-style 2-element positional array `[callObj, blockTag]` or a `height` / `block` property inside `callObj`:

```bash
# Latest finalized state — Counter.current() SHA3-256 selector 0x3f24a8de
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_call","params":[{"to":"fort1...","data_hex":"3f24a8de"},"latest"]}'

# Historical state at block 500 (hex or decimal)
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_call","params":[{"to":"fort1...","data_hex":"3f24a8de","caller_tag_hex":"0x..."},"0x1f4"]}'
```

### REST (`POST /call`)

```bash
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/call \
  -H 'content-type: application/json' \
  -d '{"to":"fort1...","data_hex":"3f24a8de","height":500}'
```

Response:

```json
{
  "output_hex": "0a00000000000000000000000000000000000000000000000000000000000000",
  "caller_tag_hex": "0000000000000000000000000000000000000000000000000000000000000000",
  "height": 1024,
  "state_root": "8f3c..."
}
```

## Storage, Accounts & Contract Code (Live & Historical)

| JSON-RPC Method | REST Equivalent | Historical Height Param |
|---|---|---|
| `fort_getStorageAt` | `GET /storage/{addr}/{key_hex}?height=H` | 3rd positional arg `[addr, key, blockTag]` or `{height}` |
| `fort_getAccount` | `GET /account/{addr}?height=H` | 2nd positional arg `[addr, blockTag]` or `{height}` |
| `fort_getCode` | `GET /code/{addr}?height=H` | 2nd positional arg `[addr, blockTag]` or `{height}` |

```bash
# Read raw 32-byte slot 0 at historical block 500
curl -sS "https://rpc.testnet-maranaia.fortitude.grexie.com/storage/fort1.../0000000000000000000000000000000000000000000000000000000000000000?height=500"

# Inspect deployed bytecode, storage mode (`slots` vs `legacy`), and FIP-1967 proxy slots
curl -sS "https://rpc.testnet-maranaia.fortitude.grexie.com/code/fort1..." | jq .
```

> **Archive vs Snapshot-Synced Nodes:** Check `earliest_historical_state_height` on `GET /status`. Archive nodes synced from genesis report `0` (every block `0..=finalized_height` is queryable in `O(log N)`). Pruned or snapshot-synced RPC nodes report their snapshot floor `S` and cleanly reject queries `< S`.

## `FIP-115` Custody State & Reservation Buckets

| JSON-RPC Method | REST Equivalent | Description |
|---|---|---|
| `fort_getCustodyInfo` | `GET /custody/{contract}[?height=H]` | Returns `custody_balance`, `reserved_total`, `free_balance`, `active_bucket_count`, and `fip115_active` |
| `fort_getBucket` | `GET /custody/{contract}/bucket/{bucket_id}[?height=H]` | Returns exclusive reservation bucket state (`exists`, `balance`, `encumbered_balance`, `acceptance_expiry`, `final_reclaim_height`, `effective_state`) |

```bash
# Latest or historical custody info (replace <contract_address> with any deployed FIP-115 contract;
# append ?height=H for any height >= earliest_historical_state_height)
curl -sS "https://rpc.testnet-maranaia.fortitude.grexie.com/custody/<contract_address>" | jq .
```

## Sparse Merkle State Proofs (`fort_getProof`)

Verify account and storage inclusion against any quorum-certified `state_root` without trusting the RPC node:

- **`fort_getProof`**: `params: [address, [keyHex1, keyHex2, ...]]` (up to `64` storage keys per call)
- **`GET /proof/account/{addr}`**
- **`GET /proof/storage/{addr}/{key_hex}`**

```bash
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_getProof","params":["fort1...",["0x00"]]}'
```

## `FIP-103` Fee-Sponsor Budgets

- **`fort_getSponsorBudget`** / **`GET /sponsor/{sponsor_id_hex}`**: Inspects a registered gas-sponsor's budget accounting, returning `{sponsor_id, remaining_budget, max_fee_per_tx, max_spend_per_epoch, epoch_spent, current_epoch, last_epoch}` (sponsor replay protection uses transaction nullifiers/nonces inside the sponsor envelope rather than a separate nonce field on this endpoint).

## `FIP-117` Deferred Execution Queue & Receipts (Protocol V15–V16)

- **`GET /deferred[?contract={fort1...}&limit=64]`**: Lists pending consensus-committed deferred executions in canonical `(target_slot, seq)` order (capped at `limit <= 256`), returning `{next_seq, pending_count, escrow_total, entries: [{defer_id, target_slot, seq, scheduled_timestamp_ms, effective_contract, has_guard, gas_limit, prepaid_fort, scheduled_height}]}`.
- **`GET /deferred/{defer_id_hex}`**: Fetches a single pending deferred execution by its 32-byte `defer_id` (`64` hex chars), or its persisted Phase 0 `DeferredExecutionReceipt` once executed (`CONSENSUS-011`; returns `404` if unknown). Phase 0 deferred receipts and emitted `DeferredEventLog`s are also included on `/block/{height}/receipts` and `/logs`.

```bash
curl -sS "https://rpc.testnet-maranaia.fortitude.grexie.com/deferred?limit=20" | jq .
```
