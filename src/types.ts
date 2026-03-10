import type { GenericPlugin } from './base-plugin.js'

export type WaveColor = string | string[]
export type WaveformComputeBackend = 'js' | 'zig-wasm'

export type WaveSurferOptions = {
  container: HTMLElement | string
  height?: number | 'auto'
  width?: number | string
  waveColor?: WaveColor
  progressColor?: WaveColor
  cursorColor?: string
  cursorWidth?: number
  barWidth?: number
  barGap?: number
  barRadius?: number
  barHeight?: number
  barAlign?: 'top' | 'bottom'
  barMinHeight?: number
  minPxPerSec?: number
  fillParent?: boolean
  url?: string
  peaks?: Array<Float32Array | number[]>
  duration?: number
  media?: HTMLMediaElement
  mediaControls?: boolean
  autoplay?: boolean
  interact?: boolean
  dragToSeek?: boolean | { debounceTime: number }
  hideScrollbar?: boolean
  audioRate?: number
  autoScroll?: boolean
  autoCenter?: boolean
  sampleRate?: number
  splitChannels?: Array<Partial<WaveSurferOptions> & { overlay?: boolean }>
  normalize?: boolean
  maxPeak?: number
  plugins?: GenericPlugin[]
  renderFunction?: (peaks: Array<Float32Array | number[]>, ctx: CanvasRenderingContext2D) => void
  fetchParams?: RequestInit
  backend?: 'WebAudio' | 'MediaElement'
  cspNonce?: string
  blobMimeType?: string
  rendererBackend?: 'auto' | 'canvas' | 'webgpu'
  wasmUrl?: string | URL
  wasmBinary?: ArrayBuffer | Uint8Array
}

export const defaultOptions: Required<
  Pick<
    WaveSurferOptions,
    | 'waveColor'
    | 'progressColor'
    | 'cursorColor'
    | 'cursorWidth'
    | 'minPxPerSec'
    | 'fillParent'
    | 'interact'
    | 'dragToSeek'
    | 'hideScrollbar'
    | 'audioRate'
    | 'autoScroll'
    | 'autoCenter'
    | 'sampleRate'
    | 'normalize'
    | 'rendererBackend'
  >
> = {
  waveColor: '#97a0af',
  progressColor: '#0f172a',
  cursorColor: '#0f172a',
  cursorWidth: 1,
  minPxPerSec: 0,
  fillParent: true,
  interact: true,
  dragToSeek: false,
  hideScrollbar: false,
  audioRate: 1,
  autoScroll: true,
  autoCenter: true,
  sampleRate: 8000,
  normalize: false,
  rendererBackend: 'auto',
}

export type WaveSurferEvents = {
  init: []
  load: [url: string]
  loading: [percent: number]
  decode: [duration: number]
  ready: [duration: number]
  redraw: []
  redrawcomplete: []
  play: []
  pause: []
  finish: []
  timeupdate: [currentTime: number]
  audioprocess: [currentTime: number]
  seeking: [currentTime: number]
  interaction: [newTime: number]
  click: [relativeX: number, relativeY: number]
  dblclick: [relativeX: number, relativeY: number]
  drag: [relativeX: number]
  dragstart: [relativeX: number]
  dragend: [relativeX: number]
  scroll: [visibleStartTime: number, visibleEndTime: number, scrollLeft: number, scrollRight: number]
  zoom: [minPxPerSec: number]
  destroy: []
  error: [error: Error]
  resize: []
}

export type RendererEvents = {
  click: [relativeX: number, relativeY: number]
  dblclick: [relativeX: number, relativeY: number]
  drag: [relativeX: number]
  dragstart: [relativeX: number]
  dragend: [relativeX: number]
  scroll: [visibleStartTime: number, visibleEndTime: number, scrollLeft: number, scrollRight: number]
  resize: []
}

export type ReducedChannel = {
  min: Float32Array
  max: Float32Array
}

export type ViewportData = {
  channels: ReducedChannel[]
  bins: number
  cssWidth: number
  cssHeight: number
  pixelRatio: number
  totalWidth: number
  scrollLeft: number
  progress: number
}
