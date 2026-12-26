import * as THREE from 'three';
import type { WeaponDef, Wear } from '@strike/shared';
import { MOVING_ALPHA } from './blending';
import { CharacterModel, type CharKind } from './characters';

const NO_WEAPON_IDS = new Set(['claws']);

/** Eine Figur der Aufstellung */
export interface StageFigure {
  weapon: WeaponDef | null;
  skinOf: (w: string) => string | undefined;
  wear?: Wear;
  seed: number;
  look: number;
}
interface Placed {
  model: CharacterModel;
  weapon: WeaponDef | null;
  x: number;
  yaw: number;
}
/** Abstand der Figuren in der Aufstellung (m) */
const LINE_GAP = 0.92;
const LINE_FOV = 20;

/**
 * Bild des besten Spielers am Rundenende: die echte Figur mit ihrer Waffe in eigener kleiner Szene. Sie wird in
 * ein eigenes, geglättetes Ziel gezeichnet und danach über das fertige Spielbild gelegt – genau dort, wo in der
 * Einblendung (HTML) das Bildfeld ist. Kostet nur, solange die Einblendung läuft.
 */
export class MvpStage {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, 1, 0.1, 20);
  private readonly rt: THREE.WebGLRenderTarget;
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly rim: THREE.DirectionalLight;
  private readonly key: THREE.DirectionalLight;
  private readonly fill: THREE.DirectionalLight;
  private figures: Placed[] = [];
  /** Aufstellung des Teams statt einer einzelnen Figur */
  private line = false;
  private t = 0;
  private readonly size = new THREE.Vector2();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    // Doppelt so fein gezeichnet und beim Auflegen gemittelt. Die Kantenglättung der Grafikkarte (samples) rechnet an
    // Dreieckskanten mit Normalen außerhalb des Dreiecks: Im hellen Randlicht wurden daraus gepunktete weiße Säume
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.key = new THREE.DirectionalLight(0xfff1dc, 2.6);
    this.rim = new THREE.DirectionalLight(0xffffff, 4);
    this.rim.position.set(-1.8, 1.8, -2);
    this.fill = new THREE.DirectionalLight(0x9fc4ff, 0);
    this.fill.position.set(2.6, 1.4, -1.8);
    this.scene.add(this.key, this.rim, this.fill);
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.rt.texture }, tint: { value: new THREE.Color() }, fade: { value: 0 }, wide: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D map; uniform vec3 tint; uniform float fade, wide; varying vec2 vUv;
        void main(){
          vec2 px = 0.5 / vec2(textureSize(map, 0));
          vec4 c = vec4(0.0);
          for (int i = 0; i < 4; i++) {
            vec4 s = texture2D(map, vUv + px * vec2(i % 2 == 0 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0));
            s.a = min(s.a / ${MOVING_ALPHA.toFixed(1)}, 1.0);
            // Glanzpunkte gestaucht mitteln: ein einzelner greller Wert soll keine Treppe hinterlassen
            c += vec4(s.rgb / (1.0 + max(s.r, max(s.g, s.b))), s.a) * 0.25;
          }
          c.rgb /= max(1.0 - max(c.r, max(c.g, c.b)), 0.02);
          // Hintergrund: Schein in der Teamfarbe hinter Kopf und Schultern
          vec2 g = (vUv - vec2(0.5, 0.62)) * vec2(1.5, 1.9);
          float glow = exp(-dot(g, g) * 3.2) * 0.42;
          // Aufstellung (wide = Zahl der Figuren): je Figur ein schmaler Lichtkegel von oben, sonst dunkel
          if (wide > 0.5) {
            float x = (fract(vUv.x * wide) - 0.5) / (0.55 - 0.3 * vUv.y);
            glow = exp(-x * x * 2.6) * (0.03 + 0.11 * vUv.y * vUv.y);
          }
          vec3 back = vec3(0.012, 0.017, 0.026) + tint * glow;
          gl_FragColor = vec4(mix(back, c.rgb / max(c.a, 1e-4), c.a), fade);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  get active() {
    return this.figures.length > 0;
  }

  /** Eine Figur groß (bester Spieler der Runde) */
  show(kind: CharKind, weapon: WeaponDef | null, skinOf: (w: string) => string | undefined, look: number, environment: THREE.Texture | null, wear?: Wear) {
    this.setup(kind, [{ weapon, skinOf, seed: 3, look, wear }], environment, false);
  }

  /** Das ganze Team nebeneinander (Vorstellung zum Matchstart); jede Figur steht mittig in ihrer Spalte des Bildfelds */
  showLine(kind: CharKind, figures: StageFigure[], environment: THREE.Texture | null) {
    this.setup(kind, figures, environment, true);
  }

  private setup(kind: CharKind, figures: StageFigure[], environment: THREE.Texture | null, line: boolean) {
    this.hide();
    const tint = kind === 'aegis' ? 0x2fb7ff : kind === 'raven' ? 0xff6a24 : kind === 'survivor' ? 0x5ee6a8 : 0x9bd13c;
    this.quad.material.uniforms.tint.value.set(tint);
    this.quad.material.uniforms.wide.value = line ? figures.length : 0;
    // Aufstellung: Licht mehr von der Seite, kräftige Kanten – sonst wirken fünf gleiche Figuren flach
    this.key.position.set(line ? 2.6 : 1.6, line ? 2.9 : 2.2, line ? 1.5 : 2.4);
    this.key.intensity = line ? 2.3 : 2.6;
    this.rim.intensity = line ? 8 : 4;
    this.fill.intensity = line ? 3 : 0;
    this.rim.color.set(tint).lerp(new THREE.Color(0xffffff), 0.35);
    this.scene.environment = environment;
    this.scene.environmentIntensity = line ? 0.26 : 0.55;
    this.line = line;
    this.figures = figures.map((f, i) => {
      const model = new CharacterModel(kind, 1, f.seed, f.look);
      model.skinOf = f.skinOf;
      model.setWear(f.wear, true);
      this.scene.add(model.root);
      const side = i - (figures.length - 1) / 2;
      return { model, weapon: f.weapon && !NO_WEAPON_IDS.has(f.weapon.id) && f.weapon.category !== 'grenade' ? f.weapon : null, x: side * LINE_GAP - 0.1, yaw: line ? 0.72 - side * 0.09 + ((f.seed * 0.37) % 0.16) : 0 };
    });
    this.t = 0;
    this.pose(0);
  }

  private pose(dt: number) {
    // langsam zur Kamera eindrehen, Blick in die Kamera
    const k = 1 - Math.pow(1 - Math.min(1, this.t / 2.6), 3);
    this.figures.forEach((f, i) =>
      f.model.update(
        { x: f.x, y: 0, z: 0, yaw: Math.PI + (this.line ? f.yaw + 0.25 * (1 - k) : 0.95 - 0.5 * k), pitch: -0.1 - 0.12 * (1 - k), duck: 0, alive: true, onGround: true, vx: 0, vz: 0, firing: false, reload: null, planting: false, weapon: f.weapon },
        dt,
        this.t + i * 0.7,
      ),
    );
    if (this.line) {
      // Breite des Bildfelds = Zahl der Figuren × Abstand
      const w = this.figures.length * LINE_GAP;
      const d = w / (2 * Math.tan((LINE_FOV * Math.PI) / 360) * this.camera.aspect);
      this.camera.fov = LINE_FOV;
      this.camera.position.set(0, 1.3, d * (1.05 - 0.05 * k));
      this.camera.lookAt(0, 1.12, 0);
    } else {
      this.camera.fov = 24;
      this.camera.position.set(0.1 - 0.12 * k, 1.5, 2.75 - 0.25 * k);
      this.camera.lookAt(0, 1.4, 0);
    }
  }

  /** `at`: Bildfeld in CSS-Pixeln, bezogen auf die Zeichenfläche; `fade` 0..1 wie die Einblendung */
  render(dt: number, at: { x: number; y: number; w: number; h: number }, fade: number) {
    if (!this.active || at.w < 2 || at.h < 2 || fade <= 0) return;
    this.t += dt;
    this.camera.aspect = at.w / at.h;
    this.pose(dt);
    const r = this.renderer;
    const ratio = r.getPixelRatio();
    const k = 2 * Math.min(Math.max(1, ratio), 2048 / at.w);
    const w = Math.max(2, Math.round(at.w * k)),
      h = Math.max(2, Math.round(at.h * k));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    this.camera.updateProjectionMatrix();
    const old = { target: r.getRenderTarget(), auto: r.autoClear, tone: r.toneMapping, exposure: r.toneMappingExposure, alpha: r.getClearAlpha(), color: r.getClearColor(new THREE.Color()), shadow: r.shadowMap.autoUpdate };
    r.shadowMap.autoUpdate = false;
    r.setClearColor(0x000000, 0);
    r.autoClear = true;
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.camera);
    r.setRenderTarget(null);
    r.autoClear = false;
    r.toneMapping = THREE.AgXToneMapping;
    r.toneMappingExposure = 1; // eigene Beleuchtung: Anpassung an dunkle Räume gilt hier nicht
    r.getSize(this.size);
    r.setViewport(at.x, this.size.y - at.y - at.h, at.w, at.h);
    this.quad.material.uniforms.fade.value = Math.min(1, fade);
    r.render(this.quadScene, this.quadCam);
    r.setViewport(0, 0, this.size.x, this.size.y);
    r.toneMapping = old.tone;
    r.toneMappingExposure = old.exposure;
    r.autoClear = old.auto;
    r.shadowMap.autoUpdate = old.shadow;
    r.setClearColor(old.color, old.alpha);
    r.setRenderTarget(old.target);
  }

  hide() {
    for (const f of this.figures) {
      this.scene.remove(f.model.root);
      f.model.dispose();
    }
    this.figures = [];
  }

  dispose() {
    this.hide();
    this.rt.dispose();
    this.quad.geometry.dispose();
    this.quad.material.dispose();
  }
}
