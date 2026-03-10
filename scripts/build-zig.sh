#!/bin/sh
set -eu

mkdir -p build

zig build-exe ./zig/waveform.zig \
  -target wasm32-freestanding \
  -ofmt=wasm \
  -fno-entry \
  --export-memory \
  --export=alloc \
  --export=free \
  --export=reduce_range \
  -O ReleaseFast \
  -femit-bin=build/wavesurfer_core.wasm
