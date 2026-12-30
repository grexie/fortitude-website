# Chain, Consensus, Committee & Supply

These endpoints inspect live chain height, active protocol version, BFT validator committee weights, monetary supply conservation, and dynamic `FIP-1559` gas pricing.

## `fort_status` / `GET /status`

Returns comprehensive node, consensus, certificate, and historical archive state metadata.

```bash
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_status","params":[]}'
```

Key response fields:

| Field | Description |
|---|---|
| `version` | Node software semver (e.g. `"0.8.9"`) |
| `chain_id` | Numeric chain identifier (`4314` = Maranaia Testnet) |
| `protocol_version` | Active consensus protocol version (`16`) |
| `height` / `finalized_height` | Latest finalized block height |
| `earliest_historical_state_height` | Earliest block height queryable via historical `fort_call` / `fort_getStorageAt` (`0` on full archive nodes) |
| `certificates_complete` | `true` when every height `1..=height` has a verified quorum certificate (`false` on pruned/snapshot-synced RPCs) |
| `state_root`, `accounts_root`, `note_root`, `nullifier_root` | Live cryptographic Merkle state roots |
| `bft_round`, `bft_view_changes`, `current_leader` | Live HotStuff BFT consensus state (Protocol `V14+` adds Chained HotStuff pipelining; `V16` enforces `fort:bft:vote:v3:`) |
| `committee_max_seats`, `committee_total_weight`, `committee_quorum_weight` | Active weighted BFT committee parameters |

## Scalar Chain Queries

| JSON-RPC Method | Params | Returns |
|---|---|---|
| `fort_chainId` | `[]` | Numeric chain ID (e.g. `4314`) |
| `fort_blockNumber` | `[]` | Latest block height (`u64`) |
| `fort_finalizedBlockNumber` | `[]` | Latest quorum-finalized block height (`u64`) |
| `fort_syncing` | `[]` | Returns boolean `false` when fully synced (`is_history_complete()`), or `{"syncing": true, "current_height": H, "finalized_height": F, "history_synced_floor": S}` while syncing |
| `fort_protocolParams` / `GET /protocol-params` | `[]` | Active protocol parameters (`max_txs_per_block`, `max_block_gas`, `allow_multi_batch_seal`, `allow_fip115_custody`, etc.) |

## Validators & Weighted Committee

- **`fort_getValidators`** / **`GET /validators`**: Returns the active trusted validator roster (`address`, `address_hex`) and minimum BFT quorum.
- **`GET /committee`**: Returns the active V13+ weighted BFT committee seat table (`max_seats: 100`, `seat_count`, `max_validator_weight_bps`, `frozen_fallback`, individual weights, and quorum weight threshold). On Maranaia's 4-validator bootstrap set (`frozen_fallback: true`), the live per-validator weight cap is `2500` bps (`25%`); once at least 10 storage-weighted seats qualify under [FIP-109](/specs/FIP-109.md), the protocol enforces the `10%` **per-validator-key** voting-weight cap.

```bash
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/committee | jq .
```

## Monetary Supply & Economics

- **`fort_getSupply`** / **`GET /supply`**: Returns cryptographically accounted monetary supply (genesis supply, `total_base_fee_burned`, `validator_rewards_emitted`, `validator_pending_liabilities`, custody supply, and exact conservation check). In `v0.8.3+`, cryptographic 32-byte fields (such as `supply_root` and digests) serialize as `0x`-prefixed lowercase hex strings rather than raw integer arrays.
- **`GET /economics/preview`**: Returns live emission-era parameters, base-fee floor, and fee-split schedules.

```bash
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/supply | jq .
```

## Gas & Fee History (`FIP-100` / `FIP-1559`)

| Method | Params | Returns |
|---|---|---|
| `fort_gasPrice` | `[]` | JSON object `{base_fee, base_fee_u64, fixed_resource_fees, fee_schedule: {...}, height}` (not a bare scalar) |
| `fort_maxPriorityFeePerGas` | `[]` | JSON object `{max_priority_fee_per_gas, height}` |
| `fort_feeHistory` | `[blockCount, newestBlock]` | JSON object `{oldest_block, newest_block, current_base_fee, fixed_resource_fees, transfer_fee, simple_call_fee, base_fee_burned[], priority_tips[], gas_used[], tx_counts[], timestamps_ms[]}` (any optional 3rd `rewardPercentiles` argument is ignored; gas-used ratios and percentiles are not returned) |

```bash
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_feeHistory","params":[10,"latest"]}'
```

## Protocol Upgrade Signaling

- **`POST /upgrade-vote`**: Submits a validator-signed `FIP-1` protocol upgrade readiness vote (validators only).
