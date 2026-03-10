export type EventMap = Record<string, unknown[]>
type Listener<T extends unknown[]> = (...args: T) => void

export default class EventEmitter<Events extends EventMap> {
  private listeners = new Map<keyof Events, Set<Listener<any>>>()

  public on<EventName extends keyof Events>(event: EventName, listener: Listener<Events[EventName]>): () => void {
    const set = this.listeners.get(event) ?? new Set()
    set.add(listener as Listener<any>)
    this.listeners.set(event, set)

    return () => this.un(event, listener)
  }

  public once<EventName extends keyof Events>(event: EventName, listener: Listener<Events[EventName]>): () => void {
    const unsubscribe = this.on(event, (...args) => {
      unsubscribe()
      listener(...args)
    })
    return unsubscribe
  }

  public un<EventName extends keyof Events>(event: EventName, listener: Listener<Events[EventName]>): void {
    this.listeners.get(event)?.delete(listener as Listener<any>)
  }

  protected emit<EventName extends keyof Events>(event: EventName, ...args: Events[EventName]): void {
    const listeners = this.listeners.get(event)
    if (!listeners) return

    for (const listener of Array.from(listeners)) {
      listener(...args)
    }
  }

  protected removeAllListeners(): void {
    this.listeners.clear()
  }
}
