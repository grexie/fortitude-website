# Blocks, Transactions, Receipts & Logs

## Blocks & Headers

| JSON-RPC Method | REST Equivalent | Params / Query |
|---|---|---|
| `fort_getBlock` | `GET /block/{height}` | `[height]` or `{height, include_witnesses}` |
| `fort_getBlockByNumber` | `GET /block/{height}` | `[height \| "latest" \| "0x...", includeWitnesses]` |
| `fort_getBlockByHash` | `GET /block/hash/{hash}` | `[blockHashHex, includeWitnesses]` |
| `fort_getBlockHeader` | `GET /block-header/{height}` | `[height]` — lightweight header without transaction bodies |
| `fort_getBlockReceipts` | `GET /block/{height}/receipts` | `[height]` — all finalized receipts in one call |
| `fort_getBlocks` | `GET /blocks?from=H&limit=N` | `[fromHeight, limit]` — paginated block summary range |

```bash
# Fetch a recent block header (replace 63268 with any retained height >= history_synced_floor;
# pruned public RPCs return 404 for older pruned heights)
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/block-header/63268 | jq .

# Fetch full block receipts via JSON-RPC
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_getBlockReceipts","params":[63268]}'
```

## Submitting Transactions

- **`fort_submitTx`** / **`POST /tx`**: Admits a signed/proved shielded `TxEnvelope` into the mempool after verifying its KoalaBear STARK proof, non-zero `gas_price`, fee floor (`50B` base minimum), and nullifier freshness. Returns HTTP `202 Accepted` with `{tx_hash, mempool_len}`.
- **`POST /system-tx`**: Admits validator/prover system transactions (e.g., `FIP-106` PoRep storage proofs, `FIP-114` verifier descriptor registrations, PoS committee registrations).

```bash
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_submitTx","params":[{ "tx": { ... }, "witness": { "Shielded": { "version": 3, "stark_proof": [...] } } }]}'
```

## Transaction, Receipt & Mempool Inspection

| JSON-RPC Method | REST Equivalent | Description |
|---|---|---|
| `fort_getTransactionByHash` | `GET /tx/{hash}` | Returns the finalized (or mempool) transaction envelope, block height, and index |
| `fort_getTransactionByBlockAndIndex` | — | Fetches transaction at `[blockHeight, txIndex]` |
| `fort_getReceipt` / `fort_getTransactionReceipt` | `GET /receipt/{hash}` | Finalized receipt including `status`, `gas_used`, `output_hex`, `revert_reason`, and decoded `events` |
| `fort_getTxStatus` | `GET /tx-status/{hash}` | Lifecycle status: `pending`, `finalized` (with height & block hash), or `unknown` |
| `fort_getMempoolInfo` | `GET /mempool` | Current mempool transaction count and pending hashes |

```bash
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/tx-status/0x<tx_hash> | jq .
```

## Contract Event Logs (`fort_getLogs` / `GET /logs`)

Query decoded `--storage slots` contract receipt events across up to **1,000 blocks** per request. Filter by contract `address` (single or array), `event_name`, or `topics` (`topic0` = `SHA3-256` event signature hash):

```bash
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "fort_getLogs",
    "params": [{
      "fromBlock": 10000,
      "toBlock": 10500,
      "address": "fort1...",
      "event_name": "Transfer"
    }]
  }'
```

REST equivalent:

```bash
curl -sS "https://rpc.testnet-maranaia.fortitude.grexie.com/logs?from_block=10000&to_block=10500&address=fort1...&event_name=Transfer"
```

Each log entry includes `block_height`, `block_hash`, `timestamp_ms`, `tx_hash`, `tx_index`, `log_index`, `address`, `event_name`, `topic0`, `argc`, `args_hex`, and `data_hex`.
