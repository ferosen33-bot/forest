import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HUB_COLOR, WEAPONS, type HubPiece, type MapDef } from '@strike/shared';
import { assetUrl, track } from './assets';
import { moving, STEADY_GLOW } from './blending';
import { BUILD, gateField, label, quad, type Ctx } from './hubBuild';
import { arenaBanner, arenaScreen, boardFace, gateIcon, gateMaterial, globeTexture, holoMaterial, Ink, ledMaterial, OPEN_MODES, pathMaterial, pavingMaterial, ticker } from './hubInk';
import { PlaceKit } from './placeKit';
import { buildWeaponModel, preloadWeaponModels } from './weaponModels';

/** Bauten der Basis (Karte „hub“): alles Feste liegt in wenigen großen Netzen, dazu Tore, Leuchtwände und die Waffenwand */

const PI = Math.PI;
const SHORT: Record<string, string> = { ranked: 'RANKED', training: 'SCHIESSSTAND', tutorial: 'GRUNDKURS', nades: 'GRANATEN' };
/** Reihenfolge an der Waffenwand: von den Pistolen unten bis zu den Gewehren oben */
const WALL_ROWS = 4;

interface Gate {
  id: string;
  mat: THREE.ShaderMaterial;
  pos: THREE.Vector3;
  near: number;
}

export class HubScene {
  readonly group = new THREE.Group();
  private trash: { dispose(): void }[] = [];
  private gates: Gate[] = [];
  private emblem = new THREE.Group();
  private globe: THREE.Mesh | null = null;
  private wall: THREE.Group | null = null;
  private wallAt = new THREE.Vector3();
  private disposed = false;
  /** Waffen an der Wand tragen die eigenen Skins */
  skinOf: (weapon: string) => string | undefined = () => undefined;

  constructor(
    private map: MapDef,
    kit: PlaceKit,
  ) {
    this.group.name = 'hub';
    const ink = new Ink();
    const c: Ctx = { k: kit, ink, quads: [], detail: kit.detail, at: new THREE.Matrix4() };
    const hub = map.hub!;
    for (const p of hub.pieces) {
      kit.place(p.pos.x, p.pos.y, p.pos.z, p.yaw);
      c.at.makeRotationY(p.yaw).setPosition(p.pos.x, p.pos.y, p.pos.z);
      BUILD[p.kind]?.(c, p);
      if (p.kind === 'gate') this.gate(c, p);
      else if (p.kind === 'board') this.board(c, p);
      else if (p.kind === 'arena') this.arena(c, p);
      else if (p.kind === 'terminal') this.terminal(c);
      else if (p.kind === 'halo') this.sign(p);
      else if (p.kind === 'arsenal') void this.weapons(c.at.clone());
    }
    this.paths(hub.pieces.filter((p) => p.kind === 'path'));
    this.paving();
    const built = kit.build();
    if (built) {
      built.group.name = 'hub:built';
      this.group.add(built.group);
      this.trash.push(...built.geometries);
    }
    this.lettering(c);
    void ink.draw();
    this.trash.push(ink.tex);
  }

  private mesh(g: THREE.BufferGeometry, m: THREE.Material, name: string, at?: THREE.Matrix4): THREE.Mesh {
    const o = new THREE.Mesh(g, m);
    o.name = `brushes:hub:${name}`;
    if (at) o.applyMatrix4(at);
    this.trash.push(g, m);
    this.group.add(o);
    return o;
  }

  private gate(c: Ctx, p: HubPiece) {
    const { x: w, y: h, z: d } = p.size!,
      id = p.text!,
      st = this.map.hub!.stations.find((s) => s.id === id)!;
    let pic: THREE.Texture | null = null;
    if (st.map) {
      const url = `hub/${st.map}.jpg`;
      pic = new THREE.TextureLoader().load(assetUrl(url), () => undefined, undefined, () => (mat.uniforms.uHas.value = 0));
      pic.colorSpace = THREE.SRGBColorSpace;
      pic.anisotropy = 8;
      this.trash.push(pic);
      void track(Promise.resolve(), url);
    }
    const icon = st.map ? null : { tex: c.ink.tex, cell: c.ink.cell(`gate:${id}`, 320, 320, gateIcon(id, p.color!)) };
    const mat = gateMaterial(p.color!, [w, h], pic, icon);
    const at = c.at.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -d / 2 + 0.12));
    this.mesh(gateField(w, h), mat, `gate:${id}`, at);
    this.gates.push({ id, mat, pos: new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z), near: 0 });
    // Name über dem Tor
    if (id === 'ranked') return;
    const zone = p.color === HUB_COLOR.zombie ? { y: 5.41, z: d / 2 + 0.76, s: 0.4 } : p.color === HUB_COLOR.training ? { y: 5.25, z: 1.86, s: 0.5 } : { y: h + 0.62, z: d / 2 + 0.105, s: 0.42 };
    const text = SHORT[id] ?? st.name;
    label(c, text, 0, zone.y, zone.z, zone.s, 0xffffff, 1.7, { px: 88 });
  }

  private board(c: Ctx, p: HubPiece) {
    const { x: w, y: h, z: d } = p.size!;
    if (p.text === 'info') {
      const cell = c.ink.cell('board:info', 256, 480, boardFace('info', 'AUSKUNFT'));
      for (const s of [1, -1]) quad(c, cell, 0, h * 0.53, s * (d * 0.3 + 0.004), w - 0.12, h - 0.34, 0xffffff, 1.25, s > 0 ? 0 : PI);
      return;
    }
    const st = this.map.hub!.stations.find((s) => s.id === p.text)!;
    const cell = c.ink.cell(`board:${p.text}`, 380, 440, boardFace(p.text!, st.name));
    quad(c, cell, 0, 0.33 + (h - 0.65) / 2, 0.126, w - 0.5, h - 0.75, 0xffffff, 1.3);
  }

  private led(at: THREE.Matrix4, tex: THREE.Texture, x: number, y: number, z: number, w: number, h: number, name: string, o: Parameters<typeof ledMaterial>[1], u = 1) {
    const g = new THREE.PlaneGeometry(w, h),
      uv = g.getAttribute('uv') as THREE.BufferAttribute,
      m = new Float32Array(uv.count * 2);
    for (let i = 0; i < uv.count; i++) {
      m.set([uv.getX(i) * w, uv.getY(i) * h], i * 2);
      uv.setX(i, uv.getX(i) * u);
    }
    g.setAttribute('meters', new THREE.BufferAttribute(m, 2));
    return { g: g.translate(x, y, z).applyMatrix4(at), tex, name, o };
  }

  private arena(c: Ctx, p: HubPiece) {
    const s = this.led(c.at, arenaScreen(), 0, 11.13, 0.36, 11, 4.81, 'screen', { pitch: 0.05, gain: 1.75, sweep: 0.5 });
    this.trash.push(s.tex);
    this.mesh(s.g, ledMaterial(s.tex, s.o), s.name);
    const tex = arenaBanner();
    this.trash.push(tex);
    const list = [9.4, 13.4, 17.4, 21.4].flatMap((x) => [-x, x]).map((x) => this.led(c.at, tex, x, 7.4, 0.12, 2.6, 7.8, '', { pitch: 0.05 }).g);
    this.mesh(mergeGeometries(list)!, ledMaterial(tex, { pitch: 0.05, gain: 1.35, sweep: 0.35 }), 'banners');
    for (const g of list) g.dispose();
    // seitlich an der Terrasse: wohin die Treppe führt
    for (const q of [-1, 1]) label(c, 'RANKED', q * 12.6, -1.4, 20.02, 0.5, p.color!, 1.6, { px: 88 });
  }

  private terminal(c: Ctx) {
    const parts = ['ABFLUG JEDERZEIT', ...OPEN_MODES, 'DURCH EIN TOR GEHEN'];
    const tex = ticker(parts, HUB_COLOR.unranked);
    this.trash.push(tex);
    const s = this.led(c.at, tex, -1.5, 6.55, -7.86, 32, 0.75, 'ticker', { pitch: 0.055, gain: 1.7, scroll: 0.012 });
    this.mesh(s.g, ledMaterial(tex, s.o), s.name);
    // Weltkugel über dem Tresen
    const t = globeTexture();
    this.trash.push(t);
    this.globe = this.mesh(new THREE.SphereGeometry(0.62, 40, 24), holoMaterial(t, 0.9), 'globe', c.at.clone().multiply(new THREE.Matrix4().makeTranslation(1.7, 2.05, 0.7)));
  }

  /** Markenzeichen, das sich über dem Ring dreht */
  private sign(p: HubPiece) {
    const poly = (a: number[]) => new THREE.Shape(Array.from({ length: a.length / 2 }, (_, i) => new THREE.Vector2(a[i * 2] - 32, 32 - a[i * 2 + 1])));
    const frame = poly([14, 4, 50, 4, 60, 14, 60, 50, 50, 60, 14, 60, 4, 50, 4, 14]);
    frame.holes.push(poly([15, 7, 7, 15, 7, 49, 15, 57, 49, 57, 57, 49, 57, 15, 49, 7]));
    const list = ([[frame, 0xf4f8ff, 1.5, 3], [poly([18, 46, 32, 16, 41, 16, 27, 46]), 0xff6a1a, 2.6, 6], [poly([30, 50, 44, 20, 52, 20, 38, 50]), 0x19d3ff, 2.2, 6]] as const).map(([s, col, k, d]) => {
      const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2),
        q = new THREE.Color(col).multiplyScalar(k),
        a = new Float32Array(g.getAttribute('position').count * 3);
      const nr = g.getAttribute('normal');
      for (let i = 0; i < a.length / 3; i++) {
        const f = Math.abs(nr.getZ(i)) > 0.5 ? 1 : 0.45;
        a.set([q.r * f, q.g * f, q.b * f], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return g;
    });
    const g = mergeGeometries(list)!;
    for (const x of list) x.dispose();
    const m = moving(new THREE.MeshBasicMaterial({ vertexColors: true }));
    const o = new THREE.Mesh(g.scale(0.055, 0.055, 0.055), m);
    o.name = 'brushes:hub:emblem';
    this.trash.push(g, m);
    this.emblem.add(o);
    this.emblem.position.set(p.pos.x, p.size!.y + 3.6, p.pos.z);
    this.group.add(this.emblem);
    // weicher Lichtkegel vom Becken zum Zeichen
    const cone = new THREE.CylinderGeometry(2.6, 5.2, 14, 48, 1, true).translate(0, 7.4, 0);
    const beam = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      ...STEADY_GLOW,
      vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vN, vV; void main() { vUv = uv; vN = normalMatrix * normal; vec4 q = modelViewMatrix * vec4(position, 1.0); vV = q.xyz; gl_Position = projectionMatrix * q; }`,
      fragmentShader: /* glsl */ `varying vec2 vUv; varying vec3 vN, vV; void main() { float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(1.0, 0.62, 0.32) * 0.34, f * f * (1.0 - vUv.y) * smoothstep(0.0, 0.1, vUv.y) * 0.4); }`,
    });
    this.mesh(cone, beam, 'beam').renderOrder = 3;
  }

  private paths(list: HubPiece[]) {
    const pos: number[] = [],
      uv: number[] = [],
      col: number[] = [];
    let run = 0,
      last: HubPiece | null = null;
    for (const p of list) {
      const a = p.pos,
        b = p.to!,
        L = Math.hypot(b.x - a.x, b.z - a.z),
        dx = (b.x - a.x) / L,
        dz = (b.z - a.z) / L,
        w = 0.55,
        e = 0.045;
      run = last && last.color === p.color && last.to!.x === a.x && last.to!.z === a.z ? run : 0;
      last = p;
      const c = new THREE.Color(p.color!).multiplyScalar(1.5),
        P = (s: number, side: number) => [a.x + dx * s - dz * w * side, a.y + 0.014, a.z + dz * s + dx * w * side];
      for (const [s, side] of [[-e, -1], [L + e, 1], [L + e, -1], [-e, -1], [-e, 1], [L + e, 1]]) {
        pos.push(...P(s, side));
        uv.push(run + s, side);
        col.push(c.r, c.g, c.b);
      }
      run += L;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = pathMaterial();
    m.side = THREE.DoubleSide;
    this.mesh(g, m, 'path').renderOrder = 2;
  }

  /** Fugen und Bänder über den hellen Steinflächen: [x0, z0, x1, z1, y, Art] */
  private paving() {
    const list = ([[-34, -30, 34, 34, 0, 0], [-26, -32, 26, -30, 0, 1], [-26, -38, -12, -32, 0, 1], [12, -38, 26, -32, 0, 1], [-26, -52, 26, -38, 3, 1], [34, -24, 56.6, 18, 0, 1], [34, 18, 40, 46, 0, 1], [40, 18, 60, 22, 0, 1], [40.4, 22.4, 59, 45.6, 0, 2], [-54, -46.6, -26, -30, 0, 2], [-54, -30, -34, -24, 0, 2]] as const).map(([x0, z0, x1, z1, y, k]) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-PI / 2).translate((x0 + x1) / 2, y + 0.004, (z0 + z1) / 2);
      g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(k), 1));
      return g;
    });
    this.mesh(mergeGeometries(list)!, pavingMaterial(), 'paving').renderOrder = 1;
    for (const g of list) g.dispose();
  }

  private lettering(c: Ctx) {
    const list = c.quads
      .filter((q) => q.k > 0)
      .map((q) => {
        const g = new THREE.PlaneGeometry(q.w, q.h),
          uv = g.getAttribute('uv') as THREE.BufferAttribute,
          col = new Float32Array(uv.count * 3),
          [u0, v0, u1, v1] = q.cell;
        const rgb = typeof q.color === 'number' ? new THREE.Color(q.color).toArray() : q.color;
        for (let i = 0; i < uv.count; i++) {
          uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
          col.set([rgb[0] * q.k, rgb[1] * q.k, rgb[2] * q.k], i * 3);
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        return g.applyMatrix4(q.m);
      });
    const m = new THREE.MeshBasicMaterial({ map: c.ink.tex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    this.mesh(mergeGeometries(list)!, m, 'ink').renderOrder = 2;
    for (const g of list) g.dispose();
  }

  /** Waffenkammer: die echten Modelle an der Wand, mit den eigenen Skins */
  private async weapons(at: THREE.Matrix4) {
    await preloadWeaponModels();
    if (this.disposed) return;
    const wall = (this.wall = new THREE.Group());
    wall.name = 'hub:weapons';
    wall.applyMatrix4(at);
    const guns = WEAPONS.filter((w) => !['claws', 'knife'].includes(w.id) && w.visual.body !== 'grenade').sort((a, b) => a.visual.length - b.visual.length);
    const per = Math.ceil(guns.length / WALL_ROWS);
    guns.forEach((def, i) => {
      const row = Math.floor(i / per),
        n = Math.min(per, guns.length - row * per),
        col = (i % per) - (n - 1) / 2;
      const o = buildWeaponModel(def, false, this.skinOf(def.id));
      // Lauf nach links, Mitte der Waffe auf den Haken
      o.rotation.y = PI / 2;
      o.position.set(-8 + col * (6.3 / per) + def.visual.length * 0.3, 1.6 + row * 0.64, -8.72);
      wall.add(o);
    });
    // auf dem Werktisch: Messer und Granaten
    WEAPONS.filter((w) => w.id === 'knife' || w.visual.body === 'grenade').forEach((def, i) => {
      const o = buildWeaponModel(def, false, this.skinOf(def.id));
      if (def.id === 'knife') o.rotation.set(0, PI / 2 - 0.5, PI / 2, 'YXZ');
      o.position.set(-9.3 + i * 0.62, def.id === 'knife' ? 1.04 : 1.08, -7.1);
      wall.add(o);
    });
    wall.traverse((o) => void (o.castShadow = false));
    this.wallAt.set(-8, 2, -8).applyMatrix4(at);
    this.group.add(wall);
  }

  animate = (t: number, dt: number) => {
    this.emblem.rotation.y = t * 0.45;
    this.emblem.position.y = 12.8 + Math.sin(t * 0.7) * 0.12;
    if (this.globe) this.globe.rotation.y = t * 0.2;
    for (const g of this.gates) g.mat.uniforms.uNear.value += (g.near - (g.mat.uniforms.uNear.value as number)) * Math.min(1, dt * 5);
  };

  /** Standort der Kamera bzw. der eigenen Figur: das nächste Tor wird heller, Kleines in der Ferne entfällt */
  focus(p: THREE.Vector3) {
    for (const g of this.gates) g.near = p.distanceToSquared(g.pos) < 49 ? 1 : 0;
    if (this.wall) this.wall.visible = p.distanceToSquared(this.wallAt) < 42 * 42;
  }

  dispose() {
    this.disposed = true;
    for (const t of this.trash) t.dispose();
    this.trash = [];
  }
}
