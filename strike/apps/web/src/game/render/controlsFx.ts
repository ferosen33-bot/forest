import * as THREE from 'three';
import { CONTROLS, darkOff, gateClosing, gateHalted, gateHurt, gateStep, gateTiming, mistReady, type ControlSnap, type GateDef, type MapDef, type SwitchDef, type Vec3 } from '@strike/shared';
import type { Col, PlaceKit } from './placeKit';
import { IRON, STEEL } from './placeBits';
import { softPulse } from './holo';
import { controlSign, type ControlSign } from './controlSigns';
import { Veil } from './veil';

/**
 * Schaltbare Anlagen (sim/controls.ts) im Bild: Schotts und Schleusentüren aus je zwei zweiteiligen Flügeln, Rolltor
 * aus Lamellen, Vorhänge aus Stoff, Ampelleisten im Rahmen, Schaltkästen mit Leuchttaster, Notleuchten, Düsen der
 * Bewässerung. Rolltore auf Zombie-Maps beulen sich unter den Schlägen und fallen am Ende um. Der Stand kommt aus dem Snapshot; alles fährt zwischen den Stufen gleichmäßig weiter.
 */

const OPEN = new THREE.Color(0x3affa0),
  SHUT = new THREE.Color(0xff3a24),
  MOVE = new THREE.Color(0xffb020),
  WAIT = new THREE.Color(0x2a6cff),
  EMERGENCY = new THREE.Color(0xff7a2e);

/** Verzinktes Leitungsrohr */
const PIPE = 0x8b9298;

interface Gate {
  def: GateDef;
  /** 0 offen … 1 zu */
  at: number;
  /** vorderes und hinteres Blatt je Seite (Schott), Panzer (Rolltor) oder Stoff (Vorhang) */
  panels: { o: THREE.Object3D; side: 0 | 1; front: boolean }[];
  roll?: THREE.Object3D;
  wreck?: Wreck;
  veil?: Veil;
  lamp: THREE.MeshBasicMaterial;
}

const FLOOR_LIFT = 0.012;
/** Überlappung der beiden Blätter (m) */
const LAP = 0.06;

export class ControlsFx {
  readonly group = new THREE.Group();
  private readonly gates: Gate[] = [];
  private readonly mists: { lamp: THREE.MeshBasicMaterial }[] = [];
  private readonly darks: { lamp: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial }[] = [];
  private readonly own: { dispose(): void }[] = [];
  private ct: ControlSnap | undefined;

  constructor(
    private readonly map: Pick<MapDef, 'gates' | 'mists' | 'darks'>,
    private readonly kit: () => PlaceKit,
  ) {
    this.group.name = 'controls';
    for (const g of map.gates ?? []) this.gates.push(this.gate(g));
    for (const m of map.mists ?? []) {
      const lamp = this.lamp();
      for (const s of m.switches) this.box(s, 'mist', lamp);
      this.still((k) => m.nozzles.forEach((p) => nozzle(k, p.x, p.y, p.z)));
      this.mists.push({ lamp });
    }
    for (const d of map.darks ?? []) {
      const lamp = this.lamp(),
        glow = this.lamp();
      for (const s of d.switches) this.box(s, 'light', lamp);
      this.still((k) => d.lamps.forEach((l) => bulkhead(k, l.pos, l.yaw)));
      for (const l of d.lamps) this.light(glow, 0.15, 0, 0.03, l.pos.x + Math.sin(l.yaw) * 0.075, l.pos.y, l.pos.z + Math.cos(l.yaw) * 0.075, l.yaw, true);
      this.darks.push({ lamp, glow });
    }
  }

  private lamp() {
    const m = new THREE.MeshBasicMaterial({ color: OPEN });
    this.own.push(m);
    return m;
  }

  private draw(f: (k: PlaceKit) => void, moving: boolean): THREE.Group {
    const k = this.kit().place(0, 0, 0);
    f(k);
    const r = k.build();
    const g = r?.group ?? new THREE.Group();
    this.own.push(...(r?.geometries ?? []));
    g.traverse((o) => (o.userData.dynamic = moving));
    return g;
  }
  private still(f: (k: PlaceKit) => void) {
    this.group.add(this.draw(f, false));
  }

  private light(lamp: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, yaw: number, cyl = false) {
    const g = cyl ? new THREE.CylinderGeometry(w / 2, w / 2, d, 20).rotateX(Math.PI / 2) : new THREE.BoxGeometry(w, h, d);
    this.own.push(g);
    const m = new THREE.Mesh(g, lamp);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    m.userData.dynamic = m.userData.noShadow = true;
    this.group.add(m);
    return m;
  }

  /** Schaltkasten: `pos` ist die Mitte des Kastens, die Wand liegt dahinter */
  private box(s: SwitchDef, kind: ControlSign, lamp: THREE.MeshBasicMaterial, gate?: GateDef) {
    const reach = gate ? toFrame(s, gate) : 0;
    const danger = kind !== 'mist' && kind !== 'light' && kind !== 'veil';
    const body: Col = danger ? 0xf2b21e : kind === 'light' ? 0x4a5a70 : kind === 'veil' ? 0x7a5a38 : 0xe6ece9;
    this.still((k) => {
      k.place(s.pos.x, s.pos.y, s.pos.z, s.yaw);
      k.box('plain', 0, -0.22, -0.03, 0.34, 0.46, 0.05, IRON);
      k.box('gloss', 0, -0.19, 0.02, 0.27, 0.38, 0.08, body);
      if (danger) for (const y of [-0.185, 0.155]) for (let i = 0; i < 5; i++) k.box('plain', -0.108 + i * 0.054, y, 0.061, 0.026, 0.03, 0.003, 0x141414);
      k.cyl('chrome', 0, 0, 0.066, 0.078, 0.078, 0.02, STEEL, 0.8, 20, 'z');
      for (const x of [-0.115, 0.115]) for (const y of [-0.17, 0.17]) k.cyl('chrome', x, y, 0.062, 0.008, 0.008, 0.006, STEEL, 0.7, 8, 'z');
      wiring(k, reach);
      k.box('plain', 0, 0.315, -0.006, 0.65, 0.21, 0.014, IRON);
    });
    const sin = Math.sin(s.yaw),
      cos = Math.cos(s.yaw);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.196), controlSign(kind));
    this.own.push(sign.geometry);
    sign.position.set(s.pos.x + sin * 0.012, s.pos.y + 0.42, s.pos.z + cos * 0.012);
    sign.rotation.y = s.yaw;
    this.group.add(sign);
    this.light(lamp, 0.12, 0, 0.036, s.pos.x + sin * 0.084, s.pos.y, s.pos.z + cos * 0.084, s.yaw, true);
  }

  private gate(def: GateDef): Gate {
    if (def.kind === 'roll') return this.rollGate(def);
    if (def.kind === 'veil') return this.curtain(def);
    const half = (def.a1 - def.a0) / 2,
      w = half / 2,
      h = def.y1 - def.y0 - FLOOR_LIFT,
      along = def.axis === 'x' ? 0 : Math.PI / 2,
      mid = (def.a0 + def.a1) / 2;
    const lamp = this.lamp();
    const put = (o: THREE.Object3D, a: number, y: number, c: number) => (def.axis === 'x' ? o.position.set(a, y, def.c + c) : o.position.set(def.c + c, y, a));
    const panels: Gate['panels'] = [];
    for (const side of [0, 1] as const)
      for (const front of [true, false]) {
        const inner = side ? -1 : 1; // zur Mitte der Öffnung
        const g = this.draw((k) => leaf(k, front ? w : w + LAP, h, 0.13, inner, front), true);
        g.rotation.y = along ? -along : 0;
        put(g, 0, def.y0 + FLOOR_LIFT, front ? 0.07 : -0.07);
        this.group.add(g);
        panels.push({ o: g, side, front });
      }
    // Rahmen: Laufschiene im Boden, Ampelleisten im Sturz auf beiden Seiten
    this.still((k) => {
      if (def.axis === 'x') k.box('blech', mid, def.y0, def.c, half * 2, 0.008, def.t + 0.06, 0x8b9692);
      else k.box('blech', def.c, def.y0, mid, def.t + 0.06, 0.008, half * 2, 0x8b9692);
      for (const s of [-1, 1]) {
        const c = s * 0.4;
        if (def.axis === 'x') k.box('blech', mid, def.y1 + 0.1, def.c + c, half * 2 - 0.1, 0.2, 0.1, 0x2e3a36);
        else k.box('blech', def.c + c, def.y1 + 0.1, mid, 0.1, 0.2, half * 2 - 0.1, 0x2e3a36);
      }
    });
    for (const s of [-1, 1]) put(this.light(lamp, half * 2 - 0.4, 0.075, 0.02, 0, 0, 0, along), mid, def.y1 + 0.2, s * 0.456);
    for (const s of def.switches) this.box(s, def.lock ? 'lock' : 'gate', lamp, def);
    const gate = { def, at: 0, panels, lamp };
    this.pose(gate);
    return gate;
  }

  /** Rolltor: Panzer aus Lamellen, der im Sturz verschwindet, Führungsschienen, Wellenkasten und Ampel auf beiden Seiten */
  private rollGate(def: GateDef): Gate {
    const w = def.a1 - def.a0,
      h = def.y1 - def.y0,
      mid = (def.a0 + def.a1) / 2,
      x = def.axis === 'x';
    const lamp = this.lamp();
    const roll = this.draw((k) => slats(k, w, h - FLOOR_LIFT, def.t, def.hp ? Math.round(w / 0.42) : 1), true);
    if (!x) roll.rotation.y = -Math.PI / 2;
    this.group.add(roll);
    let wreck: Wreck | undefined;
    if (def.hp) {
      const stub = this.draw((k) => {
        k.place(x ? mid : def.c, def.y1 - 0.42, x ? def.c : mid, x ? 0 : -Math.PI / 2);
        for (let i = 0; i < 9; i++) k.box('blech', -w / 2 + ((i + 0.5) * w) / 9, 0.02 + ((i * 7) % 5) * 0.045, 0, w / 9 - 0.015, 0.4 - ((i * 7) % 5) * 0.045, def.t * 0.7, 0x8b959b, 1, [0.1 * ((i % 3) - 1), 0, 0]);
      }, true);
      stub.visible = false;
      this.group.add(stub);
      // eigene +Z-Achse des Torblatts in der Welt: axis 'x' → +z, axis 'z' → −x
      wreck = new Wreck(roll, stub, w, h, (def.push ?? 1) * (x ? 1 : -1));
    }
    this.still((k) => {
      k.place(x ? mid : def.c, def.y0, x ? def.c : mid, x ? 0 : -Math.PI / 2);
      for (const s of [-1, 1]) {
        // U-Schienen in den Laibungen
        for (const z of [-0.13, 0.13]) k.box('blech', s * (w / 2 - 0.05), 0, z, 0.1, h, 0.05, 0x6b7378);
        // Wellenkasten über der Öffnung, darunter die Ampel
        k.box('blech', 0, h + 0.14, s * 0.62, w + 0.5, 0.52, 0.3, 0x4a5358);
        k.box('blech', 0, h + 0.62, s * 0.62, w + 0.54, 0.05, 0.34, 0x31383c);
        for (const e of [-1, 1]) k.box('blech', e * (w / 2 + 0.27), h + 0.1, s * 0.62, 0.05, 0.6, 0.36, 0x31383c);
        k.box('gloss', 0, h + 0.3, s * 0.775, w * 0.5, 0.16, 0.012, 0xf2b21e);
        for (let i = 0; i * 0.22 < w * 0.5 - 0.1; i++) k.box('plain', -w * 0.25 + 0.11 + i * 0.22, h + 0.3, s * 0.783, 0.1, 0.16, 0.004, 0x151515);
      }
      // Motor seitlich am Kasten
      k.cyl('blech', w / 2 + 0.36, h + 0.42, 0.62, 0.13, 0.13, 0.34, 0x2d6a8a, 1, 16, 'x');
    });
    for (const s of [-1, 1]) this.light(lamp, w - 0.5, 0.06, 0.03, x ? mid : def.c + s * 0.62, def.y1 + 0.11, x ? def.c + s * 0.62 : mid, x ? 0 : Math.PI / 2);
    for (const s of def.switches) this.box(s, 'roll', lamp, def);
    const g: Gate = { def, at: 0, panels: [], roll, wreck, lamp };
    this.pose(g);
    return g;
  }

  private curtain(def: GateDef): Gate {
    const lamp = this.lamp();
    const veil = new Veil(def);
    this.group.add(veil.group);
    this.own.push(veil);
    const w = def.a1 - def.a0,
      mid = (def.a0 + def.a1) / 2,
      x = def.axis === 'x';
    this.still((k) => {
      k.place(x ? mid : def.c, def.y0, x ? def.c : mid, x ? 0 : -Math.PI / 2);
      const y = def.y1 - def.y0 - 0.12;
      k.cyl('chrome', 0, y, 0, 0.03, 0.03, w, 0x9a7a45, 0.7, 12, 'x');
      for (const s of [-1, 1]) {
        k.cyl('blech', s * (w / 2 - 0.03), y, 0, 0.075, 0.075, 0.05, 0x5a4a35, 1, 14, 'x');
        k.box('blech', s * w * 0.25, y, 0, 0.03, 0.14, 0.05, 0x5a4a35);
      }
    });
    for (const s of def.switches) this.box(s, 'veil', lamp, def);
    const g: Gate = { def, at: 0, panels: [], veil, lamp };
    this.pose(g);
    return g;
  }

  /** Vorderes Blatt fährt den ganzen Weg, das hintere bleibt auf halber Strecke stehen und deckt die Hälfte an der Laibung */
  private pose(g: Gate) {
    if (g.veil) return void (g.veil.width = g.at);
    if (g.roll) {
      const { axis, a0, a1, c, y0, y1 } = g.def,
        y = y1 - Math.max(0.03, g.at) * (y1 - y0) + FLOOR_LIFT * g.at,
        mid = (a0 + a1) / 2;
      g.roll.position.set(axis === 'x' ? mid : c, y, axis === 'x' ? c : mid);
      g.wreck?.pose(y - y0);
      return;
    }
    const { a0, a1, axis } = g.def,
      half = (a1 - a0) / 2,
      w = half / 2;
    for (const p of g.panels) {
      const edge = Math.max(0.03, p.front ? g.at * half : Math.min(g.at * half, w));
      // das hintere Blatt reicht ein Stück hinter das vordere, sonst fällt an der Naht Licht durch
      const lap = p.front ? 0 : LAP / 2;
      const a = p.side ? a1 - edge + w / 2 - lap : a0 + edge - w / 2 + lap;
      if (axis === 'x') p.o.position.x = a;
      else p.o.position.z = a;
    }
  }

  sync(ct: ControlSnap | undefined) {
    this.ct = ct;
  }

  /** `tick`: laufender Server-Takt (für die Bereitschaft der Bewässerung); `bodies`: wer Vorhänge bewegt */
  update(t: number, dt: number, tick: number, bodies: Iterable<Vec3> = []) {
    this.gates.forEach((g, i) => {
      const v = this.ct?.[i],
        hurt = gateHurt(v),
        // durchbrochen: das Blatt liegt am Boden, statt wieder nach oben zu fahren
        goal = hurt === 1 ? 1 : gateStep(v) / CONTROLS.steps,
        gap = goal - g.at;
      if (gap) {
        const speed = (1 / (CONTROLS.steps * gateTiming(g.def).stepTime)) * Math.max(1, Math.abs(gap) * CONTROLS.steps);
        // Sprung (neue Runde, Wiedergabe vorgespult): nicht hinterherfahren
        g.at = Math.abs(gap) > 0.7 ? goal : g.at + Math.sign(gap) * Math.min(Math.abs(gap), speed * dt);
        this.pose(g);
      }
      g.veil?.update(t, dt, bodies);
      if (g.wreck?.update(hurt, t, dt)) this.pose(g);
      if (hurt === 1) return void g.lamp.color.copy(SHUT).multiplyScalar(Math.sin(t * 23) + Math.sin(t * 7.3) > 0.9 ? 1.6 : 0.12);
      const goalStep = gateClosing(v) ? CONTROLS.steps : 0;
      if (gateHalted(v)) g.lamp.color.copy(MOVE).multiplyScalar(1.6);
      else if (gateStep(v) !== goalStep || Math.abs(g.at - goalStep / CONTROLS.steps) > 0.02) g.lamp.color.copy(MOVE).multiplyScalar(0.5 + 1.9 * softPulse(t * 9));
      else g.lamp.color.copy(goalStep ? SHUT : OPEN).multiplyScalar(goalStep ? 2 : 1.5);
    });
    this.mists.forEach((m, i) => {
      const left = (mistReady(this.map, this.ct, i) - tick) / 64;
      if (left <= 0) m.lamp.color.copy(OPEN).multiplyScalar(1.5);
      else if (left > CONTROLS.mistPause - CONTROLS.mistTime) m.lamp.color.copy(WAIT).multiplyScalar(0.8 + 1.6 * softPulse(t * 4));
      else m.lamp.color.copy(WAIT).multiplyScalar(0.35);
    });
    this.darks.forEach((d, i) => {
      const off = darkOff(this.map, this.ct, i);
      d.lamp.color.copy(off ? SHUT : OPEN).multiplyScalar(off ? 2 : 1.5);
      d.glow.color.copy(EMERGENCY).multiplyScalar(off ? 3.2 : 0.7);
    });
  }

  dispose() {
    for (const o of this.own) o.dispose();
    this.group.removeFromParent();
  }
}

/** Ein Blatt des Schotts, Mitte unten im Ursprung, Breite entlang x; `inner` = Richtung zur Mitte der Öffnung */
function leaf(k: PlaceKit, w: number, h: number, d: number, inner: number, front: boolean) {
  k.box('blech', 0, 0, 0, w, h, d * 0.72, 0xdfe6e2);
  // Rahmenprofil und Querrippen
  for (const y of [0, h - 0.16]) k.box('blech', 0, y, 0, w, 0.16, d, 0x56625d);
  for (const y of [0.86, 1.04, 2.34, 2.52]) k.box('blech', 0, y, 0, w - 0.02, 0.05, d * 0.9, 0xaeb9b4);
  k.box('blech', -inner * (w / 2 - 0.05), 0, 0, 0.1, h, d, 0x56625d);
  // Lichtband in Brusthöhe, darin dunkles Glas
  k.box('gloss', 0, 1.42, 0, w - 0.34, 0.56, d * 0.78, 0x0f1c19);
  for (const s of [-1, 1]) {
    k.box('chrome', 0, 1.39, s * d * 0.38, w - 0.3, 0.03, 0.012, STEEL, 0.8);
    k.box('chrome', 0, 1.98, s * d * 0.38, w - 0.3, 0.03, 0.012, STEEL, 0.8);
  }
  if (!front) return;
  // Schließkante: gelb-schwarz, Gummidichtung
  const x = inner * (w / 2 - 0.09);
  k.box('gloss', x, 0, 0, 0.18, h, d * 1.02, 0xf2b21e);
  for (let y = 0.1, i = 0; y < h - 0.2; y += 0.24, i++) k.box('plain', x, y, 0, 0.182, 0.12, d * 1.03, 0x151515);
  k.box('plain', inner * (w / 2 - 0.006), 0, 0, 0.024, h, d * 0.7, 0x0c0c0c);
}

/**
 * Schaden an einem Rolltor: Beulen im Panzer wachsen mit jeder Stufe, jede neue lässt ihn scheppern; am Ende reißt er aus
 * den Schienen und fällt um, oben bleibt ein Rest hängen.
 */
class Wreck {
  private hurt = 0;
  /** Sekunden seit dem Durchbruch, −1 = steht noch */
  private fell = -1;
  private rattle = 0;
  private readonly parts: { pos: THREE.BufferAttribute; rest: Float32Array; geo: THREE.BufferGeometry }[] = [];
  /** Dreiecke von unten nach oben sortiert, dazu ihre Unterkanten: Was im Kasten aufgewickelt ist, wird nicht gezeichnet */
  private readonly rows: { geo: THREE.BufferGeometry; y: Float32Array }[] = [];

  constructor(
    private readonly roll: THREE.Object3D,
    private readonly stub: THREE.Object3D,
    private readonly w: number,
    private readonly h: number,
    private readonly side: number,
  ) {
    roll.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const geo = o.geometry as THREE.BufferGeometry,
        pos = geo.getAttribute('position') as THREE.BufferAttribute;
      this.parts.push({ geo, pos, rest: (pos.array as Float32Array).slice() });
      // keine Bodenschicht (Laub, Sand, Schnee) auf dem Torblatt, wenn es am Boden liegt (textures.ts, vWExt)
      geo.setAttribute('wext', new THREE.Float32BufferAttribute(Float32Array.from({ length: pos.count * 2 }, (_, i) => (i % 2 ? -9 : 0)), 2));
      const tri = geo.index ? Array.from(geo.index.array) : Array.from({ length: pos.count }, (_, i) => i),
        low = (t: number) => Math.min(pos.getY(tri[t * 3]), pos.getY(tri[t * 3 + 1]), pos.getY(tri[t * 3 + 2])),
        order = Array.from({ length: tri.length / 3 }, (_, t) => ({ t, y: low(t) })).sort((a, b) => a.y - b.y);
      geo.setIndex(order.flatMap(({ t }) => tri.slice(t * 3, t * 3 + 3)));
      this.rows.push({ geo, y: Float32Array.from(order, (o) => o.y) });
    });
  }

  /** Beulen: feste Stellen, damit alle dasselbe sehen; am Rand halten die Schienen */
  private bend(amount: number) {
    const { w, h, side } = this;
    for (const { geo, pos, rest } of this.parts) {
      for (let i = 0; i < pos.count; i++) {
        const x = rest[i * 3],
          y = rest[i * 3 + 1],
          z = rest[i * 3 + 2];
        let d = 0.16 * Math.sin(Math.max(0, Math.min(1, y / h)) * Math.PI) * (1 - (2 * x) ** 2 / (w * w));
        for (const [px, py, r, a] of DENTS) d += a * Math.exp(-(((x - px * w) / r) ** 2 + ((y - py * h) / (r * 0.8)) ** 2));
        d *= Math.min(1, (w / 2 - Math.abs(x)) / 0.3);
        pos.setXYZ(i, x, y - d * amount * 0.12, z + d * amount * side);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }
  }

  /** true = die Lage hat sich geändert */
  update(hurt: number, t: number, dt: number): boolean {
    if (hurt !== this.hurt) {
      const broke = hurt === 1;
      if (hurt > this.hurt) this.rattle = 0.35;
      // schon beim Dazukommen durchbrochen (oder vorgespult): liegt bereits
      if (broke) this.fell = this.hurt > 0.4 ? 0 : 9;
      else this.fell = -1;
      this.hurt = hurt;
      this.bend(broke ? -0.4 : hurt); // am Boden wölbt sich das Blatt nach oben
      this.stub.visible = broke;
      return true;
    }
    if (this.rattle <= 0 && (this.fell < 0 || this.fell > 1.2)) return false;
    this.rattle = Math.max(0, this.rattle - dt);
    if (this.fell >= 0) this.fell += dt;
    this.shake = this.rattle ? Math.sin(t * 95) * this.rattle * 0.07 : 0;
    return true;
  }
  private shake = 0;

  /** `lift`: so weit ist das Blatt hochgezogen (m). Oberhalb der Öffnung sieht man es nur bis in den Kasten */
  pose(lift: number) {
    const { roll, side, fell } = this;
    const top = this.h - lift + 0.4;
    for (const { geo, y } of this.rows) {
      let n = y.length;
      if (fell < 0) for (n = 0; n < y.length && y[n] < top; ) n++;
      geo.setDrawRange(0, n * 3);
    }
    // kippt um die Unterkante, schlägt auf und federt einmal nach
    const p = Math.min(1, Math.max(0, fell) / 0.62),
      hop = fell > 0.62 && fell < 0.95 ? Math.sin(((fell - 0.62) / 0.33) * Math.PI) * 0.05 : 0;
    roll.rotation.order = 'YXZ';
    roll.rotation.x = side * (Math.PI / 2 - 0.035) * Math.max(0, p * p - hop) + this.shake * 0.3;
    if (fell >= 0) roll.position.y += 0.1 * p;
    else roll.position.y += Math.abs(this.shake) * 0.1;
  }
}
/** Beulen: Lage (Anteil an Breite/Höhe), Halbmesser (m), Tiefe (m) */
const DENTS: [number, number, number, number][] = [
  [-0.27, 0.42, 0.42, 0.34],
  [0.06, 0.36, 0.5, 0.42],
  [0.31, 0.46, 0.38, 0.3],
  [-0.09, 0.62, 0.34, 0.22],
  [0.2, 0.2, 0.36, 0.26],
];

/**
 * Panzer des Rolltors: Lamellen mit Hohlkehle, unten Schlussleiste mit Gummilippe; Ursprung = Unterkante Mitte.
 * `cols` > 1 teilt die Lamellen der Breite nach, damit sie sich verbeulen lassen.
 */
function slats(k: PlaceKit, w: number, h: number, t: number, cols = 1) {
  if (cols > 1) return dentable(k, w, h, t, cols);
  const sh = 0.115,
    n = Math.ceil((h - 0.16) / sh);
  k.box('blech', 0, 0.16, 0, w - 0.06, n * sh, t * 0.42, 0x59636a);
  for (let i = 0; i < n; i++) k.box('blech', 0, 0.165 + i * sh, 0, w - 0.05, sh * 0.72, t * 0.72, i % 9 === 4 ? 0xb8c0c4 : 0x9aa5ab);
  k.box('blech', 0, 0.03, 0, w - 0.05, 0.14, t, 0x3b444a);
  k.box('plain', 0, 0, 0, w - 0.06, 0.035, t * 0.5, 0x0c0c0c);
  for (const s of [-1, 1]) {
    k.box('gloss', 0, 0.05, s * (t / 2 + 0.002), w - 0.1, 0.1, 0.004, 0xf2b21e);
    for (let i = 0; i * 0.24 < w - 0.3; i++) k.box('plain', -w / 2 + 0.17 + i * 0.24, 0.05, s * (t / 2 + 0.005), 0.11, 0.1, 0.004, 0x151515);
  }
}

/** Wie `slats`, aber aus schmalen Stücken, deren Ecken aneinanderstoßen */
function dentable(k: PlaceKit, w: number, h: number, t: number, cols: number) {
  const sh = 0.115,
    n = Math.ceil((h - 0.16) / sh),
    cw = (w - 0.05) / cols;
  for (let c = 0; c < cols; c++) {
    const x = -(w - 0.05) / 2 + (c + 0.5) * cw;
    for (let i = 0; i < n; i++) {
      k.box('blech', x, 0.165 + i * sh, 0, cw, sh * 0.72, t * 0.72, i % 9 === 4 ? 0xb8c0c4 : 0x9aa5ab);
      k.box('blech', x, 0.165 + (i + 0.72) * sh, 0, cw, sh * 0.28, t * 0.42, 0x59636a);
    }
    k.box('blech', x, 0.03, 0, cw, 0.14, t, 0x3b444a);
    k.box('plain', x, 0, 0, cw, 0.035, t * 0.5, 0x0c0c0c);
    for (const s of [-1, 1]) k.box(c % 2 ? 'plain' : 'gloss', x, 0.05, s * (t / 2 + 0.003), cw, 0.1, 0.004, c % 2 ? 0x151515 : 0xf2b21e);
  }
}

/** Notleuchte an der Wand: Gussgehäuse, Glas hinter Drahtkorb */
function bulkhead(k: PlaceKit, p: Vec3, yaw: number) {
  k.place(p.x, p.y, p.z, yaw);
  k.cyl('blech', 0, 0, -0.02, 0.135, 0.135, 0.06, 0x3a3f44, 1, 20, 'z');
  k.cyl('chrome', 0, 0, 0.045, 0.115, 0.115, 0.03, 0x8a8f94, 0.8, 20, 'z');
  for (const a of [-0.045, 0.045]) {
    k.box('plain', a, -0.1, 0.105, 0.008, 0.2, 0.008, 0x2a2d30);
    k.box('plain', 0, a - 0.004, 0.105, 0.2, 0.008, 0.008, 0x2a2d30);
  }
  k.tube('plain', [new THREE.Vector3(0, 0.13, -0.02), new THREE.Vector3(0, 0.5, -0.02), new THREE.Vector3(0, 1, -0.02)], 0.014, IRON, 4, 6);
}

/** Bodendüse der Bewässerung: Messingkopf auf einem Rohrstutzen, 12 cm hoch */
/**
 * Weg vom Schaltkasten zum Rahmen seines Tors, waagrecht in Richtung der eigenen x-Achse (Vorzeichen = Seite). 0, wenn der
 * Kasten an einer anderen Wand hängt oder zu weit weg ist
 */
export function toFrame(s: SwitchDef, g: GateDef): number {
  const n = g.axis === 'x' ? Math.cos(s.yaw) : Math.sin(s.yaw);
  if (Math.abs(n) < 0.9) return 0;
  const at = g.axis === 'x' ? s.pos.x : s.pos.z;
  const d = at < g.a0 ? g.a0 - at : at > g.a1 ? g.a1 - at : 0;
  if (!d || Math.abs(d) > 2.6) return 0;
  // eigene x-Achse des Kastens in der Welt: (cos, −sin)
  return d * (g.axis === 'x' ? Math.cos(s.yaw) : -Math.sin(s.yaw)) > 0 ? Math.abs(d) : -Math.abs(d);
}

/** Leitung: aus dem Kasten hinter dem Schild hoch in eine Abzweigdose, von dort mit Schellen zum Torrahmen */
function wiring(k: PlaceKit, reach: number) {
  const y = 1.02,
    z = -0.022,
    r = 0.014;
  k.tube('plain', [new THREE.Vector3(0, 0.2, z), new THREE.Vector3(0, 0.6, z), new THREE.Vector3(0, y, z)], r, PIPE, 4, 8);
  k.box('plain', 0, 0.225, -0.026, 0.05, 0.05, 0.04, IRON); // Verschraubung am Kasten
  k.box('gloss', 0, y - 0.065, -0.018, 0.13, 0.13, 0.06, PIPE);
  k.box('plain', 0, y - 0.05, 0.014, 0.1, 0.1, 0.008, 0x6d757c);
  k.box('plain', 0, 0.72, -0.024, 0.06, 0.018, 0.036, IRON);
  if (!reach) return;
  const side = Math.sign(reach),
    len = Math.abs(reach);
  k.tube('plain', [new THREE.Vector3(side * 0.06, y, z), new THREE.Vector3((side * len) / 2, y, z), new THREE.Vector3(side * len, y, z)], r, PIPE, 4, 8);
  for (let d = 0.3; d < len - 0.1; d += 0.55) k.box('plain', side * d, y - 0.03, -0.024, 0.018, 0.06, 0.036, IRON);
}

function nozzle(k: PlaceKit, x: number, y: number, z: number) {
  k.place(x, y - 0.1, z);
  k.cyl('blech', 0, 0, 0, 0.16, 0.13, 0.03, 0x6a746f, 1, 18);
  k.cyl('chrome', 0, 0.03, 0, 0.05, 0.045, 0.06, 0xc79a4a, 0.8, 14);
  k.cyl('chrome', 0, 0.085, 0, 0.075, 0.03, 0.035, 0xd9ac58, 0.9, 14);
  for (let i = 0; i < 6; i++) k.box('plain', Math.cos((i / 6) * 6.283) * 0.062, 0.09, Math.sin((i / 6) * 6.283) * 0.062, 0.012, 0.02, 0.012, 0x20180c);
  for (let i = 0; i < 4; i++) k.cyl('chrome', Math.cos((i / 4) * 6.283 + 0.4) * 0.125, 0.03, Math.sin((i / 4) * 6.283 + 0.4) * 0.125, 0.012, 0.012, 0.012, STEEL, 0.7, 6);
}
