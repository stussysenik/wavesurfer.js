# PROGRESS

## Current Checkpoint

First feature-branch checkpoint for the Zig experiment, rebased onto the fork history and prepared for remote push as a performance track rather than a drop-in upstream replacement.

## Done

- Zig/WASM waveform reduction core is wired into the library
- Viewport renderer redraws only the visible window
- Reused scratch buffers reduce allocation churn on repeated redraws
- Build, test, and benchmark scripts are in place
- Basic tests pass for the Zig core and the wavesurfer-style API

## Measured

Latest local benchmark run:

- 30 scenarios
- Aggregate gain: `50.94%`
- Aggregate speedup: `2.04x`
- Best measured gain: `60.25%`
- Best measured speedup: `2.52x`

These numbers compare the JS fallback reduction path against the Zig/WASM reduction path. They do not claim full end-to-end browser speedup for every workload.

## Effective Zig Focus

Highest-value areas for the next iterations:

1. Peak pyramids and level-of-detail reduction for long files
2. More memory-stable viewport reduction and reuse paths
3. Worker or off-main-thread compute boundaries
4. Renderer feed improvements after the numeric pipeline is faster

## Deferred

- WebGPU / WGSL renderer
- Custom codec expansion
- Full upstream plugin parity
- Replacing browser-native playback

## Risks

- This branch replaces the normal upstream root with an experiment branch, so it should stay off `main`
- Browser decode/playback still sets the ceiling for some audio workloads
- Graphics work can become a distraction if reduction and memory work are not already saturated
