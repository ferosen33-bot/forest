import * as THREE from 'three';
import { GRENADE_RULES, WEAPON_BY_ID, readDrop, type CollisionWorld, type DropSnap, type Vec3 } from '@strike/shared';
import { buildWeaponModel } from './weaponModels';

/**
 * Waffen am Boden. Der Server schickt nur Lage und Gierwinkel; hier werden sie zeitlich passend zu den Figuren
 * (gleiche Verzögerung) gezeigt, überschlagen sich im Flug und legen sich danach flach auf den Untergrund.
 */
interface Item {
  id: number;
  weapon: string;
  pos: Vec3;
  root: THREE.Group;
  model: THREE.Group;
  /** Einzelmodell geladen? Mitte und Dicke gelten erst dann */
  fitted: boolean;
  half: number;
  yaw: number;
  born: number;
  gone: number;
  buf: { t: number; x: number; y: number; z: number }[];
  flat: THREE.Quaternion | null;
}

const UP = new THREE.Vector3(0, 1, 0);
const box = new THREE.Box3(),
  mid = new THREE.Vector3(),
  size = new THREE.Vector3(),
  axis = new THREE.Vector3();

export class GroundWeapons {
  private items = new Map<number, Item>();

  constructor(
    private scene: THREE.Scene,
    private world: CollisionWorld,
  ) {}

  /** Liegende Waffen laut letztem Snapshot (für „angesehene Waffe“) */
  *current(): Iterable<Item> {
    for (const i of this.items.values()) if (i.gone === Infinity && i.root.visible) yield i;
  }
  get count() {
    return this.items.size;
  }

  sync(rows: DropSnap[] | undefined, tick: number) {
    const seen = new Set<number>();
    for (const row of rows ?? []) {
      const d = readDrop(row);
      seen.add(d.id);
      let i = this.items.get(d.id);
      if (!i) {
        const root = new THREE.Group();
        const model = buildWeaponModel(WEAPON_BY_ID[d.weapon], false, d.skin);
        root.add(model);
        root.visible = false;
        root.quaternion.setFromEuler(new THREE.Euler(0.2, d.yaw, 0.3));
        this.scene.add(root);
        this.items.set(d.id, (i = { id: d.id, weapon: d.weapon, pos: d.pos, root, model, fitted: false, half: 0.03, yaw: d.yaw, born: tick, gone: Infinity, buf: [], flat: null }));
      }
      i.pos = d.pos;
      // Liegt still: Anfang der Ruhe bleibt stehen, nur der letzte Eintrag wandert mit
      const same = (b?: Vec3) => !!b && b.x === d.pos.x && b.y === d.pos.y && b.z === d.pos.z;
      const last = i.buf.at(-1);
      if (last && same(last) && same(i.buf.at(-2))) last.t = Math.max(last.t, tick);
      else i.buf.push({ t: tick, ...d.pos });
      if (i.buf.length > 24) i.buf.shift();
    }
    for (const i of this.items.values()) if (!seen.has(i.id) && i.gone === Infinity) i.gone = tick;
  }

  /** `tick` = gerade dargestellter Server-Tick (auch in der Killcam) */
  update(dt: number, tick: number, replay = false) {
    for (const i of this.items.values()) {
      if (tick >= i.gone && !replay) {
        i.root.removeFromParent();
        this.items.delete(i.id);
        continue;
      }
      i.root.visible = tick >= i.born && tick < i.gone;
      if (!i.root.visible) continue;
      if (!i.fitted) this.fit(i);
      let a = i.buf[0],
        b = a;
      for (const s of i.buf) {
        if (s.t <= tick) a = b = s;
        else {
          b = s;
          break;
        }
      }
      const f = b.t > a.t ? Math.min(1, (tick - a.t) / (b.t - a.t)) : 0;
      const p = i.root.position;
      const ox = p.x,
        oz = p.z,
        oy = p.y;
      p.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f + i.half - GRENADE_RULES.radius, a.z + (b.z - a.z) * f);
      const moving = a !== b && Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > 0.012;
      if (moving && !i.flat) {
        const dx = p.x - ox,
          dz = p.z - oz,
          d = Math.min(0.3, Math.hypot(dx, p.y - oy, dz));
        if (d > 1e-4) i.root.rotateOnWorldAxis(axis.set(dz, 0.4 * d, -dx).normalize(), d * 3.2);
      } else {
        i.flat ??= this.lie(i);
        i.root.quaternion.slerp(i.flat, 1 - Math.exp(-16 * dt));
      }
    }
  }

  /** Modell um seine Mitte drehen lassen */
  private fit(i: Item) {
    i.model.position.set(0, 0, 0);
    box.makeEmpty();
    i.model.updateMatrixWorld(true);
    const inv = i.root.matrixWorld.clone().invert();
    i.model.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (!g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      box.union(g.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
    });
    if (box.isEmpty()) return;
    box.getCenter(mid);
    i.model.position.copy(mid).negate();
    i.half = Math.max(0.012, box.getSize(size).x / 2);
    i.fitted = !!i.model.userData.glb;
  }

  /** Flach auf die Seite, passend zur Neigung des Bodens */
  private lie(i: Item) {
    const e = i.buf.at(-1)!;
    const h = this.world.raycast({ x: e.x, y: e.y + 0.1, z: e.z }, { x: 0, y: -1, z: 0 }, 1);
    const n = h && h.ny > 0.5 ? new THREE.Vector3(h.nx, h.ny, h.nz) : UP;
    const q = new THREE.Quaternion().setFromAxisAngle(UP, i.yaw);
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(i.root.quaternion).y < 0 ? -1 : 1;
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (side * Math.PI) / 2));
    return q.premultiply(new THREE.Quaternion().setFromUnitVectors(UP, n));
  }

  clear() {
    for (const i of this.items.values()) i.root.removeFromParent();
    this.items.clear();
  }
}
