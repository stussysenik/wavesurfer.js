import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { createWaveformMath } from '../src/core/zig-core.js'

describe('Zig waveform core', () => {
  it('loads the Zig/WASM module and reduces a range', async () => {
    const wasmBinary = await readFile(resolve(process.cwd(), 'build/wavesurfer_core.wasm'))
    const math = await createWaveformMath({ wasmBinary })

    expect(math.backend).toBe('zig-wasm')

    const reduced = math.reduceRange(Float32Array.from([0, 0.5, -1, 0.75]), 0, 4, 1)

    expect(Array.from(reduced.min)).toEqual([-1])
    expect(Array.from(reduced.max)).toEqual([0.75])

    math.dispose()
  })
})
