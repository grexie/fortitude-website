# Functions, Modifiers, Events & Errors

## Visibility and Mutability

| Visibility | Callable From |
|---|---|
| `external` | Outside the contract (and via `this.fn()` or typed interface calls) |
| `public` | Both externally (generates a FIP-4 dispatcher entry) and internally |
| `internal` | Within the contract and derived contracts (not exposed on the ABI) |
| `private` | Strictly within the declaring contract |

| Mutability | State Access | Cross-Contract Lowering |
|---|---|---|
| `pure` | Reads neither storage nor chain context | `static-call` |
| `view` | Reads storage and context; forbids writes | `static-call` |
| *(default)* | Reads and writes contract storage | `call-contract` |
| `payable` | Accepts attached shielded value (`FIP-115`) | `call-contract` with value |

## Constructors & Creator-Only `init` (`0x00000000`)

A `constructor(...)` compiles to the reserved selector `0x00000000` (`init`). On Protocol V12+, the Fortitude host enforces that:

1. `0x00000000` may execute **at most once** per deployed contract or `FORTCLN1` clone.
2. Only the **original deployer's creator tag** (recorded via a **`FORTDEP1` creator-init deploy envelope**) or the cloning factory contract (inside **`FORTCLN1`** / `initCloned`) is authorized to invoke `0x00000000`. A raw deploy without a `FORTDEP1` envelope leaves `pending_creator_init: null`, disabling `0x00000000` `init`. Unauthorized callers are rejected at admission, dry-run, and execution.

```forlica
contract Treasury {
    tag32 public admin;
    uint256 public cap;

    constructor(uint256 initialCap) {
        admin = msg.sender;
        cap = initialCap;
    }
}
```

## Fallback Dispatcher (`fallback()` & `msg.data`)

A contract may declare a single `fallback() external [payable] [virtual] [override] [returns (bytes memory)]` function to catch any call whose 4-byte FIP-4 selector does not match a declared entrypoint (or whose calldata is shorter than 4 bytes):

- **`msg.data`** exposes the complete raw incoming calldata bytes.
- **Raw transparent returns:** When `fallback()` declares `returns (bytes memory)`, `forc` emits the returned bytes verbatim **without** wrapping them in an extra FIP-4 `bytes` length prefix, making `return delegatecall(impl, msg.data);` 100% transparent for `FIP-1967` upgradeable proxies.
- **`FRC-165` forwarding:** Contracts with a `fallback()` automatically forward `supportsInterface(bytes4)` to `fallback()` unless they explicitly inherit `IFRC165`.

```forlica
fallback() external returns (bytes memory) {
    bytes32 impl = sload(FIP1967_IMPL_SLOT);
    require(impl != bytes32(0), "FIP1967: implementation not set");
    return delegatecall(impl, msg.data);
}
```

## Multi-Return Tuples & Destructuring

Functions may return multiple values (encoded contiguously in canonical `FIP-4` order) and callers can destructure selectively. Return parameter names in `returns (...)` are ABI documentation labels only — declare explicit local variables and return them with `return`:

```forlica
function stats() public view returns (uint256 total, uint64 height, bool active) {
    return (cap, block.number, cap > 0);
}

function readHeightOnly() external view returns (uint64) {
    (, uint64 h, ) = stats();
    return h;
}
```

## Modifiers

Modifiers expand inline in left-to-right order at each `_;` placeholder:

```forlica
contract Guarded {
    tag32 public owner;
    bool private locked;

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    modifier nonReentrant() {
        require(!locked, "reentrant");
        locked = true;
        _;
        locked = false;
    }

    function withdraw(uint256 amount) external onlyOwner nonReentrant {
        // runs only if caller is owner and not re-entering
    }
}
```

## Receipt Events (`emit`)

Under `--storage slots`, `emit EventName(...)` appends an ordered event record directly to the finalized transaction receipt (indexed by `fort_getLogs` / `GET /logs`). If a transaction reverts or traps, all emitted events roll back atomically.

```forlica
event Transfer(tag32 indexed from, tag32 indexed to, uint256 value);
event Approval(tag32 indexed owner, tag32 indexed spender, uint256 value);

function _transfer(tag32 from, tag32 to, uint256 value) internal {
    balances[from] -= value;
    balances[to] += value;
    emit Transfer(from, to, value);
}
```

- **Receipt limits:** Up to `64` non-empty events totaling `4,096` bytes per transaction (`375` base fuel + `8` fuel per byte).
- **Cross-contract attribution:** On Protocol V13+ (`v0.8.1+`), events emitted by a callee `B` during `A -> B` `call-contract` are indexed under `B`'s contract address, matching EVM `LOG` semantics.

## Error Handling (`require`, `assert`, `revert`, Custom `error`)

Any revert rolls back **every** storage write, custody mutation, and pending event in the current call frame:

```forlica
error InsufficientBalance(uint256 available, uint256 required);
error ExceedsCap(uint256 requested, uint256 maxAllowed);

contract Vault {
    mapping(tag32 => uint256) public balances;
    uint256 public maxWithdraw;

    function withdraw(uint256 amount) external {
        require(amount > 0, "zero amount");
        uint256 bal = balances[msg.sender];
        if (bal < amount) {
            revert InsufficientBalance(bal, amount);
        }
        if (amount > maxWithdraw) {
            revert ExceedsCap(amount, maxWithdraw);
        }
        balances[msg.sender] = bal - amount;
        assert(balances[msg.sender] <= bal);
    }
}
```

Custom error arguments are formatted cleanly in both dry-run (`POST /call` / `fort_call`) and live receipt revert reasons (e.g. `ExceedsCap(1001, 1000)`).

## Control Flow

Forlica supports standard `if / else if / else`, `for (init; cond; post)`, `while`, `do { ... } while (cond);`, `break`, `continue`, and nested lexical scopes `{ ... }`:

```forlica
function countSetBits(uint64 x) external pure returns (uint32) {
    uint32 bits = 0;
    while (x != 0) {
        if ((x & 1) != 0) {
            bits++;
        }
        x >>= 1;
    }
    return bits;
}
```
