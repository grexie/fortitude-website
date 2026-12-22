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

## Standards reader

The build renders the Markdown under `public/specs/` and the two site briefs into gzipped HTML alongside the untouched sources. The Markdown parser runs only at build time. Browsers requesting `text/html` receive the reading view at the original URL. Use `?raw=1` or request `text/markdown` for source bytes. Clients that send only `*/*` also receive Markdown. Keep these URLs out of forced CDN caching so both representations stay distinct.

Run the component with `wasmtime serve --addr 127.0.0.1:8080 target/wasm32-wasip2/release/fortitude_website.wasm` after the release build. From the repository root, run `node tests/reader.cjs` against this local instance. Run `rustc --edition=2021 --test src/negotiation.rs -o target/negotiation && target/negotiation` to test the Accept rules separately.
