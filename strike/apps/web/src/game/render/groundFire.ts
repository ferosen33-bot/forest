import * as THREE from 'three';
import { STEADY_GLOW } from './blending';
import type { DarkSpot } from './darkPass';
import { FIRE, fireCells, hash32, type CollisionWorld, type FireCell, type FireSnap } from '@strike/shared';
import { AMBIENT_TIME } from './ambient';
import { FireField, type FireSource } from './fire';

/** Brandflächen gleichzeitig (mehr Brandgranaten liegen praktisch nie) */
const MAX_FIRES = 4;
const MAX_CELLS = 30;

interface Burn {
  id: number;
  pos: THREE.Vector3;
  cells: FireCell[];
  mask: number;
  /** Uhr von AMBIENT_TIME */
  born: number;
  until: number;
  seen: number;
}

/** Gerade gelöschtes oder ausgebranntes Feuer: Meldung an den Ton */
export interface FireChange {
  doused: THREE.Vector3[];
}

/**
 * Feuer der Brandgranate: Flammen je Feld (ein Draw Call für alle), Lichtschein auf dem Boden und ein flackerndes
 * Licht. Welche Felder brennen, sagt der Server über die Bitmaske; ihre Lage rechnet `fireCells` wie auf dem Server aus.
 */
export class GroundFires {
  readonly group = new THREE.Group();
  readonly burns = new Map<number, Burn>();
  private readonly field: FireField;
  private readonly glows: THREE.Mesh[] = [];
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly light: THREE.PointLight | null;

  constructor(private quality: 'low' | 'medium' | 'high', glow: THREE.Texture) {
    this.field = new FireField(MAX_FIRES * MAX_CELLS, true);
    this.glowMat = new THREE.MeshBasicMaterial({ map: glow, color: 0xff7a26, transparent: true, ...STEADY_GLOW, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_FIRES; i++) {
      const m = new THREE.Mesh(geo, this.glowMat.clone());
      m.visible = false;
      m.renderOrder = 1;
      this.glows.push(m);
      this.group.add(m);
    }
    // immer in der Szene (Stärke 0), damit beim ersten Feuer keine Shader neu übersetzt werden
    this.light = quality === 'low' ? null : new THREE.PointLight(0xff8a3a, 0, 11, 1);
    if (this.light) this.group.add(this.light);
    this.group.add(this.field.mesh);
  }

  sync(list: readonly FireSnap[] | undefined, world: CollisionWorld): FireChange {
    const t = AMBIENT_TIME.value;
    let dirty = false;
    const doused: THREE.Vector3[] = [];
    for (const [id, cx, cy, cz, left20, mask] of list ?? []) {
      const left = left20 / 20;
      let b = this.burns.get(id);
      if (!b) {
        const pos = new THREE.Vector3(cx / 100, cy / 100, cz / 100);
        b = { id, pos, cells: fireCells(world, pos), mask, born: t - (FIRE.duration - left), until: t + left, seen: t };
        this.burns.set(id, b);
        dirty = true;
      } else if (b.mask !== mask) {
        const lost = b.cells.filter((_, i) => b!.mask & (1 << i) && !(mask & (1 << i)));
        if (lost.length) doused.push(new THREE.Vector3(lost[0].x, lost[0].y, lost[0].z));
        b.mask = mask;
        dirty = true;
      }
      b.seen = t;
    }
    for (const b of this.burns.values()) {
      if (b.seen === t) continue;
      if (b.until - t > 0.7) doused.push(b.pos.clone());
      this.burns.delete(b.id);
      dirty = true;
    }
    if (dirty) this.rebuild();
    return { doused };
  }

  private rebuild() {
    const src: FireSource[] = [];
    for (const b of [...this.burns.values()].slice(0, MAX_FIRES))
      b.cells.forEach((c, i) => {
        if (!(b.mask & (1 << i))) return;
        // auf „Niedrig“ nur jedes zweite Feld zeichnen, dafür breiter
        if (this.quality === 'low' && i % 2) return;
        const r = (hash32(Math.round(c.x * 50), Math.round(c.z * 50), b.id) % 1000) / 1000;
        const edge = 1 - c.r / (FIRE.radius + 1);
        const wide = this.quality === 'low' ? 1.5 : 1.15;
        src.push({ x: c.x, y: c.y - 0.03, z: c.z, w: wide, d: wide, h: 0.65 + 0.75 * edge + 0.35 * r, born: b.born + c.r * FIRE.spreadPerMeter, until: b.until - 0.6 * r, smoke: i % 3 === 0 ? 0.7 : 0.15 });
      });
    this.field.set(src);
  }

  update(eye: THREE.Vector3) {
    if (!this.burns.size && !this.glows[0].visible) return;
    const t = AMBIENT_TIME.value;
    let i = 0,
      near: Burn | null = null,
      nearD = 1e9;
    for (const b of this.burns.values()) {
      if (i >= MAX_FIRES) break;
      const k = strength(b, t);
      const g = this.glows[i++];
      g.visible = k > 0.01;
      g.position.set(b.pos.x, b.cells[0] ? b.cells[0].y + 0.03 : b.pos.y, b.pos.z);
      g.scale.setScalar(FIRE.radius * 2.9);
      (g.material as THREE.MeshBasicMaterial).opacity = k * (0.5 + 0.09 * Math.sin(t * 17 + b.id) + 0.06 * Math.sin(t * 29.3));
      const d = b.pos.distanceToSquared(eye);
      if (d < nearD) {
        nearD = d;
        near = b;
      }
    }
    for (; i < MAX_FIRES; i++) this.glows[i].visible = false;
    if (!this.light) return;
    if (near) {
      // Ein Feuer ist eine Fläche, keine Punktlampe: Das Licht sitzt über der Mitte der brennenden Felder (an einer
      // Wand also davor) und fällt langsam ab – sonst überstrahlt es die Wand daneben und fehlt ein paar Meter weiter.
      const lit = near.cells.filter((_, i) => near.mask & (1 << i));
      const n = Math.max(1, lit.length);
      const mid = (k: 'x' | 'y' | 'z') => (lit.length ? lit.reduce((s, c) => s + c[k], 0) / n : near.pos[k]);
      this.light.position.set(mid('x') + 0.12 * Math.sin(t * 7), mid('y') + 1.3, mid('z') + 0.12 * Math.cos(t * 9));
      this.light.intensity = strength(near, t) * (6 + 0.9 * Math.sin(t * 19) + 0.7 * Math.sin(t * 31.7));
    } else this.light.intensity = 0;
  }

  /** Das nächste Feuer als Lichtstelle für dunkle Bereiche (darkPass.ts) */
  glow(): DarkSpot | null {
    const l = this.light;
    if (!l || l.intensity <= 0) return null;
    const k = l.intensity / 6;
    return { p: l.position, r: 5, c: [k, k * 0.52, k * 0.2] };
  }

  dispose() {
    this.field.dispose();
    this.glows[0].geometry.dispose();
    for (const g of this.glows) (g.material as THREE.Material).dispose();
    this.glowMat.dispose();
    this.group.removeFromParent();
  }
}

/** Anteil der brennenden Fläche × Auf- und Abklingen */
function strength(b: Burn, t: number) {
  let n = 0;
  for (let m = b.mask; m; m &= m - 1) n++;
  return Math.sqrt(n / Math.max(1, b.cells.length)) * Math.min(1, Math.max(0, t - b.born) / 0.8) * Math.min(1, Math.max(0, b.until - t) / 0.9);
}
