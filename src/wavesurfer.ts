import BasePlugin, { type GenericPlugin } from './base-plugin.js'
import { decodeAudioData, fetchArrayBuffer } from './core/decode.js'
import { createFallbackWaveformMath, createWaveformMath, type WaveformMath } from './core/zig-core.js'
import { WaveformData } from './core/waveform-data.js'
import EventEmitter from './event-emitter.js'
import ViewportRenderer from './renderer/viewport-renderer.js'
import {
  defaultOptions,
  type ReducedChannel,
  type ViewportData,
  type WaveformComputeBackend,
  type WaveSurferEvents,
  type WaveSurferOptions,
} from './types.js'

function resolveHeight(options: WaveSurferOptions, channelCount: number, parentHeight: number): number {
  if (typeof options.height === 'number') return options.height
  if (options.height === 'auto') {
    const height = parentHeight || 128
    if (options.splitChannels && channelCount > 1 && !options.splitChannels.every((channel) => channel.overlay)) {
      return height
    }
    return height
  }
  return 128
}

function resolveTotalWidth(duration: number, minPxPerSec: number, containerWidth: number, fillParent: boolean): number {
  const requestedWidth = Math.ceil(duration * minPxPerSec)
  if (fillParent && requestedWidth < containerWidth) {
    return containerWidth
  }
  return Math.max(containerWidth, requestedWidth || containerWidth)
}

export default class WaveSurfer extends EventEmitter<WaveSurferEvents> {
  public static readonly BasePlugin = BasePlugin

  public readonly options: WaveSurferOptions & typeof defaultOptions

  private readonly media: HTMLMediaElement
  private readonly renderer: ViewportRenderer
  private readonly waveformMathFallback: WaveformMath
  private waveformMath: WaveformMath
  private waveformMathReady: Promise<WaveformMath>
  private waveformData: WaveformData | null = null
  private plugins: GenericPlugin[] = []
  private durationHint = 0
  private virtualCurrentTime = 0
  private tickerFrame = 0
  private destroyRequested = false
  private abortController: AbortController | null = null
  private mediaSubscriptions: Array<() => void> = []
  private renderScratch: ReducedChannel[] = []

  public static create(options: WaveSurferOptions): WaveSurfer {
    return new WaveSurfer(options)
  }

  constructor(options: WaveSurferOptions) {
    super()

    this.options = Object.assign({}, defaultOptions, options)
    this.media = options.media ?? document.createElement('audio')
    this.media.preload = 'auto'
    this.media.autoplay = Boolean(this.options.autoplay)
    this.media.playbackRate = this.options.audioRate
    this.waveformMathFallback = createFallbackWaveformMath()
    this.waveformMath = this.waveformMathFallback
    this.waveformMathReady = createWaveformMath({
      wasmUrl: this.options.wasmUrl,
      wasmBinary: this.options.wasmBinary,
    }).then((math) => {
      this.waveformMath = math
      return math
    })

    this.renderer = new ViewportRenderer(this.options, this.options.media ? undefined : this.media)
    this.bindRendererEvents()
    this.bindMediaEvents()
    this.initPlugins()

    Promise.resolve().then(() => {
      if (this.destroyRequested) return
      this.emit('init')

      if (this.options.url || (this.options.peaks && this.options.duration)) {
        this.load(this.options.url ?? '', this.options.peaks, this.options.duration).catch((error) => {
          this.emit('error', error instanceof Error ? error : new Error(String(error)))
        })
      }
    })
  }

  public async load(url = '', peaks?: Array<Float32Array | number[]>, duration?: number): Promise<void> {
    this.abortController?.abort()
    this.abortController = new AbortController()
    this.waveformData?.release(this.waveformMath)
    this.waveformData = null
    this.renderScratch = []

    if (url) {
      this.emit('load', url)
      if (!this.options.media) {
        this.media.src = url
      }
    }

    const waveformMath = await this.waveformMathReady

    if (peaks && duration) {
      this.waveformData = new WaveformData(peaks, duration, {
        normalize: this.options.normalize,
        maxPeak: this.options.maxPeak,
      })
      this.durationHint = duration
      this.emit('decode', duration)
      await this.renderVisible()
      this.emit('ready', duration)
      return
    }

    if (!url) {
      throw new Error('Either url or peaks+duration are required')
    }

    const arrayBuffer = await fetchArrayBuffer(
      url,
      { ...this.options.fetchParams, signal: this.abortController.signal },
      (percent) => this.emit('loading', percent),
    )
    const decodedData = await decodeAudioData(arrayBuffer, this.options.sampleRate)
    this.waveformData = WaveformData.fromAudioBuffer(decodedData, {
      normalize: this.options.normalize,
      maxPeak: this.options.maxPeak,
    })
    this.durationHint = decodedData.duration

    if (waveformMath.backend === 'zig-wasm' && this.waveformMath === this.waveformMathFallback) {
      this.waveformMath = waveformMath
    }

    this.emit('decode', decodedData.duration)
    await this.renderVisible()
    this.emit('ready', decodedData.duration)
  }

  public async play(): Promise<void> {
    await this.media.play()
  }

  public pause(): void {
    this.media.pause()
  }

  public async playPause(): Promise<void> {
    if (this.isPlaying()) {
      this.pause()
      return
    }
    await this.play()
  }

  public seekTo(progress: number): void {
    const nextTime = this.getDuration() * Math.max(0, Math.min(progress, 1))
    this.setTime(nextTime)
  }

  public setTime(seconds: number): void {
    const duration = this.getDuration()
    const clampedTime = Math.max(0, Math.min(duration, seconds))
    this.virtualCurrentTime = clampedTime

    try {
      this.media.currentTime = clampedTime
    } catch {
      this.updateProgress(clampedTime)
    }

    this.emit('seeking', clampedTime)
    this.emit('interaction', clampedTime)
    this.updateProgress(clampedTime)
  }

  public zoom(minPxPerSec: number): void {
    this.options.minPxPerSec = Math.max(0, minPxPerSec)
    void this.renderVisible()
    this.emit('zoom', this.options.minPxPerSec)
  }

  public setOptions(options: Partial<WaveSurferOptions>): void {
    Object.assign(this.options, options)

    if (options.audioRate != null) {
      this.media.playbackRate = options.audioRate
    }

    this.renderer.updateOptions(this.options)
    void this.renderVisible()
  }

  public getDuration(): number {
    return Number.isFinite(this.media.duration) && this.media.duration > 0 ? this.media.duration : this.durationHint
  }

  public getCurrentTime(): number {
    if (Number.isFinite(this.media.duration) && this.media.duration > 0) {
      return this.media.currentTime
    }
    return this.virtualCurrentTime
  }

  public isPlaying(): boolean {
    return !this.media.paused && !this.media.ended
  }

  public setVolume(volume: number): void {
    this.media.volume = Math.max(0, Math.min(volume, 1))
  }

  public getVolume(): number {
    return this.media.volume
  }

  public setPlaybackRate(rate: number): void {
    this.media.playbackRate = rate
  }

  public getPlaybackRate(): number {
    return this.media.playbackRate
  }

  public exportPeaks(): Float32Array[] {
    return this.waveformData?.exportPeaks() ?? []
  }

  public registerPlugin<T extends GenericPlugin>(plugin: T): T {
    this.plugins.push(plugin)
    plugin._init(this)
    return plugin
  }

  public getRenderer(): ViewportRenderer {
    return this.renderer
  }

  public getComputeBackend(): WaveformComputeBackend {
    return this.waveformMath.backend
  }

  public destroy(): void {
    this.destroyRequested = true
    this.abortController?.abort()
    this.stopTicker()
    this.emit('destroy')
    this.plugins.forEach((plugin) => plugin.destroy())
    this.plugins = []
    this.mediaSubscriptions.forEach((unsubscribe) => unsubscribe())
    this.mediaSubscriptions = []
    this.waveformData?.release(this.waveformMath)
    this.waveformMath.dispose()
    if (!this.options.media) {
      this.media.pause()
      this.media.removeAttribute('src')
      this.media.load()
      this.media.remove()
    }
    this.renderer.destroy()
    this.removeAllListeners()
  }

  private bindRendererEvents(): void {
    this.renderer.on('click', (relativeX, relativeY) => {
      this.emit('click', relativeX, relativeY)
      if (this.options.interact) {
        const nextTime = relativeX * this.getDuration()
        this.setTime(nextTime)
      }
    })

    this.renderer.on('dblclick', (relativeX, relativeY) => {
      this.emit('dblclick', relativeX, relativeY)
    })

    this.renderer.on('dragstart', (relativeX) => {
      this.emit('dragstart', relativeX)
      if (this.options.dragToSeek) {
        this.setTime(relativeX * this.getDuration())
      }
    })

    this.renderer.on('drag', (relativeX) => {
      this.emit('drag', relativeX)
      this.setTime(relativeX * this.getDuration())
    })

    this.renderer.on('dragend', (relativeX) => {
      this.emit('dragend', relativeX)
      this.setTime(relativeX * this.getDuration())
    })

    this.renderer.on('scroll', (visibleStartRatio, visibleEndRatio, scrollLeft, scrollRight) => {
      const duration = this.getDuration()
      this.emit('scroll', visibleStartRatio * duration, visibleEndRatio * duration, scrollLeft, scrollRight)
      void this.renderVisible()
    })

    this.renderer.on('resize', () => {
      void this.renderVisible()
      this.emit('resize')
    })
  }

  private bindMediaEvents(): void {
    const subscribe = <K extends keyof HTMLMediaElementEventMap>(
      eventName: K,
      listener: (event: HTMLMediaElementEventMap[K]) => void,
    ) => {
      this.media.addEventListener(eventName, listener)
      this.mediaSubscriptions.push(() => this.media.removeEventListener(eventName, listener))
    }

    subscribe('play', () => {
      this.emit('play')
      this.startTicker()
    })

    subscribe('pause', () => {
      this.emit('pause')
      this.stopTicker()
      this.updateProgress()
    })

    subscribe('ended', () => {
      this.stopTicker()
      this.emit('finish')
      this.updateProgress(this.getDuration())
    })

    subscribe('seeking', () => {
      const currentTime = this.getCurrentTime()
      this.emit('seeking', currentTime)
      this.updateProgress(currentTime)
    })

    subscribe('timeupdate', () => {
      if (this.isPlaying()) return
      const currentTime = this.getCurrentTime()
      this.emit('timeupdate', currentTime)
      this.updateProgress(currentTime)
    })
  }

  private initPlugins(): void {
    this.options.plugins?.forEach((plugin) => this.registerPlugin(plugin))
  }

  private async renderVisible(): Promise<void> {
    if (!this.waveformData || this.destroyRequested) return

    const duration = this.waveformData.duration
    const containerWidth = Math.max(1, this.renderer.getContainerWidth())
    const totalWidth = resolveTotalWidth(duration, this.options.minPxPerSec, containerWidth, this.options.fillParent)
    const scrollLeft = Math.max(0, Math.min(this.renderer.getScrollLeft(), Math.max(0, totalWidth - containerWidth)))
    const visibleStartTime = duration * (scrollLeft / totalWidth)
    const visibleEndTime = duration * ((scrollLeft + containerWidth) / totalWidth)
    const height = resolveHeight(this.options, this.waveformData.channels.length, this.renderer.getContainerHeight())
    const pixelRatio = Math.max(1, window.devicePixelRatio || 1)
    const bins = Math.max(1, Math.floor(containerWidth * pixelRatio))
    const channels: ReducedChannel[] = this.waveformData.reduceRange(
      this.waveformMath,
      visibleStartTime,
      visibleEndTime,
      bins,
      this.renderScratch,
    )
    this.renderScratch = channels

    const viewportData: ViewportData = {
      channels,
      bins,
      cssWidth: containerWidth,
      cssHeight: height,
      pixelRatio,
      totalWidth,
      scrollLeft,
      progress: duration === 0 ? 0 : this.getCurrentTime() / duration,
    }

    this.renderer.render(viewportData)
    this.emit('redraw')
    this.emit('redrawcomplete')
  }

  private updateProgress(currentTime = this.getCurrentTime()): void {
    const duration = this.getDuration()
    const progress = duration > 0 ? currentTime / duration : 0
    this.renderer.renderProgress(progress)
    this.virtualCurrentTime = currentTime

    if (this.options.autoScroll) {
      this.autoScroll(progress)
    }
  }

  private autoScroll(progress: number): void {
    const duration = this.getDuration()
    if (duration <= 0) return

    const containerWidth = this.renderer.getContainerWidth()
    const totalWidth = resolveTotalWidth(duration, this.options.minPxPerSec, containerWidth, this.options.fillParent)
    if (totalWidth <= containerWidth) return

    const absoluteX = totalWidth * progress
    const leftEdge = this.renderer.getScrollLeft()
    const rightEdge = leftEdge + containerWidth

    if (absoluteX >= leftEdge && absoluteX <= rightEdge) return

    const nextScrollLeft = this.options.autoCenter ? absoluteX - containerWidth / 2 : absoluteX - containerWidth * 0.9
    this.renderer.setScrollLeft(Math.max(0, Math.min(nextScrollLeft, totalWidth - containerWidth)))
  }

  private startTicker(): void {
    if (this.tickerFrame) return

    const tick = () => {
      this.tickerFrame = requestAnimationFrame(tick)
      const currentTime = this.getCurrentTime()
      this.updateProgress(currentTime)
      this.emit('timeupdate', currentTime)
      this.emit('audioprocess', currentTime)
    }

    this.tickerFrame = requestAnimationFrame(tick)
  }

  private stopTicker(): void {
    if (!this.tickerFrame) return
    cancelAnimationFrame(this.tickerFrame)
    this.tickerFrame = 0
  }
}
