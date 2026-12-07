// Render-Pipeline: PBR + HDR, weiche Schatten, Umgebungsverdeckung (N8AO),
// Bloom für Neon/Lichter, SMAA-Kantenglättung und filmisches Tone Mapping.
// Die Grafikstufe lässt sich zur Laufzeit wechseln.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { N8AOPass } from 'n8ao';
import { QUALITY, type QualityLevel, type QualitySettings } from '../config';

/** Vignette + leichtes Filmkorn + Farbstich – der "Kino-Look" zum Schluss. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.035 },
    uVibrance: { value: 0.38 },
    uContrast: { value: 0.1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; uniform float uGrain;
    uniform float uVibrance; uniform float uContrast;
    varying vec2 vUv;
    float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // Vibrance: blasse Farben kräftiger, schon satte kaum (AgX entsättigt stark → Florida-Farben zurückholen)
      float mx = max(c.r, max(c.g, c.b));
      float sat = mx - min(c.r, min(c.g, c.b));
      float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = max(mix(vec3(lum), c.rgb, 1.0 + uVibrance * (1.0 - sat)), 0.0);
      // sanfte S-Kurve für mehr Tiefe, Mitten bleiben, Schatten satter
      c.rgb = clamp(c.rgb + uContrast * (c.rgb - 0.5) * (1.0 - abs(c.rgb - 0.5) * 1.2), 0.0, 1.0);
      // Farbtrennung: Schatten leicht blau-violett, Lichter warm
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(c.rgb * vec3(0.92, 0.95, 1.1), c.rgb * vec3(1.06, 1.0, 0.94), smoothstep(0.1, 0.8, l));
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - dot(d, d) * uVignette * 2.2;
      c.rgb += (rand(vUv * 1000.0 + uTime) - 0.5) * uGrain;
      gl_FragColor = c;
    }`,
};

export class Graphics {
  readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private aoPass: N8AOPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private gradePass: ShaderPass;
  private outputPass: OutputPass;
  quality: QualityLevel = 'high';
  settings: QualitySettings = QUALITY.high;

  constructor(private canvas: HTMLCanvasElement, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false, // Kantenglättung macht SMAA im Post-Processing
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // in neueren three-Versionen bereits weich gefiltert

    // HalfFloat-Puffer: echte HDR-Werte bis zum Bloom → Neon glüht realistisch
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.gradePass = new ShaderPass(GradeShader);
    this.outputPass = new OutputPass();
    window.addEventListener('resize', () => this.resize());
  }

  get maxAnisotropy(): number {
    return this.renderer.capabilities.getMaxAnisotropy();
  }

  setQuality(level: QualityLevel): void {
    this.quality = level;
    this.settings = QUALITY[level];
    const s = this.settings;
    this.renderer.shadowMap.enabled = s.shadows;
    this.renderer.shadowMap.needsUpdate = true;
    this.camera.far = s.viewDistance + 250;
    this.camera.updateProjectionMatrix();
    this.rebuildPasses();
    this.resize();
    // Materialien müssen neu kompiliert werden, wenn Schatten an/aus gehen
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      (Array.isArray(m) ? m : [m]).forEach((mm) => (mm.needsUpdate = true));
    });
  }

  private rebuildPasses(): void {
    const s = this.settings;
    for (const p of [...this.composer.passes]) this.composer.removePass(p);
    this.aoPass?.dispose();
    this.aoPass = null;
    this.bloomPass?.dispose();
    this.bloomPass = null;
    this.smaaPass?.dispose();
    this.smaaPass = null;

    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);

    if (s.ambientOcclusion) {
      const ao = new N8AOPass(this.scene, this.camera, w, h);
      ao.setQualityMode(this.quality === 'ultra' ? 'High' : 'Medium');
      ao.configuration.aoRadius = 1.6;
      ao.configuration.distanceFalloff = 0.8;
      ao.configuration.intensity = 2.6;
      ao.configuration.halfRes = this.quality !== 'ultra';
      ao.configuration.gammaCorrection = false;
      ao.configuration.color = new THREE.Color(0, 0, 0);
      this.aoPass = ao;
      this.composer.addPass(ao as unknown as RenderPass);
    } else {
      this.composer.addPass(this.renderPass);
    }
    if (s.bloom) {
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.55, 0.3, 2.0);
      // Glanzlichter der Sonne auf Lack/Glas sind tausendfach heller als Neon → ohne Deckel wird
      // daraus ein riesiger weißer Fleck. Helligkeit vor dem Bloom auf Neon-Niveau begrenzen.
      const hp = this.bloomPass.materialHighPassFilter;
      hp.fragmentShader = hp.fragmentShader.replace('gl_FragColor = mix( outputColor, texel, alpha );',
        'gl_FragColor = mix( outputColor, texel, alpha );\n\t\t\tgl_FragColor.rgb = min( gl_FragColor.rgb, vec3( 4.0 ) );');
      hp.needsUpdate = true;
      this.composer.addPass(this.bloomPass);
    }
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.gradePass);
    if (s.smaa) {
      this.smaaPass = new SMAAPass();
      this.composer.addPass(this.smaaPass);
    }
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, this.settings.maxPixelRatio);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(dt: number): void {
    this.gradePass.uniforms.uTime.value += dt;
    this.composer.render(dt);
  }
}
