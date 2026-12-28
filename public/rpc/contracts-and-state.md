# Contracts, Historical Archive State, Custody & Proofs

Fortitude `v0.8.3+` supports **arbitrary-height historical archive state queries** directly on archive/full nodes — with full EVM parity for `fort_call`, `fort_getStorageAt`, `fort_getAccount`, `fort_getCode`, and `GET /custody` at any historical finalized block height `H` (from `earliest_historical_state_height` up to `finalized_height`).

> **Live Maranaia (`v0.8.2`) note:** Public Maranaia RPC nodes currently run `v0.8.2`, which ignores `height`/`block` parameters and always evaluates against latest finalized state. Historical `height` queries and `earliest_historical_state_height` require a **`v0.8.3+`** node.

## Read-Only Contract Calls (`fort_call` / `POST /call`)

Executes a contract call inside `FortVm` without mutating ledger state. When a historical block height is provided on a `v0.8.3+` node, `FortVm` executes against a read-only `HistoricalStateView` pinned to block `H` (matching block `H`'s `block.number`, `block.timestamp`, active protocol version, cross-contract calls, and `FIP-115` custody state).

### JSON-RPC (`fort_call`)

Accepts either an EVM-style 2-element positional array `[callObj, blockTag]` or a `height` / `block` property inside `callObj`:

```bash
# Latest finalized state — Counter.current() SHA3-256 selector 0x3f24a8de
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_call","params":[{"to":"fort1...","data_hex":"3f24a8de"},"latest"]}'

# Historical state at block 1024 (v0.8.3+ archive node; hex or decimal)
curl -sS -X POST http://<v083-archive-node>:8545/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_call","params":[{"to":"fort1...","data_hex":"3f24a8de","caller_tag_hex":"0x..."},"0x400"]}'
```

### REST (`POST /call`)

```bash
curl -sS -X POST http://<v083-archive-node>:8545/call \
  -H 'content-type: application/json' \
  -d '{"to":"fort1...","data_hex":"3f24a8de","height":1024}'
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
# Read raw 32-byte slot 0 at historical block 500 (v0.8.3+ archive node)
curl -sS "http://<v083-archive-node>:8545/storage/fort1.../0000000000000000000000000000000000000000000000000000000000000000?height=500"

# Inspect deployed bytecode, storage mode (`slots` vs `legacy`), and FIP-1967 proxy slots
curl -sS "https://rpc.testnet-maranaia.fortitude.grexie.com/code/fort1..." | jq .
```

> **Archive vs Snapshot-Synced Nodes (`v0.8.3+`):** Check `earliest_historical_state_height` on `GET /status`. Archive nodes synced from genesis report `0` (every block `0..=finalized_height` is queryable in `O(log N)`). Pruned or snapshot-synced RPC nodes report their snapshot floor `S` and cleanly reject queries `< S`. On `v0.8.2`, check `history_synced_floor` / `block_range_start` for retained block history.

## `FIP-115` Custody State & Reservation Buckets

| JSON-RPC Method | REST Equivalent | Description |
|---|---|---|
| `fort_getCustodyInfo` | `GET /custody/{contract}[?height=H]` | Returns `custody_balance`, `reserved_total`, `free_balance`, `active_bucket_count`, and `fip115_active` |
| `fort_getBucket` | `GET /custody/{contract}/bucket/{bucket_id}[?height=H]` | Returns exclusive reservation bucket state (`exists`, `balance`, `encumbered_balance`, `acceptance_expiry`, `final_reclaim_height`, `effective_state`) |

```bash
# Latest custody info on live Maranaia (append ?height=2048 on a v0.8.3+ archive node)
curl -sS "https://rpc.testnet-maranaia.fortitude.grexie.com/custody/fort1..." | jq .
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

- **`fort_getSponsorBudget`** / **`GET /sponsor/{sponsor_id_hex}`**: Inspects a registered gas-sponsor's remaining per-epoch budget and replay-protection nonce status.
