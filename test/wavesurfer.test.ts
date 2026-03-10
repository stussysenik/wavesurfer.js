import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import BasePlugin from '../src/base-plugin.js'
import WaveSurfer from '../src/index.js'

function setElementSize(element: HTMLElement, width: number, height: number): void {
  Object.defineProperty(element, 'clientWidth', {
    configurable: true,
    value: width,
  })
  Object.defineProperty(element, 'clientHeight', {
    configurable: true,
    value: height,
  })
}

function readyFor(waveSurfer: WaveSurfer): Promise<number> {
  return new Promise((resolve) => {
    waveSurfer.once('ready', resolve)
  })
}

class TestPlugin extends BasePlugin<{ destroy: [] }, { label: string }> {
  public initialized = 0
  public destroyed = 0

  protected override onInit(): void {
    this.initialized += 1
  }

  public override destroy(): void {
    this.destroyed += 1
    super.destroy()
  }
}

describe('WaveSurfer', () => {
  it('renders precomputed peaks and exposes a wavesurfer-like API', async () => {
    const container = document.createElement('div')
    setElementSize(container, 400, 160)
    document.body.appendChild(container)

    const plugin = new TestPlugin({ label: 'test' })
    const seenEvents: string[] = []
    const waveSurfer = WaveSurfer.create({
      container,
      peaks: [Float32Array.from([0, 0.5, -0.25, 0.75, -0.4, 0.3])],
      duration: 6,
      dragToSeek: true,
      plugins: [plugin],
    })

    waveSurfer.on('init', () => seenEvents.push('init'))
    waveSurfer.on('decode', () => seenEvents.push('decode'))
    waveSurfer.on('ready', () => seenEvents.push('ready'))
    waveSurfer.on('redraw', () => seenEvents.push('redraw'))

    await readyFor(waveSurfer)

    const host = container.firstElementChild as HTMLElement
    expect(host.shadowRoot?.querySelector('[part="scroll"]')).not.toBeNull()
    expect(plugin.initialized).toBe(1)
    expect(waveSurfer.exportPeaks()[0]).toBeInstanceOf(Float32Array)
    expect(seenEvents).toEqual(expect.arrayContaining(['init', 'decode', 'ready', 'redraw']))

    const interactionLayer = host.shadowRoot?.querySelector('.interaction') as HTMLElement
    setElementSize(interactionLayer, 400, 160)
    interactionLayer.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        clientX: 200,
        clientY: 80,
      }),
    )

    expect(waveSurfer.getCurrentTime()).toBeCloseTo(3, 1)

    waveSurfer.zoom(200)
    expect(waveSurfer.getRenderer().getContainerWidth()).toBe(400)

    waveSurfer.destroy()
    expect(plugin.destroyed).toBe(1)
  })

  it('reports the Zig/WASM backend when the compiled module is provided', async () => {
    const container = document.createElement('div')
    setElementSize(container, 400, 160)
    document.body.appendChild(container)

    const wasmBinary = await readFile(resolve(process.cwd(), 'build/wavesurfer_core.wasm'))
    const waveSurfer = WaveSurfer.create({
      container,
      peaks: [Float32Array.from([0, 0.5, -0.25, 0.75, -0.4, 0.3])],
      duration: 6,
      wasmBinary,
    })

    await readyFor(waveSurfer)

    expect(waveSurfer.getComputeBackend()).toBe('zig-wasm')

    waveSurfer.destroy()
  })

  it('falls back to the JS backend when the Zig/WASM binary is invalid', async () => {
    const container = document.createElement('div')
    setElementSize(container, 400, 160)
    document.body.appendChild(container)

    const waveSurfer = WaveSurfer.create({
      container,
      peaks: [Float32Array.from([0, 0.5, -0.25, 0.75, -0.4, 0.3])],
      duration: 6,
      wasmBinary: new Uint8Array([0, 1, 2, 3]),
    })

    await readyFor(waveSurfer)

    expect(waveSurfer.getComputeBackend()).toBe('js')

    waveSurfer.destroy()
  })
})
