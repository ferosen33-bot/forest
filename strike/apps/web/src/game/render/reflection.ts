import * as THREE from 'three';
import { WET_REFL, WET_RMAT, WET_RON, WET_RY } from './textures';

/**
 * Echte Spiegelung auf nassen Böden: die Szene wird an der Bodenebene (y = planeY) gespiegelt
 * in eine Textur gerendert (halbe Auflösung, mit Mipmaps für raue Nässe). Der Verwitterungs-Shader
 * mischt sie auf nassen, nach oben zeigenden Flächen in Höhe der Ebene ein (Fresnel, Pfützen klarer).
 * Vorgehen wie three.js `Reflector` (gespiegelte Kamera + schräge Clip-Ebene), aber ohne eigenes Mesh.
 * Kostet einen zweiten Szenen-Render pro Bild – nur auf hoher Effektstufe.
 */
export class PlanarReflection {
  readonly rt: THREE.WebGLRenderTarget;
  private cam = new THREE.PerspectiveCamera();
  private tm = new THREE.Matrix4();
  private v = {
    rp: new THREE.Vector3(),
    cp: new THREE.Vector3(),
    view: new THREE.Vector3(),
    look: new THREE.Vector3(),
    target: new THREE.Vector3(),
    rot: new THREE.Matrix4(),
    plane: new THREE.Plane(),
    clip: new THREE.Vector4(),
    q: new THREE.Vector4(),
  };
  private normal = new THREE.Vector3(0, 1, 0);

  constructor(
    readonly planeY: number,
    private scale = 0.5,
  ) {
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: true });
    this.rt.texture.generateMipmaps = true;
    this.rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.rt.texture.magFilter = THREE.LinearFilter;
    WET_RY.value = planeY;
  }

  /** Vor dem eigentlichen Bild aufrufen */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const v = this.v;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(16, Math.round(size.x * this.scale)),
      h = Math.max(16, Math.round(size.y * this.scale));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);

    v.rp.set(0, this.planeY, 0);
    v.cp.setFromMatrixPosition(camera.matrixWorld);
    v.view.subVectors(v.rp, v.cp);
    // Kamera unter der Ebene: nichts zu spiegeln
    if (v.view.dot(this.normal) > 0) {
      WET_RON.value = 0;
      return;
    }
    v.view.reflect(this.normal).negate().add(v.rp);
    v.rot.extractRotation(camera.matrixWorld);
    v.look.set(0, 0, -1).applyMatrix4(v.rot).add(v.cp);
    v.target.subVectors(v.rp, v.look).reflect(this.normal).negate().add(v.rp);

    const rc = this.cam;
    rc.position.copy(v.view);
    rc.up.set(0, 1, 0).applyMatrix4(v.rot).reflect(this.normal);
    rc.lookAt(v.target);
    rc.far = camera.far;
    rc.updateMatrixWorld();
    rc.projectionMatrix.copy(camera.projectionMatrix);
    rc.projectionMatrix.elements[8] *= -1;
    rc.projectionMatrix.elements[12] *= -1;

    this.tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.tm.multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);
    WET_RMAT.value.copy(this.tm);

    // schräge Clip-Ebene: nichts unterhalb der Spiegelebene zeichnen
    v.plane.setFromNormalAndCoplanarPoint(this.normal, v.rp).applyMatrix4(rc.matrixWorldInverse);
    v.clip.set(v.plane.normal.x, v.plane.normal.y, v.plane.normal.z, v.plane.constant);
    const p = rc.projectionMatrix.elements;
    v.q.set((Math.sign(v.clip.x) + p[8]) / p[0], (Math.sign(v.clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    v.clip.multiplyScalar(2 / v.clip.dot(v.q));
    p[2] = v.clip.x;
    p[6] = v.clip.y;
    p[10] = v.clip.z + 1 - 0.003;
    p[14] = v.clip.w;
    rc.projectionMatrixInverse.copy(rc.projectionMatrix).invert();

    // Während des Spiegel-Renders darf kein Material die Spiegeltextur lesen (Rückkopplung)
    WET_REFL.value = null;
    WET_RON.value = 0;
    const prevTarget = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    const prevXr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt);
    renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(scene, rc);
    renderer.xr.enabled = prevXr;
    renderer.shadowMap.autoUpdate = prevShadow;
    renderer.setRenderTarget(prevTarget);
    WET_REFL.value = this.rt.texture;
    WET_RON.value = 1;
  }

  dispose() {
    this.rt.dispose();
    WET_REFL.value = null;
    WET_RON.value = 0;
  }
}

/** Häufigste Höhe nasser, frei liegender Bodenflächen (Höhenkarte des Regens) */
export function dominantFloorY(data: Float32Array): number {
  const count = new Map<number, number>();
  for (const y of data) {
    const k = Math.round(y * 100);
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  let best = 0,
    n = -1;
  for (const [k, c] of count) if (c > n) [best, n] = [k, c];
  return best / 100;
}
