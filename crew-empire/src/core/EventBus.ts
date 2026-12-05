// Winziger, typisierter Event-Bus: Systeme melden Ereignisse, das HUD hört zu.
// So bleiben Spiellogik und Oberfläche sauber getrennt.
import type * as THREE from 'three';

export interface GameEvents {
  toast: { text: string; kind?: 'info' | 'good' | 'bad' | 'level' };
  reward: { xp: number; cash: number; at?: THREE.Vector3 };
  levelUp: { level: number };
  stateChanged: void;
  playerKo: void;
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers = new Map<keyof GameEvents, Set<Handler<never>>>();

  on<K extends keyof GameEvents>(type: K, fn: Handler<GameEvents[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn as Handler<never>);
    return () => set!.delete(fn as Handler<never>);
  }

  emit<K extends keyof GameEvents>(type: K, ...payload: GameEvents[K] extends void ? [] : [GameEvents[K]]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of set) (fn as Handler<GameEvents[K] | undefined>)(payload[0]);
  }
}
