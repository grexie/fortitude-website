# Shielded Notes, Witnesses & Finality Certificates

## Shielded Note Scanning & Merkle Witnesses

Wallets scan encrypted shielded notes locally using their ML-KEM-768 viewing key and fetch depth-20 KoalaBear Poseidon2 Merkle authentication paths before constructing client-side STARK proofs.

| JSON-RPC Method | REST Equivalent | Description |
|---|---|---|
| `fort_listNotes` | `GET /notes?from=0&limit=100` | Paginated JSON array of encrypted notes in the active depth-20 note-tree epoch (default `limit=100`, max `500`) |
| `fort_getNotePath` | `GET /note-path/{leaf_index}` | Returns `{height, note_root, path: {leaf_index, siblings}}` for an active-epoch note |
| `fort_getEpochNotes` | `GET /notes/epoch/{epoch}?from=0&limit=100` | Scans archived notes from a prior rolled-over note-tree epoch (`[A07]`) |
| `fort_getHistoricalNotePath` | `GET /note-path/epoch/{epoch}/{local_index}` | Reconstructs the exact `(NoteMerklePath, archived_epoch_root)` for spending a note from any prior epoch |
| `fort_getNullifier` | `GET /nullifier/{nullifier_hex}` | Returns `{nullifier, spent: true \| false}` to check whether a note has been spent |

```bash
# Scan notes 0..99 (returns a JSON array of encrypted note records)
curl -sS "https://rpc.testnet-maranaia.fortitude.grexie.com/notes?from=0&limit=100" | jq '{count: length, first_index: .[0].leaf_index}'

# Fetch depth-20 Merkle proof for leaf 42
curl -sS "https://rpc.testnet-maranaia.fortitude.grexie.com/note-path/42" | jq '{height, note_root, leaf_index: .path.leaf_index}'

# Check if a nullifier is already spent
curl -sS "https://rpc.testnet-maranaia.fortitude.grexie.com/nullifier/0x<nullifier_hex>"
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
