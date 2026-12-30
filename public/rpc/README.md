# Fortitude RPC Reference

Fortitude nodes (`fort node`) expose both **JSON-RPC 2.0** (`POST /rpc` or `POST /`) and **ergonomic REST** (`GET` / `POST`) interfaces on port `8545`, plus **WebSocket subscriptions** (`/ws`) for real-time blocks, finality certificates, and contract logs.

## Public Testnet Endpoints (Maranaia · Chain `4314`)

| Interface | URL |
|---|---|
| JSON-RPC 2.0 | `https://rpc.testnet-maranaia.fortitude.grexie.com/rpc` |
| REST API | `https://rpc.testnet-maranaia.fortitude.grexie.com` |
| WebSocket | `wss://rpc.testnet-maranaia.fortitude.grexie.com/ws` |
| P2P Seed | `seed1.testnet-maranaia.fortitude.grexie.com:9665` |

## Guide Index

| Page | Topics Covered |
|---|---|
| [Getting Started](getting-started.md) | Health & readiness checks, JSON-RPC 2.0 vs REST conventions, batch requests, address & block-tag formats (`"latest"`, `"earliest"`, historical block heights), `curl` & `libfortitude` quickstart, and error codes |
| [Chain & Consensus](chain-and-consensus.md) | `fort_status`, `fort_chainId`, `fort_blockNumber`, `fort_finalizedBlockNumber`, `fort_syncing`, `fort_protocolParams`, `fort_getValidators`, `GET /committee`, `fort_getSupply`, `fort_gasPrice`, `fort_maxPriorityFeePerGas`, `fort_feeHistory`, `GET /economics/preview`, and `POST /upgrade-vote` |
| [Blocks, Transactions & Logs](blocks-transactions-and-logs.md) | `fort_getBlock`, `fort_getBlockByNumber`, `fort_getBlockByHash`, `fort_getBlockHeader`, `fort_getBlockReceipts`, `fort_getBlocks`, `fort_submitTx`, `fort_getTransactionByHash`, `fort_getTransactionByBlockAndIndex`, `fort_getReceipt`, `fort_getTxStatus`, `fort_getMempoolInfo`, and `fort_getLogs` |
| [Contracts & Archive State](contracts-and-state.md) | `fort_call`, `fort_getStorageAt`, `fort_getAccount`, `fort_getCode`, `fort_getCustodyInfo`, `fort_getBucket`, **arbitrary-height historical archive state queries** (`height` / `block` tag / `?height=H`), Sparse Merkle Proofs (`fort_getProof`), `fort_getSponsorBudget`, and `FIP-117` deferred queue telemetry (`GET /deferred`, `GET /deferred/:defer_id`) |
| [Shielded Notes & Finality](shielded-and-finality.md) | `fort_listNotes`, `fort_getNotePath`, `fort_getEpochNotes`, `fort_getHistoricalNotePath`, `fort_getNullifier`, and BFT quorum finality certificates (`fort_getFinalityCertificate`, `fort_getLatestFinalityCertificate`, `fort_listFinalityHeights`) |
| [Provers, Archive & Operations](prover-archive-and-ops.md) | Proof-network batch sealing (`GET /prover/status`, `POST /prover/submit-batch`), decentralized storage & erasure archive (`GET /storage/status`, `GET /storage/sectors`, `GET /archive/segments`), testnet faucet, WebSocket `/ws`, and local devnet `fort_produceBlock` |

## Complete JSON-RPC 2.0 Method Directory

| Category | Methods |
|---|---|
| **Chain & Consensus** | `fort_status`, `fort_chainId`, `fort_blockNumber`, `fort_finalizedBlockNumber`, `fort_syncing`, `fort_protocolParams`, `fort_getValidators`, `fort_getSupply`, `fort_gasPrice`, `fort_maxPriorityFeePerGas`, `fort_feeHistory` |
| **Blocks & Transactions** | `fort_getBlock`, `fort_getBlockByNumber`, `fort_getBlockByHash`, `fort_getBlockHeader`, `fort_getBlockReceipts`, `fort_getBlocks`, `fort_submitTx`, `fort_getTransactionByHash`, `fort_getTransactionByBlockAndIndex`, `fort_getReceipt`, `fort_getTransactionReceipt`, `fort_getTxStatus`, `fort_getMempoolInfo`, `fort_getLogs` |
| **Contracts, Custody & Proofs** | `fort_call`, `fort_getAccount`, `fort_getCode`, `fort_getStorageAt`, `fort_getProof`, `fort_getCustodyInfo`, `fort_getBucket`, `fort_getSponsorBudget` |
| **Shielded State & Finality** | `fort_listNotes`, `fort_getNotePath`, `fort_getEpochNotes`, `fort_getHistoricalNotePath`, `fort_getNullifier`, `fort_getFinalityCertificate`, `fort_getLatestFinalityCertificate`, `fort_listFinalityHeights` |
| **Local Devnet Only** | `fort_produceBlock` |

## Request Bounds & Rate Limits

| Protection | Enforced Limit |
|---|---|
| JSON-RPC batch size | Maximum **16 calls** per batch array (`-32600` above 16) |
| `fort_getLogs` / `GET /logs` block span | Maximum **1,000 blocks** per query |
| Read-only `fort_call` / `POST /call` payload | Maximum **64 KiB** calldata |
| `POST /prover/submit-batch` (`V14+`) | Maximum **8 MiB** binary `postcard` or JSON `SealedBatch` |
| Public RPC readiness gate | Returns `503` / `-32005` while syncing or below BFT quorum |
