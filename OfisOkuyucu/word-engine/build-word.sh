#!/usr/bin/env bash
# WordCraft Word motorunu WebAssembly'ye derler ve assets/grid/ altına koyar.
# Gerekenler: Rust (rustup, wasm32-unknown-unknown hedefi) ve wasm-bindgen 0.2.129.
# Kaynak: ../../vendor/wordcraft (MIT OR Apache-2.0), değiştirilmeden.
set -euo pipefail
cd "$(dirname "$0")"
SC="$HOME/.rustup/toolchains/stable-x86_64-pc-windows-gnu/lib/rustlib/x86_64-pc-windows-gnu/bin/self-contained"
export PATH="$HOME/.cargo/bin:$SC:$PATH"
# Windows'un 260 karakterlik yol sınırına takılmamak için kısa bir derleme klasörü
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-${TEMP:-/tmp}/reader-word-target}"
WB="${WASM_BINDGEN:-wasm-bindgen}"

echo "[1/2] Rust -> wasm"
cargo build --release --target wasm32-unknown-unknown
echo "[2/2] wasm-bindgen"
rm -rf ../assets/word && mkdir -p ../assets/word
"$WB" --target web --no-typescript --out-dir ../assets/word \
  "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/reader_word.wasm"
ls -l ../assets/word
