import * as THREE from 'three';
import { BloomEffect, ClearPass, DepthCopyPass, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect, type Effect, type Pass } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { GRADES, GradeEffect, type Grade } from './grade';
import { RaysEffect, type RaysDef } from './rays';
import { SmokePass, type SmokeClouds } from './smoke';
import type { Settings } from '../../settings';

/**
 * WebGL2-Renderer mit Post-Processing (pmndrs/postprocessing + N8AO).
 * Entscheidung: WebGPU wird (noch) nicht verwendet – Three.js' WebGPU-Pfad ist mit den benötigten
 * Post-Effekten nicht in allen Browsern zuverlässig; WebGL2 läuft überall stabil (siehe docs/ARCHITEKTUR.md).
 */
export class RenderSystem {
  readonly renderer: THREE.WebGLRenderer;
  composer!: EffectComposer;
  private renderPass!: RenderPass;
  private vmPass!: RenderPass;
  private aoPass: N8AOPostPass | null = null;
  /** true, wenn SSAO aktiv ist (für Leistungsanzeige) */
  get ssaoActive() {
    return this.aoPass !== null;
  }
  private effectPass!: EffectPass;
  private grade: Grade = GRADES.training;
  private gradeFx: GradeEffect | null = null;
  /** Farbstimmung der aktuellen Map (wirkt sofort, ohne den Effekt-Pass neu zu bauen) */
  setGrade(g: Grade) {
    this.grade = g;
    this.gradeFx?.set(g);
  }
  private bloom: BloomEffect | null = null;
  private rays: RaysEffect | null = null;
  private raysDef: RaysDef | null = null;
  private sunDir: THREE.Vector3 | null = null;
  /** Lichtstrahlen der aktuellen Map (null = keine) und Sonnenrichtung (zur Sonne hin) */
  setSun(dir: THREE.Vector3 | null, def: RaysDef | null) {
    this.sunDir = dir ? dir.clone().normalize() : null;
    this.raysDef = def;
  }
  private depthCopy: DepthCopyPass | null = null;
  private smokePass: SmokePass | null = null;
  private smokes: SmokeClouds | null = null;
  /** Rauchwolken der aktuellen Map */
  setSmokes(c: SmokeClouds | null) {
    this.smokes = c;
    if (this.smokePass) this.smokePass.clouds = c;
  }
  scene: THREE.Scene | null = null;
  camera: THREE.PerspectiveCamera | null = null;
  vmScene: THREE.Scene | null = null;
  vmCamera: THREE.PerspectiveCamera | null = null;
  /** effektive Auflösungsskalierung (inkl. dynamischer Anpassung) */
  scale = 1;
  private dynScale = 1;
  private frameTimes: number[] = [];
  private s: Settings;
  readonly gpu: string;

  constructor(
    readonly canvas: HTMLCanvasElement,
    s: Settings,
  ) {
    this.s = s;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping; // Tone-Mapping erfolgt im Effekt-Pass
    // weiche Filterung: feine Schatten (Fugen, Kanten) treppen bei kräftiger Sonne sonst sichtbar ab
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'WebGL2';
  }

  setScenes(scene: THREE.Scene, camera: THREE.PerspectiveCamera, vmScene: THREE.Scene | null, vmCamera: THREE.PerspectiveCamera | null) {
    const same = scene === this.scene && camera === this.camera;
    this.scene = scene;
    this.camera = camera;
    this.vmScene = vmScene;
    this.vmCamera = vmCamera;
    // Nur andere Arme (Zuschauen, Killcam): Szene des Waffen-Passes tauschen. Ein Neuaufbau übersetzt alle
    // Nachbearbeitungs-Shader neu und ließ das Bild bei jedem Tod stocken.
    if (same && this.composer && this.vmPass && vmScene && vmCamera) {
      this.vmPass.mainScene = vmScene;
      this.vmPass.mainCamera = vmCamera;
      vmCamera.aspect = camera.aspect;
      vmCamera.updateProjectionMatrix();
      return;
    }
    this.rebuild();
  }

  applySettings(s: Settings) {
    const needRebuild = s.ssao !== this.s.ssao || s.bloom !== this.s.bloom || s.effects !== this.s.effects || s.shadows !== this.s.shadows;
    this.s = s;
    this.renderer.shadowMap.enabled = s.shadows !== 'off';
    if (needRebuild) this.rebuild();
    this.resize();
  }

  private rebuild() {
    if (!this.scene || !this.camera) return;
    this.composer?.dispose();
    const s = this.s;
    this.renderer.shadowMap.enabled = s.shadows !== 'off';
    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    // Tiefe vor dem Waffen-Pass sichern (der leert den Tiefenpuffer) – für Lichtstrahlen und Rauch
    const depthCopy = new DepthCopyPass({ depthPacking: THREE.BasicDepthPacking });
    this.composer.addPass(depthCopy);
    this.depthCopy = depthCopy;
    this.aoPass = null;
    if (s.ssao) {
      const ao = new N8AOPostPass(this.scene, this.camera, 1, 1);
      ao.configuration.aoRadius = 1.6;
      ao.configuration.distanceFalloff = 0.8;
      ao.configuration.intensity = 2.2;
      ao.configuration.halfRes = s.effects !== 'high';
      ao.configuration.gammaCorrection = false;
      ao.setQualityMode(s.effects === 'high' ? 'High' : 'Performance');
      this.aoPass = ao;
      this.composer.addPass(ao as unknown as Pass);
    }
    this.smokePass = new SmokePass(depthCopy.texture, this.camera, s.effects);
    this.smokePass.clouds = this.smokes;
    this.composer.addPass(this.smokePass);
    if (this.vmScene && this.vmCamera) {
      this.composer.addPass(new ClearPass(false, true, false));
      this.vmPass = new RenderPass(this.vmScene, this.vmCamera);
      this.vmPass.clear = false;
      this.vmPass.ignoreBackground = true;
      this.composer.addPass(this.vmPass);
    }
    const effects: Effect[] = [];
    this.bloom = null;
    if (s.bloom) {
      this.bloom = new BloomEffect({ intensity: 0.9, luminanceThreshold: 0.82, luminanceSmoothing: 0.2, mipmapBlur: true, radius: 0.7 });
      effects.push(this.bloom);
    }
    this.rays = s.effects === 'high' ? new RaysEffect(depthCopy.texture) : null;
    if (this.rays) effects.push(this.rays);
    effects.push(new ToneMappingEffect({ mode: ToneMappingMode.AGX }));
    this.gradeFx = new GradeEffect(this.grade);
    effects.push(this.gradeFx);
    if (s.effects !== 'low') effects.push(new VignetteEffect({ offset: 0.32, darkness: 0.42 }));
    effects.push(new SMAAEffect({ preset: s.effects === 'high' ? SMAAPreset.HIGH : SMAAPreset.MEDIUM }));
    this.effectPass = new EffectPass(this.camera, ...effects);
    // feines Rauschen gegen sichtbare Farbstufen in dunklen Verläufen (8-Bit-Ausgabe)
    this.effectPass.dithering = true;
    this.composer.addPass(this.effectPass);
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const base = Math.min(window.devicePixelRatio || 1, 2);
    this.scale = Math.max(0.35, Math.min(2, base * this.s.renderScale * this.dynScale));
    this.renderer.setPixelRatio(this.scale);
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h, false);
    if (this.camera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    if (this.vmCamera) {
      this.vmCamera.aspect = w / h;
      this.vmCamera.updateProjectionMatrix();
    }
  }

  /** Dynamische Auflösung: hält die Bildzeit nahe am Ziel (60 FPS), ohne unter 50 % zu fallen. */
  private adapt(frameMs: number) {
    if (!this.s.dynamicResolution) {
      if (this.dynScale !== 1) {
        this.dynScale = 1;
        this.resize();
      }
      return;
    }
    this.frameTimes.push(frameMs);
    if (this.frameTimes.length < 45) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    this.frameTimes = [];
    const p75 = sorted[Math.floor(sorted.length * 0.75)];
    const target = 1000 / 62;
    let next = this.dynScale;
    if (p75 > target * 1.12) next = Math.max(0.5, this.dynScale * 0.9);
    else if (p75 < target * 0.75) next = Math.min(1, this.dynScale * 1.06);
    if (Math.abs(next - this.dynScale) > 0.01) {
      this.dynScale = next;
      this.resize();
    }
  }

  /**
   * Übersetzt alle Shader der Szene, auch für Dinge, die gerade nicht zu sehen sind (Feuer, Rauch, andere Waffen).
   * Sonst geschieht das beim ersten Auftauchen mitten im Spiel, und das Bild stockt. `held`: Waffen für die Hand.
   */
  async precompile(held: THREE.Object3D, hands: { scene: THREE.Scene; camera: THREE.PerspectiveCamera }[]) {
    if (!this.composer || !this.scene || !this.camera) return;
    const r = this.renderer,
      prev = r.getRenderTarget();
    // Zielpuffer wie beim Zeichnen: Farbraum und Tone-Mapping gehören zum Shader
    r.setRenderTarget(this.composer.inputBuffer);
    const jobs: Promise<unknown>[] = [r.compileAsync(this.scene, this.camera)];
    for (const h of hands) jobs.push(r.compileAsync(h.scene, h.camera));
    if (hands[0]) jobs.push(r.compileAsync(held, hands[0].camera, hands[0].scene));
    if (this.smokePass) jobs.push(this.smokePass.precompile(r));
    r.setRenderTarget(prev);
    await Promise.all(jobs);
  }

  /** pre/post: Zusatz-Renderdurchgänge vor bzw. nach dem Bild (Spiegelung, bester Spieler), zählen in die Statistik mit */
  render(dt: number, frameMs: number, pre?: () => void, post?: () => void) {
    this.renderer.info.reset();
    pre?.();
    if (this.rays && this.camera) this.rays.updateSun(this.camera, this.sunDir, this.raysDef);
    // Tiefenkopie und Rauch nur, wenn sie gebraucht werden
    const smoke = this.smokes?.active ?? false;
    if (this.smokePass) this.smokePass.enabled = smoke;
    if (this.depthCopy) this.depthCopy.enabled = smoke || this.rays !== null;
    this.composer.render(dt);
    post?.();
    this.adapt(frameMs);
  }

  get dynamicScale() {
    return this.dynScale;
  }

  dispose() {
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
