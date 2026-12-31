import * as THREE from 'three';
import { BloomEffect, ClearPass, DepthCopyPass, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect, type Effect, type Pass } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { GRADES, GradeEffect, type Grade } from './grade';
import { RaysEffect, type RaysDef } from './rays';
import { BlackoutPass, type Blackout } from './blackoutPass';
import { DarkPass, type DarkZones } from './darkPass';
import { FocusPass } from './focusPass';
import { SmokePass, type SmokeClouds } from './smoke';
import { TaaPass } from './taa';
import { GpuTimer } from './gpuTimer';
import { ResolutionPilot } from './resolutionPilot';
import { showAll } from './warmDraw';
import { isSoftware, TexPacker } from './texPack';
import { refreshMeter } from '../refreshRate';
import type { Settings } from '../../settings';

/**
 * An Umrissen (Figuren, Rohre, Kabel) passt oft keiner der neun groben Nachbarn zum feinen Bildpunkt: Beim Hochrechnen
 * entschied dann ein einzelner, fast schwarzer Wert, sichtbar als schwarze Punkte am Rand. Jeder Nachbar bekommt darum
 * ein kleines Mindestgewicht, und ganz schwarz wird es nirgends (Licht kommt immer von irgendwo).
 */
function gentleAo(ao: N8AOPostPass) {
  const p = ao as unknown as { configureEffectCompositer(...a: unknown[]): void; effectCompositerQuad: { material: THREE.ShaderMaterial } };
  const build = p.configureEffectCompositer.bind(p);
  p.configureEffectCompositer = (...a) => {
    build(...a);
    const m = p.effectCompositerQuad.material;
    m.fragmentShader = m.fragmentShader
      .replace('float weight = rangeCheck;', 'float weight = rangeCheck + 0.02;')
      .replace('float finalAo = pow(texel.r, intensity);', 'float finalAo = max(pow(texel.r, intensity), 0.12);');
  };
  p.configureEffectCompositer();
}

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
  private bloomAt = { threshold: 0.82, smoothing: 0.2 };
  /** Ab welcher Helligkeit etwas überstrahlt: unter hellem Himmel später und weicher */
  setBloom(threshold: number, smoothing: number) {
    this.bloomAt = { threshold, smoothing };
    if (!this.bloom) return;
    this.bloom.luminanceMaterial.threshold = threshold;
    this.bloom.luminanceMaterial.smoothing = smoothing;
  }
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
  private taa: TaaPass | null = null;
  private smokes: SmokeClouds | null = null;
  /** Rauchwolken der aktuellen Map */
  setSmokes(c: SmokeClouds | null) {
    this.smokes = c;
    if (this.smokePass) this.smokePass.clouds = c;
  }
  private darkPass: DarkPass | null = null;
  private darks: DarkZones | null = null;
  /** Bereiche mit Lichtschalter (null = keine) */
  setDarks(d: DarkZones | null) {
    this.darks = d;
    if (this.darkPass) this.darkPass.zones = d;
  }
  private focusPass: FocusPass | null = null;
  /** Hintergrund weich zeichnen, solange die Waffe angesehen wird (0 … 1) */
  focus = 0;
  private blackPass: BlackoutPass | null = null;
  private black: Blackout | null = null;
  /** Stromausfall (CURFEW; null = gibt es in diesem Modus nicht) */
  setBlackout(b: Blackout | null) {
    this.black = b;
    if (this.blackPass) this.blackPass.state = b;
  }
  scene: THREE.Scene | null = null;
  camera: THREE.PerspectiveCamera | null = null;
  vmScene: THREE.Scene | null = null;
  vmCamera: THREE.PerspectiveCamera | null = null;
  /** effektive Auflösungsskalierung (inkl. dynamischer Anpassung) */
  scale = 1;
  private pilot = new ResolutionPilot();
  /** Rechenzeit der Grafikkarte (null, wenn der Browser sie nicht verrät) */
  readonly timer: GpuTimer;
  private s: Settings;
  readonly gpu: string;
  /** Spiegelaufnahmen beim Laden machen? Ohne echte Grafikkarte dauerte das zu lange (`?probes` erzwingt es) */
  get canCapture() {
    return !isSoftware(this.gpu) || new URLSearchParams(location.search).has('probes');
  }
  /** packt Texturen beim Laden (siehe texPack.ts) */
  readonly packer: TexPacker;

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
    this.timer = new GpuTimer(gl as WebGL2RenderingContext);
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'WebGL2';
    this.packer = new TexPacker(this.renderer, this.gpu);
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
    const needRebuild = s.ssao !== this.s.ssao || s.bloom !== this.s.bloom || s.effects !== this.s.effects || s.shadows !== this.s.shadows || s.aa !== this.s.aa;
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
      // Sonst zeichnet der Durchgang alles Durchsichtige (Flecken, Staub, Schilder) samt Schatten zwei weitere Male
      (ao as unknown as { autoDetectTransparency: boolean }).autoDetectTransparency = false;
      (ao.configuration as unknown as { transparencyAware: boolean }).transparencyAware = false;
      ao.configuration.aoRadius = 1.6;
      ao.configuration.distanceFalloff = 0.8;
      ao.configuration.intensity = 2.2;
      ao.configuration.gammaCorrection = false;
      ao.setQualityMode(s.effects === 'high' ? 'High' : 'Performance');
      // Halbe Auflösung, tiefengenau hochgerechnet: weniger als 0,1 % der Bildpunkte weichen sichtbar von voller
      // Auflösung mit 64 Proben ab, bei rund einem Achtel der Kosten
      ao.configuration.halfRes = true;
      if (s.effects === 'high') ao.configuration.aoSamples = 32;
      gentleAo(ao);
      this.aoPass = ao;
      this.composer.addPass(ao as unknown as Pass);
    }
    this.smokePass = new SmokePass(depthCopy.texture, this.camera, s.effects);
    this.smokePass.clouds = this.smokes;
    this.composer.addPass(this.smokePass);
    this.darkPass = new DarkPass(depthCopy.texture, this.camera);
    this.darkPass.zones = this.darks;
    this.darkPass.enabled = false;
    this.composer.addPass(this.darkPass);
    this.blackPass = new BlackoutPass(depthCopy.texture, this.camera, s.effects);
    this.blackPass.state = this.black;
    this.blackPass.enabled = false;
    this.composer.addPass(this.blackPass);
    this.taa = s.aa === 'taa' ? new TaaPass(depthCopy.texture) : null;
    if (this.taa) this.composer.addPass(this.taa);
    this.focusPass = null;
    if (this.vmScene && this.vmCamera) {
      this.focusPass = new FocusPass();
      this.focusPass.enabled = false;
      this.composer.addPass(this.focusPass);
      this.composer.addPass(new ClearPass(false, true, false));
      this.vmPass = new RenderPass(this.vmScene, this.vmCamera);
      this.vmPass.clear = false;
      this.vmPass.ignoreBackground = true;
      this.composer.addPass(this.vmPass);
    }
    const effects: Effect[] = [];
    this.bloom = null;
    if (s.bloom) {
      this.bloom = new BloomEffect({ intensity: 0.9, luminanceThreshold: this.bloomAt.threshold, luminanceSmoothing: this.bloomAt.smoothing, mipmapBlur: true, radius: 0.7 });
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
    this.scale = Math.max(0.35, Math.min(2, base * this.s.renderScale * this.pilot.scale));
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

  /** Dynamische Auflösung, siehe resolutionPilot.ts */
  private adapt(frameMs: number) {
    const fresh = this.timer.poll();
    if (!this.s.dynamicResolution) {
      if (this.pilot.scale !== 1) {
        this.pilot.reset();
        this.resize();
      }
      return;
    }
    const hz = this.s.fpsCap > 0 ? Math.min(this.s.fpsCap, refreshMeter.hz) : refreshMeter.hz;
    if (this.pilot.frame(frameMs, fresh ? this.timer.ms : null, hz, Math.min(1, 1 / this.s.renderScale))) this.resize();
  }

  /**
   * Übersetzt alle Shader der Szene, auch für Dinge, die gerade nicht zu sehen sind (Feuer, Rauch, andere Waffen).
   * Sonst geschieht das beim ersten Auftauchen mitten im Spiel, und das Bild stockt. `held`: Waffen für die Hand, `later`: was erst im Spiel in
   * die Szene kommt.
   */
  async precompile(held: THREE.Object3D, hands: { scene: THREE.Scene; camera: THREE.PerspectiveCamera }[], later: THREE.Object3D) {
    if (!this.composer || !this.scene || !this.camera) return;
    const r = this.renderer,
      prev = r.getRenderTarget();
    // Zielpuffer wie beim Zeichnen: Farbraum und Tone-Mapping gehören zum Shader
    r.setRenderTarget(this.composer.inputBuffer);
    this.scene.add(later);
    const jobs: Promise<unknown>[] = [r.compileAsync(this.scene, this.camera)];
    for (const h of hands) jobs.push(r.compileAsync(h.scene, h.camera));
    if (hands[0]) jobs.push(r.compileAsync(held, hands[0].camera, hands[0].scene));
    if (this.smokePass) jobs.push(this.smokePass.precompile(r));
    if (this.focusPass) jobs.push(this.focusPass.precompile(r));
    if (this.darkPass && this.darks) jobs.push(this.darkPass.precompile(r));
    if (this.blackPass && this.black) jobs.push(this.blackPass.precompile(r));
    r.setRenderTarget(prev);
    try {
      await Promise.all(jobs);
      await this.warmDraw(held, hands);
    } finally {
      later.removeFromParent();
    }
  }

  /** Alles einmal wirklich zeichnen (siehe warmDraw.ts) und warten, bis die Grafikkarte damit fertig ist */
  private async warmDraw(held: THREE.Object3D, hands: { scene: THREE.Scene; camera: THREE.PerspectiveCamera }[]) {
    const r = this.renderer,
      scene = this.scene!,
      vm = this.vmPass;
    const restore = [showAll(scene)];
    try {
      for (const h of hands.length ? hands : [null]) {
        if (h) {
          restore.push(showAll(h.scene), showAll(held));
          h.scene.add(held);
          vm.mainScene = h.scene;
          vm.mainCamera = h.camera;
        }
        if (this.smokePass) this.smokePass.enabled = this.smokes?.active ?? false;
        if (this.blackPass) this.blackPass.enabled = !!this.black;
        if (this.black && this.depthCopy) this.depthCopy.enabled = true;
        this.composer.render(0.001);
        held.removeFromParent();
      }
    } finally {
      held.removeFromParent();
      // mainScene/mainCamera lassen sich nur setzen, nicht lesen (postprocessing)
      if (vm && this.vmScene && this.vmCamera) {
        vm.mainScene = this.vmScene;
        vm.mainCamera = this.vmCamera;
      }
      for (const f of restore.reverse()) f();
    }
    const gl = r.getContext() as WebGL2RenderingContext;
    const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!done) return;
    for (const t0 = performance.now(); performance.now() - t0 < 4000; ) {
      const s = gl.clientWaitSync(done, 0, 0);
      if (s !== gl.TIMEOUT_EXPIRED) break;
      await new Promise((x) => setTimeout(x, 20));
    }
    gl.deleteSync(done);
  }

  /** pre/post: Zusatz-Renderdurchgänge vor bzw. nach dem Bild (Spiegelung, bester Spieler), zählen in die Statistik mit */
  render(dt: number, frameMs: number, pre?: () => void, post?: () => void) {
    // Eine neue Auflösung leert das Bild: nur vor dem Zeichnen ändern, danach bliebe der Schirm bis zum nächsten Bild leer
    this.adapt(frameMs);
    this.renderer.info.reset();
    this.timer.begin();
    if (this.rays && this.camera) this.rays.updateSun(this.camera, this.sunDir, this.raysDef);
    if (this.taa && this.camera) this.taa.begin(this.camera);
    pre?.();
    // Tiefenkopie, Rauch und Dunkelheit nur, wenn sie gebraucht werden
    const smoke = this.smokes?.active ?? false;
    if (this.smokePass) this.smokePass.enabled = smoke;
    if (this.focusPass) {
      this.focusPass.amount = this.focus;
      this.focusPass.enabled = this.focus > 0.02;
    }
    const black = (this.black?.level ?? 0) > 0;
    if (this.blackPass) this.blackPass.enabled = black;
    // ohne Strom zählt kein Lichtschalter mehr
    const dark = !black && (this.darks?.active ?? false);
    if (this.darkPass) this.darkPass.enabled = dark;
    if (this.depthCopy) this.depthCopy.enabled = smoke || dark || black || this.rays !== null || this.taa !== null;
    this.composer.render(dt);
    if (this.taa && this.camera) this.taa.end(this.camera);
    post?.();
    this.timer.end();
  }

  get dynamicScale() {
    return this.pilot.scale;
  }

  dispose() {
    this.composer?.dispose();
    this.timer.dispose();
    this.packer.dispose();
    this.renderer.dispose();
    // Sonst hält der Browser den alten WebGL-Kontext, bis er aufräumt; bei zu vielen entzieht er einem laufenden die Grafikkarte
    this.renderer.forceContextLoss();
  }
}
