// Palmen: wenige Varianten, per Instancing hundertfach platziert. Wedel wiegen sich im Wind
// (Vertex-Shader-Erweiterung) – kostet fast nichts, macht aber viel Atmosphäre.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Random } from '../core/Random';
import * as Tex from './Textures';

interface Variant {
  trunk: THREE.BufferGeometry;
  fronds: THREE.BufferGeometry;
  nuts: THREE.BufferGeometry;
}

function buildVariant(rng: Random): Variant {
  const h = rng.range(7, 11);
  const lean = rng.range(0.6, 2.2);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(lean * 0.15, h * 0.35, 0),
    new THREE.Vector3(lean * 0.55, h * 0.7, 0),
    new THREE.Vector3(lean, h, 0),
  ]);
  // Stamm: Ringe entlang der Kurve, nach oben dünner
  const seg = 14, rad = 8;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const p = curve.getPoint(t);
    const r = 0.24 - 0.1 * t + (i === 0 ? 0.08 : 0);
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * Math.PI * 2;
      pos.push(p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r);
      uv.push(j / rad, (t * h) / 1.2);
    }
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < rad; j++) {
      const a = i * (rad + 1) + j, b = a + rad + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const trunk = new THREE.BufferGeometry();
  trunk.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  trunk.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  trunk.setIndex(idx);
  trunk.computeVertexNormals();

  // Wedel: gebogene, leicht gefaltete Streifen rund um die Krone
  const top = curve.getPoint(1);
  const frondGeos: THREE.BufferGeometry[] = [];
  const count = rng.int(9, 12);
  for (let f = 0; f < count; f++) {
    const len = rng.range(3.0, 4.2);
    const width = rng.range(1.0, 1.4);
    const steps = 7;
    const fp: number[] = [], fuv: number[] = [], fi: number[] = [];
    const lift = rng.range(0.2, 0.7);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = t * len;
      const y = lift * t * 2 - t * t * len * 0.55;
      const w = width * 0.5;
      fp.push(x, y - 0.08, -w, x, y + 0.06, 0, x, y - 0.08, w);
      fuv.push(0, t, 0.5, t, 1, t);
    }
    for (let s = 0; s < steps; s++) {
      const a = s * 3;
      fi.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
    g.setIndex(fi);
    g.computeVertexNormals();
    const ang = (f / count) * Math.PI * 2 + rng.range(-0.2, 0.2);
    g.rotateZ(rng.range(-0.15, 0.25));
    g.rotateY(ang);
    g.translate(top.x, top.y, top.z);
    frondGeos.push(g);
  }
  const fronds = mergeGeometries(frondGeos)!;
  const nutGeos: THREE.BufferGeometry[] = [];
  for (let k = 0; k < rng.int(3, 6); k++) {
    const a = rng.range(0, Math.PI * 2);
    nutGeos.push(new THREE.SphereGeometry(0.14, 8, 6).translate(top.x + Math.cos(a) * 0.22, top.y - 0.25, top.z + Math.sin(a) * 0.22));
  }
  return { trunk, fronds, nuts: mergeGeometries(nutGeos)! };
}

export class Palms {
  readonly group = new THREE.Group();
  private uniforms = { uTime: { value: 0 } };

  constructor(spots: { x: number; y: number; z: number; s: number }[], seed = 5) {
    const rng = new Random(seed);
    const variants = [buildVariant(rng), buildVariant(rng), buildVariant(rng)];
    const trunkMat = new THREE.MeshStandardMaterial({ map: Tex.palmTrunk(), roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({
      map: Tex.palmLeaf(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.65, metalness: 0,
    });
    const nutMat = new THREE.MeshStandardMaterial({ color: '#4a3a1c', roughness: 0.6 });
    // Wind: Wedel schwingen, stärker an den Spitzen (uv.y)
    leafMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = 0.0;
          #ifdef USE_INSTANCING
            ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
          #endif
          float tip = uv.y * uv.y;
          transformed.y += sin(uTime * 1.7 + ph + position.x) * 0.18 * tip;
          transformed.x += sin(uTime * 1.1 + ph) * 0.12 * tip;`);
    };

    const buckets: THREE.Matrix4[][] = [[], [], []];
    for (const s of spots) {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(s.x, s.y, s.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, Math.PI * 2)),
        new THREE.Vector3(s.s, s.s, s.s),
      );
      buckets[rng.int(0, 2)].push(m);
    }
    variants.forEach((v, i) => {
      const mats = buckets[i];
      if (!mats.length) return;
      for (const [g, mat, shadow] of [[v.trunk, trunkMat, true], [v.fronds, leafMat, true], [v.nuts, nutMat, false]] as const) {
        const im = new THREE.InstancedMesh(g, mat, mats.length);
        mats.forEach((m, k) => im.setMatrixAt(k, m));
        im.castShadow = shadow;
        im.receiveShadow = true;
        im.computeBoundingSphere();
        this.group.add(im);
      }
    });
  }

  update(dt: number): void {
    this.uniforms.uTime.value += dt;
  }
}
