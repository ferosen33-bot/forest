import { cleanNadeName, cleanPlan, getMap, planSpot, type NadePlan, type NadeSpot } from '@strike/shared';

const KEY = 'strike.nades.v1';
/** Mehr eigene Wurfstellen je Map verwaltet das Menü nicht */
export const BOOK_MAX = 40;

type Entry = NadePlan & { id: string };

/** Eigene Wurfstellen, je Map auf diesem Gerät gespeichert */
export class NadeBook {
  /** Wie gespeichert; geprüft wird eine Map erst, wenn sie gebraucht wird (dazu muss sie gebaut sein) */
  private raw: Record<string, unknown> = {};
  private maps = new Map<string, Entry[]>();
  /** Zählt jede Änderung */
  version = 0;

  constructor(private store: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()) {
    try {
      const maps = (JSON.parse(this.store?.getItem(KEY) ?? 'null') as { maps?: unknown } | null)?.maps;
      if (maps && typeof maps === 'object') this.raw = { ...maps };
    } catch {
      /* beschädigt: leer anfangen */
    }
  }

  private entries(mapId: string): Entry[] {
    let list = this.maps.get(mapId);
    if (list) return list;
    const map = getMap(mapId),
      raw = this.raw[mapId],
      seen = new Set<string>();
    list = (Array.isArray(raw) ? raw.slice(0, BOOK_MAX) : []).flatMap((e: unknown) => {
      const plan = cleanPlan(e, map),
        id = (e as { id?: unknown } | null)?.id;
      if (!plan || typeof id !== 'string' || !/^E\d{1,3}$/.test(id) || seen.has(id)) return [];
      seen.add(id);
      return [{ ...plan, id }];
    });
    this.maps.set(mapId, list);
    return list;
  }

  private save() {
    this.version++;
    for (const [id, list] of this.maps) this.raw[id] = list;
    try {
      this.store?.setItem(KEY, JSON.stringify({ maps: this.raw }));
    } catch {
      /* Speicher voll oder gesperrt: gilt dann bis zum Neuladen */
    }
  }

  list(mapId: string): NadeSpot[] {
    return this.entries(mapId).map(({ id, ...plan }) => planSpot(getMap(mapId), plan, id));
  }
  plan(mapId: string, id: string): NadePlan | null {
    const e = this.entries(mapId).find((o) => o.id === id);
    if (!e) return null;
    const { id: _, ...plan } = e;
    return plan;
  }

  /** Neue Wurfstelle; null = Liste voll oder unbrauchbar. Ohne Namen heißt sie nach ihrem Ziel */
  add(mapId: string, raw: NadePlan): NadeSpot | null {
    const map = getMap(mapId),
      list = this.entries(mapId);
    const plan = cleanPlan(raw, map);
    if (!plan || list.length >= BOOK_MAX) return null;
    let n = 1;
    while (list.some((e) => e.id === `E${n}`)) n++;
    const spot = planSpot(map, plan, `E${n}`);
    plan.name ||= cleanNadeName(spot.toName);
    list.push({ ...plan, id: spot.id });
    this.save();
    return { ...spot, name: plan.name };
  }

  rename(mapId: string, id: string, name: string) {
    const e = this.entries(mapId).find((o) => o.id === id),
      clean = cleanNadeName(name);
    if (!e || !clean || clean === e.name) return;
    e.name = clean;
    this.save();
  }
  remove(mapId: string, id: string) {
    const list = this.entries(mapId),
      i = list.findIndex((o) => o.id === id);
    if (i < 0) return;
    list.splice(i, 1);
    this.save();
  }
}

function safeStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

export const nadeBook = new NadeBook();
