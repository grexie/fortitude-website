# Shielded Notes, Witnesses & Finality Certificates

## Shielded Note Scanning & Merkle Witnesses

Wallets scan encrypted shielded notes locally using their `FIP-118` **`ML-KEM-1024`** (`forts3:`, `kem_alg = 0x02`) viewing key and reconstruct depth-20 KoalaBear Poseidon2 Merkle authentication paths locally before constructing client-side STARK proofs (while HTTPS/RPC TLS 1.3 transport negotiates hybrid `X25519MLKEM768`).

> **RPC Privacy Best Practice (`PRIVACY-001`):** Production wallets (including Honeypot) MUST sync notes in bulk via **`GET /notes?from=...&limit=1000`** (and `/notes/epoch/{epoch}`) and compute depth-20 Merkle paths locally (`computeLocalNoteMerklePath`), checking spent status against synced block nullifiers. Calling per-note `GET /note-path/{leaf_index}` or `GET /nullifier/{nullifier_hex}` against an untrusted public RPC reveals which specific notes belong to your IP/session! Use per-note/nullifier lookups only against your own self-hosted RPC node, and route public RPC traffic through Tor or a VPN for network-layer privacy.

| JSON-RPC Method | REST Equivalent | Description |
|---|---|---|
| `fort_listNotes` | `GET /notes?from=0&limit=100` | Paginated JSON array of encrypted notes in the active depth-20 note-tree epoch (default `limit=100`, **max `1000`**; optional `?compact=1` and `?envelope=1`) |
| `fort_getNotePath` | `GET /note-path/{leaf_index}` | Returns `{height, note_root, path: {leaf_index, siblings}}` for an active-epoch note *(self-hosted RPC recommended; leaks leaf index if queried on untrusted RPC)* |
| `fort_getEpochNotes` | `GET /notes/epoch/{epoch}?from=0&limit=100` | Scans archived notes from a prior rolled-over note-tree epoch (`[A07]`) |
| `fort_getHistoricalNotePath` | `GET /note-path/epoch/{epoch}/{local_index}` | Reconstructs the exact `(NoteMerklePath, archived_epoch_root)` for spending a note from any prior epoch *(self-hosted RPC recommended)* |
| `fort_getNullifier` | `GET /nullifier/{nullifier_hex}` | Returns `{nullifier, spent: true \| false}` to check whether a note has been spent *(self-hosted RPC recommended; leaks wallet linkability if queried on untrusted RPC)* |

```bash
# Bulk-scan up to 1,000 notes locally (recommended privacy-preserving wallet sync)
curl -sS "https://rpc.testnet-maranaia.fortitude.grexie.com/notes?from=0&limit=1000&compact=1" | jq '{count: length, first_index: .[0].leaf_index}'

# Self-hosted RPC only: fetch depth-20 Merkle proof for leaf 42
curl -sS "http://127.0.0.1:8545/note-path/42" | jq '{height, note_root, leaf_index: .path.leaf_index}'

# Self-hosted RPC only: check if a nullifier is already spent
curl -sS "http://127.0.0.1:8545/nullifier/0x<nullifier_hex>"
```

## Cryptographic BFT Finality Certificates

Every finalized block carries a threshold **ML-DSA-65** quorum certificate (with weighted committee voting power ≥ 2/3) binding `height`, `block_hash`, `state_root`, `accounts_root`, `note_root`, `nullifier_root`, `manifest_hash`, and `protocol_version`.

| JSON-RPC Method | REST Equivalent | Description |
|---|---|---|
| `fort_getLatestFinalityCertificate` | `GET /finality/latest` | Returns the latest finalized block's quorum certificate |
| `fort_getFinalityCertificate` | `GET /finality/at/{height}` (or `GET /finality/{height}`) | Returns the finality certificate for a specific block height |
| `fort_listFinalityHeights` | `GET /finality/list?from=H&limit=N` | Lists available finalized certificate heights for audit reconciliation |

```bash
# Fetch the latest quorum finality certificate
curl -sS https://rpc.testnet-maranaia.fortitude.grexie.com/finality/latest | jq '{height, protocol_version, block_hash, quorum_weight: (.attestations | length)}'

# Fetch certificate for Block 1 via JSON-RPC
curl -sS -X POST https://rpc.testnet-maranaia.fortitude.grexie.com/rpc \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"fort_getFinalityCertificate","params":[1]}'
```

Light clients and indexers can verify any finality certificate completely offline using `libfortitude`'s `verifyFinalityCertificate(cert, expectedChainId, trustedValidators, minQuorum?, expectedGenesisHash?)` without trusting the RPC endpoint.
