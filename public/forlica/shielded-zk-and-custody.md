# Shielded ZK Contracts (`FIP-114`) & Custody (`FIP-115`)

Fortitude brings two protocol-native capabilities directly into Forlica that have no equivalent in Solidity: **split-compiled zero-knowledge contracts** (`FIP-114` Level 2) and **host-enforced shielded native-FORT custody** (`FIP-115`).

## `FIP-114` Level 2: `shielded mapping` & `circuit { ... }`

A `shielded mapping` stores an append-only depth-20 KoalaBear Poseidon2 Merkle tree of commitments plus a rolling root history and a nullifier set. A `shielded external` function splits cleanly into:

1. **`circuit { ... }`** — compiled by `forc --circuits out.circuits.json` into a pinned `FTL2DS01` Plonky3 STARK descriptor proved client-side over `private` witnesses (never revealed on-chain).
2. **On-chain body** — automatically verifies the `zkProof` via `zk.verify` at entry, checks root freshness and nullifier uniqueness, and inserts new commitments without learning who spent which note.

```forlica
contract PrivateNotes {
    shielded mapping(bytes32 => bool) notes;

    shielded external function transferPrivate(
        bytes32 anchorRoot,
        bytes32 nullifier,
        bytes32 outCommitmentA,
        bytes32 outCommitmentB,
        private uint128 inValue,
        private bytes32 inSecret,
        private merkle20 inPath,
        private uint128 outValueA,
        private bytes32 outSecretA,
        private uint128 outValueB,
        private bytes32 outSecretB,
        bytes memory zkProof
    ) {
        circuit {
            require(inValue == outValueA + outValueB);
            bytes32 inCm = crypto.poseidon2Compress(bytes32(inValue), inSecret);
            require(merkleRoot(inCm, inPath) == anchorRoot);
            require(crypto.poseidon2Compress(inCm, inSecret) == nullifier);
            require(crypto.poseidon2Compress(bytes32(outValueA), outSecretA) == outCommitmentA);
            require(crypto.poseidon2Compress(bytes32(outValueB), outSecretB) == outCommitmentB);
        }

        require(notes.isValidRoot(anchorRoot), "unknown root");
        require(!notes.isNullified(nullifier), "double spend");
        notes.nullify(nullifier);
        notes.insert(outCommitmentA);
        notes.insert(outCommitmentB);
    }
}
```

Supported `shielded mapping` built-in methods: `root()`, `nextIndex()`, `epoch()`, `isValidRoot(root)`, `isNullified(nf)`, `nullify(nf)`, and `insert(cm)`.

Compile the contract and its pinned circuit manifest together:

```bash
forc build PrivateNotes.for \
  --storage slots \
  --solid private-notes.solid \
  --abi private-notes.abi.json \
  --circuits private-notes.circuits.json
```

See canonical implementations in [FRC-34](/specs/FRC-34.md) (shielded fungible tokens), [FRC-734](/specs/FRC-734.md) (shielded NFTs), and [FRC-3455](/specs/FRC-3455.md) (shielded multi-tokens).

## `FIP-115`: Host-Enforced Shielded Custody

Contracts on Fortitude do not hold public plaintext balances that link depositors to withdrawals. Instead, `FIP-115` provides host-enforced custody vaults whose conservation invariants are verified by the consensus state machine:

### Mode A: Disclosed Custody & Exclusive Reservation Buckets

Ideal for escrows, DEX pools, settlements (`FRC-134`), and protocol treasuries:

- **`custody.accept()`**: Credits the caller's disclosed attached `FORT` (`msg.disclosedValue`) into the contract's host-owned custody balance.
- **`custody.balances()`**: Returns `(uint128 totalCustody, uint128 reservedTotal, uint128 freeBalance)`.
- **`custody.emitSealedOutput(uint128 amount, bytes memory sealedEnvelope) -> bytes32`**: Debits `amount` atomic `FORT` (`10^-18` units) from free custody balance and emits a CSPRNG off-chain-sealed shielded `FORT` note (`solid:chain-ctx/custody@0.1.0::emit-sealed-output`), returning the 32-byte `noteCommitment`.
  - **`sealedEnvelope` canonical fixed layout (1,332 bytes):** `stealth_pk_hash[32] || blinding[32] || kem_ciphertext[1088] || ephemeral_tag[4] || mac[32] || ciphertext[144]`.
  - Construct client-side with `libfortitude`'s `encodeCustodySealedEnvelope(recipient, amount)` (which seals a fresh ML-KEM-768 note bound to the exact `amount` and returns `{ envelope, noteCommitment }`). The host recomputes `compute_note_commitment(amount, stealth_pk_hash, NATIVE_FORT_ASSET_ID, blinding)` so any amount/envelope mismatch reverts or renders the note unopenable; contracts like `WFORT` should also track used commitments to prevent envelope replay.
- **`custody.burn(amount)`**: Permanently burns `amount` atomic `FORT` from free custody balance (reflected in `GET /supply`).

```forlica
contract WrappedFortExample {
    event Deposited(tag32 indexed depositor, uint128 amount);
    event Withdrawn(tag32 indexed caller, uint128 amount, bytes32 noteCommitment);

    function deposit() external payable returns (uint128) {
        uint128 received = custody.accept();
        require(received > 0, "no value attached");
        emit Deposited(msg.sender, received);
        return received;
    }

    function withdraw(uint128 amount, bytes memory sealedEnvelope) external returns (bytes32) {
        require(amount > 0, "zero amount");
        bytes32 noteCm = custody.emitSealedOutput(amount, sealedEnvelope);
        emit Withdrawn(msg.sender, amount, noteCm);
        return noteCm;
    }

    function vaultAccounting()
        external
        view
        returns (uint128 total, uint128 reserved, uint128 free)
    {
        return custody.balances();
    }
}
```

### Mode B: Unlinkable Custody Notes (`acceptNote` / `forwardNote`)

For applications where even the deposit amount must remain confidential (dark pools, sealed auctions, private vaults), Mode B lets a contract accept a blinded `CustodyNoteRecord` (`custody.acceptNote(...)`) and later forward or split it (`custody.forwardNote(...)`) under a zero-knowledge conservation proof.

- **`v0.8.3` Explicit Top-Level Deposit Bit (`PUB_N = 92`):** In `v0.8.3` (`FortV05KoalaAir`), top-level shielded transactions carrying a Mode B hidden deposit commit an explicit `has_mode_b_deposit` public input bit in the STARK proof, and the target contract must explicitly accept the note via `custody.acceptNote(...)` or the transaction reverts — preventing unaccepted or accidentally trapped hidden deposits.

For full wire formats, host fuel schedules, and security invariants, see [FIP-115.md](/specs/FIP-115.md) and [FRC-134.md](/specs/FRC-134.md).
