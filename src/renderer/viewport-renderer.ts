import EventEmitter from '../event-emitter.js'
import type { ReducedChannel, RendererEvents, ViewportData, WaveColor, WaveSurferOptions } from '../types.js'

const DEFAULT_HEIGHT = 128

function resolveParent(container: WaveSurferOptions['container']): HTMLElement {
  if (typeof container === 'string') {
    const element = document.querySelector<HTMLElement>(container)
    if (!element) throw new Error(`Container not found: ${container}`)
    return element
  }

  if (!(container instanceof HTMLElement)) {
    throw new Error('Container not found')
  }

  return container
}

function getPixelRatio(): number {
  return Math.max(1, window.devicePixelRatio || 1)
}

function resolveColor(
  ctx: CanvasRenderingContext2D,
  color: WaveColor | undefined,
  height: number,
): string | CanvasGradient {
  if (!Array.isArray(color)) {
    return color ?? '#97a0af'
  }

  if (color.length === 0) return '#97a0af'
  if (color.length === 1) return color[0] ?? '#97a0af'

  const gradient = ctx.createLinearGradient(0, 0, 0, height)
  const step = 1 / (color.length - 1)
  color.forEach((value, index) => gradient.addColorStop(index * step, value))
  return gradient
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  if (radius <= 0 || typeof ctx.roundRect === 'function') {
    ctx.beginPath()
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, width, height, radius)
    } else {
      ctx.rect(x, y, width, height)
    }
    ctx.fill()
    return
  }

  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + width - radius, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius)
  ctx.lineTo(x + width, y + height - radius)
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  ctx.lineTo(x + radius, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
  ctx.fill()
}

function shouldStackChannels(options: WaveSurferOptions, channelCount: number): boolean {
  if (!options.splitChannels || channelCount <= 1) return false
  return !options.splitChannels.every((channel) => channel.overlay)
}

function resolveRendererBackend(requested: WaveSurferOptions['rendererBackend']): 'canvas' {
  return requested === 'webgpu' ? 'canvas' : 'canvas'
}

export default class ViewportRenderer extends EventEmitter<RendererEvents> {
  public readonly backend: 'canvas'

  private readonly parent: HTMLElement
  private readonly host: HTMLElement
  private readonly shadowRoot: ShadowRoot
  private readonly frame: HTMLElement
  private readonly scrollContainer: HTMLElement
  private readonly spacer: HTMLElement
  private readonly viewport: HTMLElement
  private readonly waveCanvas: HTMLCanvasElement
  private readonly progressMask: HTMLElement
  private readonly progressCanvas: HTMLCanvasElement
  private readonly interactionLayer: HTMLElement
  private readonly cursor: HTMLElement
  private resizeObserver: ResizeObserver | null = null
  private viewportWidth = 1
  private viewportHeight = DEFAULT_HEIGHT
  private totalWidth = 1
  private progress = 0
  private lastData: ViewportData | null = null
  private scrollFrame = 0
  private dragCleanup: (() => void) | null = null
  private suppressClick = false
  private options: WaveSurferOptions

  constructor(options: WaveSurferOptions, audioElement?: HTMLMediaElement) {
    super()
    this.options = options
    this.backend = resolveRendererBackend(options.rendererBackend)
    this.parent = resolveParent(options.container)

    this.host = document.createElement('div')
    this.shadowRoot = this.host.attachShadow({ mode: 'open' })
    this.frame = document.createElement('div')
    this.scrollContainer = document.createElement('div')
    this.spacer = document.createElement('div')
    this.viewport = document.createElement('div')
    this.waveCanvas = document.createElement('canvas')
    this.progressMask = document.createElement('div')
    this.progressCanvas = document.createElement('canvas')
    this.interactionLayer = document.createElement('div')
    this.cursor = document.createElement('div')

    this.parent.appendChild(this.host)
    this.initDom(audioElement)
    this.bindEvents()
    this.observeResize()
  }

  public updateOptions(options: WaveSurferOptions): void {
    this.options = options
    this.applySizingStyles()
    this.scrollContainer.classList.toggle('noScrollbar', Boolean(options.hideScrollbar))
  }

  public getContainerWidth(): number {
    return this.viewportWidth
  }

  public getContainerHeight(): number {
    return Math.max(1, this.parent.clientHeight || this.viewportHeight)
  }

  public getScrollLeft(): number {
    return this.scrollContainer.scrollLeft
  }

  public setScrollLeft(scrollLeft: number): void {
    this.scrollContainer.scrollLeft = scrollLeft
  }

  public render(data: ViewportData): void {
    this.lastData = data
    this.totalWidth = Math.max(data.totalWidth, 1)
    this.progress = data.progress
    this.viewportHeight = data.cssHeight || DEFAULT_HEIGHT

    this.resizeCanvases(data.cssWidth, data.cssHeight, data.pixelRatio)
    this.spacer.style.width = `${Math.max(this.totalWidth, this.viewportWidth)}px`
    this.spacer.style.height = `${this.viewportHeight}px`

    const waveContext = this.waveCanvas.getContext('2d')
    const progressContext = this.progressCanvas.getContext('2d')

    if (!waveContext || !progressContext) return

    this.drawWaveform(waveContext, data.channels, this.options.waveColor)
    this.drawWaveform(progressContext, data.channels, this.options.progressColor)
    this.renderProgress(this.progress)
  }

  public renderProgress(progress: number): void {
    this.progress = Math.max(0, Math.min(progress, 1))
    const visibleEnd = this.getScrollLeft() + this.viewportWidth
    const absoluteProgressX = this.totalWidth * this.progress
    const visibleProgressX = Math.max(0, Math.min(this.viewportWidth, absoluteProgressX - this.getScrollLeft()))
    const cursorX = Math.max(0, Math.min(this.viewportWidth, absoluteProgressX - this.getScrollLeft()))

    this.progressMask.style.width = `${visibleProgressX}px`
    this.cursor.style.transform = `translateX(${cursorX}px)`
    this.cursor.style.opacity = absoluteProgressX < this.getScrollLeft() || absoluteProgressX > visibleEnd ? '0' : '1'
  }

  public destroy(): void {
    if (this.scrollFrame) {
      cancelAnimationFrame(this.scrollFrame)
      this.scrollFrame = 0
    }

    this.dragCleanup?.()
    this.resizeObserver?.disconnect()
    this.host.remove()
    this.removeAllListeners()
  }

  private initDom(audioElement?: HTMLMediaElement): void {
    const nonce =
      this.options.cspNonce && typeof this.options.cspNonce === 'string' ? this.options.cspNonce.replace(/"/g, '') : ''
    const style = document.createElement('style')
    if (nonce) style.setAttribute('nonce', nonce)
    style.textContent = `
      :host {
        display: block;
        width: 100%;
      }
      .frame {
        position: relative;
        width: 100%;
      }
      .scroll {
        position: relative;
        overflow-x: auto;
        overflow-y: hidden;
        width: 100%;
      }
      .scroll.noScrollbar {
        scrollbar-width: none;
      }
      .scroll.noScrollbar::-webkit-scrollbar {
        display: none;
      }
      .spacer {
        min-height: 1px;
      }
      .viewport {
        position: absolute;
        inset: 0;
        pointer-events: none;
      }
      canvas {
        position: absolute;
        inset: 0;
        display: block;
      }
      .progressMask {
        position: absolute;
        inset: 0 auto 0 0;
        overflow: hidden;
        pointer-events: none;
      }
      .interaction {
        position: absolute;
        inset: 0;
        pointer-events: auto;
        cursor: pointer;
      }
      .cursor {
        position: absolute;
        inset: 0 auto 0 0;
        width: ${this.options.cursorWidth ?? 1}px;
        background: ${this.options.cursorColor ?? '#0f172a'};
        pointer-events: none;
      }
      audio {
        display: block;
        width: 100%;
        margin-top: 8px;
      }
    `

    this.frame.className = 'frame'
    this.scrollContainer.className = 'scroll'
    this.spacer.className = 'spacer'
    this.viewport.className = 'viewport'
    this.progressMask.className = 'progressMask'
    this.interactionLayer.className = 'interaction'
    this.cursor.className = 'cursor'

    this.scrollContainer.setAttribute('part', 'scroll')
    this.spacer.setAttribute('part', 'wrapper')
    this.viewport.setAttribute('part', 'viewport')
    this.waveCanvas.setAttribute('part', 'wave')
    this.progressMask.setAttribute('part', 'progress')
    this.cursor.setAttribute('part', 'cursor')

    this.progressMask.appendChild(this.progressCanvas)
    this.viewport.appendChild(this.waveCanvas)
    this.viewport.appendChild(this.progressMask)
    this.viewport.appendChild(this.cursor)
    this.viewport.appendChild(this.interactionLayer)
    this.scrollContainer.appendChild(this.spacer)
    this.frame.appendChild(this.scrollContainer)
    this.frame.appendChild(this.viewport)

    if (audioElement) {
      if (this.options.mediaControls) {
        audioElement.controls = true
      }
      this.frame.appendChild(audioElement)
    }

    this.shadowRoot.appendChild(style)
    this.shadowRoot.appendChild(this.frame)
    this.applySizingStyles()
  }

  private applySizingStyles(): void {
    const resolvedWidth =
      typeof this.options.width === 'number' ? `${this.options.width}px` : this.options.width ?? '100%'
    this.host.style.width = resolvedWidth
    this.scrollContainer.classList.toggle('noScrollbar', Boolean(this.options.hideScrollbar))
    this.cursor.style.width = `${this.options.cursorWidth ?? 1}px`
    this.cursor.style.background = this.options.cursorColor ?? '#0f172a'
  }

  private bindEvents(): void {
    this.scrollContainer.addEventListener('scroll', () => {
      this.renderProgress(this.progress)
      if (this.scrollFrame) return

      this.scrollFrame = requestAnimationFrame(() => {
        this.scrollFrame = 0
        const visibleStartTime = (this.getScrollLeft() / this.totalWidth) * 1
        const visibleEndTime = ((this.getScrollLeft() + this.viewportWidth) / this.totalWidth) * 1
        this.emit('scroll', visibleStartTime, visibleEndTime, this.getScrollLeft(), this.getScrollLeft() + this.viewportWidth)
      })
    })

    this.interactionLayer.addEventListener('click', (event) => {
      if (!this.options.interact || this.suppressClick) {
        this.suppressClick = false
        return
      }

      const { relativeX, relativeY } = this.pointerToRatios(event.clientX, event.clientY)
      this.emit('click', relativeX, relativeY)
    })

    this.interactionLayer.addEventListener('dblclick', (event) => {
      if (!this.options.interact) return
      const { relativeX, relativeY } = this.pointerToRatios(event.clientX, event.clientY)
      this.emit('dblclick', relativeX, relativeY)
    })

    if (!this.options.dragToSeek) return

    this.interactionLayer.addEventListener('pointerdown', (event) => {
      if (!this.options.interact) return

      const start = this.pointerToRatios(event.clientX, event.clientY)
      this.emit('dragstart', start.relativeX)
      let moved = false

      const onMove = (moveEvent: PointerEvent) => {
        moved = true
        const { relativeX } = this.pointerToRatios(moveEvent.clientX, moveEvent.clientY)
        this.emit('drag', relativeX)
      }

      const onUp = (upEvent: PointerEvent) => {
        const { relativeX } = this.pointerToRatios(upEvent.clientX, upEvent.clientY)
        if (moved) {
          this.suppressClick = true
        }
        this.emit('dragend', relativeX)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        this.dragCleanup = null
      }

      this.dragCleanup = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp, { once: true })
    })
  }

  private observeResize(): void {
    this.resizeObserver = new ResizeObserver(() => {
      const previousWidth = this.viewportWidth
      this.viewportWidth = Math.max(1, this.parent.clientWidth || this.host.clientWidth || 1)
      if (previousWidth !== this.viewportWidth && this.lastData) {
        this.resizeCanvases(this.viewportWidth, this.viewportHeight, getPixelRatio())
      }
      this.emit('resize')
    })
    this.resizeObserver.observe(this.parent)
  }

  private resizeCanvases(width: number, height: number, pixelRatio: number): void {
    this.viewportWidth = Math.max(1, width)
    this.viewportHeight = Math.max(1, height)

    const physicalWidth = Math.max(1, Math.floor(this.viewportWidth * pixelRatio))
    const physicalHeight = Math.max(1, Math.floor(this.viewportHeight * pixelRatio))

    this.frame.style.height = `${this.viewportHeight}px`
    this.scrollContainer.style.height = `${this.viewportHeight}px`
    this.viewport.style.height = `${this.viewportHeight}px`
    this.viewport.style.width = `${this.viewportWidth}px`

    for (const canvas of [this.waveCanvas, this.progressCanvas]) {
      canvas.width = physicalWidth
      canvas.height = physicalHeight
      canvas.style.width = `${this.viewportWidth}px`
      canvas.style.height = `${this.viewportHeight}px`
    }
  }

  private drawWaveform(ctx: CanvasRenderingContext2D, channels: ReducedChannel[], color: WaveColor | undefined): void {
    const pixelRatio = getPixelRatio()
    const width = this.waveCanvas.width
    const height = this.waveCanvas.height
    ctx.clearRect(0, 0, width, height)
    ctx.fillStyle = resolveColor(ctx, color, height)

    if (this.options.renderFunction && channels.length > 0) {
      this.options.renderFunction(channels.map((channel) => channel.max), ctx)
      return
    }

    const stacked = shouldStackChannels(this.options, channels.length)
    const rows = stacked ? channels.length : 1
    const rowHeight = height / rows

    channels.forEach((channel, channelIndex) => {
      const rowTop = stacked ? rowHeight * channelIndex : 0
      this.drawChannel(ctx, channel, rowTop, rowHeight, pixelRatio)
    })
  }

  private drawChannel(
    ctx: CanvasRenderingContext2D,
    channel: ReducedChannel,
    rowTop: number,
    rowHeight: number,
    pixelRatio: number,
  ): void {
    const useBars = Boolean(this.options.barWidth || this.options.barGap)
    const amplitudeScale = this.options.barHeight ?? 1
    const midline = rowTop + rowHeight / 2
    const halfHeight = (rowHeight / 2) * amplitudeScale

    if (useBars) {
      const requestedBarWidth = Math.max(1, Math.round((this.options.barWidth ?? 1) * pixelRatio))
      const barGap = Math.max(0, Math.round((this.options.barGap ?? 0) * pixelRatio))
      const step = requestedBarWidth + barGap
      const radius = Math.max(0, Math.round((this.options.barRadius ?? 0) * pixelRatio))
      const minHeight = Math.max(1, Math.round((this.options.barMinHeight ?? 0) * pixelRatio))

      for (let x = 0; x < channel.max.length; x += step) {
        const start = x
        const end = Math.min(channel.max.length, x + requestedBarWidth)
        let minValue = 1
        let maxValue = -1

        for (let index = start; index < end; index += 1) {
          minValue = Math.min(minValue, channel.min[index] ?? 0)
          maxValue = Math.max(maxValue, channel.max[index] ?? 0)
        }

        const topAmplitude = Math.abs(maxValue)
        const bottomAmplitude = Math.abs(minValue)
        const topHeight = Math.max(minHeight, Math.round(topAmplitude * halfHeight))
        const bottomHeight = Math.max(minHeight, Math.round(bottomAmplitude * halfHeight))
        const totalHeight = Math.max(minHeight, topHeight + bottomHeight)

        let y = midline - topHeight
        if (this.options.barAlign === 'top') y = rowTop
        if (this.options.barAlign === 'bottom') y = rowTop + rowHeight - totalHeight

        roundedRect(ctx, x, y, requestedBarWidth, totalHeight, radius)
      }
      return
    }

    ctx.beginPath()
    ctx.moveTo(0, midline - (channel.max[0] ?? 0) * halfHeight)

    for (let x = 0; x < channel.max.length; x += 1) {
      ctx.lineTo(x, midline - (channel.max[x] ?? 0) * halfHeight)
    }

    for (let x = channel.min.length - 1; x >= 0; x -= 1) {
      ctx.lineTo(x, midline - (channel.min[x] ?? 0) * halfHeight)
    }

    ctx.closePath()
    ctx.fill()
  }

  private pointerToRatios(clientX: number, clientY: number): { relativeX: number; relativeY: number } {
    const rect = this.interactionLayer.getBoundingClientRect()
    const localX = Math.max(0, Math.min(rect.width, clientX - rect.left))
    const localY = Math.max(0, Math.min(rect.height, clientY - rect.top))
    const absoluteX = this.getScrollLeft() + localX
    const relativeX = this.totalWidth === 0 ? 0 : absoluteX / this.totalWidth
    const relativeY = rect.height === 0 ? 0 : localY / rect.height

    return {
      relativeX: Math.max(0, Math.min(1, relativeX)),
      relativeY: Math.max(0, Math.min(1, relativeY)),
    }
  }
}
