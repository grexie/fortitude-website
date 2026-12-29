# Types, Values & Storage Layout

Forlica is strictly **integer-only**. Every value type has an exact deterministic bit width and canonical `FIP-4` wire representation, ensuring identical execution across ARM64 and x86-64 validators.

## Primitive Value Types

| Type | Width | FIP-4 Wire Encoding | Notes |
|---|---|---|---|
| `bool` | 1 byte | `0x00` or `0x01` | Boolean truth value |
| `uint8`, `uint16`, `uint32`, `uint64` | 1–8 bytes | Little-endian unsigned | Native Wasm scalar integers |
| `int8`, `int16`, `int32`, `int64` | 1–8 bytes | Little-endian two's complement | Native signed scalars |
| `uint128`, `int128` | 16 bytes | Little-endian | Wide 128-bit arithmetic |
| `uint256` (`uint`), `int256` (`int`) | 32 bytes | Little-endian (`[u64; 4]`) | Default DeFi/token precision |
| `bytes1` .. `bytes32` | 1–32 bytes | Raw big-endian bytes | Fixed-size byte arrays (`bytes4` selectors, `bytes32` hashes) |
| `tag32` (`address`) | 32 bytes | 32 raw bytes | Contract-scoped caller tag or contract address. Casting `uint256(tag32)` or `uint256(bytes32)` interprets the 32 raw bytes in **little-endian** (`[u64; 4]`) order (so off-chain token sorting matching `uint256(tokenA) < uint256(tokenB)` must compare little-endian, reversing byte order relative to lexicographical hex). |

Floating-point types (`f32`, `f64`, `float`, `double`, `fixed`) and decimal literals (`1.5`) are **compile-time errors**.

### Numeric Literals, Units & Type Bounds

```forlica
uint256 constant ONE_FORT = 1_000_000_000_000_000_000; // 10^18 atomic units
uint256 constant MAX_U256 = type(uint256).max;
int64   constant MIN_I64  = type(int64).min;
bytes32 constant ZERO_H   = bytes32(0);
bytes   constant MAGIC    = hex"464f5254";
```

## Checked Arithmetic vs `unchecked { ... }`

All arithmetic operators (`+`, `-`, `*`, `/`, `%`, `**`, unary `-`, `++`, `--`) are **checked by default** and revert atomically on overflow, underflow, or division by zero.

Use `unchecked { ... }` when modular wrapping (`mod 2^N`) is explicitly desired (for example, loop counters or hash accumulators). Division and modulo by zero **always revert**, even inside `unchecked`.

```forlica
function sumBounded(uint256 n) external pure returns (uint256) {
    uint256 total = 0;
    for (uint256 i = 0; i < n; ) {
        total += i; // checked overflow
        unchecked {
            i++;    // safe: i < n guarantees no wrap
        }
    }
    return total;
}

function wrapAdd(uint8 a, uint8 b) external pure returns (uint8) {
    unchecked {
        return a + b; // 250 + 10 == 4
    }
}
```

### Bitwise, Shift & Precedence Rules

Forlica matches Solidity `0.8.x` operator precedence exactly (`|| < && < == != < cmp < | < ^ < & < << >> < +- < */% < **` with right-associative `**`) and supports `&`, `|`, `^`, `~`, `<<`, `>>`, compound assignments (`+=`, `-=`, `*=`, `/=`, `%=`, `&=`, `|=`, `^=`, `<<=`, `>>=`), and ternary `cond ? a : b` across both scalar and wide (`128`/`256`-bit) types.

## Dynamic `bytes` and `string`

```forlica
string public name;
bytes  public metadata;

function setInfo(string memory nextName, bytes memory raw) external {
    require(bytes(nextName).length > 0, "empty name");
    name = nextName;
    metadata = bytes.concat(raw, hex"00");
}

function greeting(string memory who) external view returns (string memory) {
    return string.concat("Hello, ", who, " from ", name);
}
```

## Enums & User-Defined Value Types (UDVTs)

```forlica
enum VaultState { Active, Paused, Closed }

type BasisPoints is uint16;

contract FeeConfig {
    VaultState public state;
    BasisPoints public feeBps;

    function configure(uint16 rawBps) external {
        require(rawBps <= 10_000, "bps > 100%");
        feeBps = BasisPoints.wrap(rawBps);
        state = VaultState.Active;
    }

    function applyFee(uint256 amount) external view returns (uint256) {
        uint256 bps = uint256(BasisPoints.unwrap(feeBps));
        return (amount * bps) / 10_000;
    }
}
```

## Structs, Arrays & Mappings

Forlica supports `struct`s (positional or named literals, storage and memory), fixed arrays `T[N]`, dynamic storage arrays `T[]` (`.push()`, `.pop()`, `.length`, bounds-checked indexing), nested mappings, dynamic `string`/`bytes` mapping keys, and `delete`:

```forlica
struct Position {
    uint256 shares;
    uint64  updatedAt;
    bool    active;
}

contract Positions {
    mapping(tag32 => Position) public positions;
    mapping(string => uint256) public labels;
    uint256[] public history;
    uint256[3] public checkpoints;

    function open(uint256 shares, string memory tag) external {
        positions[msg.sender] = Position({
            shares: shares,
            updatedAt: block.timestamp,
            active: true
        });
        labels[tag] = shares;
        history.push(shares);
        checkpoints[0] = shares;
    }

    function close() external {
        delete positions[msg.sender];
    }

    function popHistory() external returns (uint256) {
        uint256 n = history.length;
        require(n > 0, "empty");
        uint256 last = history[n - 1];
        history.pop();
        return last;
    }
}
```

## Storage Targets (`--storage slots` vs `--storage legacy`)

| Target | Host Interface | Events | Recommended For |
|---|---|---|---|
| `--storage slots` *(default in `v0.8.3+`)* | `solid:chain-state/slots@0.1.0` | Native receipt events (`emit`) | **All new contracts** on Protocol V7+ (`Chain 4314`, Mainnet) |
| `--storage legacy` | `solid:chain-state/kv@0.1.0` | KV-backed only | Reproducing historical V6 KV layouts |

### Slot Packing & Upgrade Safety (`--storage slots`)

- State variables are assigned sequential 32-byte slots starting at slot `0`. Consecutive fixed-size fields pack into a single 32-byte word when they fit.
- Each `mapping`, dynamic `T[]`, `bytes`, and `string` begins a fresh slot.
- Mapping slot derivation uses `keccak256(encodedKey || parentSlot)` for fixed keys and `SHA3-256` for dynamic `string`/`bytes` keys.
- Slot `0xffff...ffff` is reserved for the one-time constructor initialization guard.
- When upgrading a `FIP-1967` proxy implementation, run `forc check-upgrade Old.for New.for` (or diff `--layout old.layout.json` against `--layout new.layout.json`) and append new state variables only at the end.
