// Ampeln an allen Kreuzungen: Mast mit Ausleger über der Fahrspur, zwei Signalgeber je Zufahrt,
// Fußgängerampeln, Straßennamenschilder (nachts beleuchtet). Die Phasen laufen wirklich:
// Nord-Süd grün → gelb → alle rot → Ost-West grün → gelb → alle rot. Der KI-Verkehr hält bei Rot.
import * as THREE from 'three';
import type { CollisionWorld } from './Collision';
import { DIRS, RoadGraph, type Dir } from './RoadGraph';
import { between, canvasTexture, instanced, mergePlain, mergeTinted, placeYaw } from './MeshKit';

// ------------------------------------------------------------------ Phasen (reine Logik, getestet)

/** Länge eines Ampelumlaufs in Sekunden */
export const SIGNAL_CYCLE = 30;
const GREEN = 11;
const YELLOW = 3;
/** Beginn der Grünphase je Achse (0 = Verkehr in x-Richtung, 1 = in z-Richtung) */
const START: [number, number] = [15, 0];

export type Light = 'green' | 'yellow' | 'red';
export type Walk = 'walk' | 'flash' | 'dont';

/** Achse einer Fahrtrichtung: 0 = Ost/West, 1 = Süd/Nord */
export function axisOf(d: Dir): 0 | 1 {
  return (d % 2) as 0 | 1;
}

function local(axis: 0 | 1, phase: number): number {
  const C = SIGNAL_CYCLE;
  return (((phase - START[axis]) % C) + C) % C;
}

/** Ampelfarbe für Fahrzeuge der Achse `axis` bei Umlaufzeit `phase` */
export function lightAt(axis: 0 | 1, phase: number): Light {
  const q = local(axis, phase);
  return q < GREEN ? 'green' : q < GREEN + YELLOW ? 'yellow' : 'red';
}

/** Fußgänger, die parallel zur Achse `axis` gehen (also die Querstraße überqueren) */
export function walkAt(axis: 0 | 1, phase: number): Walk {
  const q = local(axis, phase);
  return q < GREEN - 4 ? 'walk' : q < GREEN + YELLOW ? 'flash' : 'dont';
}

/** Versatz je Kreuzung: benachbarte Ampeln schalten nicht gleichzeitig (grobe grüne Welle) */
export function signalOffset(i: number, k: number): number {
  return ((i * 4 + k * 2) % 6) * 5;
}

// ------------------------------------------------------------------ Aufbau

/** Abstand Mast ↔ Kreuzungsmitte entlang beider Achsen (0,7 m hinter der Bordsteinkante) */
const POLE_INSET = 0.7;
const ARM_Y = 6.0;

const STREETS_Z = ['Harbor Ave', 'Cypress Ave', 'Coral Way', 'Hibiscus Ave', 'Flamingo Ave', 'Ocean Drive'];
const STREETS_X = ['Marina Blvd', 'Sunset St', 'Palm St', 'Pelican St', 'Lagoon St', 'Seaview St'];

/** Straßenname der Straße in z-Richtung mit Index i (bzw. x-Richtung mit Index k) */
export function streetName(axis: 0 | 1, index: number): string {
  return axis === 1 ? STREETS_Z[index] ?? `${index + 1}th Ave` : STREETS_X[index] ?? `${index + 1}th St`;
}

interface LensRef { idx: number; axis: 0 | 1; slot: number }
interface PedRef { idx: number; axis: 0 | 1 }

const LENS_ON = [new THREE.Color(7, 0.35, 0.18), new THREE.Color(7, 3.6, 0.2), new THREE.Color(0.25, 6, 2.6)];
const LENS_OFF = [new THREE.Color(0.09, 0.02, 0.015), new THREE.Color(0.09, 0.06, 0.01), new THREE.Color(0.015, 0.07, 0.04)];

export interface SignalOptions {
  centers: number[];
  road: number;
  curb: number;
  /** spielbarer Bereich für Masten (Promenade im Osten zählt mit) */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  lite: boolean;
  /** zusätzliche Zufahrten von außerhalb des Rasters (Landstraßen) */
  entry?: (i: number, k: number, d: Dir) => boolean;
}

export class TrafficSignals {
  readonly group = new THREE.Group();
  private time = 0;
  private n: number;
  private lensMesh!: THREE.InstancedMesh;
  private handMesh!: THREE.InstancedMesh;
  private walkMesh!: THREE.InstancedMesh;
  private lenses: LensRef[][] = [];
  private peds: PedRef[][] = [];
  private lastKey: number[] = [];
  private signMat!: THREE.MeshStandardMaterial;
  /** Haltelinien (für die Fahrbahnmarkierungen): Mitte, Breite x, Tiefe z */
  readonly stopLines: { x: number; z: number; sx: number; sz: number }[] = [];
  /** Mastpositionen (damit andere Möbel Abstand halten) */
  readonly poles: THREE.Vector3[] = [];
  /** Kreuzungen mit Rotlichtblitzer (Index i * n + k) */
  readonly cameras = new Set<number>();

  constructor(private o: SignalOptions, collision: CollisionWorld) {
    this.n = o.centers.length;
    for (let i = 0; i < this.n * this.n; i++) { this.lenses.push([]); this.peds.push([]); this.lastKey.push(-1); }
    this.build(collision);
  }

  /** Ampelfarbe für ein Auto, das in Richtung d in die Kreuzung (i,k) einfährt */
  state(i: number, k: number, d: Dir): Light {
    return lightAt(axisOf(d), this.time + signalOffset(i, k));
  }

  /** Fußgängersignal an Kreuzung (i,k) für Fußgänger, die parallel zur Achse `axis` gehen */
  walk(i: number, k: number, axis: 0 | 1): Walk {
    return walkAt(axis, this.time + signalOffset(i, k));
  }

  update(dt: number): void {
    this.time += dt;
    const blink = Math.floor(this.time * 2) % 2;
    let dirtyL = false, dirtyP = false;
    for (let i = 0; i < this.n; i++) {
      for (let k = 0; k < this.n; k++) {
        const id = i * this.n + k;
        const ph = this.time + signalOffset(i, k);
        const lx = lightAt(0, ph), lz = lightAt(1, ph);
        const wx = walkAt(0, ph), wz = walkAt(1, ph);
        const code = (l: Light) => (l === 'green' ? 2 : l === 'yellow' ? 1 : 0);
        const wcode = (w: Walk) => (w === 'walk' ? 2 : w === 'flash' ? blink : 0);
        const key = code(lx) * 27 + code(lz) * 9 + wcode(wx) * 3 + wcode(wz);
        if (key === this.lastKey[id]) continue;
        this.lastKey[id] = key;
        for (const l of this.lenses[id]) {
          const on = code(l.axis === 0 ? lx : lz) === l.slot;
          this.lensMesh.setColorAt(l.idx, on ? LENS_ON[l.slot] : LENS_OFF[l.slot]);
          dirtyL = true;
        }
        for (const p of this.peds[id]) {
          const w = p.axis === 0 ? wx : wz;
          const hand = w === 'dont' || (w === 'flash' && blink === 0);
          this.handMesh.setColorAt(p.idx, hand ? HAND_ON : PED_OFF);
          this.walkMesh.setColorAt(p.idx, w === 'walk' ? WALK_ON : PED_OFF);
          dirtyP = true;
        }
      }
    }
    if (dirtyL && this.lensMesh.instanceColor) this.lensMesh.instanceColor.needsUpdate = true;
    if (dirtyP) {
      if (this.handMesh.instanceColor) this.handMesh.instanceColor.needsUpdate = true;
      if (this.walkMesh.instanceColor) this.walkMesh.instanceColor.needsUpdate = true;
    }
  }

  hasCamera(i: number, k: number): boolean {
    return this.cameras.has(i * this.n + k);
  }

  setNight(n: number): void {
    if (this.signMat) this.signMat.emissiveIntensity = n * 0.55;
  }

  private build(collision: CollisionWorld): void {
    const { centers, road, curb, lite } = this.o;
    const g = new RoadGraph(centers);
    const poleM: THREE.Matrix4[] = [], armM: THREE.Matrix4[] = [], braceM: THREE.Matrix4[] = [];
    const overM: THREE.Matrix4[] = [], sideM: THREE.Matrix4[] = [], pedM: THREE.Matrix4[] = [];
    const lensM: THREE.Matrix4[] = [], handM: THREE.Matrix4[] = [], walkM: THREE.Matrix4[] = [];
    const signs: { m: THREE.Matrix4; name: string }[] = [];
    const corners = new Set<string>();
    const camM: THREE.Matrix4[] = [];
    const lensYs = [0.32, 0, -0.32];

    const addHead = (head: THREE.Matrix4, list: THREE.Matrix4[], id: number, axis: 0 | 1) => {
      list.push(head);
      lensYs.forEach((y, slot) => {
        this.lenses[id].push({ idx: lensM.length, axis, slot });
        lensM.push(head.clone().multiply(new THREE.Matrix4().makeTranslation(0, y, 0)));
      });
    };

    for (let i = 0; i < this.n; i++) {
      for (let k = 0; k < this.n; k++) {
        const id = i * this.n + k;
        const cx = centers[i], cz = centers[k];
        for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
          // Zufahrt nur, wenn von dort auch Autos kommen können
          if (!g.inGrid(i - DIRS[d][0], k - DIRS[d][1]) && !this.o.entry?.(i, k, d)) continue;
          const [Dx, Dz] = DIRS[d];
          const [Rx, Rz] = DIRS[RoadGraph.rightOf(d)];
          const axis = axisOf(d);
          // Haltelinie vor dem Zebrastreifen über die eigene Fahrspur
          const sd = road / 2 + 3.4, half = road / 2 - 0.4;
          this.stopLines.push({
            x: cx - Dx * sd + Rx * (half / 2 + 0.15), z: cz - Dz * sd + Rz * (half / 2 + 0.15),
            sx: Dx !== 0 ? 0.45 : half, sz: Dz !== 0 ? 0.45 : half,
          });
          // Mast an der rechten Ecke hinter der Kreuzung – am Stadtrand an der linken
          const off = road / 2 + POLE_INSET;
          let side = 1;
          const inside = (s: number) => {
            const px = cx + Dx * off + s * Rx * off, pz = cz + Dz * off + s * Rz * off;
            return px >= this.o.minX && px <= this.o.maxX && pz >= this.o.minZ && pz <= this.o.maxZ;
          };
          if (!inside(1)) { if (!inside(-1)) continue; side = -1; }
          const P = new THREE.Vector3(cx + Dx * off + side * Rx * off, curb, cz + Dz * off + side * Rz * off);
          const yawFace = Math.atan2(-Dx, -Dz); // Signale schauen den ankommenden Autos entgegen
          const cornerKey = `${i},${k},${Math.sign(P.x - cx)},${Math.sign(P.z - cz)}`;
          const newCorner = !corners.has(cornerKey);
          if (newCorner) {
            corners.add(cornerKey);
            // an jeder fünften Kreuzung ein Blitzer am ersten Mast, Blick schräg in die Kreuzung
            if ((i * 7 + k * 3) % 5 === 1 && !this.cameras.has(id)) {
              this.cameras.add(id);
              const look = Math.atan2(cx - P.x, cz - P.z);
              camM.push(placeYaw(P.x + Math.sin(look) * 0.32, curb + 4.9, P.z + Math.cos(look) * 0.32, look));
            }
            poleM.push(placeYaw(P.x, curb, P.z, yawFace));
            this.poles.push(P.clone());
            collision.add({ minX: P.x - 0.24, minZ: P.z - 0.24, maxX: P.x + 0.24, maxZ: P.z + 0.24 });
          }
          // Ausleger vom Mast über die Fahrspur(en); Köpfe über Spurmitte und nahe der Mittellinie
          const heads = [2.6, 0.35];
          const far = Math.max(...heads.map((h) => Math.abs(h - side * off))) + 0.4;
          const armDir = new THREE.Vector3(-side * Rx, 0, -side * Rz);
          const armYaw = Math.atan2(armDir.z, armDir.x) * -1; // lokale +x → armDir
          const base = new THREE.Vector3(P.x, curb + ARM_Y, P.z);
          armM.push(new THREE.Matrix4().compose(base, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), armYaw), new THREE.Vector3(far, 1, 1)));
          // Zugstange vom Mastkopf zum Ausleger
          braceM.push(between(new THREE.Vector3(P.x, curb + ARM_Y + 1.35, P.z), base.clone().addScaledVector(armDir, far * 0.55).setY(curb + ARM_Y + 0.05)));
          for (const h of heads) {
            const along = Math.abs(h - side * off);
            const hp = base.clone().addScaledVector(armDir, along);
            addHead(placeYaw(hp.x, curb + ARM_Y - 0.62, hp.z, yawFace), overM, id, axis);
          }
          // Straßenname der Querstraße auf dem Ausleger
          const cross = axis === 0 ? streetName(1, i) : streetName(0, k);
          const sp = base.clone().addScaledVector(armDir, Math.min(far - 1.3, 3.6));
          signs.push({ m: placeYaw(sp.x, curb + ARM_Y + 0.42, sp.z, yawFace), name: cross });
          // Seitlicher Signalgeber am Mast
          if (!lite) addHead(placeYaw(P.x - Dx * 0.3, curb + 4.15, P.z - Dz * 0.3, yawFace), sideM, id, axis);
          // Fußgängerampeln: Blick über beide Zebrastreifen an dieser Ecke
          if (newCorner) {
            const faces: [number, number, 0 | 1][] = [[-side * Rx, -side * Rz, axisOf(RoadGraph.rightOf(d))], [-Dx, -Dz, axis]];
            for (const [fx, fz, pedAxis] of faces) {
              const m = placeYaw(P.x + fx * 0.26, curb + 2.6, P.z + fz * 0.26, Math.atan2(fx, fz));
              this.peds[id].push({ idx: handM.length, axis: pedAxis });
              pedM.push(m);
              handM.push(m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.17, 0)));
              walkM.push(m.clone().multiply(new THREE.Matrix4().makeTranslation(0, -0.17, 0)));
            }
          }
        }
      }
    }

    const metal = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.65, roughness: 0.45 });
    const housing = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.2, roughness: 0.6, side: THREE.DoubleSide });
    const seg = lite ? 8 : 12;
    // Mast: Betonfundament, Fußplatte, konischer Mast, Anschlussplatte, Kappe, Taster, Klappe
    const pole = mergeTinted([
      [new THREE.CylinderGeometry(0.36, 0.4, 0.14, seg).translate(0, 0.07, 0), '#8e8a83'],
      [new THREE.BoxGeometry(0.5, 0.05, 0.5).translate(0, 0.165, 0), '#3a3d42'],
      [new THREE.CylinderGeometry(0.115, 0.17, 7.4, seg).translate(0, 3.89, 0), '#4b5056'],
      [new THREE.BoxGeometry(0.3, 0.42, 0.3).translate(0, ARM_Y, 0), '#43474d'],
      [new THREE.SphereGeometry(0.125, seg, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 7.59, 0), '#43474d'],
      [new THREE.BoxGeometry(0.11, 0.17, 0.09).translate(0.13, 1.1, 0), '#2a2b2e'],
      [new THREE.CylinderGeometry(0.03, 0.03, 0.02, 10).rotateZ(Math.PI / 2).translate(0.19, 1.12, 0), '#d9b42a'],
      [new THREE.BoxGeometry(0.12, 0.34, 0.03).translate(0, 0.75, -0.16), '#3e4247'],
    ]);
    instanced(this.group, pole, metal, poleM, true, true, 'signal-poles');
    instanced(this.group, mergeTinted([
      [new THREE.CylinderGeometry(0.075, 0.11, 1, seg).rotateZ(-Math.PI / 2).translate(0.5, 0, 0), '#4b5056'],
      [new THREE.CylinderGeometry(0.082, 0.082, 0.05, seg).rotateZ(-Math.PI / 2).translate(1, 0, 0), '#3a3d42'],
    ]), metal, armM, true, false, 'signal-arms');
    instanced(this.group, mergeTinted([[new THREE.CylinderGeometry(0.03, 0.03, 1, 6).translate(0, 0.5, 0), '#4b5056']]), metal, braceM, false, false, 'signal-braces');

    // Signalgeber: Gehäuse, Blenden über jeder Linse, schwarze Konturtafel mit gelbem Rand
    const headParts = (bracket: 'top' | 'back'): THREE.BufferGeometry => {
      const plane = (w: number, h: number, x: number, y: number, z: number) => new THREE.PlaneGeometry(w, h).translate(x, y, z);
      const parts: [THREE.BufferGeometry, string][] = [
        [new THREE.BoxGeometry(0.36, 1.02, 0.26), '#1c1d1f'],
        // Konturtafel: Vorder- und Rückseite als Flächen, gelber Rand als vier schmale Streifen
        [plane(0.62, 1.28, 0, 0, -0.129), '#0c0c0d'],
        [plane(0.62, 1.28, 0, 0, -0.131).rotateY(Math.PI).translate(0, 0, -0.26), '#0c0c0d'],
        [plane(0.62, 0.045, 0, 0.618, -0.127), '#e6c11c'],
        [plane(0.62, 0.045, 0, -0.618, -0.127), '#e6c11c'],
        [plane(0.045, 1.28, 0.288, 0, -0.127), '#e6c11c'],
        [plane(0.045, 1.28, -0.288, 0, -0.127), '#e6c11c'],
      ];
      for (const y of lensYs) {
        parts.push([new THREE.CylinderGeometry(0.13, 0.13, 0.24, lite ? 5 : 9, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, y + 0.01, 0.25), '#16171a']);
        if (!lite) parts.push([new THREE.CylinderGeometry(0.122, 0.122, 0.012, 14, 1, true).rotateX(Math.PI / 2).translate(0, y, 0.136), '#26282b']);
      }
      if (bracket === 'top') parts.push([new THREE.BoxGeometry(0.07, 0.24, 0.07).translate(0, 0.63, 0), '#2f3236']);
      else parts.push([new THREE.BoxGeometry(0.07, 0.07, 0.2).translate(0, 0, -0.24), '#2f3236'], [new THREE.BoxGeometry(0.07, 0.07, 0.2).translate(0, 0.38, -0.24), '#2f3236']);
      return mergeTinted(parts);
    };
    instanced(this.group, headParts('top'), housing, overM, !lite, false, 'signal-heads');
    if (sideM.length) instanced(this.group, headParts('back'), housing, sideM, true, false, 'signal-heads-side');

    const lensGeo = new THREE.CircleGeometry(0.108, lite ? 10 : 18).translate(0, 0, 0.134);
    this.lensMesh = instanced(this.group, lensGeo, new THREE.MeshBasicMaterial({ color: '#ffffff' }), lensM, false, false, 'signal-lenses');
    lensM.forEach((_, i) => this.lensMesh.setColorAt(i, LENS_OFF[i % 3]));

    // Fußgängerampel: Gehäuse mit Schirm, oben rote Hand, unten weißes Männchen
    instanced(this.group, mergeTinted([
      [new THREE.BoxGeometry(0.36, 0.7, 0.2), '#1c1d1f'],
      [new THREE.BoxGeometry(0.4, 0.03, 0.16).translate(0, 0.36, 0.13), '#16171a'],
      [new THREE.BoxGeometry(0.03, 0.7, 0.14).translate(0.19, 0, 0.12), '#16171a'],
      [new THREE.BoxGeometry(0.03, 0.7, 0.14).translate(-0.19, 0, 0.12), '#16171a'],
      [new THREE.BoxGeometry(0.06, 0.06, 0.22).translate(0, 0, -0.18), '#2f3236'],
    ]), housing, pedM, false, false, 'ped-heads');
    const pedGeo = new THREE.PlaneGeometry(0.28, 0.28).translate(0, 0, 0.102);
    const [handTex, walkTex] = pedTextures();
    this.handMesh = instanced(this.group, pedGeo, new THREE.MeshBasicMaterial({ map: handTex }), handM, false, false, 'ped-hand');
    this.walkMesh = instanced(this.group, pedGeo, new THREE.MeshBasicMaterial({ map: walkTex }), walkM, false, false, 'ped-walk');
    handM.forEach((_, i) => { this.handMesh.setColorAt(i, PED_OFF); this.walkMesh.setColorAt(i, PED_OFF); });

    // Blitzer: Gehäuse mit Sonnendach, Objektiv und Blitz
    if (camM.length) {
      instanced(this.group, mergeTinted([
        [new THREE.BoxGeometry(0.26, 0.24, 0.46), '#d9dcdf'],
        [new THREE.BoxGeometry(0.32, 0.02, 0.56).translate(0, 0.13, 0.04), '#c8cbce'],
        [new THREE.CylinderGeometry(0.075, 0.075, 0.02, 14).rotateX(Math.PI / 2).translate(-0.04, 0, 0.235), '#0b0d12'],
        [new THREE.BoxGeometry(0.07, 0.12, 0.02).translate(0.08, 0, 0.235), '#f0f0ea'],
        [new THREE.BoxGeometry(0.08, 0.08, 0.3).translate(0, 0, -0.32), '#43474d'],
      ]), new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.4, roughness: 0.4 }), camM, !lite, false, 'red-light-cameras');
    }
    // Straßennamenschilder (beidseitig, eine Geometrie für alle)
    this.buildSigns(signs);
    this.update(0);
  }

  private buildSigns(signs: { m: THREE.Matrix4; name: string }[]): void {
    const names = [...new Set(signs.map((s) => s.name))];
    const cols = 2, rows = Math.ceil(names.length / cols);
    const cw = 512, ch = 128;
    const tex = canvasTexture(cw * cols, ch * rows, (c) => {
      names.forEach((name, n) => {
        const x = (n % cols) * cw, y = Math.floor(n / cols) * ch;
        c.fillStyle = '#0d6b3c';
        c.fillRect(x, y, cw, ch);
        c.strokeStyle = '#f2f2ee';
        c.lineWidth = 6;
        c.beginPath();
        c.roundRect(x + 8, y + 8, cw - 16, ch - 16, 14);
        c.stroke();
        c.fillStyle = '#f4f4f0';
        c.textBaseline = 'middle';
        // kleines Wappen von Solara Bay links, Name rechts daneben
        c.beginPath();
        c.arc(x + 58, y + ch / 2, 26, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#0d6b3c';
        c.font = 'bold 26px system-ui, sans-serif';
        c.textAlign = 'center';
        c.fillText('SB', x + 58, y + ch / 2 + 1);
        c.fillStyle = '#f4f4f0';
        let size = 64;
        c.font = `bold ${size}px "Arial Narrow", system-ui, sans-serif`;
        while (c.measureText(name).width > cw - 140 && size > 30) { size -= 2; c.font = `bold ${size}px "Arial Narrow", system-ui, sans-serif`; }
        c.textAlign = 'left';
        c.fillText(name, x + 98, y + ch / 2 + 3);
      });
    });
    const W = 2.3, H = 0.56;
    const faces: THREE.BufferGeometry[] = [];
    const frames: THREE.BufferGeometry[] = [];
    for (const s of signs) {
      const n = names.indexOf(s.name);
      const u0 = (n % cols) / cols, u1 = u0 + 1 / cols;
      const v1 = 1 - Math.floor(n / cols) / rows, v0 = v1 - 1 / rows;
      for (const back of [false, true]) {
        const p = new THREE.PlaneGeometry(W, H);
        const uv = p.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) > 0.5 ? u1 - 0.002 : u0 + 0.002, uv.getY(i) > 0.5 ? v1 - 0.004 : v0 + 0.004);
        if (back) p.rotateY(Math.PI);
        p.translate(0, 0, back ? -0.032 : 0.032);
        faces.push(p.applyMatrix4(s.m));
      }
      frames.push(new THREE.BoxGeometry(W + 0.06, H + 0.06, 0.05).applyMatrix4(s.m));
      frames.push(new THREE.BoxGeometry(0.05, 0.2, 0.05).translate(-0.7, -0.36, 0).applyMatrix4(s.m));
      frames.push(new THREE.BoxGeometry(0.05, 0.2, 0.05).translate(0.7, -0.36, 0).applyMatrix4(s.m));
    }
    if (!signs.length) return;
    this.signMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0.4, roughness: 0.45, metalness: 0.1 });
    const faceMesh = new THREE.Mesh(mergeGeometriesUV(faces), this.signMat);
    faceMesh.name = 'street-signs';
    this.group.add(faceMesh);
    const frameMesh = new THREE.Mesh(mergePlain(frames), new THREE.MeshStandardMaterial({ color: '#4b5056', metalness: 0.6, roughness: 0.45 }));
    frameMesh.castShadow = true;
    frameMesh.name = 'street-sign-frames';
    this.group.add(frameMesh);
  }
}

const HAND_ON = new THREE.Color(5, 5, 5);
const WALK_ON = new THREE.Color(5, 5, 5);
const PED_OFF = new THREE.Color(0.07, 0.07, 0.07);

function mergeGeometriesUV(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Ebenen haben alle Index + position/normal/uv → direkt verschmelzen
  let vCount = 0, iCount = 0;
  for (const g of list) { vCount += g.getAttribute('position').count; iCount += g.index!.count; }
  const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2), idx = new Uint32Array(iCount);
  let vo = 0, io = 0;
  for (const g of list) {
    pos.set(g.getAttribute('position').array as Float32Array, vo * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, vo * 3);
    uv.set(g.getAttribute('uv').array as Float32Array, vo * 2);
    const ia = g.index!.array;
    for (let i = 0; i < ia.length; i++) idx[io + i] = ia[i] + vo;
    vo += g.getAttribute('position').count;
    io += ia.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/** Symbole der Fußgängerampel: erhobene Hand (orange) und gehendes Männchen (weiß) */
function pedTextures(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const hand = canvasTexture(128, 128, (c) => {
    c.fillStyle = '#050505';
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = '#ff7a1a';
    // Handfläche + vier Finger + Daumen
    c.beginPath();
    c.roundRect(38, 58, 52, 46, 14);
    c.fill();
    for (let f = 0; f < 4; f++) {
      c.beginPath();
      c.roundRect(40 + f * 12.5, 22 + (f === 0 || f === 3 ? 8 : 0), 10, 46, 5);
      c.fill();
    }
    c.save();
    c.translate(92, 76);
    c.rotate(-0.6);
    c.beginPath();
    c.roundRect(-5, -26, 11, 32, 5);
    c.fill();
    c.restore();
    // LED-Raster
    c.fillStyle = 'rgba(0,0,0,0.35)';
    for (let y = 0; y < 128; y += 4) c.fillRect(0, y, 128, 1);
    for (let x = 0; x < 128; x += 4) c.fillRect(x, 0, 1, 128);
  });
  const walk = canvasTexture(128, 128, (c) => {
    c.fillStyle = '#050505';
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = '#f2f6ff';
    c.strokeStyle = '#f2f6ff';
    c.lineCap = 'round';
    c.beginPath();
    c.arc(66, 22, 11, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = 15;
    const line = (pts: number[]) => {
      c.beginPath();
      c.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
      c.stroke();
    };
    line([63, 40, 58, 72]); // Rumpf
    c.lineWidth = 11;
    line([62, 46, 44, 62, 40, 74]); // Arm hinten
    line([63, 46, 80, 58, 90, 52]); // Arm vorn
    line([58, 72, 46, 92, 34, 110]); // Bein hinten
    line([58, 72, 76, 90, 80, 112]); // Bein vorn
    c.fillStyle = 'rgba(0,0,0,0.35)';
    for (let y = 0; y < 128; y += 4) c.fillRect(0, y, 128, 1);
    for (let x = 0; x < 128; x += 4) c.fillRect(x, 0, 1, 128);
  });
  return [hand, walk];
}
