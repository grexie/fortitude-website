# Proof Network, Storage Archive, Faucet & Operations

## Proof Network (`FIP-114` Recursive Batch Sealing · Protocol `V14`)

Stateless prover workers fold `2`, `16`, `256`, or `1,024` shielded wallet STARK proofs into a single ~163 KiB outer BLAKE3 `KoalaBatchSeal` that validators verify in under `3 ms`. Under Protocol `V14`, each block can pack up to **4 `SealedBatch`es** (`4 × 1,024 = 4,096` shielded transactions per block) with leaf proofs stripped on the wire.

### `GET /prover/status`

Returns live proof-network metrics and escrow reward balances by prover payout address:

```bash
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/prover/status | jq .
```

Fields returned on live `v0.8.2` (`Protocol V13`): `current_epoch`, `epoch_seals_count`, `escrow_balance`, `escrow_credits_by_payout`, `limit`, `offset`, `total_escrow_paid`, `total_proof_weight_verified`, and `total_seals_verified`. On `v0.8.3+` (`Protocol V14`), also includes `sealed_batch_queue_len`.

### `POST /prover/submit-batch` *(v0.8.3 / Protocol V14)*

> **Version note:** `POST /prover/submit-batch` is introduced in `v0.8.3` (Protocol `V14`) and is not yet enabled on the public `v0.8.2` Maranaia RPC endpoint (which returns HTTP `404`).

Admits a cold-verified `SealedBatch` (`{ txs, seal }`) directly into the validator `SealedBatch` queue (and gossips it across the validator P2P plane via `PT_TAG_SEALED_BATCH`). Accepts either compact binary `application/octet-stream` (`postcard`-encoded `SealedBatch`) or `application/json`, up to **8 MiB**:

```bash
curl -sS -X POST http://<validator-or-rpc>:8545/prover/submit-batch \
  -H 'content-type: application/octet-stream' \
  --data-binary @batch_0000.bin
```

Returns HTTP `202 Accepted` with `{batch_id, weight, queue_len}` after cold-verifying the outer STARK proof and verifying every transaction's nullifiers, anchor root, and fee floor.

## Decentralized Storage & Erasure Archive (`FIP-106` / `FIP-107`)

| Endpoint | Description |
|---|---|
| `GET /storage/status` | Active storage epoch, registered storage nodes, committed capacity, and PoRep challenge cadence |
| `GET /storage/sectors` | Registered storage sectors and latest verified PoRep proofs |
| `GET /archive/segments` | Reed-Solomon erasure-coded `FORTAR01` historical archive segments and shard availability |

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

Supported subscription topics: `newHeads`, `finality`, and `logs` (accepting the same `address` / `event_name` / `topics` filter object as `fort_getLogs`).

## Local Devnet Block Production

- **`fort_produceBlock`**: Available **only** on single-node local devnets (`--role full --consensus single` with empty `trusted_validators`). Forces immediate deterministic block production for integration tests; rejected on BFT testnets and mainnet.
