import WaveSurfer from './wavesurfer.js'

export { BasePlugin } from './base-plugin.js'
export type { BasePluginEvents, GenericPlugin } from './base-plugin.js'
export type {
  RendererEvents,
  ReducedChannel,
  ViewportData,
  WaveformComputeBackend,
  WaveSurferEvents,
  WaveSurferOptions,
} from './types.js'
export { createWaveformMath } from './core/zig-core.js'
export default WaveSurfer
