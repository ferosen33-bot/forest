import * as THREE from 'three';
import { EMOTES, dirFromAngles, type CollisionWorld, type HubDef, type HubStation, type MapDef, type SimEvent, type Vec3 } from '@strike/shared';

/** Abstand der Kamera zur eigenen Figur (m); unter `FIRST` sieht man durch deren Augen */
const NEAR = 0,
  FAR = 6.5,
  FIRST = 0.9,
  START = 3.6;
const BEST = 'strike.strecke.v1';

export interface HubRun {
  /** zuletzt passiertes Tor und Zahl der Tore nach dem Start */
  k: number;
  of: number;
  /** Beginn (performance.now, s) */
  t0: number;
  /** Zeit vom Server, sobald das Ziel erreicht ist */
  done: number | null;
}

/** Was das HUD der Basis zeigt */
export interface HubView {
  /** Station, vor der man steht */
  at: HubStation | null;
  /** Person, die man ansprechen kann, und die, mit der man spricht (cast.ts) */
  who: string | null;
  talk: string | null;
  /** Ein Bildschirm liegt über der Szene */
  open: boolean;
  /** Gesten-Auswahl offen */
  emotes: boolean;
  run: HubRun | null;
  /** eigene Bestzeit auf der Sprungstrecke (s) */
  best: number | null;
  /** echte Spieler auf dieser Insel, man selbst eingeschlossen */
  people: number;
}

export const newHubView = (): HubView => ({ at: null, who: null, talk: null, open: false, emotes: false, run: null, best: readBest(), people: 1 });

function readBest(): number | null {
  try {
    const v = Number(localStorage.getItem(BEST));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Ort im Bezugssystem einer Station: x = seitlich, z = Abstand vor der Vorderseite */
export function stationLocal(s: Pick<HubStation, 'pos' | 'yaw'>, p: Vec3): { x: number; y: number; z: number } {
  const dx = p.x - s.pos.x,
    dz = p.z - s.pos.z,
    c = Math.cos(s.yaw),
    n = Math.sin(s.yaw);
  return { x: dx * c - dz * n, y: p.y - s.pos.y, z: dx * n + dz * c };
}

/** Station, in deren Bereich jemand steht (die nächste, falls sich Bereiche überlappen) */
export function stationAt(hub: Pick<HubDef, 'stations'>, p: Vec3): HubStation | null {
  let best: HubStation | null = null,
    d = Infinity;
  for (const s of hub.stations) {
    const l = stationLocal(s, p);
    if (Math.abs(l.x) > s.reach[0] || Math.abs(l.z) > s.reach[1] || Math.abs(l.y) > 1.6) continue;
    const q = Math.hypot(l.x / s.reach[0], l.z / s.reach[1]);
    if (q < d) (d = q), (best = s);
  }
  return best;
}

/**
 * Basis im Client: Kamera hinter der eigenen Figur, Blickrichtung aller Figuren (alle laufen immer vorwärts), Stationen
 * und Sprungstrecke. Laufen und Springen rechnet wie überall die Vorhersage.
 */
export class HubPlay {
  view = newHubView();
  /** gewünschter und gerade möglicher Kameraabstand */
  private want = START;
  private dist = START;
  private side = 1;
  private readonly hub: HubDef;
  private heading = new Map<number, number>();
  /** Tor, durch das man eben gegangen ist: öffnet erst wieder, wenn man seinen Bereich verlassen hat */
  private latch = '';
  onStation: (s: HubStation) => void = () => {};
  /** Benutzen-Taste vor einer Person */
  onTalk: (who: string) => void = () => {};
  /** Wer in Rufweite steht (hubFolk.ts) */
  folk: (p: Vec3, busy: boolean) => string | null = () => null;
  /** Neue Bestzeit auf der Sprungstrecke */
  onBest: (t: number) => void = () => {};

  constructor(
    map: MapDef,
    private world: CollisionWorld,
  ) {
    this.hub = map.hub!;
  }

  /** Mausrad: heran bis in die eigenen Augen, heraus bis zur Übersicht */
  zoom(dir: number) {
    const w = this.want;
    this.want = dir < 0 ? (w <= 1.6 ? NEAR : w - 0.6) : w < 1.6 ? 1.6 : Math.min(FAR, w + 0.6);
  }
  get first() {
    return this.want < FIRST;
  }

  /** Kamera über der rechten Schulter, Wände halten sie auf */
  camera(head: THREE.Vector3, yaw: number, pitch: number, dt: number): THREE.Vector3 {
    if (this.first) {
      this.dist = 0;
      return head;
    }
    const f = dirFromAngles(yaw, pitch);
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const reach = (o: THREE.Vector3, d: THREE.Vector3, len: number, pad: number) => {
      const h = this.world.raycast(o, d, len + pad);
      return h ? Math.max(0, h.t - pad) : len;
    };
    // Drehpunkt neben dem Kopf; steht rechts eine Wand, rückt er an den Kopf heran
    const shoulder = 0.42 * Math.min(1, this.dist / 2.4);
    this.side += (reach(head, right, shoulder, 0.22) - this.side) * Math.min(1, dt * 12);
    const pivot = head.clone().addScaledVector(right, Math.min(this.side, shoulder)).add(new THREE.Vector3(0, 0.12, 0));
    const back = new THREE.Vector3(-f.x, -f.y, -f.z);
    const up = new THREE.Vector3().crossVectors(right, back).normalize();
    // Mitte und vier Ecken des Bildes: Die Kamera streift keine Kante
    let free = this.want;
    for (const [x, y] of [[0, 0], [0.2, 0.12], [-0.2, 0.12], [0.2, -0.12], [-0.2, -0.12]]) free = Math.min(free, reach(pivot.clone().addScaledVector(right, x).addScaledVector(up, y), back, this.want, 0.2));
    this.dist = free < this.dist ? free : this.dist + (free - this.dist) * (1 - Math.exp(-6 * dt));
    return pivot.addScaledVector(back, this.dist);
  }

  /** Blickrichtung einer Figur: dorthin, wohin sie läuft; im Stand bleibt sie stehen */
  facing(id: number, vx: number, vz: number, yaw: number, dt: number): number {
    let h = this.heading.get(id) ?? yaw;
    if (Math.hypot(vx, vz) > 0.5) h += turn(h, Math.atan2(-vx, -vz)) * (1 - Math.exp(-13 * dt));
    this.heading.set(id, h);
    return h;
  }
  /** Eigene Figur nach einer Schnellreise ausrichten */
  face(id: number, yaw: number) {
    this.heading.set(id, yaw);
  }
  forget(ids: ReadonlySet<number>) {
    for (const id of this.heading.keys()) if (!ids.has(id)) this.heading.delete(id);
  }

  private set(p: Partial<HubView>) {
    this.view = { ...this.view, ...p };
  }

  /** Jeden Tick: Station suchen, Tor durchschritten? Stoppuhr am Start zurücksetzen */
  walk(p: Vec3, onGround: boolean, now: number) {
    const s = stationAt(this.hub, p);
    const who = this.folk(p, !!s);
    if (s !== this.view.at || who !== this.view.who) this.set({ at: s, who });
    if (this.latch && s?.id !== this.latch) this.latch = '';
    if (s?.gate && !this.latch && !this.view.open && stationLocal(s, p).z < 0.45) {
      this.latch = s.id;
      this.onStation(s);
    }
    const g = this.hub.course.gates[0];
    if (onGround && p.x >= g.min.x && p.x <= g.max.x && p.y >= g.min.y && p.y <= g.max.y && p.z >= g.min.z && p.z <= g.max.z) this.set({ run: { k: 0, of: this.hub.course.gates.length - 1, t0: now, done: null } });
    const r = this.view.run;
    // Ergebnis steht noch einen Moment, ein abgebrochener Lauf verschwindet
    if (r && ((r.done !== null && now - r.t0 - r.done > 8) || (r.done === null && now - r.t0 > 240))) this.set({ run: null });
  }

  /** Benutzen-Taste */
  use() {
    const s = this.view.at;
    if (this.view.who && !this.view.open) return this.onTalk(this.view.who);
    if (!s || this.view.open) return;
    this.latch = s.id;
    this.onStation(s);
  }

  open(on: boolean) {
    this.set({ open: on, emotes: false, talk: null });
  }
  talk(who: string) {
    this.set({ open: true, emotes: false, talk: who });
  }
  emotes(on: boolean) {
    this.set({ emotes: on });
  }
  people(n: number) {
    if (n !== this.view.people) this.set({ people: n });
  }

  /** Wer ins Wasser fällt oder abreist, läuft die Strecke von vorn */
  abort() {
    if (this.view.run && this.view.run.done === null) this.set({ run: null });
  }

  course(e: Extract<SimEvent, { e: 'course' }>, now: number) {
    const last = e.k >= e.of;
    this.set({ run: { k: e.k, of: e.of, t0: now - e.t, done: last ? e.t : null } });
    if (!last || (this.view.best !== null && e.t >= this.view.best)) return false;
    this.set({ best: e.t });
    try {
      localStorage.setItem(BEST, String(e.t));
    } catch {
      /* ohne Speicher gilt die Bestzeit bis zum Neuladen */
    }
    this.onBest(e.t);
    return true;
  }
}

export const emoteAt = (n: number) => EMOTES[n - 1];
