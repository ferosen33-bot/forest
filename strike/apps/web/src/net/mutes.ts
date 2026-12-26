import { Store } from './store';

/**
 * Stummgeschaltete Spieler (Text- und Sprachchat). Die Liste steht nur in diesem Browser und merkt sich die Namen, damit
 * sie auch im nächsten Match gilt.
 */
const KEY = 'strike.stumm.v1';
const MAX = 300;

function load(): string[] {
  try {
    const a: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string').slice(-MAX) : [];
  } catch {
    return [];
  }
}

class Mutes extends Store<{ names: ReadonlySet<string> }> {
  has(name: string | undefined) {
    return !!name && this.get().names.has(name.toLowerCase());
  }
  toggle(name: string, on: boolean) {
    const names = [...this.get().names].filter((n) => n !== name.toLowerCase());
    if (on) names.push(name.toLowerCase());
    this.set({ names: new Set(names.slice(-MAX)) });
    try {
      if (names.length) localStorage.setItem(KEY, JSON.stringify(names.slice(-MAX)));
      else localStorage.removeItem(KEY);
    } catch {
      /* gilt dann bis zum Neuladen */
    }
  }
}
export const mutes = new Mutes({ names: new Set(load()) });
