import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { CASES, ITEMS, itemOf, RARITIES, SKIN_BY_ID, WEAPONS, WEAPON_BY_ID, type Item } from '@strike/shared';
import { SHEET, SHEET_COLS, SHEET_ROWS } from '../../ui/itemSheet';
import { assetTexture } from './assets';
import { buildCase, loadCase, type CaseModel } from './caseModel';
import { CharacterModel } from './characters';
import { loadPaint } from './paints';
import { preloadCharacters } from './rig';
import { buildWeaponModel, preloadWeaponModels } from './weaponModels';

/**
 * Schaustücke im Arsenal der Basis: Waffenwand mit den eigenen Skins, Kisten auf dem Drehteller, Waffen und Puppen in
 * den Schaufenstern, Bilder der seltensten Gegenstände an den Wänden und ein echter Spiegel im Atelier.
 * Ortskoordinaten wie `arsenal` in hubBuild.ts: Mitte des Hauses, +z zum Platz, x −8 Waffenkammer, 0 Depot, 8 Atelier.
 */
const PI = Math.PI;
const WALL_ROWS = 4;
/** Vorderkante der Rückwand */
const BACK = -9;

const byRarity = (kind: Item['kind']) => ITEMS.filter((i) => i.kind === kind).sort((a, b) => RARITIES.findIndex((r) => r.id === b.rarity) - RARITIES.findIndex((r) => r.id === a.rarity));

/** Bilder an den Seitenwänden, Mitte der Fläche; hubBuild.ts baut Rahmen und Schild dazu */
export interface Framed {
  item: Item;
  x: number;
  y: number;
  z: number;
  /** +1 = schaut nach +x */
  side: 1 | -1;
  w: number;
}
export const PIC_ASPECT = 384 / 240;
export const FRAMED: Framed[] = (() => {
  const out: Framed[] = [];
  const pick = (...paints: string[]) => paints.map((p) => itemOf(`p_${p}`)!);
  const row = (items: Item[], x: number, side: 1 | -1, y: number, w: number) => items.forEach((item, i) => out.push({ item, x, y, z: -6.5 + i * 2.75, side, w }));
  // Seltene Lacke aus allen Kisten, je Wand gemischt
  row(pick('jelly', 'prototype', 'wave'), -11.5, 1, 1.95, 2.1);
  row(pick('lightning', 'koi', 'vanitas'), -4.27, -1, 1.95, 2.1);
  row(pick('neontiger', 'irises', 'emerald'), -3.73, 1, 1.95, 2.1);
  row(pick('synth', 'redstorm', 'prisma'), 3.73, -1, 1.95, 2.1);
  row(byRarity('outfit').slice(0, 3), 4.27, 1, 2.85, 1.7);
  row(byRarity('glove').slice(0, 3), 11.5, -1, 2.85, 1.7);
  return out;
})();

/** Schaufenster: [x, Waffe, Lack]; dazu zwei Puppen [x, Seite, Aussehen, Kleidung] */
export const WINDOW_GUNS = [[-10.8, 'awm', 'p_wave'], [-5.2, 'ak', 'p_vanitas'], [-2.8, 'm4', 'p_lightning'], [2.8, 'awm', 'p_jelly']] as const;
export const WINDOW_FIGURES = [[5.2, 'aegis', 1, 'o_seigaiha', 'g_serpent'], [10.8, 'raven', 2, 'o_leaves', 'g_leather']] as const;
export const WINDOW_Z = 8.4;

export class HubShow {
  readonly group = new THREE.Group();
  private trash: { dispose(): void }[] = [];
  private cases: CaseModel[] = [];
  private turntable = new THREE.Group();
  private turning: THREE.Object3D[] = [];
  private figures: { m: CharacterModel; x: number; yaw: number; seed: number }[] = [];
  private wall: THREE.Group | null = null;
  private mirror: Reflector | null = null;
  private draw: THREE.Object3D['onBeforeRender'] | null = null;
  private center = new THREE.Vector3();
  private glass = new THREE.Vector3();
  private faces = new THREE.Vector3();
  private near = false;
  private gone = false;

  constructor(
    private at: THREE.Matrix4,
    private skinOf: (weapon: string) => string | undefined,
    o: { full: boolean; mirror: boolean },
  ) {
    this.group.name = 'hub:show';
    this.group.applyMatrix4(at);
    this.center.set(0, 2, -2).applyMatrix4(at);
    this.pictures();
    if (o.mirror) this.hang();
    void this.load(o.full).catch((e) => console.error('[basis] Schaustücke', e));
  }

  private pictures() {
    const tex = assetTexture('paint/items.webp', { srgb: true, pack: null, repeat: false, tone: [34, 38, 46] });
    const list = FRAMED.map((f) => {
      const g = new THREE.PlaneGeometry(f.w, f.w / PIC_ASPECT),
        uv = g.getAttribute('uv') as THREE.BufferAttribute,
        n = SHEET.indexOf(f.item.id);
      for (let i = 0; i < uv.count; i++) uv.setXY(i, ((n % SHEET_COLS) + uv.getX(i)) / SHEET_COLS, 1 - (Math.floor(n / SHEET_COLS) + 1 - uv.getY(i)) / SHEET_ROWS);
      return g.rotateY((f.side * PI) / 2).translate(f.x + f.side * 0.07, f.y, f.z);
    });
    const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: new THREE.Color().setScalar(1.25), blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    const g = mergeGeometries(list)!;
    for (const x of list) x.dispose();
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'brushes:hub:pictures';
    mesh.renderOrder = 2;
    this.group.add(mesh);
    this.trash.push(tex, m, g);
  }

  /** Spiegel: gerechnet wird nur, wenn man davorsteht und hineinschaut (`reflect`) */
  private hang() {
    const g = new THREE.PlaneGeometry(3.9, 3.1),
      r = (this.mirror = new Reflector(g, { textureWidth: 1024, textureHeight: 814, clipBias: 0.003, color: 0x7f7f7f, multisample: 4 }));
    r.name = 'brushes:hub:mirror';
    r.position.set(8, 2.05, BACK + 0.19);
    this.draw = r.onBeforeRender;
    r.onBeforeRender = () => {};
    r.visible = false;
    this.group.add(r);
    this.glass.copy(r.position).applyMatrix4(this.at);
    this.faces.set(0, 0, 1).transformDirection(this.at);
    this.trash.push(g, r);
  }

  /** Vor dem Bild aufrufen; true = der Spiegel wurde gerechnet (dann ist das Meer im Rücken) */
  reflect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): boolean {
    const r = this.mirror;
    if (!r || !this.draw) return false;
    const to = this.v.setFromMatrixPosition(camera.matrixWorld).sub(this.glass),
      front = to.dot(this.faces);
    const on = front > 0.1 && front < 17 && to.lengthSq() < 19 * 19 && camera.getWorldDirection(this.w).dot(this.faces) < -0.25;
    r.visible = on;
    if (on) this.draw.call(r, renderer, scene, camera, r.geometry, r.material as THREE.Material, null as unknown as THREE.Group);
    return on;
  }
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();

  private async load(full: boolean) {
    // Kisten in halber Auflösung: Von den großen Lackbildern bleibt nur eine feste Zahl im Speicher (`KEEP` in paints.ts)
    await Promise.all([preloadWeaponModels(), ...CASES.map((c) => loadCase(c.id, false))]);
    if (this.gone) return;
    this.weapons();
    // Fünf Kisten auf dem Teller, Schlösser nach außen
    CASES.forEach((c, i) => {
      const m = buildCase(c.id, false),
        a = (i * 2 * PI) / CASES.length;
      m.root.position.set(Math.sin(a) * 0.9, 0.5, Math.cos(a) * 0.9);
      m.root.scale.setScalar(0.8);
      m.root.rotation.y = a;
      m.light(c.color, 1.6);
      this.cases.push(m);
      this.turntable.add(m.root);
    });
    this.turntable.position.set(0, 0, -4);
    this.group.add(this.turntable);
    await Promise.all(WINDOW_GUNS.map(([, , skin]) => loadPaint(SKIN_BY_ID[skin].paint!, full)));
    if (this.gone) return;
    for (const [x, id, skin] of WINDOW_GUNS) {
      const def = WEAPON_BY_ID[id],
        gun = buildWeaponModel(def, full, skin),
        g = new THREE.Group(),
        box = new THREE.Box3().setFromObject(gun),
        s = 1.35 / (box.max.z - box.min.z);
      gun.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-1);
      const tilt = new THREE.Group();
      tilt.add(gun);
      tilt.rotation.set(-0.35, PI / 2, 0, 'YXZ');
      g.add(tilt);
      g.scale.setScalar(s);
      g.position.set(x, 1.72, WINDOW_Z);
      this.turning.push(g);
      this.group.add(g);
    }
    await Promise.all([preloadCharacters(['aegis2', 'raven3']), ...WINDOW_FIGURES.flatMap(([, , , o, g]) => [loadPaint(itemOf(o)!.paint, full), loadPaint(itemOf(g)!.paint, full)])]);
    if (this.gone) return;
    WINDOW_FIGURES.forEach(([x, kind, look, outfit, glove], i) => {
      const m = new CharacterModel(kind, 1, 11 + i * 4, look);
      m.setWear({ outfit, glove }, full);
      this.group.add(m.root);
      this.figures.push({ m, x, yaw: PI + (i ? -0.25 : 0.25), seed: i * 3.1 });
    });
    this.pose(0, 0);
  }

  /** Waffenkammer: die echten Modelle an der Wand */
  private weapons() {
    if (this.wall) this.group.remove(this.wall);
    const wall = (this.wall = new THREE.Group());
    wall.name = 'hub:weapons';
    const guns = WEAPONS.filter((w) => !['claws', 'knife'].includes(w.id) && w.visual.body !== 'grenade').sort((a, b) => a.visual.length - b.visual.length);
    const per = Math.ceil(guns.length / WALL_ROWS);
    guns.forEach((def, i) => {
      const row = Math.floor(i / per),
        n = Math.min(per, guns.length - row * per),
        col = (i % per) - (n - 1) / 2,
        s = row ? Math.min(1.55, 1.42 / def.visual.length) : 1.75;
      const o = buildWeaponModel(def, false, this.skinOf(def.id));
      // Lauf nach links, Mitte der Waffe auf den Haken
      o.rotation.y = PI / 2;
      o.scale.setScalar(s);
      o.position.set(-8 + col * (6.3 / per) + def.visual.length * 0.3 * s, 1.6 + row * 0.64, BACK + 0.29);
      wall.add(o);
    });
    // auf dem Werktisch: Messer und Granaten
    WEAPONS.filter((w) => w.id === 'knife' || w.visual.body === 'grenade').forEach((def, i) => {
      const o = buildWeaponModel(def, false, this.skinOf(def.id));
      if (def.id === 'knife') o.rotation.set(0, PI / 2 - 0.5, PI / 2, 'YXZ');
      o.position.set(-9.3 + i * 0.62, def.id === 'knife' ? 1.04 : 1.08, BACK + 1.9);
      wall.add(o);
    });
    wall.traverse((o) => void (o.castShadow = false));
    this.group.add(wall);
  }

  /** Nach einem Besuch in der Waffenkammer: neue Skins an die Wand */
  dress() {
    if (this.wall) this.weapons();
  }

  private pose(dt: number, t: number) {
    for (const f of this.figures) f.m.update({ x: f.x, y: 0.24, z: WINDOW_Z, yaw: f.yaw, pitch: -0.03, duck: 0, alive: true, onGround: true, vx: 0, vz: 0, firing: false, reload: null, planting: false, weapon: null }, dt, t + f.seed);
  }

  animate(t: number, dt: number) {
    if (!this.near) return;
    this.turntable.rotation.y = t * 0.22;
    this.turning.forEach((g, i) => (g.rotation.y = Math.sin(t * 0.4 + i * 1.7) * 0.5));
    this.cases.forEach((m, i) => m.light(CASES[i].color, 1.5 + 0.5 * Math.sin(t * 2 + i * 2.1)));
    this.pose(dt, t);
  }

  focus(p: THREE.Vector3) {
    const d = p.distanceToSquared(this.center);
    this.near = d < 32 * 32;
    if (this.wall) this.wall.visible = d < 40 * 40;
    this.turntable.visible = d < 50 * 50;
  }

  dispose() {
    this.gone = true;
    for (const c of this.cases) c.dispose();
    for (const f of this.figures) f.m.dispose();
    for (const t of this.trash) t.dispose();
  }
}
