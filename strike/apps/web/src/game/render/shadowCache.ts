import * as THREE from 'three';

/**
 * Schatten der unbewegten Map nur einmal zeichnen.
 *
 * Die Schattenkarte der Sonne entstand bisher jedes Bild komplett neu (Dustfront: 900.000 Dreiecke), obwohl sich darin
 * nur Spieler, Türen und Gegenstände bewegen. Hier wird die Tiefe der festen Teile gespeichert, je Bild kopiert und nur
 * das Bewegliche darübergezeichnet. Ergebnis: dieselbe Schattenkarte.
 *
 * Was fest ist, stellt sich von selbst heraus: Alles unter `root` gilt zunächst als fest. Bewegt sich ein Teil oder wird
 * es ein- oder ausgeblendet (Tor, Lüfter), zählt es ab da zum Beweglichen, und der Speicher wird einmal erneuert.
 */
/**
 * Versatz der festen Schattenwerfer nach Neigung, in Bildpunkten der Schattenkarte: so weit streut die weiche Kante
 * (Radius 2 und die Filterung der Grafikkarte). Ohne ihn sprenkeln besonnte Flächen sich selbst.
 */
const SLOPE = 3;

interface Fixed {
  mesh: THREE.Mesh;
  at: Float32Array;
  shown: boolean;
}

export class ShadowCache {
  private fixed: Fixed[] = [];
  private known = new Set<THREE.Object3D>();
  private rt: THREE.WebGLRenderTarget | null = null;
  private dirty = true;
  private readonly original: THREE.WebGLRenderer['shadowMap']['render'];
  /** Anzahl vollständiger Neuzeichnungen (Diagnose) */
  rebuilds = 0;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private root: THREE.Object3D,
    private sun: THREE.DirectionalLight,
  ) {
    const sm = renderer.shadowMap;
    this.original = sm.render;
    sm.render = (lights, scene, camera) => this.render(lights, scene, camera);
    this.scan();
  }

  /** Neue feste Teile aufnehmen (nachgeladene Gegenstände) */
  scan() {
    this.root.updateMatrixWorld(true);
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.castShadow || this.known.has(mesh)) return;
      this.known.add(mesh);
      if (mesh.userData.dynamic) return;
      this.fixed.push({ mesh, at: new Float32Array(mesh.matrixWorld.elements), shown: this.shown(mesh) });
      mesh.castShadow = false; // ab jetzt nur noch beim Erneuern
      this.dirty = true;
    });
  }

  /** Die Sonne ist weitergewandert: beim nächsten Bild auch die festen Teile neu zeichnen */
  refresh() {
    this.dirty = true;
  }

  get fixedCount() {
    return this.fixed.length;
  }

  private shown(o: THREE.Object3D) {
    for (let p: THREE.Object3D | null = o; p && p !== this.root; p = p.parent) if (!p.visible) return false;
    return true;
  }

  /** Bewegte Teile aussortieren */
  private check() {
    for (let i = this.fixed.length - 1; i >= 0; i--) {
      const f = this.fixed[i],
        e = f.mesh.matrixWorld.elements;
      let same = f.shown === this.shown(f.mesh);
      for (let k = 0; same && k < 16; k++) same = Math.abs(e[k] - f.at[k]) < 1e-4;
      if (same) continue;
      this.fixed.splice(i, 1);
      f.mesh.castShadow = true;
      this.dirty = true;
    }
  }

  private render(lights: THREE.Light[], scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.renderer,
      sm = r.shadowMap;
    if (scene !== this.scene || lights.length !== 1 || lights[0] !== this.sun) return this.original.call(sm, lights, scene, camera);
    if (!sm.enabled || (!sm.autoUpdate && !sm.needsUpdate)) return;
    this.check();
    const shadow = this.sun.shadow;
    const size = shadow.map?.width ?? 0;
    if (this.dirty || !this.rt || !shadow.map || this.rt.width !== size) this.rebuild(lights, camera);
    else this.copy(this.rt, shadow.map as THREE.WebGLRenderTarget);
    // nur noch das Bewegliche, ohne vorher zu leeren
    const clear = r.clear;
    r.clear = () => {};
    try {
      sm.needsUpdate = true;
      this.original.call(sm, lights, scene, camera);
    } finally {
      r.clear = clear;
    }
  }

  private rebuild(lights: THREE.Light[], camera: THREE.Camera) {
    const r = this.renderer,
      sm = r.shadowMap;
    const moving: THREE.Object3D[] = [];
    this.root.traverse((o) => {
      if (o.castShadow) {
        moving.push(o);
        o.castShadow = false;
      }
    });
    for (const f of this.fixed) f.mesh.castShadow = true;
    sm.needsUpdate = true;
    const restore = this.outerFaces();
    try {
      this.original.call(sm, lights, this.root as THREE.Scene, camera);
    } finally {
      restore();
    }
    for (const f of this.fixed) f.mesh.castShadow = false;
    for (const o of moving) o.castShadow = true;
    const map = this.sun.shadow.map as THREE.WebGLRenderTarget;
    if (this.rt?.width !== map.width) {
      this.rt?.dispose();
      this.rt?.depthTexture?.dispose();
      const src = map.depthTexture as THREE.DepthTexture;
      this.rt = new THREE.WebGLRenderTarget(map.width, map.height);
      // Kopieren geht nur zwischen genau gleichen Tiefenformaten
      this.rt.depthTexture = new THREE.DepthTexture(map.width, map.height, src.type);
      this.rt.depthTexture.format = src.format;
      r.initRenderTarget(this.rt);
    }
    this.copy(map, this.rt!);
    this.dirty = false;
    this.rebuilds++;
  }

  /**
   * Feste Teile werfen Schatten mit ihrer besonnten Außenseite. Von sich aus zeichnet three.js nur die abgewandten
   * Seiten: Bei einer Hauswand ist das die Innenseite des Zimmers, und an jeder Raumkante schien ein gut 10 cm breiter
   * Streifen Sonne durch (so weit reichen Toleranz und weiche Kante).
   */
  private outerFaces() {
    const mats = new Set<THREE.Material>();
    for (const f of this.fixed) for (const m of Array.isArray(f.mesh.material) ? f.mesh.material : [f.mesh.material]) if (m.shadowSide === null && m.side === THREE.FrontSide) mats.add(m);
    for (const m of mats) m.shadowSide = THREE.DoubleSide;
    const gl = this.renderer.getContext(),
      state = this.renderer.state;
    // three.js schaltet den Versatz je Material wieder ab, wenn es ihn für eingeschaltet hält: Stand dort „aus“, im Treiber „an“
    state.setPolygonOffset(true, SLOPE, 0);
    state.disable(gl.POLYGON_OFFSET_FILL);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    return () => {
      gl.disable(gl.POLYGON_OFFSET_FILL);
      for (const m of mats) m.shadowSide = null;
    };
  }

  private copy(from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget) {
    const r = this.renderer,
      gl = r.getContext() as WebGL2RenderingContext;
    const fb = (t: THREE.WebGLRenderTarget) => (r.properties.get(t) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer;
    const prev = r.getRenderTarget(),
      face = r.getActiveCubeFace(),
      mip = r.getActiveMipmapLevel();
    r.state.setScissorTest(false);
    r.state.buffers.depth.setMask(true);
    r.state.bindFramebuffer(gl.READ_FRAMEBUFFER, fb(from));
    r.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb(to));
    gl.blitFramebuffer(0, 0, from.width, from.height, 0, 0, to.width, to.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    r.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    r.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    r.setRenderTarget(prev, face, mip);
  }

  dispose() {
    this.renderer.shadowMap.render = this.original;
    for (const f of this.fixed) f.mesh.castShadow = true;
    this.rt?.depthTexture?.dispose();
    this.rt?.dispose();
    this.rt = null;
  }
}
