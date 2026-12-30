/**
 * Runden mit festen Plätzen (seats.ts) gemeinsam beginnen: Wer lädt noch, wer will noch eine Nacht oder Schicht? Gleich auf
 * dem Server und beim Gastgeber im Browser. Zeiten in Millisekunden, Schlüssel = Verbindung.
 */
export const CROWD = {
  /** So lange wartet die Vorbereitung auf einen ladenden Mitspieler, auf den Rest einer Gruppe und insgesamt */
  load: 45_000,
  group: 25_000,
  cap: 75_000,
  /** Nach der ersten Zusage beginnt die nächste Runde spätestens nach … (vorher, sobald alle zugesagt haben) */
  again: 20_000,
  /** So lange bleibt das Ergebnis mindestens stehen */
  result: 3_000,
  /** Will niemand mehr, schließt die Runde · Wer nur noch das Ergebnis ansieht, macht irgendwann Platz */
  empty: 150_000,
  out: 300_000,
} as const;

interface Guest {
  since: number;
  ready: boolean;
  again: boolean;
  /** spielt in dieser Runde nicht mit (sieht noch das Ergebnis der letzten) seit */
  out: number;
  group?: string;
  /** leitet seine Gruppe */
  chief?: boolean;
}
/** Stand der Zusagen: Zahl, von wie vielen, Restzeit in s */
export interface AgainState {
  n: number;
  of: number;
  left: number;
  /** SPERRSTUNDE: Lage der nächsten Nacht (NIGHTS) */
  night?: number;
  /** LETZTE SCHICHT: Stufe der nächsten Schicht; wählt, wer am längsten hier ist (`lead`: Name, `me`: der Empfänger selbst) */
  tier?: number;
  lead?: string;
  me?: boolean;
  /** Die Runde läuft schon ohne den Empfänger; ein Klick setzt ihn auf einen freien Platz (`full`: gerade keiner frei) */
  live?: boolean;
  full?: boolean;
}
/** Client: Zusage; mit `go: false` nur die Stufe der nächsten Schicht wählen */
export interface AgainWish {
  tier?: number;
  go?: boolean;
}

export class Crowd {
  private readonly guests = new Map<string, Guest>();
  private groups = new Map<string, { size: number; got: Set<string>; until: number }>();
  private first = 0;
  private endedAt = 0;
  private againAt = 0;

  /** Beitritt; `group`: Freunde, die gemeinsam kommen */
  join(key: string, now: number, group?: { id: string; size: number; lead?: boolean }) {
    this.first ||= now;
    this.guests.set(key, { since: now, ready: false, again: !!this.endedAt, out: 0, group: group?.id, chief: group?.lead });
    if (this.endedAt) this.againAt ||= now;
    if (!group || group.size < 2) return;
    let g = this.groups.get(group.id);
    if (!g) this.groups.set(group.id, (g = { size: group.size, got: new Set(), until: now + CROWD.group }));
    g.got.add(key);
  }
  leave(key: string) {
    this.guests.delete(key);
  }
  /** Hat fertig geladen */
  ready(key: string) {
    const g = this.guests.get(key);
    if (g) g.ready = true;
  }
  /** Wer am längsten hier ist und mitspielt; kam er mit einer Gruppe, spricht deren Leiter */
  get lead(): string | undefined {
    const here = [...this.guests].filter(([, g]) => !g.out),
      first = here[0];
    return (first?.[1].group && here.find(([, g]) => g.chief && g.group === first[1].group)?.[0]) || first?.[0];
  }
  isOut(key: string) {
    return !!this.guests.get(key)?.out;
  }
  /** Wer nur noch das Ergebnis ansieht und das schon sehr lange */
  stale(key: string, now: number) {
    const g = this.guests.get(key);
    return !!g?.out && now - g.out > CROWD.out;
  }

  /** So viele fehlen noch, bevor die Vorbereitung weiterläuft */
  waiting(now: number): number {
    if (this.endedAt) return 0;
    if (!this.first) return 1;
    if (now - this.first > CROWD.cap) return 0;
    let n = 0;
    for (const g of this.guests.values()) if (!g.ready && !g.out && now - g.since < CROWD.load) n++;
    for (const g of this.groups.values()) if (now < g.until) n += Math.max(0, g.size - g.got.size);
    return n;
  }

  end(now: number) {
    this.endedAt = now;
    this.againAt = 0;
    for (const g of this.guests.values()) g.again = false;
  }
  /** Zusage für die nächste Runde. false = Es läuft schon eine: Der Aufrufer sucht einen Platz darin */
  again(key: string, now: number): boolean {
    const g = this.guests.get(key);
    if (!g || !this.endedAt) return false;
    g.again = true;
    this.againAt ||= now;
    return true;
  }
  /** Sitzt nach einer Pause wieder mit am Tisch */
  back(key: string, now: number) {
    const g = this.guests.get(key);
    if (g) Object.assign(g, { out: 0, ready: false, since: now });
  }

  view(now: number): AgainState | null {
    if (!this.endedAt) return null;
    const all = [...this.guests.values()];
    return { n: all.filter((g) => g.again).length, of: all.length, left: this.againAt ? Math.max(0, Math.ceil((this.againAt + CROWD.again - now) / 1000)) : 0 };
  }
  /** Wer in der nächsten Runde mitspielt, sobald sie beginnen soll; `[]` = niemand will mehr */
  next(now: number): string[] | null {
    if (!this.endedAt || now - this.endedAt < CROWD.result) return null;
    const yes = [...this.guests].filter(([, g]) => g.again).map(([k]) => k);
    if (!yes.length) return now - this.endedAt > CROWD.empty ? [] : null;
    return yes.length === this.guests.size || now - this.againAt >= CROWD.again ? yes : null;
  }
  start(keys: readonly string[], now: number) {
    this.first = now;
    this.endedAt = this.againAt = 0;
    this.groups.clear();
    // Alle bauen die Karte neu auf und melden sich danach wieder bereit
    for (const [k, g] of this.guests) Object.assign(g, { again: false, ready: false, since: now, out: keys.includes(k) ? 0 : now });
  }
}
