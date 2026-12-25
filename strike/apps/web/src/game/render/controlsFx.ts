import * as THREE from 'three';
import { CONTROLS, gateClosing, gateStep, type ControlSnap, type GateDef, type MapDef, type SwitchDef } from '@strike/shared';
import type { Col, PlaceKit } from './placeKit';
import { IRON, STEEL } from './placeBits';
import { softPulse } from './holo';

/**
 * Schaltbare Anlagen (sim/controls.ts) im Bild: Schotts aus je zwei zweiteiligen Flügeln, Ampelleisten im Rahmen,
 * Schaltkästen mit Leuchttaster, Düsen der Bewässerung. Der Stand kommt aus dem Snapshot; die Flügel fahren zwischen
 * den Stufen gleichmäßig weiter.
 */

const OPEN = new THREE.Color(0x3affa0),
  SHUT = new THREE.Color(0xff3a24),
  MOVE = new THREE.Color(0xffb020),
  WAIT = new THREE.Color(0x2a6cff);

interface Gate {
  def: GateDef;
  /** 0 offen … 1 zu */
  at: number;
  /** vorderes und hinteres Blatt je Seite */
  panels: { o: THREE.Object3D; side: 0 | 1; front: boolean }[];
  lamp: THREE.MeshBasicMaterial;
}

const FLOOR_LIFT = 0.012;

export class ControlsFx {
  readonly group = new THREE.Group();
  private readonly gates: Gate[] = [];
  private readonly mists: { lamp: THREE.MeshBasicMaterial }[] = [];
  private readonly own: { dispose(): void }[] = [];
  private ct: ControlSnap | undefined;

  constructor(
    map: Pick<MapDef, 'gates' | 'mists'>,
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
  private box(s: SwitchDef, kind: 'gate' | 'mist', lamp: THREE.MeshBasicMaterial) {
    const body: Col = kind === 'gate' ? 0xf2b21e : 0xe6ece9;
    this.still((k) => {
      k.place(s.pos.x, s.pos.y, s.pos.z, s.yaw);
      k.box('plain', 0, -0.22, -0.03, 0.34, 0.46, 0.05, IRON);
      k.box('gloss', 0, -0.19, 0.02, 0.27, 0.38, 0.08, body);
      if (kind === 'gate') for (const y of [-0.185, 0.155]) for (let i = 0; i < 5; i++) k.box('plain', -0.108 + i * 0.054, y, 0.061, 0.026, 0.03, 0.003, 0x141414);
      k.cyl('chrome', 0, 0, 0.066, 0.078, 0.078, 0.02, STEEL, 0.8, 20, 'z');
      for (const x of [-0.115, 0.115]) for (const y of [-0.17, 0.17]) k.cyl('chrome', x, y, 0.062, 0.008, 0.008, 0.006, STEEL, 0.7, 8, 'z');
      k.tube('plain', [new THREE.Vector3(0, 0.24, -0.02), new THREE.Vector3(0, 0.7, -0.02), new THREE.Vector3(0, 1.5, -0.02)], 0.018, IRON, 4, 6);
      k.sign('print', kind, 0, 0.42, 0.012, 0.62, 0.196);
      k.box('plain', 0, 0.315, -0.006, 0.65, 0.21, 0.014, IRON);
    });
    const sin = Math.sin(s.yaw),
      cos = Math.cos(s.yaw);
    this.light(lamp, 0.12, 0, 0.036, s.pos.x + sin * 0.084, s.pos.y, s.pos.z + cos * 0.084, s.yaw, true);
  }

  private gate(def: GateDef): Gate {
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
        const g = this.draw((k) => leaf(k, w, h, 0.13, inner, front), true);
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
    for (const s of def.switches) this.box(s, 'gate', lamp);
    const gate = { def, at: 0, panels, lamp };
    this.pose(gate);
    return gate;
  }

  /** Vorderes Blatt fährt den ganzen Weg, das hintere bleibt auf halber Strecke stehen und deckt die Hälfte an der Laibung */
  private pose(g: Gate) {
    const { a0, a1, axis } = g.def,
      half = (a1 - a0) / 2,
      w = half / 2;
    for (const p of g.panels) {
      const edge = Math.max(0.03, p.front ? g.at * half : Math.min(g.at * half, w));
      const a = p.side ? a1 - edge + w / 2 : a0 + edge - w / 2;
      if (axis === 'x') p.o.position.x = a;
      else p.o.position.z = a;
    }
  }

  sync(ct: ControlSnap | undefined) {
    this.ct = ct;
  }

  /** `tick`: laufender Server-Takt (für die Bereitschaft der Bewässerung) */
  update(t: number, dt: number, tick: number) {
    this.gates.forEach((g, i) => {
      const v = this.ct?.[i],
        goal = gateStep(v) / CONTROLS.steps,
        gap = goal - g.at;
      if (gap) {
        const speed = (1 / (CONTROLS.steps * CONTROLS.stepTime)) * Math.max(1, Math.abs(gap) * CONTROLS.steps);
        // Sprung (neue Runde, Wiedergabe vorgespult): nicht hinterherfahren
        g.at = Math.abs(gap) > 0.7 ? goal : g.at + Math.sign(gap) * Math.min(Math.abs(gap), speed * dt);
        this.pose(g);
      }
      const goalStep = gateClosing(v) ? CONTROLS.steps : 0;
      if (gateStep(v) !== goalStep || Math.abs(g.at - goalStep / CONTROLS.steps) > 0.02) g.lamp.color.copy(MOVE).multiplyScalar(0.5 + 1.9 * softPulse(t * 9));
      else g.lamp.color.copy(goalStep ? SHUT : OPEN).multiplyScalar(goalStep ? 2 : 1.5);
    });
    this.mists.forEach((m, i) => {
      const left = ((this.ct?.[this.gates.length + i] ?? 0) - tick) / 64;
      if (left <= 0) m.lamp.color.copy(OPEN).multiplyScalar(1.5);
      else if (left > CONTROLS.mistPause - CONTROLS.mistTime) m.lamp.color.copy(WAIT).multiplyScalar(0.8 + 1.6 * softPulse(t * 4));
      else m.lamp.color.copy(WAIT).multiplyScalar(0.35);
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

/** Bodendüse der Bewässerung: Messingkopf auf einem Rohrstutzen, 12 cm hoch */
function nozzle(k: PlaceKit, x: number, y: number, z: number) {
  k.place(x, y - 0.1, z);
  k.cyl('blech', 0, 0, 0, 0.16, 0.13, 0.03, 0x6a746f, 1, 18);
  k.cyl('chrome', 0, 0.03, 0, 0.05, 0.045, 0.06, 0xc79a4a, 0.8, 14);
  k.cyl('chrome', 0, 0.085, 0, 0.075, 0.03, 0.035, 0xd9ac58, 0.9, 14);
  for (let i = 0; i < 6; i++) k.box('plain', Math.cos((i / 6) * 6.283) * 0.062, 0.09, Math.sin((i / 6) * 6.283) * 0.062, 0.012, 0.02, 0.012, 0x20180c);
  for (let i = 0; i < 4; i++) k.cyl('chrome', Math.cos((i / 4) * 6.283 + 0.4) * 0.125, 0.03, Math.sin((i / 4) * 6.283 + 0.4) * 0.125, 0.012, 0.012, 0.012, STEEL, 0.7, 6);
}
