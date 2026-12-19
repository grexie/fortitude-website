#!/usr/bin/env bash
set -euo pipefail

SOLID_BIN="${SOLID_BIN:-solid}"
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

echo "==> Building wasm32-wasip2 HTTP component..."
cargo build --target wasm32-wasip2 --release

echo "==> Wrapping into supervisor.solid..."
"$SOLID_BIN" build target/wasm32-wasip2/release/fortitude_website.wasm -o supervisor.solid --name fortitude-website

echo "==> Packaging self-booting executable dist/fortitude-website..."
mkdir -p dist
"$SOLID_BIN" pkg solid.toml -o dist/fortitude-website

echo "✓ Built dist/fortitude-website (run with ./dist/fortitude-website)"
