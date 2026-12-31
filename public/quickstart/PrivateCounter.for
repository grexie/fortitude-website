// SPDX-License-Identifier: MIT
pragma forlica ^0.1.0;

/// @title PrivateCounter - every wallet keeps its own hidden counter.
///        The chain only stores commitments, so nobody can see who owns a counter or what it holds.
contract PrivateCounter {
    /// Shielded commitment tree: each leaf is poseidon2(owner, count, blinding).
    noteset private counters;
    mapping(bytes32 => bool) private seenCommitments;
    uint64 public totalUpdates;

    event CounterCreated(bytes32 indexed initNf, bytes32 newCm);
    event CounterUpdated(bytes32 indexed prevNf, bytes32 newCm);

    function merkleRoot() external view returns (bytes32) {
        return counters.root();
    }

    function nextLeafIndex() external view returns (uint64) {
        return counters.nextIndex();
    }

    function isNullified(bytes32 nullifier) external view returns (bool) {
        return counters.isNullified(nullifier);
    }

    /// @notice Create your private counter once. initNf stops the same wallet creating it twice.
    function createCounter(
        private bytes32 spendSk,
        private bytes32 newTweak,
        private uint128 newCount,
        private bytes32 newBlind,
        bytes32 initNf,
        bytes32 newCm,
        bytes memory zkProof
    ) external shielded returns (bool) {
        circuit {
            bytes32 ownerPk = poseidon2(DOM_SPEND_PK, spendSk);
            bytes32 newStealth = poseidon2(DOM_FRC34_OWNER, ownerPk, newTweak);
            require(poseidon2(DOM_FRC34_KV_INIT, spendSk) == initNf);
            require(poseidon2(DOM_FRC34_KV, newStealth, newCount, newBlind) == newCm);
        }

        require(!counters.isNullified(initNf), "PrivateCounter: counter already created");
        require(!seenCommitments[newCm], "PrivateCounter: commitment already exists");
        seenCommitments[newCm] = true;
        counters.nullify(initNf);
        counters.insert(newCm);
        totalUpdates += 1;
        emit CounterCreated(initNf, newCm);
        return true;
    }

    /// @notice Replace your current counter commitment with a new one holding the next value.
    function updateCounter(
        private bytes32 spendSk,
        private bytes32 prevTweak,
        private uint128 prevCount,
        private bytes32 prevBlind,
        private merkle20 prevPath,
        private bytes32 newTweak,
        private uint128 newCount,
        private bytes32 newBlind,
        bytes32 anchorRoot,
        bytes32 prevNf,
        bytes32 newCm,
        bytes memory zkProof
    ) external shielded returns (bool) {
        circuit {
            bytes32 ownerPk = poseidon2(DOM_SPEND_PK, spendSk);
            bytes32 prevStealth = poseidon2(DOM_FRC34_OWNER, ownerPk, prevTweak);
            bytes32 prevCm = poseidon2(DOM_FRC34_KV, prevStealth, prevCount, prevBlind);
            require(poseidon2(DOM_FRC34_NF, spendSk, prevCm) == prevNf);
            require(merkleRoot(prevCm, prevPath) == anchorRoot);

            bytes32 newStealth = poseidon2(DOM_FRC34_OWNER, ownerPk, newTweak);
            require(poseidon2(DOM_FRC34_KV, newStealth, newCount, newBlind) == newCm);
        }

        require(counters.isValidRoot(anchorRoot), "PrivateCounter: unknown anchor root");
        require(!seenCommitments[newCm], "PrivateCounter: commitment already exists");
        seenCommitments[newCm] = true;
        counters.nullify(prevNf);
        counters.insert(newCm);
        totalUpdates += 1;
        emit CounterUpdated(prevNf, newCm);
        return true;
    }
}
