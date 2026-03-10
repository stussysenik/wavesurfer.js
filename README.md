# wavesurfer-zig

`wavesurfer-zig` is a `wavesurfer.js`-style waveform library that moves waveform reduction into Zig/WASM while keeping playback and browser decoding native.

> This branch is a focused performance track, not a blanket browser-audio rewrite.

## At A Glance

| Runtime proof | Current result |
| --- | --- |
| Zig/WASM reduction core | Implemented in `zig/waveform.zig` and loaded through `src/core/zig-core.ts` |
| Viewport renderer | Canvas renderer that redraws only the visible slice |
| JS fallback | Present for environments where WASM is unavailable |
| Demo page | `npm run demo` serves an interactive showcase that reports the active compute backend |

## Demo Screenshots

| Overview | Interactive stage |
| --- | --- |
| ![wavesurfer-zig overview](docs/screenshots/showcase-overview.png) | ![wavesurfer-zig interactive stage](docs/screenshots/showcase-stage.png) |

## Benchmark Snapshot

The current checked-in benchmark pass compares the Zig/WASM reduction core against the pure JS fallback across 30 large-file scenarios.

| Metric | Value |
| --- | ---: |
| Scenarios | `30` |
| Aggregate gain | `50.93%` |
| Aggregate speedup | `2.04x` |
| Best measured gain | `61.73%` |
| Best measured speedup | `2.61x` |

These numbers describe the reduction core only. They are the right KPI for waveform scroll and zoom work, but they are not a blanket claim about every end-to-end browser audio workload.

## What The Gains Mean

The benchmark is comparing the same reduction workload twice:

- once with the pure JS fallback
- once with the Zig/WASM reduction core

For the latest run:

| Reading | What it means |
| --- | --- |
| `50.93% aggregate gain` | Across all 30 scenarios, Zig cut total reduction time from `2718.47 ms` to `1333.90 ms`. |
| `2.04x aggregate speedup` | Zig completed the same reduction work in about half the time overall. |
| `61.73% best measured gain` | In the strongest case, Zig reduced one scenario from `101.90 ms` to `38.99 ms`. |
| `2.61x best measured speedup` | That best case finished about 2.6 times faster than the JS path. |

The important caveat is scope: these are reduction-core gains, not universal full-page or playback gains. They matter because reduction sits directly on the scroll, zoom, and redraw path for large waveforms.

## Why This Branch Exists

The hot path for large waveform UX is not "audio in the browser" in the abstract. It is the repeated reduction and redraw cycle that kicks in during:

- long-file loading
- viewport scroll and zoom
- repeated min/max aggregation
- redraw loops where allocation churn becomes visible

This branch keeps Zig focused on those wins first:

| Zig owns now | Intentionally still browser-native |
| --- | --- |
| min/max reduction | media playback |
| scratch-buffer reuse | codec support |
| memory-stable redraw prep | decode pipeline |
| future worker-friendly compute seams | graphics experiments before the numeric path is saturated |

## What Is Live Today

- `WaveSurfer.create(...)` style API
- browser media playback with precomputed peaks or decoded audio
- Zig/WASM waveform reduction core with automatic JS fallback
- viewport renderer that limits redraw work to the visible window
- base plugin contract and registration flow
- build, test, benchmark, and demo workflows

## Deferred On Purpose

- `rendererBackend: 'webgpu'` currently resolves to the Canvas renderer
- plugin compatibility is limited to the base contract in this milestone
- this branch is an optimization experiment, not a drop-in replacement for upstream `main`

## Try It Locally

Install dependencies:

```bash
npm install
```

Build the library and Zig/WASM artifact:

```bash
npm run build
```

Run the interactive demo:

```bash
npm run demo
```

Open `http://127.0.0.1:4173/examples/basic.html`.

What the demo shows:

- the waveform rendering through the checked-in library output
- the active compute backend via `wavesurfer.getComputeBackend()`
- the active renderer backend
- benchmark cards sourced from the latest local `build/bench-results.json` when available, with a bundled snapshot fallback

## Benchmark Loop

```bash
npm run bench
```

This rebuilds the library, runs 30 reduction scenarios, and writes:

- `build/bench-results.json`
- `build/bench-results.md`

Refresh the demo after `npm run bench` to replace the bundled benchmark snapshot with fresh local results.

## Test

```bash
npm test
```

This covers the wavesurfer-style API, the Zig/WASM core, and backend selection behavior for both the Zig and JS fallback paths.

## Example

```ts
import WaveSurfer from './dist/index.js'

const wavesurfer = WaveSurfer.create({
  container: '#waveform',
  peaks: [Float32Array.from([0, 0.5, -0.3, 0.9, -0.6, 0.2])],
  duration: 6,
  waveColor: ['#ef6c38', '#f7b267'],
  progressColor: ['#18181b', '#0f766e'],
  dragToSeek: true,
})

wavesurfer.on('ready', () => {
  console.log(wavesurfer.getComputeBackend())
})
```

## Performance Workflow

1. Run `npm run bench` to record the current JS-vs-Zig comparison.
2. Optimize the reduction path in `src/core/zig-core.ts` and `zig/waveform.zig`.
3. Re-run `npm run bench` and compare the generated reports.
4. Keep changes only when they improve measured gain or reduce memory churn in the viewport path.
