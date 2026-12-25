import type * as THREE from 'three';
import {
  dirFromAngles,
  eyeHeight,
  planSpot,
  scoreThrow,
  spotsNear,
  throwPath,
  type CollisionWorld,
  type FlightPath,
  type GrenadeKind,
  type MapDef,
  type NadePlan,
  type NadePractice,
  type NadeSpot,
  type NadeThrow,
  type NadeWish,
  type SimEvent,
  type Vec3,
} from '@strike/shared';
import { nadeBook, type NadeBook } from '../nadeBook';
import type { HudStore, NadeHud } from './hudStore';
import type { Predictor } from './predict';
import { NadeOverlay } from './render/nadeOverlay';

interface FrameInfo {
  pred: Predictor;
  /** Kollision mit dem Stand der Tore, wie sie die Vorhersage kennt */
  world: CollisionWorld;
  /** Blickrichtung dieses Bildes */
  yaw: number;
  pitch: number;
  camera: THREE.Camera;
  /** Sekunden */
  time: number;
  w: number;
  h: number;
  show: boolean;
}

interface Shown {
  n: number;
  t: NadeThrow;
  path: FlightPath;
  at: number;
  hit: ReturnType<typeof scoreThrow>;
}

/** Rechenzeit für die Suche der Bot-Wurfstellen: höchstens so viel (ms) je Abstand (s), dann ruckelt kein Bild */
const SEARCH = { ms: 3, every: 1 / 64 };
/** So lange bleibt die Flugbahn eines Freundes stehen, nachdem die Granate gezündet hat (s) */
const FRIEND_KEEP = 6;
/** So viele geteilte Wurfstellen merkt sich die Übung */
const FRIEND_MAX = 24;
const NOTE_TIME = 5;

/**
 * Granatenübung im Browser: Anzeige, Tasten und Menü. Bot-Wurfstellen, Vorschau und Flugbahnen rechnet jeder Browser
 * selbst (`calc`); geworfen, gesprungen und aufgeräumt wird in der Simulation – der eigenen oder der des Hosts.
 */
export class NadeTrainer {
  private overlay: NadeOverlay;
  private line = true;
  private shownSpots = '';
  private sig = '';
  private state = '';
  private searchAt = 0;
  private count = 0;
  private last: Shown | null = null;
  private friend: (Shown & { name: string }) | null = null;
  /** Von Freunden geteilt, nur für diese Runde Übung */
  private shared: { id: string; plan: NadePlan; by: string }[] = [];
  private sharedN = 0;
  private note: { text: string; until: number } | null = null;
  private stateAt = 0;
  /** Zündpunkt der gezeigten Vorschau (Minikarte) */
  target: Vec3 | null = null;
  kind: GrenadeKind = 'smoke';
  spots: NadeSpot[] = [];

  constructor(
    private calc: NadePractice,
    private map: MapDef,
    private wish: (w: NadeWish) => boolean,
    private who: { me: () => number; name: (id: number) => string | undefined; others: () => boolean },
    private hud: HudStore,
    scene: THREE.Scene,
    private book: NadeBook = nadeBook,
  ) {
    this.overlay = new NadeOverlay(scene);
  }

  private floor(world: CollisionWorld, p: Vec3): number | null {
    const y = world.supportHeight(p.x, p.z, 0.05, p.y - 2.5, p.y + 0.3);
    return y > -Infinity ? y : null;
  }
  private say(text: string, time: number) {
    this.note = { text, until: time + NOTE_TIME };
  }

  /** Ereignisse der Simulation. Die Bahn wird sofort nachgerechnet: Danach können Scheiben auf ihr schon zerbrochen sein */
  event(e: SimEvent, world: CollisionWorld, time: number) {
    const mine = 'p' in e && e.p === this.who.me();
    if (e.e === 'thrown') {
      const path = throwPath(world, e.t);
      const s: Shown = { n: ++this.count, t: e.t, path, at: time, hit: mine ? scoreThrow(this.spots, e.t, path.end) : null };
      const floor = this.floor(world, path.end);
      if (mine) {
        this.last = s;
        this.overlay.setLast(e.t.kind, path, floor);
      } else {
        this.friend = { ...s, name: this.who.name(e.p) ?? 'Freund' };
        this.overlay.setFriend(e.t.kind, path, floor);
      }
    } else if (e.e === 'spot' && !mine) {
      const by = this.who.name(e.p) ?? 'Freund';
      const same = (a: NadePlan) => a.kind === e.s.kind && Math.hypot(a.from.x - e.s.from.x, a.from.z - e.s.from.z, a.land.x - e.s.land.x, a.land.z - e.s.land.z) < 0.3;
      this.shared = this.shared.filter((o) => !same(o.plan));
      this.shared.push({ id: `F${++this.sharedN}`, plan: e.s, by });
      if (this.shared.length > FRIEND_MAX) this.shared.shift();
      this.say(`${by} teilt eine Wurfstelle: ${e.s.name || planSpot(this.map, e.s, '').toName}`, time);
    }
  }

  frame(f: FrameInfo) {
    const { calc, overlay, last } = this,
      { pred, world, time } = f;
    overlay.group.visible = f.show;
    if (!f.show) return;
    if (!calc.spots && time > this.searchAt) {
      this.searchAt = time + SEARCH.every;
      calc.search(SEARCH.ms);
    }
    const lists = `${!!calc.spots}/${this.book.version}/${this.sharedN}/${this.shared.length}`;
    if (lists !== this.shownSpots) {
      this.shownSpots = lists;
      this.spots = [...(calc.spots ?? []), ...this.book.list(this.map.id), ...this.shared.map((o) => planSpot(this.map, o.plan, o.id, o.by))];
      overlay.setSpots(this.spots);
    }
    const g = pred.gun;
    const held: GrenadeKind | null = pred.alive && g.active === 4 && g.switchAt === 0 ? (g.grenades[Math.min(g.grenadeSel, g.grenades.length - 1)] ?? null) : null;

    // Vorschau: nur neu rechnen, wenn sich etwas geändert hat
    const { pos, vel, duck } = pred.move;
    const lob = g.pin === 2;
    const sig = held && this.line ? [held, lob, g.pin, f.yaw, f.pitch, pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, duck].join() : '';
    if (sig !== this.sig) {
      this.sig = sig;
      const path: FlightPath | null = sig ? calc.preview({ x: pos.x, y: pos.y + eyeHeight(duck), z: pos.z }, vel, held!, f.yaw, f.pitch, lob, world) : null;
      this.target = path?.end ?? null;
      this.kind = held ?? this.kind;
      overlay.setPreview(held ?? 'smoke', path, path && this.floor(world, path.end), g.pin !== 0, f.yaw);
    }
    if (this.friend && time > this.friend.at + this.friend.path.time + FRIEND_KEEP) {
      this.friend = null;
      overlay.setFriend('smoke', null, null);
    }

    // Wurfstelle, an der man steht: am liebsten eine für die Granate in der Hand, eigene vor denen der Bots
    const near = pred.alive ? spotsNear(this.spots, pos) : [];
    const best = near.filter((o) => o.kind === held);
    const spot = best.at(-1) ?? near.at(-1) ?? null;
    const c = f.camera.position;
    overlay.setAim({ x: c.x, y: c.y, z: c.z }, spot && spot.kind === held ? dirFromAngles(spot.yaw, spot.pitch) : null, spot?.kind ?? 'smoke');
    overlay.update(time, f.camera, f.w, f.h);

    // Ergebnis erst zeigen, wenn die Granate gezündet hat
    const landed = last && time >= last.at + last.path.time ? last : null;
    if (this.note && time > this.note.until) this.note = null;
    const state = [this.line, lists, held, spot?.id, last?.n, landed?.n, this.friend?.n, this.note?.text, this.who.others()].join();
    if (state === this.state && time < this.stateAt) return;
    this.state = state;
    this.stateAt = time + 1;
    const dist = (s: Shown) => Math.hypot(s.path.end.x - s.t.pos.x, s.path.end.z - s.t.pos.z);
    const hud: NadeHud = {
      line: this.line,
      searching: !calc.spots,
      spots: this.spots,
      held,
      near: spot,
      last: landed && { kind: landed.t.kind, stance: landed.t.stance, dist: dist(landed), time: landed.path.time, spot: landed.hit?.spot.id ?? null, miss: landed.hit?.miss ?? 0 },
      friend: this.friend && { name: this.friend.name, kind: this.friend.t.kind, dist: dist(this.friend) },
      canBack: !!last,
      canSave: !!last,
      canShare: this.who.others(),
      note: this.note?.text ?? null,
    };
    this.hud.patch({ nade: hud });
  }

  private planOf(id: string): NadePlan | null {
    const o = this.spots.find((x) => x.id === id);
    return o ? { name: o.name ?? '', kind: o.kind, lob: o.lob, stance: o.stance, from: o.from, yaw: o.yaw, pitch: o.pitch, land: o.land } : null;
  }
  go(id: string) {
    const s = this.planOf(id);
    return !!s && this.wish({ a: 'go', s });
  }
  back() {
    return !!this.last && this.wish({ a: 'back' });
  }
  clear() {
    this.wish({ a: 'clear' });
    this.last = null;
    this.overlay.setLast('smoke', null, null);
  }
  toggleLine() {
    this.line = !this.line;
  }

  /** Letzten Wurf als eigene Wurfstelle speichern */
  save(time: number): boolean {
    const { last } = this;
    if (!last) return false;
    const { kind, lob, stance, from, yaw, pitch } = last.t;
    const spot = this.book.add(this.map.id, { name: '', kind, lob, stance, from, yaw, pitch, land: last.path.end });
    this.say(spot ? `Gespeichert als ${spot.id}: ${spot.name}` : 'Kein Platz mehr: Lösche zuerst eine eigene Wurfstelle.', time);
    return !!spot;
  }
  /** Wurfstelle eines Freundes in die eigenen übernehmen */
  keep(id: string): boolean {
    const s = this.planOf(id);
    if (!s || !this.book.add(this.map.id, s)) return false;
    this.shared = this.shared.filter((o) => o.id !== id);
    return true;
  }
  share(id: string, time: number): boolean {
    const s = this.planOf(id);
    if (!s || !this.wish({ a: 'share', s })) return false;
    this.say(`Geteilt: ${s.name || id}`, time);
    return true;
  }
  rename(id: string, name: string) {
    this.book.rename(this.map.id, id, name);
  }
  remove(id: string) {
    this.book.remove(this.map.id, id);
  }
  dispose() {
    this.overlay.dispose();
  }
}
