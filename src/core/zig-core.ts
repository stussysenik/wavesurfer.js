import type { ReducedChannel, WaveformComputeBackend } from '../types.js'

type WasmLoadOptions = {
  wasmUrl?: string | URL
  wasmBinary?: ArrayBuffer | Uint8Array
}

type WasmExports = {
  memory: WebAssembly.Memory
  alloc(size: number): number
  free(ptr: number, size: number): void
  reduce_range(
    samplesPtr: number,
    sampleCount: number,
    startIndex: number,
    endIndex: number,
    outMinPtr: number,
    outMaxPtr: number,
    bins: number,
  ): void
}

type UploadedSamples = {
  ptr: number
  byteLength: number
}

export interface WaveformMath {
  readonly backend: WaveformComputeBackend
  reduceRange(
    samples: Float32Array,
    startIndex: number,
    endIndex: number,
    bins: number,
    target?: ReducedChannel,
  ): ReducedChannel
  release(samples: Float32Array): void
  dispose(): void
}

function ensureTarget(target: ReducedChannel | undefined, bins: number): ReducedChannel {
  if (target && target.min.length === bins && target.max.length === bins) {
    return target
  }

  return {
    min: new Float32Array(bins),
    max: new Float32Array(bins),
  }
}

function reduceRangeJs(
  samples: Float32Array,
  startIndex: number,
  endIndex: number,
  bins: number,
  target?: ReducedChannel,
): ReducedChannel {
  const output = ensureTarget(target, bins)

  if (samples.length === 0) {
    output.min.fill(0)
    output.max.fill(0)
    return output
  }

  const clampedStart = Math.max(0, Math.min(samples.length - 1, startIndex))
  const clampedEnd = Math.max(clampedStart + 1, Math.min(samples.length, endIndex))
  const rangeLength = clampedEnd - clampedStart

  for (let binIndex = 0; binIndex < bins; binIndex += 1) {
    const segmentStart = clampedStart + Math.floor((binIndex * rangeLength) / bins)
    const segmentEnd = Math.max(
      segmentStart + 1,
      clampedStart + Math.floor(((binIndex + 1) * rangeLength) / bins),
    )

    let minValue = 1
    let maxValue = -1

    for (let sampleIndex = segmentStart; sampleIndex < segmentEnd; sampleIndex += 1) {
      const sample = samples[sampleIndex] ?? 0
      if (sample < minValue) minValue = sample
      if (sample > maxValue) maxValue = sample
    }

    if (maxValue < minValue) {
      minValue = 0
      maxValue = 0
    }

    output.min[binIndex] = minValue
    output.max[binIndex] = maxValue
  }

  return output
}

class JsWaveformMath implements WaveformMath {
  public readonly backend: WaveformComputeBackend = 'js'

  public reduceRange(
    samples: Float32Array,
    startIndex: number,
    endIndex: number,
    bins: number,
    target?: ReducedChannel,
  ): ReducedChannel {
    return reduceRangeJs(samples, startIndex, endIndex, bins, target)
  }

  public release(): void {}

  public dispose(): void {}
}

class WasmWaveformMath implements WaveformMath {
  public readonly backend: WaveformComputeBackend = 'zig-wasm'

  private readonly uploads = new Map<Float32Array, UploadedSamples>()
  private readonly outputBuffers = new Map<number, { minPtr: number; maxPtr: number; byteLength: number }>()

  constructor(private readonly exports: WasmExports) {}

  public reduceRange(
    samples: Float32Array,
    startIndex: number,
    endIndex: number,
    bins: number,
    target?: ReducedChannel,
  ): ReducedChannel {
    const uploaded = this.ensureUploaded(samples)
    const output = ensureTarget(target, bins)
    const outputBuffer = this.ensureOutputBuffer(bins)

    if (!outputBuffer) {
      return reduceRangeJs(samples, startIndex, endIndex, bins, output)
    }

    this.exports.reduce_range(
      uploaded.ptr,
      samples.length,
      startIndex,
      endIndex,
      outputBuffer.minPtr,
      outputBuffer.maxPtr,
      bins,
    )

    output.min.set(new Float32Array(this.exports.memory.buffer, outputBuffer.minPtr, bins))
    output.max.set(new Float32Array(this.exports.memory.buffer, outputBuffer.maxPtr, bins))

    return output
  }

  public release(samples: Float32Array): void {
    const uploaded = this.uploads.get(samples)
    if (!uploaded) return
    this.exports.free(uploaded.ptr, uploaded.byteLength)
    this.uploads.delete(samples)
  }

  public dispose(): void {
    for (const uploaded of this.uploads.values()) {
      this.exports.free(uploaded.ptr, uploaded.byteLength)
    }
    this.uploads.clear()
    for (const outputBuffer of this.outputBuffers.values()) {
      this.exports.free(outputBuffer.minPtr, outputBuffer.byteLength)
      this.exports.free(outputBuffer.maxPtr, outputBuffer.byteLength)
    }
    this.outputBuffers.clear()
  }

  private ensureUploaded(samples: Float32Array): UploadedSamples {
    const existing = this.uploads.get(samples)
    if (existing) return existing

    const byteLength = samples.byteLength
    const ptr = this.exports.alloc(byteLength)
    if (!ptr) {
      throw new Error('Failed to allocate Zig/WASM memory for waveform samples')
    }

    new Uint8Array(this.exports.memory.buffer, ptr, byteLength).set(
      new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength),
    )

    const uploaded = { ptr, byteLength }
    this.uploads.set(samples, uploaded)
    return uploaded
  }

  private ensureOutputBuffer(
    bins: number,
  ): { minPtr: number; maxPtr: number; byteLength: number } | null {
    const existing = this.outputBuffers.get(bins)
    if (existing) return existing

    const byteLength = bins * Float32Array.BYTES_PER_ELEMENT
    const minPtr = this.exports.alloc(byteLength)
    const maxPtr = this.exports.alloc(byteLength)

    if (!minPtr || !maxPtr) {
      if (minPtr) this.exports.free(minPtr, byteLength)
      if (maxPtr) this.exports.free(maxPtr, byteLength)
      return null
    }

    const outputBuffer = { minPtr, maxPtr, byteLength }
    this.outputBuffers.set(bins, outputBuffer)
    return outputBuffer
  }
}

function toUint8Array(binary: ArrayBuffer | Uint8Array): Uint8Array {
  return binary instanceof Uint8Array ? binary : new Uint8Array(binary)
}

async function loadBinary(options: WasmLoadOptions): Promise<ArrayBuffer> {
  if (options.wasmBinary) {
    return toUint8Array(options.wasmBinary).slice().buffer
  }

  const resolvedUrl = options.wasmUrl ? new URL(options.wasmUrl, import.meta.url) : new URL('./wavesurfer_core.wasm', import.meta.url)
  const response = await fetch(resolvedUrl)
  if (!response.ok) {
    throw new Error(`Failed to load Zig/WASM core from ${resolvedUrl.toString()}`)
  }
  return await response.arrayBuffer()
}

export async function createWaveformMath(options: WasmLoadOptions = {}): Promise<WaveformMath> {
  try {
    const binary = await loadBinary(options)
    const { instance } = await WebAssembly.instantiate(binary, {})
    const exports = instance.exports as unknown as WasmExports

    if (!exports.memory || !exports.alloc || !exports.free || !exports.reduce_range) {
      throw new Error('Zig/WASM exports are incomplete')
    }

    return new WasmWaveformMath(exports)
  } catch {
    return new JsWaveformMath()
  }
}

export function createFallbackWaveformMath(): WaveformMath {
  return new JsWaveformMath()
}
