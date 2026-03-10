import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const distModuleUrl = pathToFileURL(resolve(process.cwd(), 'dist/core/zig-core.js')).href
const { createFallbackWaveformMath, createWaveformMath } = await import(distModuleUrl)
const wasmBinary = await readFile(resolve(process.cwd(), 'build/wavesurfer_core.wasm'))

const jsMath = createFallbackWaveformMath()
const zigMath = await createWaveformMath({ wasmBinary })

const sampleCounts = [250_000, 500_000, 1_000_000, 2_000_000, 4_000_000]
const binsList = [512, 1024, 2048]
const windowModes = [
  { name: 'full', fraction: 1 },
  { name: 'quarter', fraction: 0.25 },
]

const datasets = new Map()

function generateChannel(length, offset) {
  const channel = new Float32Array(length)
  for (let index = 0; index < length; index += 1) {
    channel[index] =
      Math.sin((index + offset) / 23) * 0.55 +
      Math.cos((index + offset * 17) / 71) * 0.25 +
      Math.sin((index + offset * 5) / 181) * 0.15
  }
  return channel
}

function getDataset(sampleCount) {
  const existing = datasets.get(sampleCount)
  if (existing) return existing

  const dataset = [generateChannel(sampleCount, 0), generateChannel(sampleCount, 97)]
  datasets.set(sampleCount, dataset)
  return dataset
}

function timeScenario(math, channels, startIndex, endIndex, bins, iterations) {
  const warmupTarget = channels.map(() => ({ min: new Float32Array(bins), max: new Float32Array(bins) }))

  for (let warmup = 0; warmup < 4; warmup += 1) {
    for (let channelIndex = 0; channelIndex < channels.length; channelIndex += 1) {
      math.reduceRange(channels[channelIndex], startIndex, endIndex, bins, warmupTarget[channelIndex])
    }
  }

  const targets = channels.map(() => ({ min: new Float32Array(bins), max: new Float32Array(bins) }))
  const start = performance.now()

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    for (let channelIndex = 0; channelIndex < channels.length; channelIndex += 1) {
      math.reduceRange(channels[channelIndex], startIndex, endIndex, bins, targets[channelIndex])
    }
  }

  return performance.now() - start
}

function gainPercent(jsMs, zigMs) {
  return ((jsMs - zigMs) / jsMs) * 100
}

function xSpeedup(jsMs, zigMs) {
  return jsMs / zigMs
}

const results = []

for (const sampleCount of sampleCounts) {
  const channels = getDataset(sampleCount)

  for (const bins of binsList) {
    for (const windowMode of windowModes) {
      const windowLength = Math.max(1, Math.floor(sampleCount * windowMode.fraction))
      const startIndex = windowMode.fraction === 1 ? 0 : Math.floor(sampleCount * 0.37)
      const endIndex = Math.min(sampleCount, startIndex + windowLength)
      const iterations = Math.max(6, Math.floor(24_000_000 / windowLength))

      globalThis.gc?.()
      const jsMs = timeScenario(jsMath, channels, startIndex, endIndex, bins, iterations)

      globalThis.gc?.()
      const zigMs = timeScenario(zigMath, channels, startIndex, endIndex, bins, iterations)

      results.push({
        scenario: `${sampleCount.toLocaleString()} samples, ${bins} bins, ${windowMode.name} window`,
        sampleCount,
        bins,
        window: windowMode.name,
        channels: channels.length,
        iterations,
        jsMs,
        zigMs,
        gainPct: gainPercent(jsMs, zigMs),
        speedup: xSpeedup(jsMs, zigMs),
      })
    }
  }
}

results.sort((left, right) => right.gainPct - left.gainPct)

const totalJsMs = results.reduce((sum, result) => sum + result.jsMs, 0)
const totalZigMs = results.reduce((sum, result) => sum + result.zigMs, 0)
const aggregateGainPct = gainPercent(totalJsMs, totalZigMs)
const aggregateSpeedup = xSpeedup(totalJsMs, totalZigMs)

const summary = {
  generatedAt: new Date().toISOString(),
  aggregate: {
    scenarios: results.length,
    jsMs: totalJsMs,
    zigMs: totalZigMs,
    gainPct: aggregateGainPct,
    speedup: aggregateSpeedup,
  },
  results: results.map((result, index) => ({
    rank: index + 1,
    ...result,
  })),
}

const markdown = [
  '# wavesurfer-zig benchmark',
  '',
  `Aggregate gain: ${aggregateGainPct.toFixed(2)}% (${aggregateSpeedup.toFixed(2)}x faster)`,
  '',
  '| Rank | Scenario | Iterations | JS ms | Zig ms | Gain % | Speedup |',
  '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
  ...results.map((result, index) => {
    return `| ${index + 1} | ${result.scenario} | ${result.iterations} | ${result.jsMs.toFixed(2)} | ${result.zigMs.toFixed(2)} | ${result.gainPct.toFixed(2)} | ${result.speedup.toFixed(2)}x |`
  }),
  '',
].join('\n')

await mkdir(resolve(process.cwd(), 'build'), { recursive: true })
await writeFile(resolve(process.cwd(), 'build/bench-results.json'), JSON.stringify(summary, null, 2))
await writeFile(resolve(process.cwd(), 'build/bench-results.md'), markdown)

console.log(markdown)

jsMath.dispose()
zigMath.dispose()
