# Proof Network, Storage Archive, Faucet & Operations

## Proof Network (`FIP-114` Recursive Batch Sealing · Protocol `V14+` / `V16`)

Stateless prover workers fold `2`, `16`, `256`, or `1,024` shielded wallet STARK proofs into a single outer BLAKE3 `KoalaBatchSeal` (hardened to `q=28, commit_pow=12, batch_pow=18, ood_pow=12, lookup_pow=12` for `>= 85` bits proven Johnson LDR / `>= 112` bits conjectured outer, with a `>= 72` bits proven / `>= 86` bits conjectured composite `Batch1024` floor after the `-10`-bit leaf union bound). Under **`v0.8.9` (Protocol `V16`)**, block capacity is consensus-governed and elastic up to **Tier-64** (**64 `SealedBatch`es** = `64 × 1,024 = 65,536` shielded transactions per block, defaulting to Tier-4 / `4,096` tx/block on bootstrap networks) with leaf proofs stripped on the wire. Prover epoch seals are automatically drained and settled every **`PROVER_EPOCH_BLOCKS = 1,800`** blocks.

### `GET /prover/status`

Returns live proof-network metrics and escrow reward balances by prover payout address:

```bash
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/prover/status | jq .
```

Fields returned on `v0.8.9` (`Protocol V16`): `current_epoch`, `epoch_seals_count`, `escrow_balance`, `escrow_credits_by_payout`, `limit`, `offset`, `total_escrow_paid`, `total_proof_weight_verified`, `total_seals_verified`, and `sealed_batch_queue_len` (backed by byte-bounded ingress protection).

### `POST /prover/submit-batch` *(Protocol `V14+` / `V16`)*

Admits a cold-verified `SealedBatch` (`{ txs, seal }`) directly into the validator `SealedBatch` queue (and gossips it across the validator P2P plane via `PT_TAG_SEALED_BATCH`). Accepts either compact binary `application/octet-stream` (`postcard`-encoded `SealedBatch`) or `application/json`, up to **8 MiB**:

```bash
curl -sS -X POST http://<validator-or-rpc>:8545/prover/submit-batch \
  -H 'content-type: application/octet-stream' \
  --data-binary @batch_0000.bin
```

Returns HTTP `202 Accepted` with **`{"ok": true, "batch_id": "<hex>", "verified_txs": N, "queued": bool, "queue_len": M}`** after cold-verifying the outer STARK proof and verifying every transaction's nullifiers, anchor root, and fee floor.

## Decentralized Storage & Erasure Archive (`FIP-106` / `FIP-107`)

| Endpoint | Description |
|---|---|
| `GET /storage/status` | Active storage epoch, registered storage nodes, committed capacity, and `FTSEAL03` 11-layer DRG+Feistel PoRep challenge cadence |
| `GET /storage/sectors` | Registered storage sectors and latest verified PoRep proofs |
| `GET /archive/segments` | Reed-Solomon erasure-coded `FORTAR02` / `FIP108B2` binary `postcard` historical archive segments (backward-compatible with `FORTAR01`) and shard availability |

```bash
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/storage/status | jq .
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/archive/segments | jq .
```

## Testnet Faucet (`Chain 4314` Maranaia Only)

- **`GET /faucet/info`**: Returns faucet availability, drip amount, cooldown window, and challenge parameters.
- **`POST /faucet`**: Requests a rate-limited shielded testnet `FORT` drip to a `forts1...` / `forts2...` shielded payment address (disabled on mainnet and validator nodes).

## WebSocket Subscriptions (`/ws`)

Connect to `wss://rpc.testnet-maranaia.fortitude.grexie.com/ws` to stream real-time finalized blocks, finality certificates, and matching contract event logs:

```json
{"jsonrpc":"2.0","id":1,"method":"fort_subscribe","params":["newHeads"]}
```

Supported subscription topics (5 total):
- `newHeads` — finalized block headers
- `newBlocks` — full finalized blocks (optional `{ "include_witnesses": true }` requires a partner API key)
- `logs` — matching contract event logs (accepting the same `address` / `event_name` / `topics` filter object as `fort_getLogs`)
- `finality` — ML-DSA-65 BFT quorum finality certificates
- `newPendingTransactions` — newly admitted mempool transaction hashes

## Local Devnet Block Production

- **`fort_produceBlock`**: Available **only** on single-node local devnets (`--role full --consensus single` with empty `trusted_validators`). Forces immediate deterministic block production for integration tests; rejected on BFT testnets and mainnet.
