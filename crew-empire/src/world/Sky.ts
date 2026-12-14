// Dynamischer Himmel aus echten Himmelsfotos (HDRI von Poly Haven, CC0): je nach Sonnenstand
// werden zwei Aufnahmen überblendet (Mittag mit Quellwolken, Nachmittag, goldene Stunde,
// Sonnenuntergang, Nachglühen, Dämmerung, Sternenhimmel mit Milchstraße). Die Fotos werden so
// gedreht, dass ihr Sonnenstand zur Spielsonne passt. Sonne und Mond zeichnet der Shader selbst.
// Solange die Fotos laden, gibt es den prozeduralen Himmel als Ersatz.
// Daraus wird regelmäßig eine Umgebungs-Map (IBL) für Spiegelungen auf Lack, Glas und Wasser erzeugt.
import * as THREE from 'three';
import type { TimeOfDay } from './TimeOfDay';

interface PhotoKey {
  name: string;
  /** Sonnenhöhe (sin), bei der dieses Foto voll gilt */
  e: number;
  /** Lage der Sonne im Foto (u-Koordinate) */
  sunU: number;
  /** Helligkeit × Farbstimmung */
  gain: [number, number, number];
  /** mittlere Farbe am Horizont / im Zenit (linear, vor gain) – für Nebel und Himmelslicht */
  horizon: [number, number, number];
  zenith: [number, number, number];
}

const k = (b: number, r: number, g: number, bl: number): [number, number, number] => [b * r, b * g, b * bl];
const PHOTO_KEYS: PhotoKey[] = [
  { name: 'night', e: -0.24, sunU: 0.6249, gain: k(0.07, 0.6, 0.72, 1.0), horizon: [0.842, 0.935, 0.916], zenith: [0.308, 0.285, 0.292] },
  { name: 'dusk', e: -0.1, sunU: 0.6046, gain: k(0.42, 1.0, 0.82, 1.15), horizon: [0.422, 0.275, 0.331], zenith: [0.24, 0.269, 0.464] },
  { name: 'afterglow', e: -0.035, sunU: 0.6039, gain: k(0.75, 1.12, 0.84, 0.98), horizon: [1.011, 0.764, 0.469], zenith: [0.273, 0.295, 0.46] },
  { name: 'sunset', e: 0.025, sunU: 0.6, gain: k(1.0, 1.22, 0.94, 0.8), horizon: [0.436, 0.395, 0.423], zenith: [0.1, 0.237, 0.461] },
  { name: 'golden', e: 0.12, sunU: 0.6073, gain: k(1.05, 1.14, 1.0, 0.88), horizon: [0.564, 0.458, 0.393], zenith: [0.138, 0.211, 0.349] },
  { name: 'afternoon', e: 0.32, sunU: 0.6027, gain: k(1.1, 1.0, 1.0, 1.03), horizon: [0.344, 0.379, 0.371], zenith: [0.129, 0.211, 0.318] },
  { name: 'noon', e: 0.75, sunU: 0.5951, gain: k(1.15, 0.92, 1.0, 1.1), horizon: [0.381, 0.41, 0.497], zenith: [0.409, 0.452, 0.598] },
];

/** Lädt die Himmelsfotos und wählt je nach Sonnenhöhe die beiden passenden aus. */
export class SkyPhotos {
  private static textures = new Map<string, THREE.Texture>();
  private static ready = new Set<string>();
  private static started = false;
  static a = PHOTO_KEYS[0];
  static b = PHOTO_KEYS[0];
  static mix = 0;
  /** 0..1 – blendet beim ersten Laden weich vom prozeduralen Himmel über */
  static fade = 0;

  /** @param small 2048er statt 4096er Fotos (niedrige Grafikstufe) */
  static init(small: boolean): void {
    if (SkyPhotos.started) return;
    SkyPhotos.started = true;
    const loader = new THREE.TextureLoader();
    const base = `${import.meta.env.BASE_URL}assets/sky/`;
    for (const key of PHOTO_KEYS) {
      const t = loader.load(`${base}${key.name}${small ? '_s' : ''}.webp`, () => SkyPhotos.ready.add(key.name));
      // Rohwerte (eigene Kodierung, kein sRGB); ohne Mipmaps → keine Naht am Rundum-Übergang
      t.colorSpace = THREE.NoColorSpace;
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      SkyPhotos.textures.set(key.name, t);
    }
  }

  static update(elevation: number, dt: number): void {
    let i = 0;
    while (i < PHOTO_KEYS.length - 2 && elevation > PHOTO_KEYS[i + 1].e) i++;
    let a = PHOTO_KEYS[i];
    let b = PHOTO_KEYS[i + 1];
    let t = THREE.MathUtils.clamp((elevation - a.e) / (b.e - a.e), 0, 1);
    t = t * t * (3 - 2 * t);
    const ra = SkyPhotos.ready.has(a.name), rb = SkyPhotos.ready.has(b.name);
    if (!ra && rb) { a = b; t = 0; }
    if (ra && !rb) { b = a; t = 0; }
    SkyPhotos.a = a;
    SkyPhotos.b = b;
    SkyPhotos.mix = t;
    const target = ra || rb ? 1 : 0;
    SkyPhotos.fade += (target - SkyPhotos.fade) * Math.min(1, dt * 1.5);
  }

  static texture(key: PhotoKey): THREE.Texture | null {
    return SkyPhotos.textures.get(key.name) ?? null;
  }

  /** mittlere Horizont- bzw. Zenitfarbe des aktuellen Himmels (mit Farbstimmung) */
  static color(out: THREE.Color, which: 'horizon' | 'zenith'): THREE.Color {
    const a = SkyPhotos.a, b = SkyPhotos.b, t = SkyPhotos.mix;
    const ca = a[which], cb = b[which];
    return out.setRGB(
      THREE.MathUtils.lerp(ca[0] * a.gain[0], cb[0] * b.gain[0], t),
      THREE.MathUtils.lerp(ca[1] * a.gain[1], cb[1] * b.gain[1], t),
      THREE.MathUtils.lerp(ca[2] * a.gain[2], cb[2] * b.gain[2], t),
      THREE.LinearSRGBColorSpace,
    );
  }
}

const vert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;

const frag = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform vec3 uSunColor;
  uniform float uNight;
  uniform float uTime;
  uniform float uStars;
  uniform float uClouds;
  uniform sampler2D uPhotoA;
  uniform sampler2D uPhotoB;
  uniform float uPhotoMix;
  uniform float uPhoto;
  uniform vec2 uSunU;
  uniform vec3 uGainA;
  uniform vec3 uGainB;
  uniform float uOvercast;
  uniform float uFlash;
  varying vec3 vDir;

  // Foto-Kodierung: Reinhard + Gamma 2.2 → zurück in lineare HDR-Werte
  vec3 decodeSky(vec3 x) {
    vec3 y = pow(x, vec3(2.2));
    return y / max(vec3(1.0) - y, vec3(0.025));
  }
  vec3 photoSky(vec3 d) {
    float el = degrees(asin(clamp(d.y, -1.0, 1.0)));
    float v = clamp((el + 10.0) / 100.0, 0.003, 0.997);
    float phi = atan(d.z, d.x);
    float sunPhi = atan(uSunDir.z, uSunDir.x);
    float du = (phi - sunPhi) / 6.2831853;
    vec3 a = decodeSky(texture2D(uPhotoA, vec2(fract(du + uSunU.x), v)).rgb) * uGainA;
    vec3 b = decodeSky(texture2D(uPhotoB, vec2(fract(du + uSunU.y), v)).rgb) * uGainB;
    return mix(a, b, uPhotoMix);
  }

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0; float a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, -0.2, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(max(h, 0.0), 0.5));
    float proc = 1.0 - uPhoto;

    // Sonne: Scheibe + breites Glühen (Mie-Streuung), am Horizont stärker
    float sd = max(dot(d, normalize(uSunDir)), 0.0);
    float sunUp = smoothstep(-0.12, 0.05, uSunDir.y);
    col += uSunColor * pow(sd, 8.0) * 0.35 * sunUp * proc;
    col += uSunColor * pow(1.0 - abs(h), 6.0) * pow(sd, 2.0) * 0.4 * sunUp * proc;

    // Sterne + Mond (nachts)
    vec3 sp = floor(d * 420.0);
    float s = hash(sp);
    float star = step(0.9965, s) * smoothstep(0.05, 0.4, h);
    star *= 0.6 + 0.4 * sin(uTime * 2.0 + s * 100.0);
    col += vec3(star) * uStars * uNight * proc;

    // Wolken (auf eine Ebene projiziert)
    if (d.y > 0.0 && uClouds > 0.0 && proc > 0.0) {
      vec2 uv = d.xz / (d.y + 0.12) * 1.2 + vec2(uTime * 0.004, uTime * 0.0015);
      float n = fbm(uv);
      float cover = smoothstep(0.52, 0.78, n) * smoothstep(0.0, 0.25, d.y);
      float lit = pow(sd, 3.0) * sunUp;
      vec3 cloudCol = mix(uHorizon * 1.1, uZenith * 0.6 + vec3(0.9), clamp(uSunDir.y * 2.5, 0.0, 1.0));
      cloudCol += uSunColor * lit * 0.8;
      cloudCol = mix(cloudCol, uZenith * 0.5 + uHorizon * 0.15, uNight * 0.85);
      col = mix(col, cloudCol, cover * uClouds);
    }
    if (uPhoto > 0.0) col = mix(col, photoSky(d), uPhoto);
    // Wolkendecke bei schlechtem Wetter: graue, ziehende Schichten statt blauem Himmel
    if (uOvercast > 0.001) {
      vec2 ouv = d.xz / (max(d.y, 0.0) + 0.08) * 0.7 + vec2(uTime * 0.012, uTime * 0.004);
      float on = fbm(ouv) * 0.7 + fbm(ouv * 2.7 + 4.0) * 0.3;
      float lum = dot(uZenith + uHorizon, vec3(0.3, 0.5, 0.2)) * 0.5;
      vec3 grey = vec3(0.78, 0.8, 0.84) * (0.35 + lum * 1.4) * (0.62 + on * 0.55);
      grey = mix(grey, grey * vec3(0.55, 0.58, 0.68), uNight);
      grey += uSunColor * pow(sd, 6.0) * 0.12 * sunUp * (1.0 - on) * (1.0 - uOvercast * 0.7);
      float horizonMix = smoothstep(-0.05, 0.25, d.y);
      col = mix(col, mix(col * 0.6 + grey * 0.4, grey, horizonMix), uOvercast);
    }
    // Blitz: der ganze Himmel leuchtet kurz auf, die Wolken heller als der Rest
    if (uFlash > 0.001) col += vec3(0.75, 0.8, 1.05) * uFlash * (0.5 + fbm(d.xz / (max(d.y, 0.0) + 0.1) * 1.5) * 1.4);
    float sunVis = (1.0 - uOvercast) * (1.0 - uOvercast);
    // Sonnenscheibe + enger Hof (das Foto liefert den weiten Schein)
    col += uSunColor * pow(sd, 64.0) * 0.6 * sunUp * sunVis;
    col += uSunColor * pow(sd, 900.0) * 2.5 * sunUp * sunVis;
    col += uSunColor * smoothstep(0.9993, 0.9996, sd) * 18.0 * sunUp * sunVis;
    float m = max(dot(d, normalize(uMoonDir)), 0.0);
    col += vec3(1.0, 0.97, 0.9) * smoothstep(0.9993, 0.9996, m) * 5.0 * uNight;
    col += vec3(0.45, 0.5, 0.7) * pow(m, 60.0) * 0.4 * uNight;

    col = mix(col, uHorizon * 0.4, smoothstep(0.0, -0.15, d.y) * proc);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export class Sky {
  /** Wetter für alle Himmel (auch den Spiegelungs-Himmel): Wolkendecke und Blitz */
  static weather = { overcast: 0, flash: 0 };
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;

  constructor(radius: number) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color() },
        uNight: { value: 0 },
        uTime: { value: 0 },
        uStars: { value: 1 },
        uClouds: { value: 1 },
        uPhotoA: { value: null },
        uPhotoB: { value: null },
        uPhotoMix: { value: 0 },
        uPhoto: { value: 0 },
        uSunU: { value: new THREE.Vector2() },
        uGainA: { value: new THREE.Vector3(1, 1, 1) },
        uGainB: { value: new THREE.Vector3(1, 1, 1) },
        uOvercast: { value: 0 },
        uFlash: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  apply(tod: TimeOfDay): void {
    const u = this.material.uniforms;
    u.uZenith.value.copy(tod.zenith);
    u.uHorizon.value.copy(tod.horizon);
    u.uSunDir.value.copy(tod.sunDir);
    u.uMoonDir.value.copy(tod.moonDir);
    u.uSunColor.value.copy(tod.lightColor);
    u.uNight.value = tod.night;
    const a = SkyPhotos.a, b = SkyPhotos.b;
    const ta = SkyPhotos.texture(a), tb = SkyPhotos.texture(b);
    u.uPhoto.value = ta && tb ? SkyPhotos.fade : 0;
    u.uPhotoA.value = ta;
    u.uPhotoB.value = tb;
    u.uPhotoMix.value = SkyPhotos.mix;
    u.uSunU.value.set(a.sunU, b.sunU);
    u.uGainA.value.set(...a.gain);
    u.uGainB.value.set(...b.gain);
    u.uOvercast.value = Sky.weather.overcast;
    u.uFlash.value = Sky.weather.flash;
  }

  update(dt: number, cameraPos: THREE.Vector3, tod: TimeOfDay): void {
    this.material.uniforms.uTime.value += dt;
    SkyPhotos.update(tod.elevation, dt);
    this.apply(tod);
    this.mesh.position.copy(cameraPos);
  }

  private static envScene: THREE.Scene | null = null;
  private static envSky: Sky | null = null;
  private static envPanels: { m: THREE.MeshBasicMaterial; base: THREE.Color; nightOnly: boolean }[] = [];
  private static envGround: THREE.MeshBasicMaterial | null = null;

  /**
   * Rendert Himmel + Stadt-Leuchtflächen in eine vorgefilterte Environment Map.
   * Wird je nach Tageszeit regelmäßig neu erzeugt.
   */
  static createEnvironment(tod: TimeOfDay, pmrem: THREE.PMREMGenerator): THREE.WebGLRenderTarget {
    if (!Sky.envScene) {
      const scene = new THREE.Scene();
      const sky = new Sky(50);
      sky.material.uniforms.uStars.value = 0;
      scene.add(sky.mesh);
      const panel = (color: string, intensity: number, pos: [number, number, number], size: [number, number], nightOnly: boolean) => {
        const base = new THREE.Color(color).multiplyScalar(intensity);
        const m = new THREE.MeshBasicMaterial({ color: base.clone(), side: THREE.DoubleSide });
        const p = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), m);
        p.position.set(...pos);
        p.lookAt(0, pos[1], 0);
        scene.add(p);
        Sky.envPanels.push({ m, base, nightOnly });
      };
      panel('#ffb070', 2.5, [18, 2, 0], [10, 3], true);
      panel('#ffb070', 2.0, [-16, 2, 8], [8, 2], true);
      panel('#ff3fb4', 3.0, [0, 4, 20], [6, 2], true);
      panel('#38e8ff', 3.0, [-12, 5, -16], [6, 2], true);
      // tief stehende Leuchtreklamen ringsum: spiegeln sich nachts im nassen Asphalt
      const neon = ['#ff3fb4', '#38e8ff', '#ffb070', '#b56bff', '#ff5f6d', '#5dffb0', '#ffe14d', '#ffb070'];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + 0.2;
        panel(neon[i % neon.length], 3.2, [Math.cos(a) * 22, 0.6 + (i % 3) * 0.9, Math.sin(a) * 22], [2.5 + (i % 4), 1.1], true);
      }
      // Gebäude als dunkle/helle Flächen ringsum (Tag: helle Pastellfassaden)
      panel('#f2d8c8', 0.9, [10, 10, -18], [14, 14], false);
      panel('#c8e8e0', 0.8, [-20, 12, -4], [12, 16], false);
      panel('#ffd0dc', 0.8, [-6, 9, 20], [12, 12], false);
      const gm = new THREE.MeshBasicMaterial({ color: '#3a3836' });
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), gm);
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -1;
      scene.add(ground);
      Sky.envScene = scene;
      Sky.envSky = sky;
      Sky.envGround = gm;
    }
    Sky.envSky!.apply(tod);
    for (const p of Sky.envPanels) {
      const k = p.nightOnly ? tod.night : (1 - tod.night) * 0.9 + 0.05;
      p.m.color.copy(p.base).multiplyScalar(k * (p.nightOnly ? 1 : Math.max(0.15, tod.lightIntensity / 3)));
    }
    Sky.envGround!.color.set('#2a2826').lerp(tod.fog, 0.3).multiplyScalar(0.4 + (1 - tod.night) * 0.6);
    return pmrem.fromScene(Sky.envScene!, 0.02);
  }
}
