import * as THREE from 'three';

/**
 * Blut in der Umgebung: Spritzer an Wand und Boden hinter einem Treffer, Lachen unter Gefallenen.
 * Ein Instanz-Mesh (1 Draw Call), Ringpuffer; Lachen wachsen einige Sekunden.
 */
const HUMAN = new THREE.Color(0x3a0202),
  ZOMBIE = new THREE.Color(0x191d05);

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Atlas 2 × 2: oben zwei Spritzer, unten zwei Lachen (weiß, Farbe kommt je Instanz) */
function atlas() {
  const C = 256;
  const c = document.createElement('canvas');
  c.width = c.height = C * 2;
  const ctx = c.getContext('2d')!;
  const dot = (x: number, y: number, r: number, a: number) => {
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (let i = 0; i < 4; i++) {
    const r = rng(77 + i * 131);
    ctx.save();
    ctx.translate((i % 2) * C + C / 2, Math.floor(i / 2) * C + C / 2);
    ctx.beginPath();
    ctx.rect(-C / 2, -C / 2, C, C);
    ctx.clip();
    if (i < 2) {
      for (let k = 0; k < 14; k++) dot((r() - 0.5) * 46, (r() - 0.5) * 46, 8 + r() * 16, 0.95);
      // Strahlen aus kleiner werdenden Tropfen
      for (let k = 0; k < 26; k++) {
        const a = r() * Math.PI * 2,
          len = 40 + r() * 76;
        for (let d = 18; d < len; d += 5 + r() * 9) dot(Math.cos(a) * d, Math.sin(a) * d, Math.max(0.8, (1 - d / 125) * (3 + r() * 4)), 0.9);
      }
      for (let k = 0; k < 70; k++) {
        const a = r() * Math.PI * 2,
          d = 30 + r() * 88;
        dot(Math.cos(a) * d, Math.sin(a) * d, 0.7 + r() * 1.8, 0.85);
      }
    } else {
      for (let k = 0; k < 34; k++) {
        const a = r() * Math.PI * 2,
          d = Math.sqrt(r()) * 66;
        dot(Math.cos(a) * d, Math.sin(a) * d * 0.85, 20 + r() * 22, 1);
      }
      for (let k = 0; k < 9; k++) {
        const a = r() * Math.PI * 2;
        dot(Math.cos(a) * (98 + r() * 16), Math.sin(a) * (92 + r() * 14), 1.5 + r() * 4, 0.9);
      }
    }
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class BloodDecals {
  readonly mesh: THREE.InstancedMesh;
  private cell: THREE.InstancedBufferAttribute;
  private n = 0;
  private growing: { i: number; pos: THREE.Vector3; q: THREE.Quaternion; t: number; size: number }[] = [];
  private tex = atlas();
  private o = new THREE.Object3D();

  constructor(private readonly max: number) {
    const mat = new THREE.MeshStandardMaterial({ map: this.tex, transparent: true, depthWrite: false, roughness: 0.22, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aCell;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((mod(aCell, 2.0) + uv.x) * 0.5, 0.5 * (1.0 - floor(aCell / 2.0)) + uv.y * 0.5);');
    };
    mat.customProgramCacheKey = () => 'bloodDecals';
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, max);
    this.cell = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    this.mesh.geometry.setAttribute('aCell', this.cell);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'blood';
  }

  get count() {
    return this.mesh.count;
  }

  private place(pos: THREE.Vector3, normal: THREE.Vector3, cell: number, size: number, zombie: boolean) {
    const i = this.n++ % this.max;
    this.growing = this.growing.filter((g) => g.i !== i);
    this.mesh.count = Math.min(this.n, this.max);
    const o = this.o;
    o.position.copy(pos).addScaledVector(normal, 0.006);
    o.lookAt(o.position.clone().add(normal));
    o.rotateZ(Math.random() * Math.PI * 2);
    o.scale.setScalar(size);
    o.updateMatrix();
    this.mesh.setMatrixAt(i, o.matrix);
    this.mesh.setColorAt(i, zombie ? ZOMBIE : HUMAN);
    this.cell.setX(i, cell);
    this.mesh.instanceMatrix.needsUpdate = this.cell.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    return i;
  }

  splat(pos: THREE.Vector3, normal: THREE.Vector3, size: number, zombie: boolean) {
    this.place(pos, normal, Math.random() < 0.5 ? 0 : 1, size, zombie);
  }

  pool(pos: THREE.Vector3, normal: THREE.Vector3, size: number, zombie: boolean) {
    const i = this.place(pos, normal, Math.random() < 0.5 ? 2 : 3, size * 0.15, zombie);
    this.growing.push({ i, pos: this.o.position.clone(), q: this.o.quaternion.clone(), t: 0, size });
  }

  update(dt: number) {
    if (!this.growing.length) return;
    const m = new THREE.Matrix4(),
      s = new THREE.Vector3();
    for (const g of this.growing) {
      g.t = Math.min(1, g.t + dt / 7);
      const k = 1 - (1 - g.t) ** 3;
      this.mesh.setMatrixAt(g.i, m.compose(g.pos, g.q, s.setScalar(g.size * (0.15 + 0.85 * k))));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.growing = this.growing.filter((g) => g.t < 1);
  }

  clear() {
    this.n = 0;
    this.mesh.count = 0;
    this.growing = [];
  }

  dispose() {
    this.tex.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
