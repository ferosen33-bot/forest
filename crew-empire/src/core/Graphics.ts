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
    uVignette: { value: 0.36 },
    uGrain: { value: 0.03 },
    uVibrance: { value: 0.46 },
    uContrast: { value: 0.16 },
    uNight: { value: 0 },
    uAberration: { value: 0.0008 },
    uBars: { value: 0 },
    uRain: { value: 0 },
    uSpeed: { value: 0 },
    uSun: { value: new THREE.Vector2(-1, -1) },
    uSunOn: { value: 0 },
    uAspect: { value: 1 },
    uHit: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; uniform float uGrain;
    uniform float uVibrance; uniform float uContrast; uniform float uNight; uniform float uAberration; uniform float uBars;
    uniform float uRain; uniform float uSpeed; uniform vec2 uSun; uniform float uSunOn; uniform float uAspect; uniform float uHit;
    varying vec2 vUv;
    float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
    float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    // Regentropfen auf der Linse: Zellen mit je einem Tropfen, der wächst, manchmal abrutscht und vergeht
    vec3 lensDrops(vec2 uv, float t, float scale) {
      vec2 g = uv * vec2(uAspect, 1.0) * scale;
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      float n = h21(id);
      if (h21(id + 9.1) > 0.2) return vec3(0.0);
      float life = fract(t * (0.07 + n * 0.1) + n * 7.0);
      vec2 p = (vec2(h21(id + 3.1), h21(id + 7.7)) - 0.5) * 0.55;
      p.y += 0.3 - life * life * 0.6 * step(0.55, n);
      float r = (0.09 + 0.13 * h21(id + 1.3)) * smoothstep(0.0, 0.1, life) * (1.0 - smoothstep(0.7, 1.0, life));
      vec2 dv = f - p;
      float dd = length(dv * vec2(1.0, 0.85));
      float m = smoothstep(r, r * 0.7, dd);
      return vec3(-dv * m * 0.4 / scale / vec2(uAspect, 1.0), m);
    }
    void main() {
      vec2 d = vUv - 0.5;
      vec2 uv = vUv;
      // Treffer: kurzer Ruck zur Bildmitte (statt Zeitlupe, die online nicht geht)
      uv -= d * uHit * 0.035;
      float dropMask = 0.0;
      if (uRain > 0.01) {
        vec3 a = lensDrops(vUv, uTime, 7.0);
        vec3 b = lensDrops(vUv + 0.37, uTime * 1.3 + 4.0, 13.0);
        // Tropfen eher zum Bildrand hin, die Mitte bleibt meist frei
        float edge = 0.35 + 0.65 * smoothstep(0.12, 0.5, length(d));
        uv += (a.xy + b.xy) * uRain * edge;
        dropMask = max(a.z, b.z) * uRain * edge;
      }
      // leichte chromatische Aberration zum Bildrand hin (Kamera-Objektiv)
      vec2 ca = d * dot(d, d) * uAberration * 8.0;
      vec4 c = texture2D(tDiffuse, uv);
      c.r = texture2D(tDiffuse, uv + ca).r;
      c.b = texture2D(tDiffuse, uv - ca).b;
      // Tempo: radiale Unschärfe zum Bildrand (Mitte bleibt scharf)
      if (uSpeed > 0.01) {
        vec3 acc = c.rgb;
        vec2 dir = d * uSpeed * 0.075 * smoothstep(0.12, 0.55, length(d));
        float jit = h21(gl_FragCoord.xy + fract(uTime) * 61.0);
        for (int i = 1; i < 6; i++) acc += texture2D(tDiffuse, uv - dir * (float(i) - jit) / 5.0).rgb;
        c.rgb = acc / 6.0;
      }
      // Tropfen: Rand etwas dunkler, oben ein Glanzpunkt
      c.rgb *= 1.0 - dropMask * 0.03;
      // Sonnenreflex im Objektiv: nur wenn die Sonne wirklich zu sehen ist (helles Bild an ihrer Stelle)
      if (uSunOn > 0.01) {
        vec2 sp = clamp(uSun, vec2(0.002), vec2(0.998));
        float sl = 0.0;
        sl += dot(texture2D(tDiffuse, sp).rgb, vec3(0.333));
        sl += dot(texture2D(tDiffuse, sp + vec2(0.006, 0.0)).rgb, vec3(0.333));
        sl += dot(texture2D(tDiffuse, sp - vec2(0.006, 0.0)).rgb, vec3(0.333));
        sl += dot(texture2D(tDiffuse, sp + vec2(0.0, 0.01)).rgb, vec3(0.333));
        float vis = smoothstep(3.3, 3.75, sl) * uSunOn * step(abs(uSun.x - 0.5), 0.5) * step(abs(uSun.y - 0.5), 0.5);
        if (vis > 0.0) {
          vec2 asp = vec2(uAspect, 1.0);
          float ds = length((vUv - uSun) * asp);
          c.rgb += vec3(1.0, 0.86, 0.62) * exp(-ds * 7.0) * 0.3 * vis;
          c.rgb += vec3(1.0, 0.8, 0.55) * exp(-abs(vUv.y - uSun.y) * 120.0) * exp(-abs(vUv.x - uSun.x) * 2.5) * 0.2 * vis;
          // Strahlenkranz um die Sonne
          float ang = atan(vUv.y - uSun.y, (vUv.x - uSun.x) * uAspect);
          c.rgb += vec3(1.0, 0.9, 0.7) * pow(abs(sin(ang * 6.0 + 0.4)), 12.0) * exp(-ds * 9.0) * 0.12 * vis;
          vec2 sv = uSun - 0.5;
          for (int k = 0; k < 4; k++) {
            float f = k == 0 ? -0.35 : k == 1 ? -0.7 : k == 2 ? 0.45 : -1.15;
            float rad = k == 0 ? 0.05 : k == 1 ? 0.09 : k == 2 ? 0.03 : 0.14;
            vec3 tint = k == 0 ? vec3(0.4, 1.0, 0.6) : k == 1 ? vec3(0.5, 0.6, 1.0) : k == 2 ? vec3(1.0, 0.7, 0.4) : vec3(0.9, 0.5, 1.0);
            float gd = length((vUv - (0.5 + sv * f)) * asp);
            c.rgb += tint * smoothstep(rad, rad * 0.55, gd) * 0.09 * vis;
          }
        }
      }
      // Vibrance: blasse Farben kräftiger, schon satte kaum (AgX entsättigt stark → Florida-Farben zurückholen)
      float mx = max(c.r, max(c.g, c.b));
      float sat = mx - min(c.r, min(c.g, c.b));
      float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = max(mix(vec3(lum), c.rgb, 1.0 + uVibrance * (1.0 - sat)), 0.0);
      // sanfte S-Kurve für mehr Tiefe, Mitten bleiben, Schatten satter
      c.rgb = clamp(c.rgb + uContrast * (c.rgb - 0.5) * (1.0 - abs(c.rgb - 0.5) * 1.2), 0.0, 1.0);
      // Farbtrennung (Teal & Orange): Schatten blaugrün-violett, Lichter warm-golden;
      // nachts kühler mit magentafarbenen Lichtern (Neon)
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      vec3 shadowTint = mix(vec3(0.88, 0.97, 1.12), vec3(0.86, 0.9, 1.18), uNight);
      vec3 lightTint = mix(vec3(1.08, 1.0, 0.9), vec3(1.06, 0.97, 1.04), uNight);
      c.rgb = mix(c.rgb * shadowTint, c.rgb * lightTint, smoothstep(0.08, 0.75, l));
      // Schwarz leicht ins Tiefblau anheben (filmischer als reines Schwarz)
      c.rgb = c.rgb * 0.975 + vec3(0.004, 0.008, 0.02);
      c.rgb *= 1.0 - dot(d, d) * uVignette * 2.2;
      if (uHit > 0.001) {
        // Treffer: entsättigt, roter Rand, etwas dunkler
        float hl = dot(c.rgb, vec3(0.3, 0.59, 0.11));
        c.rgb = mix(c.rgb, vec3(hl), uHit * 0.65);
        float rim = smoothstep(0.18, 0.55, length(d * vec2(uAspect * 0.8, 1.0)));
        c.rgb = mix(c.rgb, vec3(0.45, 0.02, 0.02), rim * uHit * 0.55);
        c.rgb *= 1.0 - uHit * 0.18;
      }
      // Kino-Balken (Intro)
      float bar = step(abs(d.y), 0.5 - uBars);
      c.rgb *= bar;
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

  /** Stimmung nach Tageszeit: nachts mehr Glühen um Neon und Lichter. */
  setMood(night: number): void {
    this.gradePass.uniforms.uNight.value = night;
    if (this.bloomPass) {
      this.bloomPass.strength = 0.5 + night * 0.22;
      this.bloomPass.radius = 0.3 + night * 0.06;
    }
  }

  /** Bildeffekte: Tropfen auf der Linse, Tempo-Unschärfe, Sonnenreflex (Sonne in Bildkoordinaten 0..1) */
  setLens(rain: number, speed: number, sunX: number, sunY: number, sunOn: number): void {
    const u = this.gradePass.uniforms;
    u.uRain.value = rain;
    u.uSpeed.value = speed;
    u.uSun.value.set(sunX, sunY);
    u.uSunOn.value = sunOn;
    u.uAspect.value = this.camera.aspect;
  }

  /** Treffer-Puls 0..1 (entsättigt, roter Rand, Ruck) */
  set hit(v: number) {
    this.gradePass.uniforms.uHit.value = v;
  }

  /** Kino-Balken oben und unten (0 = aus, 0.12 = breit) */
  set letterbox(v: number) {
    this.gradePass.uniforms.uBars.value = v;
  }

  render(dt: number): void {
    this.gradePass.uniforms.uTime.value += dt;
    this.composer.render(dt);
  }
}
