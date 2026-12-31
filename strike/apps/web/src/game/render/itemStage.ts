import * as THREE from 'three';
import { CASES, itemOf, RARITY_BY_ID, WEAPON_BY_ID, type CaseId, type Item, type LookSide, type Wear } from '@strike/shared';
import { buildCase, loadCase, type CaseModel } from './caseModel';
import { CharacterModel } from './characters';
import { buildGloves, onFpHandsReady } from './fphands';
import { loadPaint } from './paints';
import { preloadCharacters, type Figure } from './rig';
import { buildWeaponModel, preloadWeaponModels } from './weaponModels';

/**
 * Bühne für einzelne Gegenstände: Waffe mit Lack, Handschuhe, angezogene Figur oder Kiste, mit der Maus drehbar, dazu
 * die Szene beim Öffnen einer Kiste. Eigener kleiner Renderer; die Bildschirme von Depot, Waffenkammer und Atelier
 * teilen sich diese Klasse.
 */
export type Show =
  | { kind: 'weapon'; weapon: string; skin?: string }
  | { kind: 'glove'; glove?: string }
  | { kind: 'figure'; team: LookSide; look: number; wear: Wear; weapon?: string; skin?: string }
  | { kind: 'case'; id: CaseId };

/** Zeitpunkte der Öffnungsszene für Töne und Anzeige */
export type OpenCue = 'drop' | 'tick' | 'lock' | 'lid' | 'reveal' | 'done';

/** Waffe, auf der ein Lack gezeigt wird (jede Kiste zeigt so verschiedene Waffen) */
const SHOWN_ON: Record<string, string> = {
  digital: 'm4', walnut: 'ak', temper: 'harrier', seigaiha: 'falcon', damascus: 'knife', sakura: 'm4', baroque: 'ak', koi: 'awm',
  knurl: 'vector45', dune: 'marksman', circuit: 'tempest', halftone: 'mako', graffiti: 'ak', nebula: 'awm', prisma: 'm4',
  leaves: 'scout', nylon: 'wasp', twill: 'falcon', serpent: 'mako', frost: 'awm', kintsugi: 'marksman', magma: 'ak', opal: 'tempest', prototype: 'm4',
  bluesteel: 'scout', emerald: 'falcon', coral: 'wasp', bluefire: 'tempest', redstorm: 'awm',
  thief: 'mako', fuji: 'ak', lilies: 'mako', dragon: 'm4', lion: 'ak', vanitas: 'ak', durer: 'awm', cypress: 'm4', irises: 'm4', wave: 'awm',
  splinter: 'm4', forged: 'vector45', contour: 'scout', pour: 'mako', clockwork: 'ak', flames: 'ak', coldflame: 'breacher', neontiger: 'm4', lightning: 'ak',
  aurora: 'falcon', raden: 'tempest', synth: 'marksman', jelly: 'awm',
};
/** Wer die Kleidung einer Kiste vorführt */
const SHOWN_BY: Record<CaseId, LookSide> = { harbor: 1, night: 2, quarantine: 3, gallery: 2, storm: 1 };
export const shownOn = (paint: string) => SHOWN_ON[paint] ?? 'ak';
export const showItem = (i: Item): Show =>
  i.kind === 'skin' ? { kind: 'weapon', weapon: shownOn(i.paint), skin: i.id } : i.kind === 'glove' ? { kind: 'glove', glove: i.id } : { kind: 'figure', team: SHOWN_BY[i.case], look: 0, wear: { outfit: i.id } };

const KINDS = { 1: 'raven', 2: 'aegis', 3: 'survivor' } as const;
const figureName = (team: LookSide, look: number) => `${KINDS[team]}${look ? look + 1 : ''}` as Figure;

interface Content {
  root: THREE.Object3D;
  /** Breite und Höhe, die ins Bild müssen (Drehung eingerechnet) */
  w: number;
  h: number;
  yaw: number;
  tick?: (dt: number, t: number) => void;
  dispose: () => void;
}

/** Läuft WebGL nur auf dem Prozessor? Dann bleibt es bei Standbildern. */
function softwareGl(r: THREE.WebGLRenderer): boolean {
  const gl = r.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
}

/** Studio aus Leuchtflächen: lange Softboxen geben Lack und Metall die Lichtkanten */
function studio(r: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene();
  const geo = new THREE.BoxGeometry();
  const mats: THREE.Material[] = [];
  const add = (color: number, level: number, size: [number, number, number], at: [number, number, number], side: THREE.Side = THREE.FrontSide) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(level), side });
    mats.push(m);
    const b = new THREE.Mesh(geo, m);
    b.scale.set(...size);
    b.position.set(...at);
    room.add(b);
  };
  add(0x3a4250, 0.3, [20, 12, 20], [0, 0, 0], THREE.BackSide);
  add(0xfff3e4, 11, [9, 0.1, 2.2], [0, 5.7, 3]);
  add(0xe8f0ff, 7, [9, 0.1, 1.2], [0, 5.7, -2.5]);
  add(0xdfeaff, 6, [0.1, 5, 1.6], [-9.7, 1.5, 3]);
  add(0xffe9d2, 6, [0.1, 5, 1.6], [9.7, 1.5, 3]);
  add(0xffffff, 3, [6, 1.2, 0.1], [0, 2.5, 9.7]);
  add(0x19d3ff, 3, [0.1, 1, 7], [-9.7, -1, -3]);
  add(0xff6a1a, 3, [0.1, 1, 7], [9.7, -1, -3]);
  const pm = new THREE.PMREMGenerator(r);
  const t = pm.fromScene(room, 0.015).texture;
  pm.dispose();
  geo.dispose();
  for (const m of mats) m.dispose();
  return t;
}

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const span = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
/** schwingt leicht über das Ziel hinaus */
const back = (x: number) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2);

const TICKS = [0.5, 0.95, 1.4],
  LOCK = 1.85,
  LID = 2.05,
  REVEAL = 2.45,
  DONE = 3.7;

export class ItemStage {
  readonly still: boolean;
  private readonly r: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.PerspectiveCamera(24, 1, 0.05, 40);
  private readonly turn = new THREE.Group();
  private readonly rim: [THREE.DirectionalLight, THREE.DirectionalLight];
  private readonly floor: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private content: Content | null = null;
  private raf = 0;
  private last = performance.now();
  private t = 0;
  private dirty = 3;
  private yaw = 0;
  private pitch = 0;
  private want = { yaw: 0, pitch: 0 };
  /** zählt hoch, damit eine überholte Anfrage nichts mehr anzeigt */
  private seq = 0;
  private opening: Opening | null = null;
  private readonly resize: ResizeObserver;
  /** Rand rundum (px), der für Listen frei bleibt: Der Gegenstand steht in der Mitte der übrigen Fläche */
  private pad = { l: 0, t: 0, r: 0, b: 0 };
  private wantPad = { l: 0, t: 0, r: 0, b: 0 };
  private padded = false;
  /** langsam von allein drehen, bis jemand die Maus benutzt */
  spin = true;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.still = softwareGl(this.r);
    this.r.setPixelRatio(this.still ? 1 : Math.min(2, window.devicePixelRatio));
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.toneMappingExposure = 1.05;
    this.r.shadowMap.enabled = !this.still;
    this.r.shadowMap.type = THREE.PCFShadowMap;
    this.scene.environment = studio(this.r);
    this.scene.environmentIntensity = 0.85;
    const key = new THREE.DirectionalLight(0xfff4e6, 2.1);
    key.position.set(1.8, 3.4, 2.8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 0.5, far: 9 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.012;
    this.rim = [new THREE.DirectionalLight(0xff7a35, 2.6), new THREE.DirectionalLight(0x35c9ff, 2.6)];
    this.rim[0].position.set(3, 1.2, -2.4);
    this.rim[1].position.set(-3, 1.6, -2.2);
    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { tint: { value: new THREE.Color(0x5f7488) }, k: { value: 1 } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 tint; uniform float k; varying vec2 vUv;
          void main() {
            float r = length(vUv);
            float shade = 0.75 * exp(-r * r * 11.0);
            float ring = exp(-pow((r - 0.62) * 60.0, 2.0)) * 0.55 + exp(-pow((r - 0.62) * 9.0, 2.0)) * 0.12;
            float a = (shade + ring * (1.0 - shade)) * k;
            gl_FragColor = vec4(tint * ring / max(shade + ring * (1.0 - shade), 1e-3), a);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.scene.add(this.turn, key, ...this.rim, this.floor);
    this.resize = new ResizeObserver(() => this.redraw());
    this.resize.observe(canvas);
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Im Standbild-Betrieb noch ein paar Mal zeichnen, weil Bilder nach und nach ankommen */
  private redraw(again = false) {
    this.dirty = 2;
    if (again && this.still) for (const ms of [200, 700, 1600, 3000]) setTimeout(() => (this.dirty = 1), ms);
  }

  /** Farbe von Boden und Kantenlicht (Seltenheit) */
  tint(color: THREE.ColorRepresentation | null) {
    this.floor.material.uniforms.tint.value.set(color ?? 0x5f7488);
    this.rim[0].color.set(color ?? 0xff7a35);
    this.rim[1].color.set(color ?? 0x35c9ff);
    this.redraw();
  }

  margins(l: number, t: number, r: number, b: number) {
    this.wantPad = { l, t, r, b };
    // Beim ersten Mal und im Standbild-Betrieb sofort, sonst gleitet das Bild an die neue Stelle
    if (!this.padded || this.still) this.pad = { ...this.wantPad };
    this.padded = true;
    this.redraw();
  }

  async show(s: Show): Promise<void> {
    const n = ++this.seq;
    const c = await this.make(s);
    if (n !== this.seq) return c.dispose();
    this.opening?.dispose();
    this.opening = null;
    this.use(c);
  }

  private use(c: Content) {
    this.content?.dispose();
    this.turn.clear();
    this.content = c;
    this.turn.add(c.root);
    this.turn.position.set(0, 0, 0);
    this.turn.scale.setScalar(1);
    this.yaw = this.want.yaw = this.pitch = this.want.pitch = 0;
    this.floor.position.y = -c.h * 0.5 - 0.02;
    this.floor.scale.setScalar(Math.max(c.w, c.h * 0.7) * 1.5);
    this.floor.material.uniforms.k.value = 1;
    this.redraw(true);
  }

  /** Kiste öffnen und `item` zeigen. Bricht mit der nächsten Anzeige ab; `skip()` springt ans Ende. */
  async open(id: CaseId, item: Item, cue: (c: OpenCue) => void): Promise<void> {
    const n = ++this.seq;
    const [prize] = await Promise.all([this.make(showItem(item)), loadCase(id)]);
    if (n !== this.seq) return prize.dispose();
    this.content?.dispose();
    this.content = null;
    this.turn.clear();
    this.opening?.dispose();
    this.opening = new Opening(this.scene, buildCase(id), prize, RARITY_BY_ID[item.rarity].color, CASES.find((c) => c.id === id)!.color, cue);
    this.yaw = this.want.yaw = this.pitch = this.want.pitch = 0;
    this.floor.position.y = -0.36;
    this.floor.scale.setScalar(2.6);
    this.floor.material.uniforms.k.value = 1;
    this.redraw();
  }
  skip() {
    if (this.opening) this.opening.t = Math.max(this.opening.t, DONE - 0.01);
  }

  drag(dx: number, dy: number) {
    this.spin = false;
    this.want.yaw += dx * 0.009;
    this.want.pitch = Math.max(-0.7, Math.min(0.7, this.want.pitch + dy * 0.006));
    this.redraw();
  }

  private async make(s: Show): Promise<Content> {
    if (s.kind === 'case') {
      await loadCase(s.id);
      const m = buildCase(s.id);
      const g = new THREE.Group();
      m.root.position.y = -0.26;
      g.add(m.root);
      return { root: g, w: 1.5, h: 0.52, yaw: -0.42, tick: (_dt, t) => m.light(CASES.find((c) => c.id === s.id)!.color, 0.45 + 0.2 * Math.sin(t * 2.2)), dispose: () => m.dispose() };
    }
    if (s.kind === 'weapon') {
      const def = WEAPON_BY_ID[s.weapon] ?? WEAPON_BY_ID.ak;
      await Promise.all([preloadWeaponModels(), paintOf(s.skin)]);
      const g = buildWeaponModel(def, true, s.skin);
      return framed(g, Math.PI / 2, () => undefined);
    }
    if (s.kind === 'glove') {
      const paint = itemOf(s.glove)?.paint;
      await Promise.all([new Promise<void>((done) => onFpHandsReady(done)), paint ? loadPaint(paint, true) : undefined]);
      const g = buildGloves(paint ? { glove: paint, full: true } : null);
      return framed(g.root, 0, g.dispose);
    }
    const o = itemOf(s.wear.outfit)?.paint,
      gl = itemOf(s.wear.glove)?.paint;
    await Promise.all([preloadCharacters([figureName(s.team, s.look)]), preloadWeaponModels(), o ? loadPaint(o, true) : undefined, gl ? loadPaint(gl, true) : undefined, paintOf(s.skin)]);
    const m = new CharacterModel(KINDS[s.team], 1, 3, s.look);
    m.skinOf = () => s.skin;
    m.setWear(s.wear, true);
    const g = new THREE.Group();
    m.root.position.y = -0.92;
    g.add(m.root);
    const weapon = s.weapon ? (WEAPON_BY_ID[s.weapon] ?? null) : null;
    const pose = (dt: number, t: number) => m.update({ x: 0, y: 0, z: 0, yaw: Math.PI, pitch: -0.1 + Math.sin(t * 0.5) * 0.03, duck: 0, alive: true, onGround: true, vx: 0, vz: 0, firing: false, reload: null, planting: false, weapon }, dt, t);
    pose(0, 0);
    m.root.position.y -= 0.92;
    const tick = (dt: number, t: number) => {
      pose(dt, t);
      m.root.position.y -= 0.92;
    };
    return { root: g, w: 1.05, h: 1.94, yaw: 0.5, tick, dispose: () => m.dispose() };
  }

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    if (this.still && !this.dirty && !this.opening) return;
    this.last = now;
    this.draw(dt);
  };

  /** Ein Bild zeichnen (auch von Hand, für Aufnahmen) */
  draw(dt: number) {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    if (w < 2 || h < 2) return;
    this.dirty = Math.max(0, this.dirty - 1);
    this.t += dt;
    const pr = this.r.getPixelRatio();
    if (this.canvas.width !== Math.floor(w * pr) || this.canvas.height !== Math.floor(h * pr)) {
      this.r.setSize(w, h, false);
      this.cam.aspect = w / h;
      this.cam.updateProjectionMatrix();
    }
    const k = this.still ? 1 : Math.min(1, dt * 9);
    for (const e of ['l', 't', 'r', 'b'] as const) this.pad[e] += (this.wantPad[e] - this.pad[e]) * Math.min(1, k * 0.7);
    this.cam.setViewOffset(w, h, (this.pad.r - this.pad.l) / 2, (this.pad.b - this.pad.t) / 2, w, h);
    this.yaw += (this.want.yaw - this.yaw) * k;
    this.pitch += (this.want.pitch - this.pitch) * k;
    let c = this.content,
      yaw = 0;
    if (this.opening) {
      const O = this.opening;
      O.update(dt, this.t);
      if (O.over) {
        const prize = O.release();
        this.opening = null;
        this.use(prize);
        this.t = 0;
        c = prize;
      } else {
        this.floor.material.uniforms.k.value = 1 - span(O.t, REVEAL, DONE);
        this.frame(O.width(), O.height(), 0.16 - 0.1 * ease(span(O.t, REVEAL, DONE)), O.lookY());
      }
    }
    if (c) {
      if (this.spin && !this.still) yaw = Math.sin(this.t * 0.55) * 0.5;
      this.turn.rotation.set(this.pitch, c.yaw + this.yaw + yaw, 0, 'XYZ');
      c.tick?.(dt, this.t);
      this.frame(c.w, c.h, 0.06, 0);
    }
    this.r.render(this.scene, this.cam);
  }

  private frame(w: number, h: number, up: number, y: number) {
    const tan = Math.tan((this.cam.fov * Math.PI) / 360);
    const W = this.canvas.clientWidth,
      H = this.canvas.clientHeight;
    const free = (a: number, b: number, all: number) => Math.max(0.2, 1 - (a + b) / all);
    const d = Math.max(h / 2 / tan / free(this.pad.t, this.pad.b, H), w / 2 / tan / this.cam.aspect / free(this.pad.l, this.pad.r, W)) * 1.14;
    this.cam.position.set(0, y + d * up, d);
    this.cam.lookAt(0, y, 0);
  }

  dispose() {
    this.seq++;
    cancelAnimationFrame(this.raf);
    this.resize.disconnect();
    this.opening?.dispose();
    this.content?.dispose();
    this.scene.environment?.dispose();
    this.floor.geometry.dispose();
    this.floor.material.dispose();
    this.r.dispose();
    // Ein Browser erlaubt nur wenige WebGL-Kontexte
    this.r.forceContextLoss();
  }
}

const paintOf = (skin: string | undefined) => {
  const p = itemOf(skin)?.paint;
  return p ? loadPaint(p, true) : undefined;
};

/** Gegenstand mittig in einen Rahmen setzen: längste Ausdehnung = 1 */
function framed(o: THREE.Object3D, yaw: number, dispose: () => void): Content {
  o.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o, true);
  const size = b.getSize(new THREE.Vector3()),
    mid = b.getCenter(new THREE.Vector3());
  const k = 1 / Math.max(size.x, size.y, size.z);
  const g = new THREE.Group();
  g.scale.setScalar(k);
  o.position.sub(mid);
  g.add(o);
  return { root: g, w: Math.max(size.x, size.z) * k, h: size.y * k, yaw, dispose };
}

// ------------------------------------------------------------------ Öffnen

const SPARKS = 220;

class Opening {
  t = 0;
  over = false;
  private readonly root = new THREE.Group();
  private readonly prizeTurn = new THREE.Group();
  private readonly beam: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private readonly burst: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly flash: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly lamp: THREE.PointLight;
  private readonly rare = new THREE.Color();
  private readonly base = new THREE.Color();
  private cues: [number, OpenCue][] = [[0, 'drop'], ...TICKS.map((x) => [x + 0.2, 'tick'] as [number, OpenCue]), [LOCK, 'lock'], [LID, 'lid'], [REVEAL, 'reveal'], [DONE, 'done']];
  private released = false;

  constructor(
    scene: THREE.Scene,
    private readonly box: CaseModel,
    private readonly prize: Content,
    rarity: string,
    color: string,
    private readonly cue: (c: OpenCue) => void,
  ) {
    this.rare.set(rarity);
    this.base.set(color);
    this.root.add(box.root, this.prizeTurn);
    this.prizeTurn.add(prize.root);
    this.prizeTurn.visible = false;
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.4, 2.2, 48, 1, true).translate(0, 1.1, 0),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { c: { value: this.rare }, k: { value: 0 }, t: { value: 0 } },
        vertexShader: 'varying vec2 vUv; varying float vE; void main() { vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * normal); vE = abs(dot(n, normalize(p.xyz))); gl_Position = projectionMatrix * p; }',
        fragmentShader: `uniform vec3 c; uniform float k, t; varying vec2 vUv; varying float vE;
          void main() {
            float a = vUv.x * 6.2831853;
            float rays = 0.55 + 0.25 * sin(a * 9.0 + t * 0.7) + 0.2 * sin(a * 17.0 - t * 1.1);
            float f = pow(1.0 - vUv.y, 1.7) * smoothstep(0.0, 0.04, vUv.y) * smoothstep(0.0, 0.7, vE);
            gl_FragColor = vec4(c * f * rays * k, f * rays * k * 0.25);
          }`,
      }),
    );
    this.beam.position.y = 0.1;
    const pos = new Float32Array(SPARKS * 3),
      vel = new Float32Array(SPARKS * 4);
    for (let i = 0; i < SPARKS; i++) {
      const a = Math.random() * Math.PI * 2,
        s = Math.sqrt(Math.random());
      pos.set([(Math.random() - 0.5) * 0.8, 0.24, (Math.random() - 0.5) * 0.35], i * 3);
      vel.set([Math.cos(a) * s * 0.9, 1.3 + Math.random() * 2.1, Math.sin(a) * s * 0.7, Math.random()], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('vel', new THREE.BufferAttribute(vel, 4));
    this.burst = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { c: { value: this.rare }, t: { value: 0 }, px: { value: 1 } },
        vertexShader: `attribute vec4 vel; uniform float t, px; varying float vA;
          void main() {
            float life = 0.9 + vel.w * 1.3, k = clamp(t / life, 0.0, 1.0);
            vec3 p = position + vel.xyz * (1.0 - exp(-t * 1.9)) / 1.9 + vec3(0.0, -0.55 * t * t, 0.0);
            p.xz += 0.05 * vec2(sin(t * 5.0 + vel.w * 40.0), cos(t * 4.0 + vel.w * 70.0)) * k;
            vA = t <= 0.0 ? 0.0 : (1.0 - k) * (0.6 + 0.4 * sin(t * 30.0 + vel.w * 90.0));
            vec4 q = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = px * (5.0 + 12.0 * vel.w * vel.w) / -q.z;
            gl_Position = projectionMatrix * q;
          }`,
        fragmentShader: 'uniform vec3 c; varying float vA; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float f = exp(-r * r * 5.0) * vA; gl_FragColor = vec4(mix(c, vec3(1.0), 0.35 * f) * f * 1.6, f * 0.6); }',
      }),
    );
    this.burst.frustumCulled = false;
    this.flash = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 4.4),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: { c: { value: this.rare }, k: { value: 0 }, t: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 c; uniform float k, t; varying vec2 vUv;
          void main() {
            float r = length(vUv), a = atan(vUv.y, vUv.x);
            float rays = 0.6 + 0.4 * sin(a * 11.0 + t * 0.4) * sin(a * 5.0 - t * 0.25);
            float f = (exp(-r * r * 9.0) + 0.35 * exp(-r * 3.4) * rays) * smoothstep(1.0, 0.7, r) * k;
            gl_FragColor = vec4(c * f, f * 0.4);
          }`,
      }),
    );
    this.flash.renderOrder = -1;
    this.lamp = new THREE.PointLight(this.rare, 0, 4, 1.6);
    this.root.add(this.beam, this.burst, this.lamp, this.flash);
    this.root.position.y = -0.34;
    scene.add(this.root);
  }

  update(dt: number, clock: number) {
    // Der erste Ton kommt mit dem ersten Bild, nicht erst nach dem Aufbau der Shader
    if (this.t > 0 || dt < 0.05) this.t += dt;
    else this.t = 1e-3;
    const t = this.t;
    while (this.cues.length && t >= this.cues[0][0]) this.cue(this.cues.shift()![1]);
    const B = this.box;
    // Hereinfallen und Aufsetzen
    const fall = ease(span(t, 0, 0.32));
    const out = ease(span(t, REVEAL + 0.15, DONE - 0.35));
    B.root.position.set(0, (1 - fall) * 0.5 - out * 1.5, 0);
    B.root.scale.setScalar(1);
    const settle = t > 0.3 ? Math.exp(-(t - 0.3) * 9) * Math.sin((t - 0.3) * 40) * 0.012 : 0;
    B.root.rotation.set(settle, -0.42 + 0.42 * ease(span(t, 0.1, 1.7)), settle * 0.6);
    // Drei Ringe rasten nacheinander ein
    TICKS.forEach((x, i) => {
      const k = back(span(t, x - 0.12, x + 0.2));
      B.rings[i].rotation.z = (i % 2 ? -1 : 1) * (1 - Math.min(1.05, k)) * (2.1 + i * 0.7);
    });
    const lit = span(t, LOCK - 0.05, LOCK + 0.12);
    this.lampColor.copy(this.base).lerp(this.rare, lit);
    B.light(this.lampColor, 0.35 + TICKS.filter((x) => t > x + 0.2).length * 0.16 + lit * 0.7);
    B.latches.forEach((l, i) => (l.rotation.x = 1.9 * back(span(t, LOCK + i * 0.05, LOCK + 0.18 + i * 0.05))));
    B.lid.rotation.x = -1.95 * Math.max(0, back(span(t, LID, LID + 0.55)));
    const open = span(t, LID, LID + 0.35);
    const fade = 1 - span(t, REVEAL + 0.5, DONE);
    this.beam.material.uniforms.k.value = open * fade * 0.95;
    this.beam.material.uniforms.t.value = clock;
    this.beam.scale.set(0.85, 0.5 + 0.5 * ease(open), 0.5);
    this.beam.position.y = B.root.position.y + 0.16;
    this.lamp.intensity = open * fade * 5;
    this.lamp.position.set(0, B.root.position.y + 0.45, 0.1);
    this.burst.material.uniforms.t.value = Math.max(0, t - LID - 0.1);
    this.burst.material.uniforms.px.value = 9;
    // Der Gegenstand steigt auf und dreht sich ins Bild
    const rise = ease(span(t, REVEAL - 0.15, REVEAL + 0.95));
    this.prizeTurn.visible = t > REVEAL - 0.15;
    this.prizeTurn.position.y = 0.16 + (0.34 - 0.16) * rise + Math.sin(rise * Math.PI) * 0.12;
    this.prizeTurn.scale.setScalar(Math.max(1e-3, rise));
    this.prizeTurn.rotation.y = this.prize.yaw - (1 - rise) * 5.2;
    this.prize.tick?.(dt, 0);
    const pop = span(t, REVEAL - 0.1, REVEAL + 0.12);
    this.flash.material.uniforms.k.value = pop * (0.35 + 0.9 * Math.exp(-Math.max(0, t - REVEAL) * 3.2)) * (1 - 0.75 * span(t, DONE - 0.7, DONE));
    this.flash.material.uniforms.t.value = clock;
    this.flash.position.set(0, this.prizeTurn.position.y, -0.8);
    if (t >= DONE) this.over = true;
  }
  private readonly lampColor = new THREE.Color();
  private k = 0;
  /** Bildausschnitt wandert von der Kiste zum Gegenstand */
  private toPrize() {
    return (this.k = ease(span(this.t, REVEAL, DONE)));
  }
  width() {
    const k = this.toPrize(),
      near = ease(span(this.t, 0.3, LOCK)) * 0.35;
    return (1.75 - near) * (1 - k) + this.prize.w * k;
  }
  height() {
    return (1.05 - 0.15 * ease(span(this.t, 0.3, LOCK)) + 0.55 * ease(span(this.t, LID, LID + 0.5))) * (1 - this.k) + this.prize.h * this.k;
  }
  lookY() {
    return -0.06 * (1 - this.k) + ease(span(this.t, LID, LID + 0.5)) * 0.26 * (1 - this.k);
  }

  /** Gegenstand an die Bühne zurückgeben */
  release(): Content {
    this.released = true;
    this.prizeTurn.remove(this.prize.root);
    this.dispose();
    return this.prize;
  }
  dispose() {
    this.root.removeFromParent();
    this.box.dispose();
    if (!this.released) this.prize.dispose();
    for (const m of [this.beam, this.burst, this.flash]) {
      m.geometry.dispose();
      m.material.dispose();
    }
    this.released = true;
  }
}
