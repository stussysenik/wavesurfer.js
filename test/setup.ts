class ResizeObserverMock {
  constructor(private readonly callback: ResizeObserverCallback) {}

  public observe(): void {
    this.callback([], this as unknown as ResizeObserver)
  }

  public unobserve(): void {}

  public disconnect(): void {}
}

class CanvasGradientMock {
  public addColorStop(): void {}
}

Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true,
  value: ResizeObserverMock,
})

Object.defineProperty(globalThis, 'requestAnimationFrame', {
  configurable: true,
  value: (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 16),
})

Object.defineProperty(globalThis, 'cancelAnimationFrame', {
  configurable: true,
  value: (id: number) => window.clearTimeout(id),
})

Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
  configurable: true,
  value: function getBoundingClientRect() {
    const width = (this as HTMLElement).clientWidth || 0
    const height = (this as HTMLElement).clientHeight || 0
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      width,
      height,
      toJSON() {
        return this
      },
    }
  },
})

Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
  configurable: true,
  value: () => ({
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    fill() {},
    rect() {},
    clearRect() {},
    quadraticCurveTo() {},
    roundRect() {},
    createLinearGradient() {
      return new CanvasGradientMock()
    },
    set fillStyle(_value: unknown) {},
    get fillStyle() {
      return '#000'
    },
  }),
})

Object.defineProperty(HTMLMediaElement.prototype, 'play', {
  configurable: true,
  value: async function play() {
    return undefined
  },
})

Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
  configurable: true,
  value: function pause() {},
})

Object.defineProperty(HTMLMediaElement.prototype, 'load', {
  configurable: true,
  value: function load() {},
})
