import type { DarkSpot } from './darkPass';
import { GroundFires } from './groundFire';
import * as THREE from 'three';
import { MOVING } from './blending';
import { BloodDecals } from './bloodDecals';
import { MATERIALS, type MaterialId } from '@strike/shared';
import { SmokeClouds } from './smoke';
import { flashAtlas, shuffleFlash } from './flash';

/** Wiederverwendete (gepoolte) Effekte in der Welt: Tracer, Einschläge, Partikel, Rauch, Explosionen. */

function radialTexture(inner: string, outer: string, size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Zellen im Einschussloch-Atlas (4 × 2) */
export const HOLE_CELL = { stone: 0, metal: 1, wood: 2, glass: 3, dirt: 4, tile: 5, snow: 6 } as const;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Einschusslöcher je Material, prozedural gezeichnet (deterministisch): Beton/Stein mit hell abgeplatztem Krater
 * und Haarrissen, Metall mit blankem Ring um ein kleines Loch, Holz mit Splittern entlang der Maserung,
 * Glas als Sprung-Stern, Erde/Schnee als weiche Mulde, Fliesen mit kantigen Sprüngen.
 */
function holeAtlas() {
  const C = 128;
  const c = document.createElement('canvas');
  c.width = C * 4;
  c.height = C * 2;
  const ctx = c.getContext('2d')!;
  const cell = (i: number, draw: (r: () => number) => void) => {
    ctx.save();
    ctx.translate((i % 4) * C + C / 2, Math.floor(i / 4) * C + C / 2);
    ctx.beginPath();
    ctx.rect(-C / 2, -C / 2, C, C);
    ctx.clip();
    draw(rng(1000 + i * 77));
    ctx.restore();
  };
  const radial = (r0: number, r1: number, stops: [number, string][]) => {
    const g = ctx.createRadialGradient(0, 0, r0, 0, 0, r1);
    for (const [o, col] of stops) g.addColorStop(o, col);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r1, 0, Math.PI * 2);
    ctx.fill();
  };
  const blob = (r: () => number, rad: number, jag: number, fill: string) => {
    ctx.beginPath();
    const n = 18;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr = rad * (1 - jag / 2 + r() * jag);
      if (k === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const cracks = (r: () => number, n: number, len: number, w: number, col: string, kink = 0.5) => {
    ctx.strokeStyle = col;
    ctx.lineCap = 'round';
    for (let k = 0; k < n; k++) {
      let a = r() * Math.PI * 2;
      let x = 0,
        y = 0;
      ctx.lineWidth = w * (0.6 + r() * 0.8);
      ctx.beginPath();
      ctx.moveTo(x, y);
      const L = len * (0.5 + r() * 0.6);
      for (let d = 0; d < L; d += 6) {
        a += (r() - 0.5) * kink;
        x += Math.cos(a) * 6;
        y += Math.sin(a) * 6;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  };
  // Beton/Stein
  cell(0, (r) => {
    radial(0, 60, [[0, 'rgba(60,56,52,0.55)'], [0.5, 'rgba(70,66,60,0.25)'], [1, 'rgba(70,66,60,0)']]);
    blob(r, 30, 0.55, 'rgba(225,220,210,0.75)');
    blob(r, 20, 0.5, 'rgba(160,154,146,0.9)');
    cracks(r, 5, 52, 1.6, 'rgba(30,28,26,0.7)', 0.7);
    blob(r, 11, 0.4, 'rgba(22,20,19,1)');
    radial(0, 7, [[0, 'rgba(0,0,0,1)'], [1, 'rgba(0,0,0,0.9)']]);
  });
  // Metall
  cell(1, (r) => {
    radial(0, 44, [[0, 'rgba(40,36,32,0.5)'], [1, 'rgba(40,36,32,0)']]);
    radial(9, 24, [[0, 'rgba(235,235,230,0.95)'], [0.6, 'rgba(180,180,178,0.7)'], [1, 'rgba(150,150,150,0)']]);
    blob(r, 10, 0.25, 'rgba(18,16,15,1)');
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(-2, -2, 13, Math.PI * 0.9, Math.PI * 1.6);
    ctx.stroke();
    void r;
  });
  // Holz: Splitter längs der Maserung (x-Richtung)
  cell(2, (r) => {
    radial(0, 50, [[0, 'rgba(50,32,18,0.5)'], [1, 'rgba(50,32,18,0)']]);
    for (let k = 0; k < 14; k++) {
      const y = (r() - 0.5) * 26,
        L = 18 + r() * 36,
        dir = r() < 0.5 ? -1 : 1;
      ctx.fillStyle = r() < 0.5 ? 'rgba(220,180,130,0.85)' : 'rgba(150,105,60,0.85)';
      ctx.beginPath();
      ctx.moveTo(0, y - 2.5);
      ctx.lineTo(dir * L, y + (r() - 0.5) * 6);
      ctx.lineTo(0, y + 2.5);
      ctx.fill();
    }
    blob(r, 11, 0.5, 'rgba(25,16,10,1)');
  });
  // Glas: Sprung-Stern mit Ringen
  cell(3, (r) => {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    const n = 11;
    const ang: number[] = [];
    for (let k = 0; k < n; k++) ang.push((k / n) * Math.PI * 2 + (r() - 0.5) * 0.4);
    ctx.lineWidth = 1.4;
    for (const a of ang) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      let x = 0,
        y = 0,
        aa = a;
      for (let d = 0; d < 58; d += 7) {
        aa += (r() - 0.5) * 0.25;
        x += Math.cos(aa) * 7;
        y += Math.sin(aa) * 7;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.lineWidth = 1;
    for (const rad of [14, 27, 41]) {
      ctx.beginPath();
      for (let k = 0; k <= n; k++) {
        const a = ang[k % n];
        const rr = rad * (0.85 + r() * 0.3);
        if (k === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.stroke();
    }
    radial(0, 12, [[0, 'rgba(255,255,255,0.95)'], [0.5, 'rgba(230,240,255,0.7)'], [1, 'rgba(230,240,255,0)']]);
    blob(r, 4, 0.4, 'rgba(10,10,12,0.9)');
  });
  // Erde/Sand: dunkle weiche Mulde mit Krümeln
  cell(4, (r) => {
    radial(0, 46, [[0, 'rgba(30,22,14,0.85)'], [0.35, 'rgba(45,34,22,0.6)'], [1, 'rgba(45,34,22,0)']]);
    for (let k = 0; k < 26; k++) {
      const a = r() * Math.PI * 2,
        d = 14 + r() * 34;
      ctx.fillStyle = r() < 0.5 ? 'rgba(40,30,20,0.7)' : 'rgba(120,100,76,0.6)';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * d, Math.sin(a) * d, 1 + r() * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  // Fliesen: kantige Sprünge
  cell(5, (r) => {
    radial(0, 40, [[0, 'rgba(60,56,52,0.4)'], [1, 'rgba(60,56,52,0)']]);
    blob(r, 18, 0.6, 'rgba(235,232,226,0.8)');
    cracks(r, 6, 60, 1.3, 'rgba(25,24,22,0.8)', 0.15);
    blob(r, 9, 0.4, 'rgba(18,17,16,1)');
  });
  // Schnee: blaugraue Mulde
  cell(6, (r) => {
    radial(0, 44, [[0, 'rgba(70,90,120,0.75)'], [0.4, 'rgba(110,130,160,0.4)'], [1, 'rgba(140,160,190,0)']]);
    blob(r, 9, 0.5, 'rgba(50,64,88,0.9)');
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Staubfarbe je Material (feiner als die Oberflächenklasse) */
const DUST: Partial<Record<MaterialId, number>> = {
  sandstone: 0xd2bc94, sandstone_dark: 0xa89070, brick: 0xa86650, concrete: 0xb8b4ac, concrete_dark: 0x8e8a84, asphalt: 0x6e6c6a,
  plaster: 0xdcd4c4, plaster_white: 0xf0ece4, pavement: 0xaca89f, sand: 0xd0b88a, dirt: 0x7e684c, crate: 0xa88458, wood: 0x9a7448,
  rubber: 0x3a3a3a, ice: 0xe4f2ff, snow: 0xf6f9ff, tile: 0xd8d4cc, terrazzo: 0xcac6bc, oak: 0xb99468, larch: 0x9a7a56,
};

interface Particle {
  alive: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  max: number;
  size: number;
  color: THREE.Color;
  gravity: number;
  drag: number;
  /** 0 = harter Splitter (beleuchtet), 1 = weiche Wolke (beleuchtet, wächst), 2 = glühend (unbeleuchtet) */
  kind: number;
  alpha: number;
}

const SURFACE_COLORS: Record<string, number> = { stone: 0xb8a890, metal: 0xffd27a, wood: 0x8a6a46, snow: 0xf4f8ff, glass: 0xcfe8ff, dirt: 0x8a7458, tile: 0xd0ccc4 };

const _o = new THREE.Object3D();
const _v = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();
type Spot = { x: number; y: number; z: number };

/** Leuchtspur: vorn hell, nach hinten auslaufend */
function tracerGeometry() {
  const g = new THREE.CylinderGeometry(0.0065, 0.002, 1, 5, 1, true).rotateX(Math.PI / 2);
  const p = g.getAttribute('position');
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(p.getZ(i) > 0 ? 1 : 0.04, i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

const _splash = new THREE.Vector3();

export class Effects {
  readonly group = new THREE.Group();
  private tracers: { mesh: THREE.Mesh; t: number; from: THREE.Vector3; to: THREE.Vector3; len: number; speed: number }[] = [];
  private particles: Particle[] = [];
  private points: THREE.Points;
  private pPos: Float32Array;
  private pCol: Float32Array;
  private pSize: Float32Array;
  private pAlpha: Float32Array;
  private pKind: Float32Array;
  /** Funken als kurze Striche (Kopf/Schwanz je Funke) */
  private sparks: { alive: boolean; p: THREE.Vector3; v: THREE.Vector3; life: number; max: number }[] = [];
  private sparkLines: THREE.LineSegments;
  private sPos: Float32Array;
  private sCol: Float32Array;
  private holes: THREE.InstancedMesh;
  private holeCell: THREE.InstancedBufferAttribute;
  private holeCount = 0;
  private lightLevel = new THREE.Color(1, 1, 1);
  private flashes: { light: THREE.PointLight; sprite: THREE.Sprite; flame: THREE.Texture; t: number; dur: number }[] = [];
  private smokeTint = new THREE.Color(0xc4c0b8);
  /** Rauchwolken (gezeichnet vom SmokePass, nicht Teil der Szene) */
  readonly smokes = new SmokeClouds();
  readonly fires: GroundFires;
  private flareTex = radialTexture('rgba(255,236,190,1)', 'rgba(255,140,40,0)');
  private maxParticles: number;
  private tracerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd08a).multiplyScalar(1.8), vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  private tracerGeo = tracerGeometry();

  constructor(
    private quality: 'low' | 'medium' | 'high',
  ) {
    this.maxParticles = quality === 'high' ? 1600 : quality === 'medium' ? 900 : 400;
    for (let i = 0; i < this.maxParticles; i++)
      this.particles.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, size: 0.05, color: new THREE.Color(), gravity: 9, drag: 1, kind: 0, alpha: 1 });
    this.pPos = new Float32Array(this.maxParticles * 3);
    this.pCol = new Float32Array(this.maxParticles * 3);
    this.pSize = new Float32Array(this.maxParticles);
    this.pAlpha = new Float32Array(this.maxParticles);
    this.pKind = new Float32Array(this.maxParticles);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.pSize, 1));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.pAlpha, 1));
    geo.setAttribute('kind', new THREE.BufferAttribute(this.pKind, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      ...MOVING,
      depthWrite: false,
      vertexColors: true,
      uniforms: { scale: { value: 600 }, uLight: { value: this.lightLevel } },
      vertexShader: `attribute float size; attribute float alpha; attribute float kind; varying vec3 vColor; varying float vAlpha; varying float vKind; uniform float scale; uniform vec3 uLight;
        void main(){ vColor = kind > 1.5 ? color : color * uLight; vAlpha = alpha; vKind = kind; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      // Splitter: fast harte Scheibe; Wolke: weicher Gauß-Fleck mit leicht unruhigem Rand
      fragmentShader: `varying vec3 vColor; varying float vAlpha; varying float vKind;
        void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard;
          float a = vKind > 0.5 && vKind < 1.5 ? exp(-d * d * 16.0) : smoothstep(0.5, 0.3, d);
          gl_FragColor = vec4(vColor, a * vAlpha); }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.group.add(this.points);
    // Einschusslöcher: ein Instanz-Mesh (1 Draw Call), beleuchtet, Atlas-Zelle je Instanz
    const decalCount = quality === 'high' ? 400 : quality === 'medium' ? 200 : 80;
    const holeMat = new THREE.MeshStandardMaterial({ map: holeAtlas(), transparent: true, depthWrite: false, roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4 });
    holeMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aCell;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((mod(aCell, 4.0) + uv.x) * 0.25, 0.5 * (1.0 - floor(aCell / 4.0)) + uv.y * 0.5);');
    };
    holeMat.customProgramCacheKey = () => 'bulletHoles';
    this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), holeMat, decalCount);
    this.holeCell = new THREE.InstancedBufferAttribute(new Float32Array(decalCount), 1);
    this.holes.geometry.setAttribute('aCell', this.holeCell);
    this.holes.count = 0;
    this.holes.frustumCulled = false;
    this.holes.renderOrder = 1;
    this.group.add(this.holes);
    this.gore = new BloodDecals(quality === 'high' ? 160 : quality === 'medium' ? 90 : 36);
    this.group.add(this.gore.mesh);
    // Funken
    const nSp = quality === 'low' ? 60 : 200;
    for (let i = 0; i < nSp; i++) this.sparks.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1 });
    this.sPos = new Float32Array(nSp * 6);
    this.sCol = new Float32Array(nSp * 6);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.sPos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(this.sCol, 3));
    this.sparkLines = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.sparkLines.frustumCulled = false;
    this.group.add(this.sparkLines);
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.tracers.push({ mesh, t: 1, from: new THREE.Vector3(), to: new THREE.Vector3(), len: 0, speed: 0 });
    }
    for (let i = 0; i < 8; i++) {
      const light = new THREE.PointLight(0xffb060, 0, 6, 2);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flareTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.visible = false;
      this.group.add(light, sprite);
      this.flashes.push({ light, sprite, flame: flashAtlas(), t: 1, dur: 0.05 });
    }
    this.fires = new GroundFires(quality, radialTexture('rgba(255,255,255,1)', 'rgba(0,0,0,0)'));
    this.group.add(this.fires.group);
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3) {
    const tr = this.tracers.find((x) => x.t >= 1) ?? this.tracers[0];
    tr.from.copy(from);
    tr.to.copy(to);
    tr.len = from.distanceTo(to);
    tr.t = 0;
    tr.speed = 900 / Math.max(1, tr.len);
    tr.mesh.visible = true;
  }

  /** Mündungsfeuer in der Welt (für andere Spieler; für sich selbst im Viewmodel) */
  muzzleFlash(pos: THREE.Vector3, size = 0.5, withLight = true) {
    const f = this.flashes.find((x) => x.t >= x.dur) ?? this.flashes[0];
    f.t = 0;
    f.dur = 0.05;
    f.sprite.material.map = f.flame;
    shuffleFlash(f.sprite.material);
    f.sprite.material.color.setRGB(2, 1.75, 1.4);
    f.sprite.position.copy(pos);
    f.sprite.scale.setScalar(size * 1.5);
    f.sprite.visible = true;
    f.light.position.copy(pos);
    f.light.intensity = withLight ? 6 : 0;
  }

  /** Eigener Schuss: Flamme zeigt die Waffe selbst, hier nur das Licht auf der Umgebung und ein Hauch Rauch */
  ownShot(pos: THREE.Vector3, dir: THREE.Vector3, size: number) {
    if (this.quality !== 'low') {
      const f = this.flashes.find((x) => x.t >= x.dur) ?? this.flashes[0];
      f.t = 0;
      f.dur = 0.05;
      f.sprite.visible = false;
      f.light.position.copy(pos);
      f.light.intensity = 5 * size;
    }
    _v.copy(dir).multiplyScalar(1.6 + Math.random() * 1.2);
    _v.y += 0.35;
    this.spawn(_p.copy(pos).addScaledVector(dir, 0.12), _v, 0.35 + Math.random() * 0.25, 0.1 * size, this.smokeTint, -0.3, 4, 1, 0.1);
  }

  explosionFlash(pos: THREE.Vector3) {
    const f = this.flashes.find((x) => x.t >= x.dur) ?? this.flashes[0];
    f.t = 0;
    f.dur = 0.25;
    f.sprite.material.map = this.flareTex;
    f.sprite.material.color.setHex(0xffffff);
    f.sprite.position.copy(pos);
    f.sprite.scale.setScalar(4.5);
    f.sprite.visible = true;
    f.light.position.copy(pos);
    f.light.distance = 18;
    f.light.intensity = 60;
  }

  /** Helligkeit der Map für beleuchtete Partikel (Nacht: dunkler Staub statt leuchtender Flecken) */
  setLightLevel(night: boolean, sunIntensity: number) {
    if (night) this.lightLevel.setRGB(0.3, 0.29, 0.38);
    else this.lightLevel.setScalar(Math.min(1.05, Math.max(0.72, 0.6 + sunIntensity * 0.13)));
  }

  private spark(p: THREE.Vector3, v: THREE.Vector3, life: number) {
    const s = this.sparks.find((q) => !q.alive) ?? this.sparks[(Math.random() * this.sparks.length) | 0];
    s.alive = true;
    s.p.copy(p);
    s.v.copy(v);
    s.life = 0;
    s.max = life;
  }

  private spawn(p: THREE.Vector3, v: THREE.Vector3, life: number, size: number, color: number | THREE.Color, gravity = 9, drag = 1, kind = drag > 1.4 ? 1 : 0, alpha = 1) {
    let x = this.particles.find((q) => !q.alive);
    if (!x) x = this.particles[(Math.random() * this.particles.length) | 0];
    x.alive = true;
    x.p.copy(p);
    x.v.copy(v);
    x.life = 0;
    x.max = life;
    x.size = size;
    x.gravity = gravity;
    x.drag = drag;
    x.kind = kind;
    x.alpha = alpha;
    if (typeof color === 'number') x.color.setHex(color);
    else x.color.copy(color);
  }

  private addHole(pos: THREE.Vector3, normal: THREE.Vector3, cell: number, size: number) {
    const i = this.holeCount++ % this.holes.instanceMatrix.count;
    this.holes.count = Math.min(this.holeCount, this.holes.instanceMatrix.count);
    _o.position.copy(pos).addScaledVector(normal, 0.004);
    _o.lookAt(_v.copy(pos).add(normal));
    _o.rotateZ(cell === HOLE_CELL.wood ? 0 : Math.random() * Math.PI * 2);
    _o.scale.setScalar(size);
    _o.updateMatrix();
    this.holes.setMatrixAt(i, _o.matrix);
    this.holeCell.setX(i, cell);
    this.holes.instanceMatrix.needsUpdate = true;
    this.holeCell.needsUpdate = true;
  }

  /**
   * Einschlag je Material: Einschussloch aus dem Atlas, Splitter/Funken/Staub mit eigener Physik.
   * Beton/Stein: helle Absplitterungen + Staubwolke in Materialfarbe; Metall: Funkenstriche + kurzer Blitz;
   * Holz: Späne; Glas: glitzernde Scherben; Erde/Sand: Fontäne + Wolke; Schnee: Pulverwolke.
   */
  impact(pos: THREE.Vector3, normal: THREE.Vector3, mat: MaterialId, hole = true) {
    const surf = (MATERIALS[mat]?.surface ?? 'stone') as keyof typeof HOLE_CELL;
    const neon = mat.startsWith('neon');
    const r = Math.random;
    const lo = this.quality === 'low';
    const q = lo ? 0.45 : this.quality === 'medium' ? 0.75 : 1;
    if (!neon && hole) {
      const cell = HOLE_CELL[surf] ?? 0;
      const size = surf === 'metal' ? 0.06 + r() * 0.02 : surf === 'glass' ? 0.16 + r() * 0.08 : surf === 'dirt' || surf === 'snow' ? 0.11 + r() * 0.04 : 0.09 + r() * 0.04;
      this.addHole(pos, normal, cell, size);
    }
    const dustCol = new THREE.Color(DUST[mat] ?? SURFACE_COLORS[surf] ?? 0xb8a890);
    const v = new THREE.Vector3();
    // Zufallsrichtung im Kegel um die Normale (spread 0 = genau Normale)
    const cone = (speed: number, spread: number) => {
      v.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(spread).add(normal).normalize().multiplyScalar(speed);
      return v;
    };
    const p0 = _v.copy(pos).addScaledVector(normal, 0.02);
    const puff = (n: number, size: number, life: number, alpha: number, rise = 0.25, speed = 0.9) => {
      for (let i = 0; i < Math.max(1, Math.round(n * q)); i++) {
        cone(speed * (0.4 + r() * 0.8), 0.9);
        v.y += rise;
        this.spawn(p0, v, life * (0.8 + r() * 0.5), size * (0.7 + r() * 0.6), dustCol.clone().multiplyScalar(0.85 + r() * 0.25), -0.15, 2.6, 1, alpha);
      }
    };
    const chips = (n: number, col: THREE.Color | number, speed: number, size: number, life: number, spread = 1.1, grav = 9.8) => {
      for (let i = 0; i < Math.round(n * q); i++) this.spawn(p0, cone(speed * (0.5 + r() * 0.9), spread), life * (0.6 + r() * 0.8), size * (0.6 + r() * 0.8), col, grav, 0.6, 0);
    };
    switch (surf) {
      case 'metal': {
        for (let i = 0; i < Math.round((lo ? 5 : 12) * (0.6 + r() * 0.6)); i++) this.spark(p0, cone(5 + r() * 9, 1.3), 0.12 + r() * 0.25);
        this.muzzleFlash(p0, 0.18 + r() * 0.1, false);
        puff(1, 0.18, 0.6, 0.35, 0.3, 0.5);
        chips(3, 0x3a3836, 3, 0.02, 0.4);
        break;
      }
      case 'glass': {
        const glint = new THREE.Color(0xe8f4ff);
        for (let i = 0; i < Math.round((neon ? 6 : 12) * q); i++) this.spawn(p0, cone(1.5 + r() * 3.5, 1.4), 0.4 + r() * 0.5, 0.018 + r() * 0.02, glint, 9.8, 0.4, 2, 0.9);
        if (neon) for (let i = 0; i < 4; i++) this.spark(p0, cone(3 + r() * 5, 1.5), 0.1 + r() * 0.15);
        else puff(1, 0.14, 0.5, 0.25);
        break;
      }
      case 'wood': {
        chips(8, dustCol.clone().multiplyScalar(1.15), 3.2, 0.02, 0.7, 1.0);
        chips(4, 0x5a3a20, 2.5, 0.022, 0.6);
        puff(2, 0.12, 0.9, 0.45, 0.2, 0.7);
        break;
      }
      case 'dirt': {
        // Fontäne: steil entlang der Normale, schwere Brocken
        chips(12, dustCol.clone().multiplyScalar(0.7), 4.5, 0.022, 0.7, 0.55, 12);
        puff(3, 0.15, 1.2, 0.45, 0.3, 1);
        break;
      }
      case 'snow': {
        chips(8, 0xffffff, 3.2, 0.022, 0.8, 0.8, 6);
        puff(4, 0.17, 1.4, 0.5, 0.15, 1);
        break;
      }
      default: {
        // Beton, Stein, Fliesen: helle Absplitterungen, feiner schneller Staubstrahl, langsame Wolke
        chips(9, dustCol.clone().multiplyScalar(1.1), 4, 0.02, 0.55, 1.1);
        chips(3, 0x2e2c2a, 3, 0.02, 0.45);
        for (let i = 0; i < Math.round(2 * q); i++) this.spawn(p0, cone(3 + r() * 2, 0.25), 0.35, 0.06, dustCol, 0, 4, 1, 0.5);
        puff(3, 0.14, 1.1, 0.5);
        if (r() < 0.2) for (let i = 0; i < 3; i++) this.spark(p0, cone(4 + r() * 4, 1.2), 0.08 + r() * 0.1);
      }
    }
  }

  /** Ganze Scheibe zerspringt: glitzernde Splitter über die Fläche, feiner Glasstaub */
  shatter(pos: THREE.Vector3, normal: THREE.Vector3, size: number) {
    const r = Math.random,
      n = Math.round((this.quality === 'low' ? 10 : this.quality === 'medium' ? 26 : 44) * Math.min(1.5, Math.sqrt(size)));
    const v = new THREE.Vector3(),
      p = new THREE.Vector3(),
      glint = new THREE.Color(0xe8f4ff);
    for (let i = 0; i < n; i++) {
      const s = Math.sqrt(r()) * Math.min(0.8, Math.sqrt(size) * 0.45),
        a = r() * Math.PI * 2;
      p.set(pos.x + normal.z * Math.cos(a) * s, pos.y + Math.sin(a) * s, pos.z - normal.x * Math.cos(a) * s);
      v.copy(normal).multiplyScalar((r() < 0.7 ? -1 : 1) * (0.6 + r() * 3.2));
      v.x += (r() - 0.5) * 1.6;
      v.y += (r() - 0.3) * 1.8;
      v.z += (r() - 0.5) * 1.6;
      this.spawn(p, v, 0.5 + r() * 0.6, 0.012 + r() * 0.018, glint, 9.8, 0.4, 2, 0.9);
    }
    for (let i = 0; i < (this.quality === 'low' ? 1 : 3); i++) this.spawn(pos, v.set((r() - 0.5) * 0.6, 0.1, (r() - 0.5) * 0.6), 0.7 + r() * 0.4, 0.3, 0xcfdde6, 0.1, 2.4, 1, 0.16);
  }

  readonly gore: BloodDecals;
  blood(pos: THREE.Vector3, dir: THREE.Vector3, heavy: boolean, zombie = false) {
    const n = heavy ? 14 : 7;
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.copy(dir).multiplyScalar(1 + Math.random() * 2);
      v.x += (Math.random() - 0.5) * 1.5;
      v.y += Math.random() * 1.2;
      v.z += (Math.random() - 0.5) * 1.5;
      this.spawn(pos, v, 0.3 + Math.random() * 0.3, 0.05 + Math.random() * 0.04, zombie ? 0x4a5a18 : 0x7a0a08, 9);
    }
    this.spawn(pos, dir.clone().multiplyScalar(0.3), 0.35, heavy ? 0.5 : 0.3, zombie ? 0x3a4a14 : 0x5a0806, 0, 3);
  }

  /** Jemand fällt ins Wasser: Tropfenkranz und Gischt */
  /** `night`: Gischt nimmt das wenige Licht der Nacht an, statt zu leuchten */
  splash(pos: THREE.Vector3, night = false) {
    const r = Math.random,
      drops = night ? 0x7c8f98 : 0xdcecf2,
      mist = night ? 0x55666e : 0xe6f1f5,
      n = this.quality === 'low' ? 14 : 34;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r() * 0.3,
        s = 0.8 + r() * 1.6;
      this.spawn(pos, _splash.set(Math.cos(a) * s, 2.6 + r() * 2.6, Math.sin(a) * s), 0.7 + r() * 0.4, 0.03 + r() * 0.035, drops, 9.8, 0.3, 0, 0.9);
    }
    for (let i = 0; i < 6; i++) this.spawn(pos, _splash.set((r() - 0.5) * 1.6, 0.9 + r() * 0.8, (r() - 0.5) * 1.6), 0.8 + r() * 0.5, (night ? 0.28 : 0.45) + r() * 0.4, mist, 0.6, 2.2, 1, 0.3);
  }

  explosion(pos: THREE.Vector3) {
    this.explosionFlash(pos);
    const v = new THREE.Vector3();
    const n = this.quality === 'low' ? 30 : 70;
    for (let i = 0; i < n; i++) {
      v.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 9);
      this.spawn(pos, v, 0.4 + Math.random() * 0.6, 0.06, i % 3 ? 0xffb040 : 0xffe8a0, 7, 1.5, 2);
    }
    for (let i = 0; i < n / 3; i++) {
      v.set(Math.random() - 0.5, Math.random() * 0.6 + 0.2, Math.random() - 0.5).multiplyScalar(3);
      this.spawn(pos, v, 1.6 + Math.random(), 0.9 + Math.random() * 0.8, 0x2a2622, -0.6, 1.8);
    }
  }

  /** Brandgranate zerspringt: Stichflamme und brennende Spritzer, das Feuer selbst zeichnet `fires` */
  ignite(pos: THREE.Vector3) {
    this.explosionFlash(pos);
    const v = new THREE.Vector3();
    const n = this.quality === 'low' ? 16 : 40;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        s = 1.5 + Math.random() * 3.5;
      v.set(Math.cos(a) * s, 1.2 + Math.random() * 3, Math.sin(a) * s);
      this.spawn(pos, v, 0.35 + Math.random() * 0.5, 0.07, i % 3 ? 0xff8a28 : 0xffd27a, 8, 1.2, 2);
    }
  }

  /** Eine weiche Wolke (Staub, Schnee, Dampf, Gischt); auf niedrigen Stufen fällt ein Teil weg */
  puff(p: Spot, o: { color: number; size: number; life: number; alpha: number; rise?: number; spread?: number; vx?: number; vz?: number; gravity?: number; drag?: number; glow?: boolean }) {
    if (this.quality !== 'high' && Math.random() > (this.quality === 'low' ? 0.4 : 0.7)) return;
    const r = Math.random,
      s = o.spread ?? 0.4;
    _p.set((o.vx ?? 0) + (r() - 0.5) * 2 * s, (o.rise ?? 0.3) * (0.7 + 0.6 * r()), (o.vz ?? 0) + (r() - 0.5) * 2 * s);
    _c.setHex(o.color).multiplyScalar((o.glow ? 2.4 : 1) * (0.9 + 0.2 * r()));
    this.spawn(_v.set(p.x, p.y, p.z), _p, o.life, o.size, _c, o.gravity ?? -0.2, o.drag ?? 1.6, 1, o.alpha);
  }

  /** Splitter, die in alle Richtungen wegspritzen und fallen; `reach` = Größe der Quelle */
  chips(p: Spot, o: { n: number; reach: number; up: number; speed: number; size: number; color: number; life: number; glow?: boolean }) {
    const r = Math.random;
    for (let i = Math.round(o.n * (this.quality === 'low' ? 0.4 : this.quality === 'medium' ? 0.7 : 1)); i > 0; i--) {
      const a = r() * Math.PI * 2,
        s = o.speed * (0.3 + 0.9 * r());
      _v.set(p.x + (r() - 0.5) * 2 * o.reach, p.y + r() * Math.min(1, o.reach) * 0.5, p.z + (r() - 0.5) * 2 * o.reach);
      _c.setHex(o.color).multiplyScalar(0.75 + 0.5 * r());
      this.spawn(_v, _p.set(Math.cos(a) * s, o.up * (0.4 + 0.9 * r()), Math.sin(a) * s), o.life * (0.6 + 0.7 * r()), o.size * (0.5 + r()), _c, 9.8, 0.4, o.glow ? 2 : 0);
    }
  }

  /** Schleiffunken in eine Grundrichtung */
  sparksAt(p: Spot, n: number, vx: number, vy: number, vz: number) {
    const r = Math.random;
    for (let i = 0; i < n; i++) this.spark(_v.set(p.x, p.y, p.z), _p.set(vx + (r() - 0.5) * 3, vy * r(), vz + (r() - 0.5) * 3), 0.2 + r() * 0.35);
  }

  /** Rauch löscht Feuer: Dampf steigt auf */
  douse(pos: THREE.Vector3) {
    const v = new THREE.Vector3();
    for (let i = 0; i < (this.quality === 'low' ? 5 : 12); i++) {
      v.set((Math.random() - 0.5) * 2, 0.8 + Math.random(), (Math.random() - 0.5) * 2);
      this.spawn(pos, v, 1 + Math.random() * 0.8, 0.7 + Math.random() * 0.6, 0xc9ced2, -0.4, 1.4);
    }
  }

  flashbang(pos: THREE.Vector3) {
    const f = this.flashes.find((x) => x.t >= x.dur) ?? this.flashes[0];
    f.t = 0;
    f.dur = 0.18;
    f.sprite.material.map = this.flareTex;
    f.sprite.material.color.setHex(0xffffff);
    f.sprite.position.copy(pos);
    f.sprite.scale.setScalar(6);
    f.sprite.visible = true;
    f.light.position.copy(pos);
    f.light.color.setHex(0xffffff);
    f.light.distance = 20;
    f.light.intensity = 80;
  }

  /** Mündungsfeuer, Explosionen und Brände als Lichtstellen für dunkle Bereiche (darkPass.ts) */
  brightSpots(): DarkSpot[] {
    const out: DarkSpot[] = [];
    for (const f of this.flashes) {
      if (f.t >= f.dur) continue;
      const big = f.dur > 0.1,
        k = (1 - f.t / f.dur) * (big ? 2.4 : 1.1);
      out.push({ p: f.sprite.position, r: big ? 9 : 4.5, c: [k, k * 0.8, k * 0.55] });
    }
    const fire = this.fires.glow();
    if (fire) out.push(fire);
    return out;
  }

  update(dt: number) {
    this.gore.update(dt);
    for (const tr of this.tracers) {
      if (tr.t >= 1) continue;
      tr.t += dt * tr.speed;
      if (tr.t >= 1) {
        tr.mesh.visible = false;
        continue;
      }
      const seg = Math.min(4, tr.len * 0.35);
      const head = tr.from.clone().lerp(tr.to, Math.min(1, tr.t + seg / tr.len));
      const tail = tr.from.clone().lerp(tr.to, tr.t);
      tr.mesh.position.copy(head).add(tail).multiplyScalar(0.5);
      tr.mesh.lookAt(head);
      tr.mesh.scale.set(1, 1, head.distanceTo(tail));
    }
    for (const f of this.flashes) {
      if (f.t >= f.dur) {
        f.sprite.visible = false;
        f.light.intensity = 0;
        continue;
      }
      // höchstens zwei Drittel je Bild: Auch bei niedriger Bildrate ist jeder Schuss mindestens ein Bild lang zu sehen
      f.t += Math.min(dt, f.dur * 0.66);
      // nie unter null: Additiv gezeichnet zöge eine negative Deckkraft Farbe ab (dunkelblaue Flamme im letzten Bild)
      (f.sprite.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - f.t / f.dur);
      if (f.light.intensity > 0) f.light.intensity *= Math.pow(0.001, dt / f.dur);
      if (f.t >= f.dur) {
        f.light.distance = 6;
        f.light.color.setHex(0xffb060);
      }
    }
    let n = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.alive) {
        this.pSize[i] = 0;
        continue;
      }
      p.life += dt;
      if (p.life >= p.max) {
        p.alive = false;
        this.pSize[i] = 0;
        continue;
      }
      p.v.y -= p.gravity * dt;
      p.v.multiplyScalar(Math.exp(-p.drag * dt));
      p.p.addScaledVector(p.v, dt);
      const k = 1 - p.life / p.max;
      this.pPos[i * 3] = p.p.x;
      this.pPos[i * 3 + 1] = p.p.y;
      this.pPos[i * 3 + 2] = p.p.z;
      this.pCol[i * 3] = p.color.r;
      this.pCol[i * 3 + 1] = p.color.g;
      this.pCol[i * 3 + 2] = p.color.b;
      this.pSize[i] = p.size * (p.kind === 1 ? 1 + (1 - k) * 2 : k);
      this.pAlpha[i] = p.kind === 1 ? p.alpha * k * Math.min(1, p.life / 0.04) : p.kind === 2 ? p.alpha * (0.6 + 0.4 * Math.sin(p.life * 90 + i)) : p.alpha;
      this.pKind[i] = p.kind;
      n++;
    }
    // Funken: Strich vom Kopf nach hinten (Länge ~ Geschwindigkeit), Farbe kühlt von Weißgelb nach Orange ab
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      const o = i * 6;
      if (!s.alive) {
        for (let k = 0; k < 6; k++) this.sCol[o + k] = 0;
        continue;
      }
      s.life += dt;
      if (s.life >= s.max) {
        s.alive = false;
        for (let k = 0; k < 6; k++) this.sCol[o + k] = 0;
        continue;
      }
      s.v.y -= 9.8 * dt;
      s.v.multiplyScalar(Math.exp(-1.2 * dt));
      s.p.addScaledVector(s.v, dt);
      const k = 1 - s.life / s.max;
      const tl = 0.018;
      this.sPos[o] = s.p.x;
      this.sPos[o + 1] = s.p.y;
      this.sPos[o + 2] = s.p.z;
      this.sPos[o + 3] = s.p.x - s.v.x * tl;
      this.sPos[o + 4] = s.p.y - s.v.y * tl;
      this.sPos[o + 5] = s.p.z - s.v.z * tl;
      const hot = k * k;
      this.sCol[o] = 1.6 * k;
      this.sCol[o + 1] = (0.55 + 0.6 * hot) * k;
      this.sCol[o + 2] = 0.35 * hot * k;
      this.sCol[o + 3] = 0.9 * k;
      this.sCol[o + 4] = 0.3 * k;
      this.sCol[o + 5] = 0.05 * k;
    }
    this.sparkLines.geometry.attributes.position.needsUpdate = true;
    this.sparkLines.geometry.attributes.color.needsUpdate = true;
    const geo = this.points.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    geo.attributes.size.needsUpdate = true;
    geo.attributes.alpha.needsUpdate = true;
    geo.attributes.kind.needsUpdate = true;
    void n;
  }

  setPixelScale(heightPx: number, fovDeg: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  clearDecals() {
    this.gore.clear();
    this.holeCount = 0;
    this.holes.count = 0;
  }

  /** Für Tests: Anzahl sichtbarer Einschusslöcher und Atlas-Zelle eines Lochs */
  holeStats() {
    return { count: this.holes.count, cells: Array.from(this.holeCell.array).slice(0, this.holes.count) };
  }
}
