# Fortitude Website (`fortitude.grexie.com`)

> **Work in Progress** — Apple-style product & architecture site for **Fortitude (`FORT`)**, built directly on **[Solid](https://solid.grexie.com)** (`wasm32-wasip2` `wasi:http/incoming-handler` + zero-extraction `EmbeddedFs` via `solid pkg`).

- **Live Target:** `https://fortitude.grexie.com`
- **Protocol Repo:** https://github.com/grexie/fortitude
- **Solid Runtime:** https://solid.grexie.com

## Build & Run with Solid

```bash
rustup target add wasm32-wasip2

# Build supervisor.solid and package a single self-booting executable
./build.sh

# Run directly (serves http://0.0.0.0:8080 and /healthz)
./dist/fortitude-website

# Or run directly via solid CLI without packaging
solid run solid.toml
```
