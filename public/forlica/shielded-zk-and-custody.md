# Shielded ZK Contracts (`FIP-114`) & Custody (`FIP-115`)

Fortitude brings two protocol-native capabilities directly into Forlica that have no equivalent in Solidity: **split-compiled zero-knowledge contracts** (`FIP-114` Level 2) and **host-enforced shielded native-FORT custody** (`FIP-115`).

## `FIP-114` Level 2: `shielded mapping` & `circuit { ... }`

A `shielded mapping` stores an append-only depth-20 KoalaBear Poseidon2 Merkle tree of commitments plus a rolling root history and a nullifier set. A `shielded external` function splits cleanly into:

1. **`circuit { ... }`** — compiled by **`forc >= 0.8.7`** (`--circuits out.circuits.json`) into a pinned `FTL2DS01` Plonky3 STARK descriptor proved client-side over `private` witnesses (never revealed on-chain). In **`v0.8.7` (`FTL2ST02` / `FTL2PF02`)**, the host automatically binds **`(chain_id, this.address)`** (`fort:fip114:l2:ctx:v2:`) into every Level 2 proof transcript, raises the proof cap to **`256 KiB`**, and derives contract-name-independent canonical `verifier_id`s.
2. **On-chain body** — automatically verifies the `zkProof` via `zk.verify` at entry, checks root freshness and nullifier uniqueness, and inserts new commitments without learning who spent which note.

> **Domain Separation & Exact `circuit { ... }` Operators:** `circuit { ... }` constraints support exact equality (`==`) and inequality (`!=`) over `uint128`/`bytes32` (not `<=`; `require(inValue == outValueA + outValueB)` enforces exact 128-bit range-checked conservation). The first argument of `crypto.poseidon2(dom, ...)` inside `circuit { ... }` MUST be a raw `u32` integer literal (`< 0x7f000001`, e.g., `0x01` / `0x02`) or a built-in `DOM_*` identifier (`DOM_FRC34_ENTRY`, `DOM_FRC34_NF`, etc.)—never a user-defined `bytes32 constant`. Always pass distinct domain tags and `this.address` so note commitments and nullifiers can never collide across roles or contracts.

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
            // Exact 128-bit range-checked conservation (U128LinearEq; no wrap-around)
            require(inValue == outValueA + outValueB);
            // Domain 0x01 = note commitment, 0x02 = nullifier (raw u32 literals or built-in DOM_*)
            bytes32 inCm = crypto.poseidon2(0x01, this.address, inValue, inSecret);
            require(merkleRoot(inCm, inPath) == anchorRoot);
            require(crypto.poseidon2(0x02, this.address, inCm, inSecret) == nullifier);
            require(crypto.poseidon2(0x01, this.address, outValueA, outSecretA) == outCommitmentA);
            require(crypto.poseidon2(0x01, this.address, outValueB, outSecretB) == outCommitmentB);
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

### Mode A: Disclosed Custody & Sealed Shielded Exits

Ideal for escrows, DEX pools, wrapped FORT vaults, settlements (`FRC-134`), and protocol treasuries. Forlica exposes four Mode A custody builtins (exclusive reservation bucket operations `reserve`/`release`/`reclaim` are available directly on the raw Rust WIT `solid:chain-ctx/custody@0.1.0` interface):

- **`custody.accept() -> uint128`**: Credits the caller's disclosed attached `FORT` (`msg.disclosedValue`) into the contract's host-owned custody balance and returns the credited `uint128` amount.
- **`custody.balances() -> (uint128 totalCustody, uint128 reservedTotal, uint128 freeBalance)`**: Returns the 3-tuple `(totalCustody, reservedTotal, freeBalance)`.
- **`custody.emitSealedOutput(uint128 amount, bytes memory sealedEnvelope) -> bytes32`** (**requires `forc >= 0.8.7`**): Debits `amount` atomic `FORT` (`10^-18` units) from free custody balance and emits a CSPRNG off-chain-sealed shielded `FORT` note (`solid:chain-ctx/custody@0.1.0::emit-sealed-output`), returning the 32-byte `noteCommitment`.
  - **`sealedEnvelope` canonical fixed layout (1,332 bytes):** `stealth_pk_hash[32] || blinding[32] || kem_ciphertext[1088] || ephemeral_tag[4] || mac[32] || ciphertext[144]`.
  - Construct client-side with `libfortitude`'s `encodeCustodySealedEnvelope(recipient, amount)` (which seals a fresh ML-KEM-768 note bound to the exact `amount` and returns `{ envelope, noteCommitment }`). In `v0.8.7`, the host validates canonical `stealth_pk_hash` and recomputes `compute_note_commitment(amount, stealth_pk_hash, NATIVE_FORT_ASSET_ID, blinding)` so any mismatch reverts or renders the note unopenable.
  - **Mandatory contract invariants:** Always authenticate `msg.sender != tag32(0)`, debit per-user balances BEFORE calling `custody.emitSealedOutput` (CEI), guard against reentrancy (`nonReentrant`), and track both `usedEnvelopeHashes[sha3(sealedEnvelope)]` and `usedCommitments[noteCm]` to block envelope replay.
- **`custody.burn(uint128 amount)`** *(returns `void`)*: Permanently burns `amount` atomic `FORT` from free custody balance (reflected in `GET /supply`).

```forlica
// Safe Mode A Wrapped FORT vault pattern (requires forc >= 0.8.7)
contract WrappedFortExample {
    mapping(tag32 => uint128) public balances;
    mapping(bytes32 => bool) public usedEnvelopeHashes;
    mapping(bytes32 => bool) public usedCommitments;
    bool private _locked;

    event Deposited(tag32 indexed depositor, uint128 amount);
    event Withdrawn(tag32 indexed caller, uint128 amount, bytes32 noteCommitment);

    modifier nonReentrant() {
        require(!_locked, "reentrant");
        _locked = true;
        _;
        _locked = false;
    }

    function deposit() external payable nonReentrant returns (uint128) {
        require(msg.sender != tag32(0), "authenticated caller required");
        uint128 received = custody.accept();
        require(received > 0, "no value attached");
        balances[msg.sender] += received;
        emit Deposited(msg.sender, received);
        return received;
    }

    function withdraw(uint128 amount, bytes memory sealedEnvelope) external nonReentrant returns (bytes32) {
        require(msg.sender != tag32(0), "authenticated caller required");
        require(amount > 0, "zero amount");
        require(sealedEnvelope.length == 1332, "invalid envelope length");
        require(balances[msg.sender] >= amount, "insufficient balance");

        bytes32 envHash = sha3(sealedEnvelope);
        require(!usedEnvelopeHashes[envHash], "envelope already used");

        // Checks-Effects-Interactions: update accounting BEFORE host payout
        balances[msg.sender] -= amount;
        usedEnvelopeHashes[envHash] = true;

        bytes32 noteCm = custody.emitSealedOutput(amount, sealedEnvelope);
        require(!usedCommitments[noteCm], "commitment already used");
        usedCommitments[noteCm] = true;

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

### Mode B: Amount-Confidential Custody Notes (`acceptNote` / `forwardNote`)

For applications where the deposit amount must remain confidential (dark pools, sealed auctions, private vaults), Mode B lets a contract accept the attached blinded `CustodyNoteRecord` via **`custody.acceptNote() -> bytes32`** (0 arguments; returns the accepted 32-byte `noteCm`) and later forward it across contracts via **`custody.forwardNote(bytes32 noteCm, tag32 target, bytes memory payload) -> bytes memory`** under a `CustodyTransformAir` (`FTCSTY01`, `v2` `(chain_id, genesis_hash)` domain-bound) zero-knowledge conservation proof.

- **Privacy boundary (`PRIVACY-003`):** Mode B hides amounts via Poseidon2 commitments (**amount confidentiality**), while `in_note_cms` and `burn_amount` are public inputs in the transform proof—so Mode B is **not** graph-unlinkable across hops.
- **Explicit Top-Level Deposit Bit (`PUB_N = 92`):** Top-level shielded transactions carrying a Mode B hidden deposit commit an explicit `has_mode_b_deposit` public input bit in the STARK proof (bound into `FIP-103` `v5` sponsor body digests), and the target contract must explicitly accept the note via `custody.acceptNote()` (0 args) or the transaction reverts — preventing unaccepted or accidentally trapped hidden deposits.

For full wire formats, host fuel schedules, and security invariants, see [FIP-115.md](/specs/FIP-115.md) and [FRC-134.md](/specs/FRC-134.md).
