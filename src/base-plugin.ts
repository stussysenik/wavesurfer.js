import EventEmitter, { type EventMap } from './event-emitter.js'
import type WaveSurfer from './wavesurfer.js'

export type BasePluginEvents = {
  destroy: []
}

export type GenericPlugin = BasePlugin<BasePluginEvents, unknown>

export class BasePlugin<Events extends EventMap & BasePluginEvents, Options> extends EventEmitter<Events> {
  protected wavesurfer?: WaveSurfer
  protected subscriptions: Array<() => void> = []
  protected options: Options

  constructor(options: Options) {
    super()
    this.options = options
  }

  protected onInit(): void {}

  public _init(wavesurfer: WaveSurfer): void {
    this.wavesurfer = wavesurfer
    this.onInit()
  }

  public destroy(): void {
    this.emit('destroy')
    this.subscriptions.forEach((cleanup) => cleanup())
    this.subscriptions = []
    this.wavesurfer = undefined
    this.removeAllListeners()
  }
}

export default BasePlugin
