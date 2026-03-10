# wavesurfer-zig

`wavesurfer-zig` is a `wavesurfer.js`-style waveform library with a Zig/WASM reduction core and a viewport-based Canvas renderer aimed at large-file waveform performance.

## Experiment Status

This branch is an experimental performance track inside the `stussysenik/wavesurfer.js` fork. The goal is not a blanket rewrite of browser audio, but a focused Zig-first acceleration of the hot path that actually matters for waveform UX:

- waveform reduction
- memory churn during redraw
- viewport scroll/zoom responsiveness
- graphics control after the numeric pipeline is fast enough

Current policy for the branch:

- keep audio playback and browser codec support native for now
- keep Zig focused on reduction and memory first
- defer WebGPU until the reduction pipeline is more mature

## What exists today

- `WaveSurfer.create(...)` style API
- Browser media playback with precomputed peaks or browser-decoded audio
- Zig/WASM waveform reduction core with JS fallback
- Reused reduction scratch buffers for repeated viewport redraws
- Viewport renderer that redraws only the visible window
- Base plugin contract and plugin registration
- Build, test, and benchmark pipeline

## Current scope

- WebGPU is not implemented yet; `rendererBackend: 'webgpu'` currently falls back to Canvas
- Plugin compatibility is limited to the base contract in this milestone
- Broad codec support still follows browser-native playback/decoding
- This branch intentionally replaces the normal upstream root with an optimization experiment

## Install

```bash
npm install
```

## Build

```bash
npm run build
```

## Test

```bash
npm test
```

## Benchmark

```bash
npm run bench
```

This runs 30 large-file reduction scenarios and compares the pure JS fallback against the Zig/WASM core. Results are written to `build/bench-results.json` and `build/bench-results.md`.

Current measured run in this workspace:

- 30 scenarios
- Aggregate gain: `50.94%`
- Aggregate speedup: `2.04x`
- Best measured gain: `60.25%`
- Best measured speedup: `2.52x`

These numbers are for the waveform reduction core only. They are the right first KPI for large-file scroll/zoom work, but they are not a blanket claim about end-to-end UI speed for every browser workload.

## Performance Loop

Use this iteration loop for the “feel it immediately” work:

1. Run `npm run bench` to record the current baseline-vs-Zig comparison.
2. Optimize the hot path in `src/core/zig-core.ts` and `zig/waveform.zig`.
3. Re-run `npm run bench` and compare `build/bench-results.json`.
4. Only keep changes that improve measured gain or reduce memory churn in the viewport path.

## What Zig Owns

Zig should stay on the parts with clear upside:

- reduction and min/max aggregation
- peak pyramid and level-of-detail generation
- stable scratch buffers and lower allocation pressure
- worker-friendly compute boundaries

Zig should not own yet:

- browser media playback
- full codec expansion beyond what the browser already handles
- graphics-first work before the reduction path plateaus

## Example

```ts
import WaveSurfer from './dist/index.js'

const wavesurfer = WaveSurfer.create({
  container: '#waveform',
  peaks: [Float32Array.from([0, 0.5, -0.3, 0.9, -0.6, 0.2])],
  duration: 6,
  waveColor: ['#7dd3fc', '#0f172a'],
  progressColor: '#0f172a',
  dragToSeek: true,
})
```
