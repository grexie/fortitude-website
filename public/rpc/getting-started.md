# Getting Started with Fortitude RPC

Every `fort node` running with `--role rpc` or `--role full` serves both JSON-RPC 2.0 and REST over HTTP on `--bind 0.0.0.0:8545`.

## 1. Check Node Health & Readiness

Use `/healthz` for process liveness and `/readyz` for load-balancer traffic routing (`/readyz` returns HTTP `200` only after P2P sync and BFT quorum readiness are verified; `503` while catching up):

```bash
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/healthz
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/readyz
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/status | jq '{version, chain_id, protocol_version, height, finalized_height, earliest_historical_state_height}'
```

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
- **Block Height Tags (`height` / `block`):**
  - `"latest"`, `"finalized"`, `"safe"`, or omitted → latest finalized block
  - `"earliest"` → height `0` (genesis)
  - Decimal integer (`1200`), decimal string (`"1200"`), or hex string (`"0x4b0"`) → exact finalized block height `1200`
  - Heights greater than `finalized_height` or older than `earliest_historical_state_height` return a structured `400` / `-32602` error.

## 4. TypeScript Quickstart (`libfortitude`)

```ts
import { FortitudeClient } from "libfortitude";

const client = new FortitudeClient("https://rpc.testnet-maranaia.fortitude.grexie.com");

const status = await client.status();
console.log(`Chain ${status.chain_id} @ height ${status.height} (Protocol V${status.protocol_version})`);

// Verify the latest BFT finality certificate offline using ML-DSA-65 quorum signatures
const cert = await client.getLatestFinalityCertificate();
const ok = await client.verifyFinalityCertificate(cert);
console.log("Finality certificate verified:", ok);
```

## 5. Standard Error Codes

| Code | HTTP Equivalent | Meaning |
|---|---|---|
| `-32700` | `400` | Malformed JSON payload |
| `-32600` | `400` | Invalid JSON-RPC request or batch size > 16 |
| `-32601` | `404` | Unknown RPC method |
| `-32602` | `400` | Invalid parameter (bad address/hex, block span > 1,000, height out of range) |
| `-32005` | `503` | Node not yet quorum-ready or concurrency limit reached; retry with backoff |
| `-32000` | `400` / `500` | Execution revert, proof rejection, or unavailable historical state |
