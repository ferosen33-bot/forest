// Innenräume der Wohnungen: prozedural eingerichtet je nach Stufe (Motel → Penthouse).
// Der Raum liegt weit außerhalb der Stadt (die Stadt wird dabei automatisch weggeblendet),
// das Fenster zeigt eine gemalte Aussicht, deren Himmel der echten Tageszeit folgt.
import * as THREE from 'three';
import { photoPbrRepeat } from './Assets';
import { propObject } from './Props';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Ground } from '../entities/Character';
import { CollisionWorld } from './Collision';
import { neonSign } from './Textures';
import type { TimeOfDay } from './TimeOfDay';

export const INTERIOR_ORIGIN = new THREE.Vector3(0, 0, -2600);

type View = 'street' | 'city' | 'ocean' | 'high';
type FloorKind = 'carpet' | 'wood' | 'concrete' | 'marble';

interface TierDef {
  w: number;
  d: number;
  h: number;
  wall: string;
  floor: FloorKind;
  accent: string;
  neon: string;
  windowW: number;
  sill: number;
  view: View;
  sofa: boolean;
  kitchen: boolean;
  pool: boolean;
}

const TIERS: TierDef[] = [
  { w: 8, d: 7, h: 3, wall: '#e6d2ad', floor: 'carpet', accent: '#ff3fb4', neon: 'SWEET DREAMS', windowW: 2.6, sill: 0.9, view: 'street', sofa: false, kitchen: false, pool: false },
  { w: 12, d: 9, h: 3.2, wall: '#cfe6dc', floor: 'wood', accent: '#ffcf3f', neon: 'HOME', windowW: 6, sill: 0.7, view: 'city', sofa: true, kitchen: true, pool: false },
  { w: 16, d: 11, h: 4.2, wall: '#e4dccf', floor: 'concrete', accent: '#38e8ff', neon: 'OCEAN DRIVE', windowW: 14, sill: 0.05, view: 'ocean', sofa: true, kitchen: true, pool: false },
  { w: 20, d: 14, h: 4.6, wall: '#2b2632', floor: 'marble', accent: '#ffc23d', neon: 'SOLARA', windowW: 18.6, sill: 0.05, view: 'high', sofa: true, kitchen: true, pool: true },
];

/** bed = Schlafen (Wohnung) bzw. Behandlung (Krankenhaus); desk/locker/board nur in öffentlichen Gebäuden */
export type InteriorPointKind = 'exit' | 'bed' | 'wardrobe' | 'tv' | 'desk' | 'locker' | 'board' | 'seat' | 'stairs' | 'elevator';

export interface InteriorPoint {
  kind: InteriorPointKind;
  pos: THREE.Vector3;
  /** Sitzplatz: Blickrichtung beim Sitzen */
  yaw?: number;
  /** Kennzeichen (z. B. 'vault' für die Tresortür) */
  tag?: string;
}

// ---------------------------------------------------------------- Texturen

function floorTexture(kind: FloorKind): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const rnd = mulberry(kind.length * 977);
  if (kind === 'wood') {
    for (let r = 0; r < 8; r++) {
      let off = rnd() * S;
      for (let k = 0; k < 3; k++) {
        const l = 30 + rnd() * 30;
        x.fillStyle = `hsl(${26 + rnd() * 8}, ${45 + rnd() * 15}%, ${l}%)`;
        x.fillRect((off % S), r * 64, S, 63);
        x.fillRect((off % S) - S, r * 64, S, 63);
        off += S / 3;
        x.fillStyle = 'rgba(0,0,0,0.5)';
        x.fillRect(off % S, r * 64, 2, 64);
      }
      for (let g = 0; g < 40; g++) {
        x.strokeStyle = `rgba(60,30,10,${0.08 + rnd() * 0.1})`;
        x.beginPath();
        const y = r * 64 + rnd() * 64;
        x.moveTo(0, y);
        x.bezierCurveTo(S * 0.3, y + rnd() * 6 - 3, S * 0.6, y + rnd() * 6 - 3, S, y);
        x.stroke();
      }
    }
  } else if (kind === 'marble') {
    x.fillStyle = '#ece8e2';
    x.fillRect(0, 0, S, S);
    for (let v = 0; v < 14; v++) {
      x.strokeStyle = `rgba(90,85,95,${0.15 + rnd() * 0.25})`;
      x.lineWidth = 0.6 + rnd() * 2;
      x.beginPath();
      let px = rnd() * S, py = 0;
      x.moveTo(px, py);
      while (py < S) { px += rnd() * 60 - 30; py += 20 + rnd() * 40; x.lineTo(px, py); }
      x.stroke();
    }
    x.strokeStyle = 'rgba(200,170,90,0.6)';
    x.lineWidth = 2;
    x.strokeRect(0, 0, S, S);
  } else {
    const base = kind === 'carpet' ? [40, 110, 105] : [128, 126, 122];
    const img = x.createImageData(S, S);
    for (let i = 0; i < S * S; i++) {
      const n = (rnd() - 0.5) * (kind === 'carpet' ? 40 : 22);
      img.data[i * 4] = base[0] + n;
      img.data[i * 4 + 1] = base[1] + n;
      img.data[i * 4 + 2] = base[2] + n;
      img.data[i * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    if (kind === 'concrete') {
      x.strokeStyle = 'rgba(0,0,0,0.12)';
      x.strokeRect(0, 0, S, S);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Silhouette (weiß, mit Alpha) + Fensterlichter für die Aussicht */
function viewTextures(view: View): { sil: THREE.CanvasTexture; lights: THREE.CanvasTexture } {
  const W = 1024, H = 512;
  const mk = () => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    return [c, c.getContext('2d')!] as const;
  };
  const [sc, s] = mk();
  const [lc, l] = mk();
  const rnd = mulberry(view.length * 131 + 7);
  s.fillStyle = '#fff';
  const tower = (x0: number, w: number, top: number, bottom: number, density: number) => {
    s.fillRect(x0, top, w, bottom - top);
    if (rnd() < 0.3) s.fillRect(x0 + w * 0.45, top - 18, 3, 18); // Antenne
    for (let y = top + 6; y < bottom - 4; y += 9) {
      for (let x = x0 + 4; x < x0 + w - 4; x += 7) {
        if (rnd() > density) continue;
        l.fillStyle = rnd() < 0.15 ? '#9fe8ff' : '#ffd38a';
        l.fillRect(x, y, 3, 4);
      }
    }
  };
  const palm = (x: number, base: number, hgt: number) => {
    s.strokeStyle = '#fff';
    s.lineWidth = 5;
    s.beginPath();
    s.moveTo(x, base);
    s.quadraticCurveTo(x + 12, base - hgt * 0.5, x + 6, base - hgt);
    s.stroke();
    for (let k = 0; k < 7; k++) {
      const a = -Math.PI / 2 + (k - 3) * 0.45;
      s.lineWidth = 4;
      s.beginPath();
      s.moveTo(x + 6, base - hgt);
      s.quadraticCurveTo(x + 6 + Math.cos(a) * 40, base - hgt + Math.sin(a) * 25 - 10, x + 6 + Math.cos(a) * 70, base - hgt + Math.sin(a) * 10 + 30);
      s.stroke();
    }
  };
  if (view === 'street' || view === 'city') {
    const near = view === 'street';
    for (let x = -20; x < W; x += 50 + rnd() * 60) {
      const w = 60 + rnd() * (near ? 120 : 80);
      const top = near ? 60 + rnd() * 220 : 160 + rnd() * 220;
      tower(x, w, top, H, near ? 0.25 : 0.4);
    }
    if (near) { palm(180, H, 300); palm(760, H, 260); }
  } else if (view === 'ocean') {
    // ferne Skyline am Horizont links, Palmen vorne, Wasser macht der Shader
    for (let x = 30; x < W * 0.55; x += 18 + rnd() * 22) tower(x, 14 + rnd() * 22, 300 - rnd() * 70, 322, 0.45);
    s.fillRect(0, 318, W * 0.6, 6);
    palm(90, H + 20, 330);
    palm(880, H + 20, 380);
    palm(980, H + 20, 300);
  } else {
    // hoch oben: Spitzen der Nachbartürme, dahinter die Bucht
    for (let x = 0; x < W; x += 16 + rnd() * 20) tower(x, 10 + rnd() * 18, 286 - rnd() * 30, 300, 0.4);
    for (let x = -30; x < W; x += 140 + rnd() * 120) tower(x, 70 + rnd() * 60, 330 + rnd() * 120, H, 0.55);
  }
  const sil = new THREE.CanvasTexture(sc);
  sil.colorSpace = THREE.SRGBColorSpace;
  const lights = new THREE.CanvasTexture(lc);
  lights.colorSpace = THREE.SRGBColorSpace;
  return { sil, lights };
}

const skyVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const skyFrag = /* glsl */ `
  uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSun; uniform vec2 uSunPos;
  uniform float uNight; uniform float uHorizonY; uniform float uWater; uniform float uTime;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  void main() {
    float y = vUv.y;
    vec3 col;
    if (y > uHorizonY || uWater < 0.5) {
      float t = clamp((y - uHorizonY) / (1.0 - uHorizonY), 0.0, 1.0);
      col = mix(uHorizon, uZenith, pow(t, 0.6));
      float d = distance(vUv * vec2(2.0, 1.0), uSunPos * vec2(2.0, 1.0));
      col += uSun * (smoothstep(0.06, 0.035, d) * 3.0 + exp(-d * 6.0) * 0.8) * (1.0 - uNight);
      float st = step(0.997, hash(floor(vUv * vec2(900.0, 450.0))));
      col += st * uNight * 1.2;
    } else {
      float t = (uHorizonY - y) / uHorizonY;
      col = mix(mix(vec3(0.08, 0.32, 0.45), uHorizon, 0.45) * (1.0 - uNight * 0.75), uZenith * 0.3, pow(t, 0.5));
      // Glitzerstreifen der Sonne / Stadtlichter auf dem Wasser
      float streak = exp(-abs(vUv.x - uSunPos.x) * 14.0) * (0.75 + 0.25 * sin(y * 90.0 + uTime * 2.0));
      col += uSun * streak * (1.0 - uNight) * 0.9;
      col += vec3(1.0, 0.5, 0.8) * streak * uNight * 0.15;
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- Raum

export class Interior implements Ground {
  readonly group = new THREE.Group();
  readonly collision = new CollisionWorld();
  /** Wände/Decke als Boxen für die Kamera-Kollision */
  readonly boxes: THREE.Box3[] = [];
  readonly points: InteriorPoint[] = [];
  readonly spawn = new THREE.Vector3();
  readonly spawnHeading = Math.PI;
  /** Deckenleuchten (für die Punktlichter des Spiels) */
  readonly lights: { pos: THREE.Vector3; color: THREE.Color; intensity: number; distance: number }[] = [];
  readonly def: TierDef;
  private skyMat: THREE.ShaderMaterial;
  private silMat: THREE.MeshBasicMaterial;
  private winLightMat: THREE.MeshBasicMaterial;
  private tvMat: THREE.MeshBasicMaterial;
  private disposables: { dispose(): void }[] = [];
  private time = 0;

  constructor(readonly tier: number) {
    const T = this.def = TIERS[Math.max(0, Math.min(3, tier))];
    const O = INTERIOR_ORIGIN;
    this.group.position.copy(O);
    const { w, d, h } = T;
    const hw = w / 2, hd = d / 2;

    // Materialien
    // Teppich bleibt gemalt, Holz/Beton/Marmor sind echte Foto-Texturen (Kachelgröße in Metern)
    const photoTile = { wood: 1.7, concrete: 2.4, marble: 1.5, carpet: 0 }[T.floor];
    const photo = photoTile ? photoPbrRepeat(T.floor, w / photoTile, d / photoTile) : null;
    const ftex = photo ? photo.map : floorTexture(T.floor);
    if (!photo) ftex.repeat.set(w * 0.25, d * 0.25);
    const floorM = new THREE.MeshStandardMaterial({
      map: ftex,
      normalMap: photo?.normalMap ?? null,
      roughnessMap: photo?.roughnessMap ?? null,
      color: T.floor === 'concrete' ? '#e2ddd4' : '#ffffff',
      roughness: T.floor === 'marble' ? 0.35 : T.floor === 'wood' ? 0.9 : T.floor === 'concrete' ? 0.85 : 0.95,
      metalness: 0,
      envMapIntensity: 0.9,
    });
    if (photo) this.disposables.push(photo.normalMap, photo.roughnessMap);
    const wallM = new THREE.MeshStandardMaterial({ color: T.wall, roughness: 0.88 });
    const ceilM = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.95 });
    const accentM = new THREE.MeshStandardMaterial({ color: T.accent, roughness: 0.5 });
    const darkM = new THREE.MeshStandardMaterial({ color: '#1a1b20', roughness: 0.4, metalness: 0.4 });
    const woodM = new THREE.MeshStandardMaterial({ color: '#7a5233', roughness: 0.55 });
    const fabricM = new THREE.MeshStandardMaterial({ color: tier >= 2 ? '#e9e4da' : tier === 1 ? '#3d5a80' : '#8a5a44', roughness: 0.95 });
    const whiteM = new THREE.MeshStandardMaterial({ color: '#f7f5f0', roughness: 0.85 });
    const leafM = new THREE.MeshStandardMaterial({ color: '#2f7a3d', roughness: 0.8 });
    const potM = new THREE.MeshStandardMaterial({ color: '#c96f4a', roughness: 0.7 });
    this.disposables.push(ftex, floorM, wallM, ceilM, accentM, darkM, woodM, fabricM, whiteM, leafM, potM);

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, cast = true): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = true;
      this.group.add(m);
      this.disposables.push(geo);
      return m;
    };
    const rbox = (bw: number, bh: number, bd: number, mat: THREE.Material, x: number, y: number, z: number, collide = true, r = 0.06) => {
      const m = add(new RoundedBoxGeometry(bw, bh, bd, 2, Math.min(r, bw / 2, bh / 2, bd / 2)), mat, x, y + bh / 2, z);
      if (collide) this.solid(x - bw / 2, z - bd / 2, x + bw / 2, z + bd / 2);
      return m;
    };
    const wallBox = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: THREE.Material = wallM) => {
      add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, false);
      this.boxes.push(new THREE.Box3(new THREE.Vector3(O.x + x0, y0, O.z + z0), new THREE.Vector3(O.x + x1, y1, O.z + z1)));
    };

    // echte Möbel (Poly Haven), falls geladen
    const real = (name: Parameters<typeof propObject>[0], x: number, z: number, yaw = 0, scale = 1): THREE.Group | null => {
      const o = propObject(name);
      if (!o) return null;
      o.position.set(x, 0, z);
      o.rotation.y = yaw;
      o.scale.setScalar(scale);
      this.group.add(o);
      return o;
    };

    // Boden, Decke, Wände (Fenster in der Nordwand)
    add(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), floorM, 0, 0, 0, false);
    wallBox(-hw - 0.3, h, -hd - 0.3, hw + 0.3, h + 0.3, hd + 0.3, ceilM);
    const t = 0.3;
    wallBox(-hw - t, 0, hd, hw + t, h, hd + t); // Süd
    wallBox(-hw - t, 0, -hd - t, -hw, h, hd); // West
    wallBox(hw, 0, -hd - t, hw + t, h, hd); // Ost
    const wx0 = -T.windowW / 2, wx1 = T.windowW / 2, top = h - (tier >= 2 ? 0.05 : 0.6);
    wallBox(-hw, 0, -hd - t, wx0, h, -hd); // Nord links
    wallBox(wx1, 0, -hd - t, hw, h, -hd); // Nord rechts
    if (T.sill > 0.06) wallBox(wx0, 0, -hd - t, wx1, T.sill, -hd);
    if (top < h) wallBox(wx0, top, -hd - t, wx1, h, -hd);
    this.collision.bounds = { minX: O.x - hw + 0.05, minZ: O.z - hd + 0.05, maxX: O.x + hw - 0.05, maxZ: O.z + hd - 0.05 };
    // Fensterrahmen + Sprossen
    const frameM = new THREE.MeshStandardMaterial({ color: tier === 3 ? '#c9a24a' : '#222', roughness: 0.4, metalness: 0.7 });
    this.disposables.push(frameM);
    const mullions = Math.max(1, Math.round(T.windowW / 3));
    for (let i = 0; i <= mullions; i++) {
      const x = wx0 + (T.windowW * i) / mullions;
      add(new THREE.BoxGeometry(0.08, top - T.sill, 0.1), frameM, x, (top + T.sill) / 2, -hd - 0.12, false);
    }
    add(new THREE.BoxGeometry(T.windowW, 0.08, 0.14), frameM, 0, T.sill + 0.04, -hd - 0.1, false);

    // Aussicht: Himmel (Shader), Silhouette, Fensterlichter
    const horizonY = T.view === 'ocean' ? 0.36 : T.view === 'high' ? 0.42 : 0.3;
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSun: { value: new THREE.Color() },
        uSunPos: { value: new THREE.Vector2(0.7, 0.6) }, uNight: { value: 0 }, uHorizonY: { value: horizonY },
        uWater: { value: T.view === 'ocean' || T.view === 'high' ? 1 : 0 }, uTime: { value: 0 },
      },
    });
    // Gemaltes Panorama knapp hinter dem Fenster; Horizont etwa auf Augenhöhe
    const vw = Math.max(18, T.windowW * 2.4), vh = vw / 2;
    const vz = -hd - 8;
    const eye = 2.2;
    const silY = eye + vh / 2 - horizonY * vh;
    const skyH = vh * 1.8;
    const skyY = eye + skyH / 2 - horizonY * skyH;
    add(new THREE.PlaneGeometry(vw * 1.8, skyH), this.skyMat, 0, skyY, vz - 1.5, false);
    const { sil, lights } = viewTextures(T.view);
    this.silMat = new THREE.MeshBasicMaterial({ map: sil, transparent: true, fog: false, depthWrite: false });
    this.winLightMat = new THREE.MeshBasicMaterial({ map: lights, transparent: true, blending: THREE.AdditiveBlending, fog: false, depthWrite: false });
    this.disposables.push(sil, lights, this.skyMat, this.silMat, this.winLightMat);
    add(new THREE.PlaneGeometry(vw, vh), this.silMat, 0, silY, vz, false).renderOrder = 1;
    add(new THREE.PlaneGeometry(vw, vh), this.winLightMat, 0, silY, vz + 0.05, false).renderOrder = 2;

    // ---- Einrichtung
    // Tür + Ausgang
    const doorM = new THREE.MeshStandardMaterial({ color: tier === 3 ? '#1b1b1f' : '#8a6a4a', roughness: 0.5, metalness: tier === 3 ? 0.5 : 0 });
    this.disposables.push(doorM);
    const dx = -hw + 1.6;
    add(new THREE.BoxGeometry(1.1, 2.3, 0.08), doorM, dx, 1.15, hd - 0.05, false);
    add(new THREE.SphereGeometry(0.05, 8, 6), frameM, dx + 0.4, 1.05, hd - 0.12, false);
    this.spawn.set(O.x + dx, 0, O.z + hd - 1.1);
    this.points.push({ kind: 'exit', pos: new THREE.Vector3(O.x + dx, 0, O.z + hd - 0.8) });

    // Bett (Kopfteil an der Ostwand)
    const bedW = tier === 0 ? 1.5 : 2.0, bedL = 2.2;
    const bx = hw - bedL / 2 - 0.05, bz = -hd + bedW / 2 + (tier >= 2 ? 1.4 : 0.6);
    rbox(bedL, 0.35, bedW, woodM, bx, 0, bz, true, 0.04);
    rbox(bedL - 0.1, 0.25, bedW - 0.08, whiteM, bx, 0.35, bz, false, 0.1);
    rbox(1.3, 0.08, bedW - 0.02, fabricM, bx - 0.4, 0.58, bz, false, 0.04); // Decke
    rbox(0.1, 1.1, bedW + 0.2, tier === 3 ? accentM : woodM, hw - 0.06, 0, bz, false, 0.04); // Kopfteil
    for (const s of tier === 0 ? [0] : [-0.45, 0.45]) rbox(0.4, 0.14, 0.6, whiteM, hw - 0.4, 0.6, bz + s, false, 0.07);
    rbox(0.45, 0.5, 0.45, woodM, hw - 0.3, 0, bz - bedW / 2 - 0.35, true);
    this.points.push({ kind: 'bed', pos: new THREE.Vector3(O.x + bx - 0.3, 0, O.z + bz + bedW / 2 + 0.6) });

    // Kleiderschrank (Ostwand, Süden)
    const wz = hd - 1.4;
    rbox(0.65, 2.2, 1.8, tier === 3 ? darkM : whiteM, hw - 0.35, 0, wz, true, 0.03);
    for (const s of [-0.06, 0.06]) add(new THREE.BoxGeometry(0.03, 0.5, 0.03), frameM, hw - 0.69, 1.15, wz + s, false);
    this.points.push({ kind: 'wardrobe', pos: new THREE.Vector3(O.x + hw - 1.25, 0, O.z + wz) });

    // Wohnbereich: TV an der Westwand, Sofa gegenüber
    const tvz = tier === 0 ? -0.6 : -0.2;
    rbox(0.5, 0.5, Math.min(2.6, d * 0.3), woodM, -hw + 0.3, 0, tvz, true);
    const tvW = 0.9 + tier * 0.35;
    add(new THREE.BoxGeometry(0.06, tvW * 0.58, tvW), darkM, -hw + 0.12, 1.45, tvz, false);
    this.tvMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.6, 1.2) });
    this.disposables.push(this.tvMat);
    add(new THREE.PlaneGeometry(tvW * 0.94, tvW * 0.52).rotateY(Math.PI / 2), this.tvMat, -hw + 0.16, 1.45, tvz, false);
    this.points.push({ kind: 'tv', pos: new THREE.Vector3(O.x - hw + 1.6, 0, O.z + tvz) });
    if (T.sofa) {
      const sx = -hw + 3.6 + tier * 0.4;
      const sl = 2.4 + tier * 0.5;
      rbox(0.95, 0.42, sl, fabricM, sx, 0, tvz, true, 0.12);
      rbox(0.25, 0.85, sl, fabricM, sx + 0.4, 0, tvz, false, 0.12);
      for (const s of [-1, 1]) rbox(0.95, 0.6, 0.22, fabricM, sx, 0, tvz + s * (sl / 2 - 0.11), false, 0.1);
      for (let i = 0; i < Math.floor(sl / 0.8); i++) rbox(0.18, 0.4, 0.4, accentM, sx + 0.18, 0.42, tvz - sl / 2 + 0.6 + i * 0.8, false, 0.08);
      const rug = add(new THREE.PlaneGeometry(2.6, sl + 0.6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: tier === 3 ? '#3a3040' : '#d8cbb0', roughness: 1 }), (sx - hw + 0.6) / 2 + 0.2, 0.005, tvz, false);
      this.disposables.push(rug.material as THREE.Material);
      if (tier >= 2 && real('coffeeTable', sx - 1.45, tvz, 0, 0.85)) this.solid(sx - 2.0, tvz - 0.55, sx - 0.9, tvz + 0.55);
      else rbox(0.8, 0.38, 1.3, tier >= 2 ? darkM : woodM, sx - 1.4, 0, tvz, true, 0.05);
      // Loungesessel neben dem Sofa
      const lx = sx - 0.9, lz = tvz - sl / 2 - 0.95;
      if (real(tier >= 2 ? 'lounge' : 'armchair', lx, lz, -Math.PI / 2 - 0.5)) this.solid(lx - 0.45, lz - 0.45, lx + 0.45, lz + 0.45);
      // Stehlampe
      add(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 6), darkM, sx + 0.3, 0.8, tvz + sl / 2 + 0.4, false);
      const shade = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.2, 0.75) });
      this.disposables.push(shade);
      add(new THREE.CylinderGeometry(0.18, 0.26, 0.3, 14, 1, true), shade, sx + 0.3, 1.65, tvz + sl / 2 + 0.4, false);
      this.solid(sx + 0.15, tvz + sl / 2 + 0.25, sx + 0.45, tvz + sl / 2 + 0.55);
    } else {
      if (real('armchair', -hw + 2.5, tvz, -Math.PI / 2)) this.solid(-hw + 2.05, tvz - 0.45, -hw + 2.95, tvz + 0.45);
      else {
        rbox(0.8, 0.45, 0.8, fabricM, -hw + 2.4, 0, tvz, true, 0.12); // Sessel
        rbox(0.2, 0.85, 0.8, fabricM, -hw + 2.75, 0, tvz, false, 0.08);
      }
    }

    // Küche an der Südwand
    if (T.kitchen) {
      const kx0 = -hw + 3.2, kx1 = Math.min(hw - 2.6, kx0 + 2.6 + tier * 1.4);
      const kc = (kx0 + kx1) / 2, kl = kx1 - kx0;
      rbox(kl, 0.9, 0.7, tier === 3 ? darkM : whiteM, kc, 0, hd - 0.38, true, 0.02);
      add(new THREE.BoxGeometry(kl + 0.04, 0.05, 0.74), tier >= 2 ? new THREE.MeshStandardMaterial({ color: '#f0eee8', roughness: 0.15 }) : woodM, kc, 0.93, hd - 0.38, false);
      rbox(kl, 0.7, 0.4, tier === 3 ? darkM : whiteM, kc, 1.6, hd - 0.22, false, 0.02); // Hängeschränke
      if (tier >= 2) {
        // Kücheninsel mit Barhockern
        rbox(Math.min(3, kl * 0.7), 0.95, 0.9, tier === 3 ? accentM : darkM, kc, 0, hd - 2.2, true, 0.04);
        for (let i = -1; i <= 1; i++) {
          if (real('barStool', kc + i * 0.8, hd - 2.95, i * 0.4)) continue;
          add(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 14), darkM, kc + i * 0.8, 0.72, hd - 2.95, true);
          add(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 6), frameM, kc + i * 0.8, 0.35, hd - 2.95, false);
        }
      }
    }

    // Pool im Penthouse
    if (T.pool) {
      const px = 0.6, pz = -hd + 3.4, pw = 6, pd = 3;
      const water = new THREE.MeshPhysicalMaterial({ color: '#2fc4e0', roughness: 0.05, metalness: 0.1, transmission: 0, emissive: new THREE.Color('#0a6a86'), emissiveIntensity: 0.9, envMapIntensity: 2 });
      this.disposables.push(water);
      add(new THREE.PlaneGeometry(pw, pd).rotateX(-Math.PI / 2), water, px, 0.02, pz, false);
      for (const [x, z, sx, sz] of [[px, pz - pd / 2 - 0.1, pw + 0.4, 0.2], [px, pz + pd / 2 + 0.1, pw + 0.4, 0.2], [px - pw / 2 - 0.1, pz, 0.2, pd], [px + pw / 2 + 0.1, pz, 0.2, pd]] as const) {
        rbox(sx, 0.12, sz, whiteM, x, 0, z, false, 0.03);
      }
      this.solid(px - pw / 2, pz - pd / 2, px + pw / 2, pz + pd / 2);
      this.lights.push({ pos: new THREE.Vector3(O.x + px, 0.6, O.z + pz), color: new THREE.Color('#5fe0ff'), intensity: 3, distance: 8 });
    }

    // Pflanzen
    const plant = (x: number, z: number, s: number) => {
      if (real('plant', x, z, s * 2.1, 1.05 * s)) {
        this.solid(x - 0.3 * s, z - 0.3 * s, x + 0.3 * s, z + 0.3 * s);
        return;
      }
      add(new THREE.CylinderGeometry(0.22 * s, 0.17 * s, 0.45 * s, 12), potM, x, 0.22 * s, z);
      add(new THREE.IcosahedronGeometry(0.45 * s, 1), leafM, x, 0.45 * s + 0.4 * s, z);
      add(new THREE.IcosahedronGeometry(0.32 * s, 1), leafM, x + 0.15 * s, 0.45 * s + 0.85 * s, z - 0.1 * s);
      this.solid(x - 0.25 * s, z - 0.25 * s, x + 0.25 * s, z + 0.25 * s);
    };
    plant(-hw + 0.55, -hd + 0.55, 1 + tier * 0.15);
    if (tier >= 1) plant(wx1 - 0.6, -hd + 0.6, 1.2);
    if (tier >= 2) plant(-hw + 0.6, hd - 0.6 - 1.4, 1.3);

    // Neon an der Westwand über dem TV
    const neonTex = neonSign(T.neon, T.accent);
    const neonM = new THREE.MeshBasicMaterial({ map: neonTex, color: new THREE.Color(1.8, 1.8, 1.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.disposables.push(neonTex, neonM);
    const nw = Math.min(d * 0.45, 4.5);
    add(new THREE.PlaneGeometry(nw, nw / 4).rotateY(Math.PI / 2), neonM, -hw + 0.04, Math.min(h - 0.5, 2.55), tvz, false);

    // Deckenleuchten
    const lampM = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.7, 2.2) });
    this.disposables.push(lampM);
    const spots: [number, number][] = tier === 0 ? [[0, 0]] : tier === 1 ? [[-w / 4, 0], [w / 4, 0]] : [[-w / 3, -d / 6], [w / 4, -d / 6], [0, d / 4]];
    for (const [x, z] of spots) {
      add(new THREE.CylinderGeometry(0.22, 0.22, 0.04, 16), lampM, x, h - 0.03, z, false);
      if (this.lights.length < 3) this.lights.push({ pos: new THREE.Vector3(O.x + x, h - 0.4, O.z + z), color: new THREE.Color('#ffd9b0'), intensity: 3.2 + tier * 0.6, distance: 10 + tier * 2.5 });
    }
  }

  private solid(x0: number, z0: number, x1: number, z1: number): void {
    const O = INTERIOR_ORIGIN;
    this.collision.add({ minX: O.x + x0, minZ: O.z + z0, maxX: O.x + x1, maxZ: O.z + z1 });
  }

  groundHeight(): number {
    return INTERIOR_ORIGIN.y;
  }

  /** Nächster Interaktionspunkt in Reichweite */
  pointNear(p: THREE.Vector3, range = 1.4): InteriorPoint | null {
    let best: InteriorPoint | null = null;
    let bd = range * range;
    for (const q of this.points) {
      const d = (q.pos.x - p.x) ** 2 + (q.pos.z - p.z) ** 2;
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  update(dt: number, tod: TimeOfDay): void {
    this.time += dt;
    const u = this.skyMat.uniforms;
    u.uZenith.value.copy(tod.zenith);
    u.uHorizon.value.copy(tod.horizon);
    u.uSun.value.copy(tod.lightColor).multiplyScalar(Math.min(1.5, tod.lightIntensity * 0.6 + 0.3));
    u.uNight.value = tod.night;
    u.uTime.value = this.time;
    // Sonne wandert mit der Uhrzeit über das Fenster (Abend = links tief)
    const e = tod.sunDir.y;
    u.uSunPos.value.set(0.5 + tod.sunDir.x * 0.35, (u.uHorizonY.value as number) + e * 0.9);
    this.silMat.color.set('#5f5b72').lerp(new THREE.Color('#120e1c'), tod.night).lerp(tod.horizon, 0.12 * (1 - tod.night));
    this.winLightMat.opacity = 0.15 + tod.night * 0.85;
    // Fernseher flackert
    const k = 0.8 + Math.sin(this.time * 7) * 0.1 + Math.sin(this.time * 23) * 0.08;
    this.tvMat.color.setRGB(0.18 * k, 0.3 * k, 0.6 * k).lerp(new THREE.Color(0.6, 0.2, 0.45), (Math.sin(this.time * 0.7) + 1) * 0.25);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }
}
