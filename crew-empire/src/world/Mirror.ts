// Echte Spiegelungen in Pfützen: Die Szene wird ein zweites Mal aus einer an der Bodenebene
// gespiegelten Kamera gezeichnet (kleinere Auflösung, kürzere Sichtweite). Der Boden-Shader
// (Atmosphere.ts) liest das Bild an der projizierten Stelle aus – Pfützen zeigen so Häuser, Laternen,
// Autos, Leute, Neon und Feuerwerk, nasser Asphalt dasselbe unscharf.
// Gleiche Technik wie three.js' Reflector (schräge Clip-Ebene, damit nichts unter dem Boden mitspiegelt).
import * as THREE from 'three';
import { ATMOS } from './Atmosphere';

const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

export class Mirror {
  private rt: THREE.WebGLRenderTarget;
  private cam = new THREE.PerspectiveCamera();
  private dummy = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  private plane = new THREE.Plane();
  private clip = new THREE.Vector4();
  private q = new THREE.Vector4();
  private v = new THREE.Vector3();
  private t = new THREE.Vector3();
  private look = new THREE.Vector3();
  private rot = new THREE.Matrix4();
  private n = new THREE.Vector3(0, 1, 0);
  private w = 1;
  private h = 1;
  /** Objekte, die nicht gespiegelt werden (Regenfäden, Partikel nah an der Kamera) */
  hide: THREE.Object3D[] = [];
  /** Sichtweite der Spiegelkamera */
  far = 220;

  constructor() {
    this.rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.dummy.needsUpdate = true;
    ATMOS.reflMap.value = this.dummy;
  }

  setSize(w: number, h: number): void {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.rt.setSize(w, h);
  }

  /** aus: Boden nutzt nur die Umgebungs-Map */
  off(): void {
    ATMOS.reflOn.value = 0;
    ATMOS.reflMap.value = this.dummy;
  }

  /** Spiegelbild an der Ebene y = `planeY` zeichnen */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, planeY: number): void {
    const camPos = camera.position;
    if (camPos.y <= planeY + 0.05) { this.off(); return; }
    const mirrorPt = this.t.set(camPos.x, planeY, camPos.z);
    const cam = this.cam;
    // Position: Kamera an der Ebene gespiegelt
    this.v.copy(mirrorPt).sub(camPos).reflect(this.n).negate().add(mirrorPt);
    this.rot.extractRotation(camera.matrixWorld);
    this.look.set(0, 0, -1).applyMatrix4(this.rot).add(camPos);
    const target = this.look.subVectors(mirrorPt, this.look).reflect(this.n).negate().add(mirrorPt);
    cam.position.copy(this.v);
    cam.up.set(0, 1, 0).applyMatrix4(this.rot).reflect(this.n);
    cam.lookAt(target);
    cam.fov = camera.fov;
    cam.aspect = camera.aspect;
    cam.near = camera.near;
    cam.far = Math.min(camera.far, this.far);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

    // Abbildung Weltpunkt → Bildkoordinate im Spiegelbild
    ATMOS.reflMat.value.copy(BIAS).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    ATMOS.reflY.value = planeY;

    // schräge Nah-Ebene = Bodenebene (nichts unter dem Boden spiegeln)
    this.plane.setFromNormalAndCoplanarPoint(this.n, mirrorPt).applyMatrix4(cam.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const e = cam.projectionMatrix.elements;
    this.q.set((Math.sign(this.clip.x) + e[8]) / e[0], (Math.sign(this.clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    this.clip.multiplyScalar(2 / this.clip.dot(this.q));
    e[2] = this.clip.x; e[6] = this.clip.y; e[10] = this.clip.z + 1 - 0.003; e[14] = this.clip.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

    // zeichnen: Boden darf sich dabei nicht selbst lesen, Schatten nicht neu berechnen
    ATMOS.reflOn.value = 0;
    ATMOS.reflMap.value = this.dummy;
    const vis = this.hide.map((o) => o.visible);
    for (const o of this.hide) o.visible = false;
    const sm = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(prev);
    renderer.shadowMap.autoUpdate = sm;
    this.hide.forEach((o, i) => (o.visible = vis[i]));
    ATMOS.reflMap.value = this.rt.texture;
    ATMOS.reflOn.value = 1;
  }

  dispose(): void {
    this.rt.dispose();
    this.dummy.dispose();
  }
}
