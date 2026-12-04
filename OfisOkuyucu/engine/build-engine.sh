#!/usr/bin/env bash
# GridCraft motorunu WebAssembly'ye derler ve assets/grid/ altına koyar.
# Gerekenler: Rust (rustup, wasm32-unknown-unknown hedefi) ve wasm-bindgen 0.2.129.
# Kaynak: ../../vendor/gridcraft (git alt modülü, Apache-2.0) + gridcraft-chart-svg.patch
set -euo pipefail
cd "$(dirname "$0")"
SC="$HOME/.rustup/toolchains/stable-x86_64-pc-windows-gnu/lib/rustlib/x86_64-pc-windows-gnu/bin/self-contained"
export PATH="$HOME/.cargo/bin:$SC:$PATH"
# Windows'un 260 karakterlik yol sınırına takılmamak için kısa bir derleme klasörü
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-${TEMP:-/tmp}/reader-grid-target}"
WB="${WASM_BINDGEN:-wasm-bindgen}"

# GridCraft'ın grafik çizicisini dışa açan küçük yama (bir kez uygulanır)
GC=../../vendor/gridcraft
if git -C "$GC" apply --check "$PWD/gridcraft-chart-svg.patch" 2>/dev/null; then
  git -C "$GC" apply "$PWD/gridcraft-chart-svg.patch"
fi
echo "[1/2] Rust -> wasm"
cargo build --release --target wasm32-unknown-unknown
echo "[2/2] wasm-bindgen"
rm -rf ../assets/grid && mkdir -p ../assets/grid
"$WB" --target web --no-typescript --out-dir ../assets/grid \
  "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/reader_grid.wasm"
ls -l ../assets/grid
