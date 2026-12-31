# Fortitude vesting

This separate WASI HTTP component serves vesting.fortitude.grexie.com. Its preview runs offline after loading the page. It does not use cookies, private wallet keys, third-party scripts, remote configuration or URL overrides. All treasury recipients are public payment keys from FIP-101. No funds are present in the preview.

## Build and test

From this directory, using Node 24, a Rust toolchain with wasm32-wasip2 and the Solid CLI, run

```sh
npm test
cargo build --release --locked --target wasm32-wasip2
solid build target/wasm32-wasip2/release/fortitude_vesting.wasm -o supervisor.solid --name fortitude-vesting
```

Deploy this component as its own Solid Hosted application with the exact HTTPS hostname above. Verify GET /healthz, the static module bodies, CSP and the four disabled buttons before accepting the preview deployment. Test the main website separately.

## Production prerequisites

Keep NETWORK null in public/chain.js until an independent release review has verified the signed 4134 genesis, the common WASI bytecode hash, the five deterministic contract addresses and recipients (`10M` 10-year Grexie Development Treasury KoalaBear `forts3:` recipient + `15M` Ecosystem, `6M` Community Adoption, `7M` Security & Research, and `2M` Sponsored Transactions 20-year Grants DAO pools in `FIP-101-treasuries.json`, all auto-claimed via `FORT101V` on proposal submit/award with optional manual `release()` sharing the same `RELEASED` counter), the block timestamp rules, shielded execution, and Honeypot support for that network. `snapshot()` enforces canonical KoalaBear `spend_pk` lane validation (`< 0x7f000001`) fail-closed on Role 0 and exact 42-byte DAO config verification on Roles 1–4. Pin lowercase 32-byte genesisHash and codeHash hex strings and the integer genesisMs in source, update the prelaunch assertion and repeat the full tests before deploying an activated build. The 4080 development and 4314 final test networks cannot drive Mainnet 4134 contracts.

The planned RPC origin is https://rpc.mainnet.fortitude.grexie.com. It must support anonymous HTTPS reads, POST /call and CORS. All reads must agree on the same finalized state and the contract outputs must match the block-time calculation. The RPC is trusted for state and receipts. This UI does not verify light-client proofs. Browser time is used only to reject stale data. The relay and wallet must support the Honeypot WalletConnect v2 profile, an encoded wc URI in the URL fragment, explicit network-bound approval and a transaction hash response. Always compare the safety code and requested contract in Honeypot. The wallet fee is separate. The fixed treasury receives all due funds at execution even when a different wallet initiates the call.

Test with isolated fixtures first. Exercise rejection, network mismatch, actual release, replay, receipt finality and refresh with a compatible wallet and isolated funded test chain before production. The included tests simulate both RPC and the encrypted peer. If a request times out or a page closes after submission, check activity and the released counter before retrying.
