# Inheritance, Libraries & Cross-Contract Calls

Forlica `v0.8.x` (Protocol V13+) provides full multi-contract composability: multi-file imports, C3 inheritance with `super`, inlined libraries with `using`, typed cross-contract `call-contract` and `static-call`, `try`/`catch` revert isolation, `FIP-1967` `delegatecall`, and `FORTCLN1` minimal clones.

## Multi-File Imports

Import interfaces, libraries, or base contracts from sibling files or `-I <include_dir>` search paths:

```forlica
import "./interfaces/IFRC20.for";
import { Ownable, Pausable } from "./access/Access.for";
```

## Libraries and `using`

Libraries compile as zero-overhead inlined helpers (no external delegate-call deployment needed):

```forlica
library Math {
    function min(uint256 a, uint256 b) internal pure returns (uint256) {
        return a < b ? a : b;
    }

    function mulDiv(uint256 a, uint256 b, uint256 denom) internal pure returns (uint256) {
        return (a * b) / denom;
    }
}

contract Pool {
    using Math for uint256;

    function capped(uint256 x, uint256 limit) external pure returns (uint256) {
        return x.min(limit);
    }
}
```

`using Lib for *;` and selective `using { f, g } for T;` are also supported.

## Inheritance, `abstract contract`, `virtual`, `override` & `super`

Forlica implements C3 linearization and enforces `virtual` / `override` annotations and concrete implementations of abstract functions:

```forlica
abstract contract Ownable {
    tag32 public owner;

    constructor(tag32 initialOwner) {
        owner = initialOwner;
    }

    function version() public pure virtual returns (uint32) {
        return 1;
    }

    function hook() internal virtual;
}

contract ManagedVault is Ownable {
    uint256 public deposits;

    constructor() Ownable(msg.sender) {}

    function version() public pure override returns (uint32) {
        return super.version() + 1; // returns 2
    }

    function hook() internal override {
        deposits += 1;
    }
}
```

### Automatic `FRC-165` Introspection

Implementing `IFRC165` alongside any standard interfaces (`contract MyToken is IFRC20, IFRC165`) automatically synthesizes `supportsInterface(bytes4)` (`0x80ada41b`) returning `true` for `0x80ada41b` and every declared interface's exact XOR ID (`type(IFRC20).interfaceId`).

## Typed Cross-Contract Calls (`FIP-114` Level 3)

Cast any 32-byte contract address (`tag32` or `address`) to an `interface` to invoke another contract in **its own storage**. `forc` automatically lowers:

- **`view` / `pure` interface methods** → host `static-call` (read-only; any storage write inside the callee traps with `static-call: storage write forbidden in read-only context`).
- **State-mutating interface methods** → host `call-contract` (inside the callee `B`, `msg.sender` is contract `A`'s address, and `B` mutates `B`'s own storage).

```forlica
interface ICounter {
    function setAndDouble(uint256 x) external returns (uint256);
    function snapshot() external view returns (uint256 counter, uint256 lastVal, tag32 lastCaller);
}

contract Router {
    uint256 public calls;
    uint256 public lastResult;

    event CaughtError(string reason);
    event CaughtPanic();

    function forward(tag32 target, uint256 x) external returns (uint256) {
        uint256 out = ICounter(target).setAndDouble(x);
        calls += 1;
        lastResult = out;
        return out;
    }

    function readRemote(tag32 target) external view returns (uint256, uint256, tag32) {
        // Compiles to read-only `static-call`
        return ICounter(target).snapshot();
    }

    function safeForward(tag32 target, uint256 x) external returns (bool ok, uint256 out) {
        // Isolates callee reverts AND Wasm traps without rolling back Router's state!
        try ICounter(target).setAndDouble(x) returns (uint256 val) {
            calls += 1;
            return (true, val);
        } catch Error(string memory reason) {
            emit CaughtError(reason);
            return (false, 0);
        } catch {
            emit CaughtPanic();
            return (false, 0);
        }
    }
}
```

## Proxies (`delegatecall`), `fallback()`, Clones (`FORTCLN1`) & Raw Slots

- **`fallback() external [payable] [returns (bytes memory)]`**: Built-in catch-all dispatcher for unmatched selectors (and calldata shorter than 4 bytes). Inside `fallback()`, `msg.data` exposes the full raw incoming calldata. When `fallback()` returns `bytes memory`, `forc` returns the raw bytes **verbatim without adding an extra FIP-4 length prefix**, so callers invoke implementation functions directly on the proxy address and decode return values identically to calling the implementation directly. Contracts with a `fallback()` also automatically forward `FRC-165` `supportsInterface(bytes4)` to the implementation unless they explicitly declare `is IFRC165`.
- **`delegatecall(target, calldata)`** (`FIP-1967`): Executes `target`'s bytecode inside the caller's storage and `msg.sender` context and returns `bytes memory ret` (propagating callee reverts atomically, preserving read-only mode under `static-call`, and blocking `0x00000000` `init` re-entry outside an authorized init frame).
- **Deploying contracts with a `constructor` (`0x00000000` `init`):** On Protocol V12+, `TransparentProxy` (and any contract with a `constructor(...)`) must be deployed using a **`FORTDEP1` creator-init envelope** (which `libfortitude`'s `buildShieldedDeployTx` and `fort deploy` wrap automatically when creator-init is requested) or instantiated via a creator-locked **`FORTCLN1` clone** (`cloneContract` + `initCloned`). A raw component deploy without `FORTDEP1` leaves `pending_creator_init: null` and blocks `0x00000000` `init`.
- **`cloneContract(sourceImpl, salt, initPayload)`** + **`initCloned(cloneAddr, initCalldata)`**: Deploys a compact `FORTCLN1` minimal proxy clone (`cloneContract` takes **3 arguments**: source contract address, 32-byte salt, and `bytes` init payload — pass `bytes("")` to leave locked for subsequent `initCloned`, or encoded constructor args to initialize atomically in the same transaction).
- **`sload(slot)` / `sstore(slot, value)`**: Direct 32-byte raw slot access. `forc` exposes the canonical `FIP-1967` slot constants (`FIP1967_IMPL_SLOT = sha3("fort:proxy:implementation:v1:")`, `FIP1967_ADMIN_SLOT`, `FIP1967_TIMELOCK_SLOT`, `FIP1967_FROZEN_SLOT`) directly as built-ins.

```forlica
pragma forlica ^0.8.0;

contract TransparentProxy {
    constructor(tag32 initialImpl, tag32 initialAdmin) {
        require(initialImpl != tag32(0), "zero impl");
        sstore(FIP1967_IMPL_SLOT, bytes32(initialImpl));
        sstore(FIP1967_ADMIN_SLOT, bytes32(initialAdmin));
    }

    function implementation() external view returns (tag32) {
        return tag32(sload(FIP1967_IMPL_SLOT));
    }

    function upgradeTo(tag32 nextImpl) external {
        require(msg.sender == tag32(sload(FIP1967_ADMIN_SLOT)), "FIP1967: not admin");
        require(sload(FIP1967_FROZEN_SLOT) == bytes32(0), "FIP1967: frozen");
        require(nextImpl != tag32(0), "zero impl");
        sstore(FIP1967_IMPL_SLOT, bytes32(nextImpl));
    }

    function freezeImplementation() external {
        require(msg.sender == tag32(sload(FIP1967_ADMIN_SLOT)), "FIP1967: not admin");
        sstore(FIP1967_FROZEN_SLOT, bytes32(1));
    }

    // Any unmatched selector routes straight to the implementation via delegatecall
    // and returns the raw FIP-4 return payload verbatim (no extra length prefix).
    fallback() external returns (bytes memory) {
        bytes32 impl = sload(FIP1967_IMPL_SLOT);
        require(impl != bytes32(0), "FIP1967: implementation not set");
        return delegatecall(impl, msg.data);
    }
}
```
