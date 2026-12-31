import * as THREE from 'three';
import { hash32, type MapDef, type ThemeId } from '@strike/shared';

/**
 * Bewegung in der Umgebung (nur Optik, keine Kollision, kein Einfluss auf das Spiel):
 * - Dampf aus Kanaldeckeln und Lüftungsrohren auf den Dächern (Neon, Industrie, Schnee, Outbreak);
 * - Vogelschwärme, die hoch über den Dächern kreisen (Tag-Maps).
 * Beides läuft komplett im Vertex-Shader (Zeit-Uniform), die CPU rechnet pro Bild nichts.
 * Je ein Draw Call für Dampf und Vögel. Die Planung (`planAmbient`) ist eine reine Funktion der Map-Daten.
 */

export interface SteamEmitter {
  pos: [number, number, number];
  kind: 'manhole' | 'vent';
  /** 0..1, Dichte */
  strength: number;
}

export interface BirdFlock {
  /** Mittelpunkt der Kreisbahn */
  c: [number, number, number];
  r: number;
  n: number;
  /** Winkelgeschwindigkeit (rad/s, Vorzeichen = Drehsinn) */
  speed: number;
  color: [number, number, number];
  /** Spannweite in m */
  span: number;
  /** Anteil Gleitflug (Möwen gleiten viel, Tauben flattern) */
  glide: number;
}

export interface AmbientPlan {
  steam: SteamEmitter[];
  flocks: BirdFlock[];
}

interface ThemeAmbient {
  manholes: number;
  vents: number;
  /** Anzahl Schwärme, Vögel je Schwarm, Farbe, Spannweite, Gleitanteil */
  flocks: number;
  birds: [number, number];
  birdColor: [number, number, number];
  span: number;
  glide: number;
}

const AMBIENT: Record<ThemeId, ThemeAmbient> = {
  ocean: { manholes: 0, vents: 0.5, flocks: 0, birds: [0, 0], birdColor: [0, 0, 0], span: 0, glide: 0 },
  desert: { manholes: 0, vents: 0, flocks: 2, birds: [6, 9], birdColor: [0.3, 0.3, 0.33], span: 0.65, glide: 0.25 },
  ruins: { manholes: 0, vents: 0, flocks: 2, birds: [5, 8], birdColor: [0.14, 0.14, 0.15], span: 0.9, glide: 0.4 },
  industrial: { manholes: 0.5, vents: 0.7, flocks: 3, birds: [3, 5], birdColor: [0.86, 0.87, 0.86], span: 1.35, glide: 0.75 },
  neon: { manholes: 1, vents: 0.8, flocks: 0, birds: [0, 0], birdColor: [0, 0, 0], span: 0, glide: 0 },
  harbor: { manholes: 0, vents: 0, flocks: 3, birds: [5, 9], birdColor: [0.86, 0.87, 0.9], span: 1.15, glide: 0.75 },
  garden: { manholes: 0, vents: 0.4, flocks: 2, birds: [6, 9], birdColor: [0.88, 0.89, 0.9], span: 0.8, glide: 0.35 },
  arctic: { manholes: 0.6, vents: 1, flocks: 1, birds: [4, 6], birdColor: [0.1, 0.1, 0.11], span: 0.95, glide: 0.45 },
  outbreak: { manholes: 0.5, vents: 0.4, flocks: 2, birds: [7, 10], birdColor: [0.08, 0.08, 0.09], span: 0.95, glide: 0.5 },
  training: { manholes: 0, vents: 0, flocks: 0, birds: [0, 0], birdColor: [0, 0, 0], span: 0, glide: 0 },
};

/**
 * Hohe Deko ohne Kollisionsbox als Zylinder (Mitte, Radius, Oberkante): Kran mit 27-m-Ausleger und Spitze 6,5 m über
 * dem Turm, Antenne, Radar – Maße wie in mapRenderer.buildDecor.
 */
export function tallDecor(map: MapDef): { x: number; z: number; r: number; top: number }[] {
  const out: { x: number; z: number; r: number; top: number }[] = [];
  for (const d of map.decor) {
    if (d.kind === 'crane') out.push({ x: d.pos.x, z: d.pos.z, r: 27.5, top: d.pos.y + (d.size?.y ?? 20) + 6.5 });
    else if (d.kind === 'antenna') out.push({ x: d.pos.x, z: d.pos.z, r: 0.7, top: d.pos.y + 4.3 });
    else if (d.kind === 'radar') out.push({ x: d.pos.x, z: d.pos.z, r: (d.size?.x ?? 4) / 2 + 0.5, top: d.pos.y + (d.size?.y ?? 4) + 0.5 });
  }
  return out;
}

/** Höchstwerte, damit große Maps nicht überladen wirken */
const MAX_MANHOLES = 14;
const MAX_VENTS = 12;

export function planAmbient(map: MapDef, manholes: readonly [number, number, number][], vents: readonly [number, number, number][], detail: number): AmbientPlan {
  const A = AMBIENT[map.theme];
  const steam: SteamEmitter[] = [];
  const k = Math.max(0, Math.min(1, detail));
  const pick = (list: readonly [number, number, number][], share: number, max: number, kind: SteamEmitter['kind'], salt: number) => {
    const want = Math.min(max, Math.round(list.length * share * k));
    const sorted = list
      .map((p) => ({ p, h: hash32(Math.round(p[0] * 10), Math.round(p[2] * 10), salt) }))
      .sort((a, b) => a.h - b.h)
      .slice(0, want);
    for (const { p, h } of sorted) steam.push({ pos: [p[0], p[1], p[2]], kind, strength: 0.65 + ((h >>> 8) % 100) / 285 });
  };
  pick(manholes, A.manholes, MAX_MANHOLES, 'manhole', 31);
  pick(vents, A.vents, MAX_VENTS, 'vent', 47);
  // Dampflok unter Dampf: Schornstein und Zylinder (Ursprung in der Modellmitte, Front +z)
  for (const d of map.decor) {
    if (d.kind === 'waterfall') {
      // Gischt am Fuß des Wasserfalls: über die ganze Breite, dicht über dem Becken
      const w = d.size?.x ?? 4,
        s = Math.sin(d.yaw ?? 0),
        c = Math.cos(d.yaw ?? 0),
        k = Math.min(1, 0.3 + w / 6);
      for (const q of [-0.36 * w, 0, 0.36 * w]) steam.push({ pos: [d.pos.x + q * c + 0.55 * s, 0.35, d.pos.z - q * s + 0.55 * c], kind: 'manhole', strength: k * (q ? 0.8 : 1) });
      continue;
    }
    if (d.kind !== 'steamloco') continue;
    const s = Math.sin(d.yaw ?? 0),
      c = Math.cos(d.yaw ?? 0);
    const at = (x: number, y: number, z: number): [number, number, number] => [d.pos.x + x * c + z * s, d.pos.y + y, d.pos.z - x * s + z * c];
    steam.push({ pos: at(0, 4.1, 8.15), kind: 'vent', strength: 1.3 }, { pos: at(0, 4.7, 8.05), kind: 'vent', strength: 1.2 }, { pos: at(1.2, 0.5, 8.6), kind: 'manhole', strength: 0.8 }, { pos: at(-1.2, 0.5, 8.6), kind: 'manhole', strength: 0.8 });
  }

  const flocks: BirdFlock[] = [];
  if (A.flocks > 0 && k >= 0.5) {
    const B = map.bounds;
    // über den Dächern kreisen: 90 % der Gebäude (Grundfläche > 4 m²) sind niedriger; einzelne hohe Wahrzeichen
    // und unsichtbare Begrenzungen zählen nicht (Schornsteine stehen ohnehin außerhalb der Kreisbahn-Höhe)
    const tops = map.brushes.filter((b) => !b.noCollide && b.mat !== 'clip' && (b.max.x - b.min.x) * (b.max.z - b.min.z) > 4).map((b) => b.max.y);
    tops.sort((a, b) => a - b);
    const top = tops.length ? tops[Math.floor(tops.length * 0.9)] : 6;
    let seed = 0;
    for (let c = 0; c < map.id.length; c++) seed = (seed * 31 + map.id.charCodeAt(c)) | 0;
    const w = B.max.x - B.min.x,
      d = B.max.z - B.min.z;
    for (let i = 0; i < A.flocks; i++) {
      const h = hash32(i * 7919 + 13, seed, Math.round(w * 10 + d));
      const fx = 0.2 + ((h % 1000) / 1000) * 0.6,
        fz = 0.2 + (((h >>> 10) % 1000) / 1000) * 0.6;
      const r = Math.min(w, d) * (0.14 + (((h >>> 20) % 100) / 100) * 0.12);
      const n = A.birds[0] + ((h >>> 4) % (A.birds[1] - A.birds[0] + 1));
      const cx = B.min.x + w * fx,
        cz = B.min.z + d * fz,
        R = Math.max(10, r);
      // alles, was unter die Kreisbahn ragt (Kräne, Schornsteine …), überfliegen: Bahn ±30 %, Höhe +3 m Abstand
      let under = 0;
      for (const b of map.brushes) {
        if (b.noCollide || b.mat === 'clip') continue;
        const nx = Math.max(b.min.x, Math.min(cx, b.max.x)),
          nz = Math.max(b.min.z, Math.min(cz, b.max.z));
        const near = Math.hypot(nx - cx, nz - cz);
        const far = Math.hypot(Math.max(Math.abs(b.min.x - cx), Math.abs(b.max.x - cx)), Math.max(Math.abs(b.min.z - cz), Math.abs(b.max.z - cz)));
        if (near <= R * 1.3 + 2 && far >= R * 0.7 - 2) under = Math.max(under, b.max.y);
      }
      for (const o of tallDecor(map)) {
        const dist = Math.hypot(o.x - cx, o.z - cz);
        if (Math.max(0, dist - o.r) <= R * 1.3 + 2 && dist + o.r >= R * 0.7 - 2) under = Math.max(under, o.top);
      }
      flocks.push({
        c: [cx, Math.max(top + 8 + ((h >>> 14) % 9), under + 3 + 2.7 + A.span), cz],
        r: R,
        n,
        speed: ((h >>> 2) & 1 ? 1 : -1) * (0.075 + ((h >>> 24) % 40) / 1000),
        color: A.birdColor,
        span: A.span,
        glide: A.glide,
      });
    }
  }
  return { steam, flocks };
}

// ------------------------------------------------------------------ Darstellung

export const AMBIENT_TIME = { value: 0 };
/** Licht auf den Vögeln; auf der Insel folgt es der Uhrzeit, nachts schlafen sie (alpha 0) */
export const BIRD_LIGHT = { value: new THREE.Vector4(1, 1, 1, 1) };

/** Farbe des Dampfs je Thema (nachts vom Neonlicht leicht violett angehaucht) */
const STEAM_TINT: Record<ThemeId, [number, number, number]> = {
  ocean: [0.4, 0.43, 0.46],
  desert: [0.9, 0.88, 0.84],
  ruins: [0.85, 0.84, 0.82],
  industrial: [0.82, 0.83, 0.84],
  neon: [0.42, 0.38, 0.55],
  garden: [0.9, 0.95, 0.92],
  harbor: [0.95, 0.9, 0.86],
  arctic: [0.92, 0.95, 1.0],
  outbreak: [0.7, 0.72, 0.72],
  training: [0.85, 0.85, 0.85],
};

function puffTexture() {
  const N = 64;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = (x + 0.5) / N - 0.5,
        dy = (y + 0.5) / N - 0.5;
      const r = Math.min(1, Math.hypot(dx, dy) * 2);
      // weicher Ballen mit etwas Wolkenstruktur
      const n = 0.75 + 0.25 * Math.sin(x * 0.55 + Math.sin(y * 0.31) * 2.1) * Math.cos(y * 0.47 + Math.sin(x * 0.23) * 1.7);
      const v = Math.pow(Math.max(0, 1 - r * r), 1.8) * n;
      const i = (y * N + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(Math.min(1, v) * 255);
    }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Teilchen je Quelle */
const PUFFS = 9;

export function buildSteam(plan: AmbientPlan, theme: ThemeId): THREE.Mesh | null {
  if (!plan.steam.length) return null;
  const n = plan.steam.length * PUFFS;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const origin = new Float32Array(n * 3),
    params = new Float32Array(n * 4);
  let i = 0;
  for (const e of plan.steam) {
    const vent = e.kind === 'vent';
    for (let p = 0; p < PUFFS; p++, i++) {
      origin.set(e.pos, i * 3);
      // Phase, Lebensdauer, Dichte, Art (0 Kanaldeckel / 1 Rohr)
      params.set([p / PUFFS + (hash32(i, 3, 5) % 100) / 1000, vent ? 4.2 : 5.5, e.strength, vent ? 1 : 0], i * 4);
    }
  }
  g.setAttribute('origin', new THREE.InstancedBufferAttribute(origin, 3));
  g.setAttribute('params', new THREE.InstancedBufferAttribute(params, 4));
  g.instanceCount = n;
  const tint = STEAM_TINT[theme];
  const m = new THREE.ShaderMaterial({
    name: 'ambientSteam',
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uMap: { value: null }, uTint: { value: new THREE.Color(...tint) }, uTime: { value: 0 } }]),
    vertexShader: /* glsl */ `
      attribute vec3 origin;
      attribute vec4 params;
      uniform float uTime;
      varying vec2 vUv;
      varying float vAlpha;
      #include <fog_pars_vertex>
      void main() {
        float age = fract(uTime / params.y + params.x);
        float vent = params.w;
        float h = fract(sin(params.x * 91.7 + origin.x * 3.1 + origin.z * 1.7) * 43758.5);
        // aufsteigen, sich ausbreiten, mit dem Wind abdriften (Rohr stärker als Kanaldeckel)
        vec3 wind = vec3(0.55, 0.0, 0.3) * mix(0.6, 1.4, vent);
        vec3 p = origin + vec3(0.0, age * mix(2.6, 3.6, vent) + 0.1, 0.0) + wind * age * age * 2.5;
        p.xz += (vec2(h, fract(h * 7.3)) - 0.5) * age * 0.9;
        float size = mix(mix(0.45, 0.3, vent), mix(1.5, 1.9, vent), sqrt(age));
        float ang = h * 6.2832 + age * (h - 0.5) * 2.0;
        vec2 q = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * position.xy * size;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        mvPosition.xy += q;
        gl_Position = projectionMatrix * mvPosition;
        vUv = uv;
        // Spiel vor Optik: durch den Dampf muss man Gegner sehen, und direkt vor der Kamera verschwindet er
        float dist = -mvPosition.z;
        vAlpha = smoothstep(0.0, 0.12, age) * (1.0 - age) * (1.0 - age) * params.z * 0.24 * smoothstep(1.5, 7.0, dist);
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uTint;
      varying vec2 vUv;
      varying float vAlpha;
      #include <fog_pars_fragment>
      void main() {
        float a = texture2D(uMap, vUv).a * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uTint, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  m.uniforms.uMap.value = puffTexture();
  m.uniforms.uTime = AMBIENT_TIME as THREE.IUniform<number>;
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'ambient:steam';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.userData.dynamic = true;
  mesh.userData.noShadow = true;
  return mesh;
}

/**
 * Vogel als wenige Dreiecke: Rumpf und zwei Flügel aus Innen- und Außenteil. Attribut `wing` = Abstand von der
 * Rumpfachse (für den Flügelschlag im Shader), Spannweite 1, Flugrichtung -z.
 */
function birdGeometry() {
  const P: number[] = [],
    W: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => {
    P.push(...a, ...b, ...c);
    W.push(Math.abs(a[0]) * 2, Math.abs(b[0]) * 2, Math.abs(c[0]) * 2);
  };
  // Rumpf (flache Raute, Kopf vorne, Schwanz hinten)
  tri([0, 0, -0.34], [0.045, 0, 0], [-0.045, 0, 0]);
  tri([0.045, 0, 0], [0, 0, 0.3], [-0.045, 0, 0]);
  tri([0, 0, 0.22], [0.09, 0, 0.36], [-0.09, 0, 0.36]);
  for (const s of [1, -1]) {
    // Innenflügel, Außenflügel (nach hinten gepfeilt)
    tri([0.04 * s, 0, -0.1], [0.25 * s, 0, -0.06], [0.04 * s, 0, 0.1]);
    tri([0.25 * s, 0, -0.06], [0.25 * s, 0, 0.08], [0.04 * s, 0, 0.1]);
    tri([0.25 * s, 0, -0.06], [0.5 * s, 0, 0.12], [0.25 * s, 0, 0.08]);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('wing', new THREE.Float32BufferAttribute(W, 1));
  return g;
}

export function buildBirds(plan: AmbientPlan): THREE.Mesh | null {
  const total = plan.flocks.reduce((s, f) => s + f.n, 0);
  if (!total) return null;
  const g = birdGeometry();
  const center = new Float32Array(total * 3),
    orbit = new Float32Array(total * 4),
    look = new Float32Array(total * 4);
  let i = 0;
  plan.flocks.forEach((f, fi) => {
    for (let b = 0; b < f.n; b++, i++) {
      const h = hash32(fi * 101 + 7, b * 31 + 3, 977);
      const off = ((h % 1000) / 1000 - 0.5) * 0.5; // Versatz im Schwarm (Winkel)
      center.set([f.c[0], f.c[1] + (((h >>> 10) % 100) / 100 - 0.5) * 3, f.c[2]], i * 3);
      // Radius, Winkelgeschwindigkeit, Startwinkel, Flügelschlag-Phase
      orbit.set([f.r * (0.85 + ((h >>> 3) % 30) / 100), f.speed * (0.96 + ((h >>> 17) % 8) / 100), fi * 2.1 + off, ((h >>> 21) % 628) / 100], i * 4);
      look.set([...f.color, f.span * (0.9 + ((h >>> 5) % 20) / 100)], i * 4);
      void f.glide;
    }
  });
  g.setAttribute('center', new THREE.InstancedBufferAttribute(center, 3));
  g.setAttribute('orbit', new THREE.InstancedBufferAttribute(orbit, 4));
  g.setAttribute('look', new THREE.InstancedBufferAttribute(look, 4));
  const glide = new Float32Array(total);
  i = 0;
  for (const f of plan.flocks) for (let b = 0; b < f.n; b++) glide[i++] = f.glide;
  g.setAttribute('glide', new THREE.InstancedBufferAttribute(glide, 1));
  g.instanceCount = total;
  const m = new THREE.ShaderMaterial({
    name: 'ambientBirds',
    side: THREE.DoubleSide,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uLight: { value: null } }]),
    vertexShader: /* glsl */ `
      uniform vec4 uLight;
      attribute float wing;
      attribute vec3 center;
      attribute vec4 orbit;
      attribute vec4 look;
      attribute float glide;
      uniform float uTime;
      varying vec3 vCol;
      #include <fog_pars_vertex>
      void main() {
        float th = orbit.z + uTime * orbit.y;
        float r = orbit.x * (1.0 + 0.12 * sin(th * 2.3 + orbit.w));
        vec3 p = center + vec3(cos(th) * r, sin(th * 1.7 + orbit.w) * 1.2, sin(th) * r);
        // Flügelschlag mit Gleitphasen
        float flapOn = step(glide, 0.5 + 0.5 * sin(uTime * 0.45 + orbit.w * 1.3));
        float a = mix(0.08, 0.75 * sin(uTime * 9.0 + orbit.w * 4.0), flapOn);
        // einer nach dem anderen sucht sich einen Schlafplatz
        vec3 lp = position * look.w * step(fract(orbit.w * 7.3), uLight.a);
        float s = sign(position.x);
        float wv = wing * look.w * 0.5;
        lp.y += wv * sin(a);
        lp.x = s * (abs(lp.x) - wv * (1.0 - cos(a)));
        // Ausrichtung: Flugrichtung = Tangente der Kreisbahn, leichte Schräglage in die Kurve
        float dir = sign(orbit.y);
        vec3 fwd = normalize(vec3(-sin(th), 0.0, cos(th)) * dir);
        vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
        vec3 up = cross(right, fwd);
        float bank = 0.35 * dir;
        vec3 rB = right * cos(bank) + up * sin(bank);
        vec3 uB = up * cos(bank) - right * sin(bank);
        vec3 world = p + rB * lp.x + uB * lp.y - fwd * lp.z;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        // Oberseite etwas heller als die Unterseite (Unterseite im eigenen Schatten)
        vCol = look.rgb * uLight.rgb * (0.75 + 0.25 * clamp(lp.y * 4.0 + 0.5, 0.0, 1.0));
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      #include <fog_pars_fragment>
      void main() {
        gl_FragColor = vec4(vCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  m.uniforms.uTime = AMBIENT_TIME as THREE.IUniform<number>;
  m.uniforms.uLight = BIRD_LIGHT;
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'ambient:birds';
  mesh.frustumCulled = false;
  mesh.userData.dynamic = true;
  mesh.userData.noShadow = true;
  return mesh;
}
