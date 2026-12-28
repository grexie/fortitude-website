# ABI Encoding, Context & Post-Quantum Crypto

## Canonical `FIP-4` ABI Encoding & Decoding

Fortitude uses the compact **FIP-4** binary ABI (`SHA3-256` selectors, little-endian integers, `u16` length prefixes for `bytes`/`string`) instead of Ethereum's 32-byte-padded Keccak ABI. Forlica provides full compile-time and runtime ABI helpers:

```forlica
interface IVault {
    function deposit(uint256 amount, string memory memo) external returns (bool);
}

contract CodecExample {
    function buildCalldata(uint256 amount, string memory memo)
        external
        pure
        returns (bytes memory)
    {
        // Type-checked call encoding using FIP-4 selector of IVault.deposit
        return abi.encodeCall(IVault.deposit, (amount, memo));
    }

    function buildWithSelector(uint256 amount, string memory memo)
        external
        pure
        returns (bytes memory)
    {
        bytes4 sel = IVault.deposit.selector;
        return abi.encodeWithSelector(sel, amount, memo);
    }

    function buildWithSignature(uint256 amount, string memory memo)
        external
        pure
        returns (bytes memory)
    {
        return abi.encodeWithSignature("deposit(uint256,string)", amount, memo);
    }

    function roundTrip(uint256 a, bool b, string memory c)
        external
        pure
        returns (uint256, bool, string memory)
    {
        bytes memory encoded = abi.encode(a, b, c);
        return abi.decode(encoded, (uint256, bool, string));
    }

    function packedHash(tag32 user, uint64 nonce) external pure returns (bytes32) {
        return sha3(abi.encodePacked(user, nonce));
    }
}
```

### Supported ABI & Byte Helpers

| Helper | Behaviour |
|---|---|
| `I.fn.selector` | 4-byte `bytes4` FIP-4 selector (`SHA3-256` prefix) |
| `msg.sig` | 4-byte `bytes4` selector of the active external call (usable in `pure`, `view`, and mutating functions) |
| `abi.encode(...)` | Canonical FIP-4 contiguous encoding |
| `abi.encodePacked(...)` | Tight raw concatenation for domain-separated hashing |
| `abi.encodeWithSelector(sel, ...)` | Prepends 4-byte `sel` to FIP-4-encoded arguments |
| `abi.encodeWithSignature(sig, ...)` | Computes `bytes4(sha3(sig))` and prepends to encoded args |
| `abi.encodeCall(I.fn, (...))` | Type-checked selector + argument encoding |
| `abi.decode(data, (T1, T2, ...))` | Decodes FIP-4 payload into typed tuple (reverts on truncation and, in `v0.8.3+`, on unexpected trailing bytes) |
| `bytes.concat(...)` / `string.concat(...)` | Concatenates arbitrary byte/string operands |

## Chain & Execution Context

| Expression | Type | Description |
|---|---|---|
| `msg.sender` / `msg.callerTag` | `tag32` | Privacy-preserving contract-scoped caller tag (or caller contract address during cross-contract `call-contract`) |
| `msg.sig` | `bytes4` | 4-byte FIP-4 selector of the current invocation |
| `msg.data` | `bytes` | Complete raw incoming calldata bytes (`msg.data.length` uses an O(1) fast path in `v0.8.3+`) |
| `msg.attachedCommitment` | `bytes32` | Shielded value commitment attached to the call |
| `msg.hasDisclosedValue` | `bool` | `true` when the caller attached disclosed `FIP-115` value |
| `msg.disclosedValue` | `uint128` | Disclosed native `FORT` amount in atomic units (`10^18 = 1 FORT`) |
| `block.number` | `uint64` | Current finalized block height |
| `block.timestamp` | `uint64` | Deterministic block timestamp in Unix milliseconds |
| `gasleft()` | `uint64` | Remaining VM fuel in the current call frame |

> **Zero-import optimization:** If a contract never references `msg.sender` (for example, a pure `FIP-114` Level 2 anonymous contract), `forc` omits the `caller-tag` Wasm import completely.

## Native Post-Quantum Cryptography

All cryptographic primitives execute natively in host Rust code with deterministic fuel metering (`solid:crypto-pq/primitives`):

| Function | Return | Primitive |
|---|---|---|
| `sha3(bytes)` | `bytes32` | NIST FIPS 202 SHA3-256 |
| `crypto.blake3(bytes)` | `bytes32` | BLAKE3-256 |
| `crypto.poseidon2(bytes)` | `bytes32` | KoalaBear width-16 Poseidon2 algebraic hash (`FIP-114`) |
| `crypto.poseidon2Compress(bytes32, bytes32)` | `bytes32` | 2-to-1 Poseidon2 Merkle node compression |
| `crypto.verifyMlDsa65(pubkey, msg, sig)` | `bool` | NIST FIPS 204 ML-DSA-65 signature verification |
| `crypto.verifyMlDsa87(pubkey, msg, sig)` | `bool` | NIST FIPS 204 ML-DSA-87 signature verification |
| `crypto.verifySlhDsa(pubkey, msg, sig)` | `bool` | NIST FIPS 205 SLH-DSA (stateless hash-based) verification |
| `zk.verify(verifierId, proof, publicInputs)` | `bool` | Native Plonky3 STARK verifier (`FTKOAL01`, `FTSTMT01`, `FTL2ST01`) |

```forlica
contract SignedOracle {
    bytes public oraclePubkey;

    constructor(bytes memory mlDsa65Pubkey) {
        oraclePubkey = mlDsa65Pubkey;
    }

    function verifyQuote(bytes memory payload, bytes memory sig)
        external
        view
        returns (bool)
    {
        return crypto.verifyMlDsa65(oraclePubkey, payload, sig);
    }
}
```
