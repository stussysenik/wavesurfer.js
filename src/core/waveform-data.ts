import type { ReducedChannel } from '../types.js'
import type { WaveformMath } from './zig-core.js'

type WaveformDataOptions = {
  normalize?: boolean
  maxPeak?: number
}

function toFloat32Array(values: Float32Array | number[]): Float32Array {
  return values instanceof Float32Array ? values : Float32Array.from(values)
}

function normalizeChannels(channels: Float32Array[], options: WaveformDataOptions): Float32Array[] {
  let discoveredMax = 0

  for (const channel of channels) {
    for (let index = 0; index < channel.length; index += 1) {
      const value = Math.abs(channel[index] ?? 0)
      if (value > discoveredMax) discoveredMax = value
    }
  }

  const sourcePeak = options.maxPeak && options.maxPeak > 0 ? options.maxPeak : discoveredMax
  const shouldNormalize = Boolean(options.normalize || sourcePeak > 1)

  if (!shouldNormalize || sourcePeak === 0 || sourcePeak === 1) {
    return channels
  }

  return channels.map((channel) => {
    const normalized = new Float32Array(channel.length)
    for (let index = 0; index < channel.length; index += 1) {
      normalized[index] = channel[index] / sourcePeak
    }
    return normalized
  })
}

export class WaveformData {
  public readonly channels: Float32Array[]
  public readonly duration: number
  public readonly sampleRate: number

  constructor(channels: Array<Float32Array | number[]>, duration: number, options: WaveformDataOptions = {}) {
    if (!channels.length) {
      throw new Error('WaveformData requires at least one channel')
    }
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error('WaveformData requires a positive duration')
    }

    const preparedChannels = normalizeChannels(channels.map(toFloat32Array), options)
    this.channels = preparedChannels
    this.duration = duration
    this.sampleRate = preparedChannels[0].length / duration
  }

  public static fromAudioBuffer(audioBuffer: AudioBuffer, options: WaveformDataOptions = {}): WaveformData {
    const channels: Float32Array[] = []
    for (let channelIndex = 0; channelIndex < audioBuffer.numberOfChannels; channelIndex += 1) {
      channels.push(audioBuffer.getChannelData(channelIndex))
    }
    return new WaveformData(channels, audioBuffer.duration, options)
  }

  public reduceRange(
    math: WaveformMath,
    startTime: number,
    endTime: number,
    bins: number,
    target?: ReducedChannel[],
  ): ReducedChannel[] {
    const startRatio = this.duration === 0 ? 0 : startTime / this.duration
    const endRatio = this.duration === 0 ? 1 : endTime / this.duration

    return this.channels.map((channel, channelIndex) => {
      const startIndex = Math.max(0, Math.floor(startRatio * channel.length))
      const endIndex = Math.max(startIndex + 1, Math.min(channel.length, Math.ceil(endRatio * channel.length)))
      return math.reduceRange(channel, startIndex, endIndex, bins, target?.[channelIndex])
    })
  }

  public exportPeaks(): Float32Array[] {
    return this.channels.map((channel) => channel.slice())
  }

  public release(math: WaveformMath): void {
    for (const channel of this.channels) {
      math.release(channel)
    }
  }
}
