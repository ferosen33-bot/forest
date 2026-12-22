import * as THREE from 'three';
import type { WeaponDef } from '@strike/shared';
import { CharacterModel, type CharKind } from './characters';

const NO_WEAPON_IDS = new Set(['claws']);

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
  private model: CharacterModel | null = null;
  private weapon: WeaponDef | null = null;
  private t = 0;
  private readonly size = new THREE.Vector2();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.rt = new THREE.WebGLRenderTarget(4, 4, { samples: 4, type: THREE.HalfFloatType });
    const key = new THREE.DirectionalLight(0xfff1dc, 2.6);
    key.position.set(1.6, 2.2, 2.4);
    this.rim = new THREE.DirectionalLight(0xffffff, 4);
    this.rim.position.set(-1.8, 1.8, -2);
    this.scene.add(key, this.rim);
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.rt.texture }, tint: { value: new THREE.Color() }, fade: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D map; uniform vec3 tint; uniform float fade; varying vec2 vUv;
        void main(){
          vec4 c = texture2D(map, vUv);
          // Hintergrund: Schein in der Teamfarbe hinter Kopf und Schultern
          float glow = exp(-dot((vUv - vec2(0.5, 0.62)) * vec2(1.5, 1.9), (vUv - vec2(0.5, 0.62)) * vec2(1.5, 1.9)) * 3.2);
          vec3 back = vec3(0.012, 0.017, 0.026) + tint * glow * 0.42;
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
    return this.model !== null;
  }

  show(kind: CharKind, weapon: WeaponDef | null, skinOf: (w: string) => string | undefined, environment: THREE.Texture | null) {
    this.hide();
    const tint = kind === 'aegis' ? 0x2fb7ff : kind === 'raven' ? 0xff6a24 : kind === 'survivor' ? 0x5ee6a8 : 0x9bd13c;
    this.quad.material.uniforms.tint.value.set(tint);
    this.rim.color.set(tint).lerp(new THREE.Color(0xffffff), 0.35);
    this.scene.environment = environment;
    this.scene.environmentIntensity = 0.55;
    this.weapon = weapon && !NO_WEAPON_IDS.has(weapon.id) && weapon.category !== 'grenade' ? weapon : null;
    this.model = new CharacterModel(kind, 1, 3);
    this.model.skinOf = skinOf;
    this.scene.add(this.model.root);
    this.t = 0;
    this.pose(0);
  }

  private pose(dt: number) {
    // langsam zur Kamera eindrehen, Blick in die Kamera
    const k = 1 - Math.pow(1 - Math.min(1, this.t / 2.6), 3);
    this.model!.update(
      { x: 0, y: 0, z: 0, yaw: Math.PI + 0.95 - 0.5 * k, pitch: -0.1 - 0.12 * (1 - k), duck: 0, alive: true, onGround: true, vx: 0, vz: 0, firing: false, reload: null, planting: false, weapon: this.weapon },
      dt,
      this.t,
    );
    this.camera.position.set(0.1 - 0.12 * k, 1.5, 2.75 - 0.25 * k);
    this.camera.lookAt(0, 1.4, 0);
  }

  /** `at`: Bildfeld in CSS-Pixeln, bezogen auf die Zeichenfläche; `fade` 0..1 wie die Einblendung */
  render(dt: number, at: { x: number; y: number; w: number; h: number }, fade: number) {
    if (!this.model || at.w < 2 || at.h < 2 || fade <= 0) return;
    this.t += dt;
    this.pose(dt);
    const r = this.renderer;
    const ratio = r.getPixelRatio();
    const w = Math.max(2, Math.round(at.w * Math.max(1, ratio))),
      h = Math.max(2, Math.round(at.h * Math.max(1, ratio)));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const old = { target: r.getRenderTarget(), auto: r.autoClear, tone: r.toneMapping, alpha: r.getClearAlpha(), color: r.getClearColor(new THREE.Color()), shadow: r.shadowMap.autoUpdate };
    r.shadowMap.autoUpdate = false;
    r.setClearColor(0x000000, 0);
    r.autoClear = true;
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.camera);
    r.setRenderTarget(null);
    r.autoClear = false;
    r.toneMapping = THREE.AgXToneMapping;
    r.getSize(this.size);
    r.setViewport(at.x, this.size.y - at.y - at.h, at.w, at.h);
    this.quad.material.uniforms.fade.value = Math.min(1, fade);
    r.render(this.quadScene, this.quadCam);
    r.setViewport(0, 0, this.size.x, this.size.y);
    r.toneMapping = old.tone;
    r.autoClear = old.auto;
    r.shadowMap.autoUpdate = old.shadow;
    r.setClearColor(old.color, old.alpha);
    r.setRenderTarget(old.target);
  }

  hide() {
    if (!this.model) return;
    this.scene.remove(this.model.root);
    this.model.dispose();
    this.model = null;
  }

  dispose() {
    this.hide();
    this.rt.dispose();
    this.quad.geometry.dispose();
    this.quad.material.dispose();
  }
}
