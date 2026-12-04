#!/usr/bin/env bash
# hayro tabanlı PDF çiziciyi WebAssembly'ye derler ve web/pdf/ altına koyar (yalnızca web sürümü).
# Kaynak: ../../vendor/hayro-stack (craft-libs 5299d8d'deki yamalı hayro/vello kopyaları, MIT OR Apache-2.0).
set -euo pipefail
cd "$(dirname "$0")"
SC="$HOME/.rustup/toolchains/stable-x86_64-pc-windows-gnu/lib/rustlib/x86_64-pc-windows-gnu/bin/self-contained"
export PATH="$HOME/.cargo/bin:$SC:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-${TEMP:-/tmp}/reader-pdf-target}"
WB="${WASM_BINDGEN:-wasm-bindgen}"
cargo build --release --target wasm32-unknown-unknown
rm -rf ../web/pdf && mkdir -p ../web/pdf
"$WB" --target web --no-typescript --out-dir ../web/pdf \
  "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/reader_pdf.wasm"
ls -l ../web/pdf
