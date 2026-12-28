# Getting Started with Fortitude RPC

Every `fort node` running with `--role rpc` or `--role full` serves both JSON-RPC 2.0 and REST over HTTP on `--bind 0.0.0.0:8545`.

## 1. Check Node Health & Readiness

Use `/healthz` for process liveness and `/readyz` for load-balancer traffic routing (`/readyz` returns HTTP `200` only after P2P sync and BFT quorum readiness are verified; `503` while catching up):

```bash
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/healthz
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/readyz
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/status | jq '{version, chain_id, protocol_version, height, finalized_height, history_synced_floor, earliest_historical_state_height}'
```

> **Version note:** `earliest_historical_state_height` and historical `height`/`block` query filtering are introduced in **`v0.8.3+`**. Public Maranaia nodes running `v0.8.2` omit `earliest_historical_state_height` and evaluate `fort_call` / `GET /storage` against latest finalized state until upgraded to `v0.8.3`.

## 2. JSON-RPC 2.0 vs REST Conventions

### JSON-RPC 2.0 (`POST /rpc` or `POST /`)

All JSON-RPC methods accept **both positional arrays** (EVM style) and **named JSON objects**:

```bash
# Positional array (EVM-compatible style)
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_getStorageAt","params":["fort1...","0x00","0x100"]}'

# Named parameter object
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_getStorageAt","params":{"address":"fort1...","key":"0x00","height":256}}'
```

### Batch Requests

Send up to **16 calls** in one HTTP round-trip:

```bash
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '[
    {"jsonrpc":"2.0","id":1,"method":"fort_chainId","params":[]},
    {"jsonrpc":"2.0","id":2,"method":"fort_blockNumber","params":[]},
    {"jsonrpc":"2.0","id":3,"method":"fort_gasPrice","params":[]}
  ]'
```

Batches exceeding 16 items are rejected cleanly with JSON-RPC error `-32600`.

### REST Endpoints

Most read endpoints have direct REST equivalents (`GET /status`, `GET /block/123`, `GET /tx/<hash>`, `GET /storage/<addr>/<key_hex>?height=123`, `POST /call`), returning JSON directly without JSON-RPC envelopes.

## 3. Addresses, Hashes & Block Tags

- **Addresses:** Accepted in either canonical Bech32m (`fort1...`) or 32-byte hex (`0x` + 64 hex chars). Responses return Bech32m (and `address_hex` where applicable).
- **Hashes & Keys:** 32-byte lowercase hex, with or without `0x` prefix.
- **Block Height Tags (`height` / `block`, `v0.8.3+`):**
  - `"latest"`, `"finalized"`, `"safe"`, or omitted → latest finalized block
  - `"earliest"` → height `0` (genesis)
  - Decimal integer (`1200`), decimal string (`"1200"`), or hex string (`"0x4b0"`) → exact finalized block height `1200`
  - On `v0.8.3+` nodes, heights greater than `finalized_height` or older than `earliest_historical_state_height` return a structured `400` / `-32602` error. (Nodes on `v0.8.2` ignore `height` and return latest state.)

## 4. TypeScript Quickstart (`libfortitude`)

```ts
import {
  FortitudeRpcClient,
  FORTITUDE_TESTNET_ROSTER,
  hexToBytes,
  strictBftQuorum,
  verifyFinalityCertificate,
} from "libfortitude";

const CHAIN_ID = 4314;
// Pin the genesis hash & validator roster out-of-band (never trust RPC-supplied validator lists).
const PINNED_GENESIS_HASH = hexToBytes(
  "0x28c6e0e7789d764e36947c5d57900d821a736044f72f053c2015be5cc36dd0a8"
);

const client = new FortitudeRpcClient("https://rpc.testnet-maranaia.fortitude.grexie.com");

const status = await client.getStatus();
console.log(`Chain ${status.chain_id} @ height ${status.height} (Protocol V${status.protocol_version})`);

// Verify the latest BFT finality certificate offline against the pinned ML-DSA-65 roster
const cert = await client.getFinalityCertificate();
const verified = verifyFinalityCertificate(
  cert,
  CHAIN_ID,
  FORTITUDE_TESTNET_ROSTER,
  strictBftQuorum(FORTITUDE_TESTNET_ROSTER.length),
  PINNED_GENESIS_HASH,
);
console.log("Finality certificate verified:", verified);
```

## 5. Standard Error Codes

JSON-RPC 2.0 calls return **HTTP `200`** with a structured `{"jsonrpc":"2.0","id":...,"error":{"code":...,"message":...}}` body (REST endpoints map these to the corresponding HTTP status codes):

| Code | REST HTTP Status | Meaning |
|---|---|---|
| `-32700` | `400` | Malformed JSON payload |
| `-32600` | `400` | Invalid JSON-RPC request or batch size > 16 |
| `-32601` | `404` *(JSON-RPC returns HTTP `200`)* | Unknown RPC method |
| `-32602` | `400` | Invalid parameter (bad address/hex, block span > 1,000, height out of range) |
| `-32005` | `503` | Node not yet quorum-ready or concurrency limit reached; retry with backoff |
| `-32000` | `400` / `500` | Execution revert, proof rejection, or unavailable historical state |
