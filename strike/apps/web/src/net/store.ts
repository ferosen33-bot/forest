import { useSyncExternalStore } from 'react';

/** Kleiner Zustandsspeicher außerhalb von React: überlebt Bildschirmwechsel (Gruppe, Ranked-Suche) */
export class Store<T extends object> {
  private listeners = new Set<() => void>();
  constructor(private value: T) {}
  get = () => this.value;
  protected set(p: Partial<T>) {
    this.value = { ...this.value, ...p };
    for (const l of this.listeners) l();
  }
  private subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  use = () => useSyncExternalStore(this.subscribe, this.get);
}
