// Palmen: wenige Varianten, per Instancing hundertfach platziert. Wedel wiegen sich im Wind
// (Vertex-Shader-Erweiterung) – kostet fast nichts, macht aber viel Atmosphäre.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Random } from '../core/Random';
import * as Tex from './Textures';
import { ATMOS, atmosUniforms } from './Atmosphere';

interface Variant {
  trunk: THREE.BufferGeometry;
  fronds: THREE.BufferGeometry;
  nuts: THREE.BufferGeometry;
}

function buildVariant(rng: Random, lite: boolean): Variant {
  const h = rng.range(7, 11);
  const lean = rng.range(0.6, 2.2);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(lean * 0.15, h * 0.35, 0),
    new THREE.Vector3(lean * 0.55, h * 0.7, 0),
    new THREE.Vector3(lean, h, 0),
  ]);
  // Stamm: Ringe entlang der Kurve, nach oben dünner
  const seg = lite ? 12 : 16, rad = lite ? 8 : 12;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const p = curve.getPoint(t);
    const r = 0.24 - 0.1 * t + (i === 0 ? 0.08 : 0);
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * Math.PI * 2;
      pos.push(p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r);
      uv.push(j / rad, (t * h) / 1.4);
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
    // leichte Farbunterschiede: junge Wedel heller, ältere dunkler
    const k = rng.range(0.85, 1.1);
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(fp.length).fill(0).map((_, i) => (i % 3 === 2 ? k * 0.95 : k)), 3));
    const ang = (f / count) * Math.PI * 2 + rng.range(-0.2, 0.2);
    g.rotateZ(rng.range(-0.15, 0.25));
    g.rotateY(ang);
    g.translate(top.x, top.y, top.z);
    frondGeos.push(g);
  }
  // vertrocknete Wedel hängen unter der Krone (braun, steil nach unten)
  const dead = rng.int(3, 5);
  for (let f = 0; f < dead; f++) {
    const len = rng.range(1.8, 2.6), width = rng.range(0.7, 1.0), steps = 5;
    const fp: number[] = [], fuv: number[] = [], fi: number[] = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = t * len * 0.35;
      const y = -t * len;
      const w = width * 0.5 * (1 - t * 0.4);
      fp.push(x, y, -w, x + 0.05, y, 0, x, y, w);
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
    const tone = rng.range(0.8, 1.0);
    const col: number[] = [];
    for (let i = 0; i < fp.length / 3; i++) col.push(1.15 * tone, 0.78 * tone, 0.42 * tone);
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.rotateY((f / dead) * Math.PI * 2 + rng.range(-0.4, 0.4));
    g.translate(top.x, top.y - 0.15, top.z);
    frondGeos.push(g);
  }
  // Blattscheiden-Kragen unter der Krone
  const boot = new THREE.CylinderGeometry(0.2, 0.15, 0.7, 12, 1).translate(top.x, top.y - 0.3, top.z);
  const fronds = mergeGeometries(frondGeos)!;
  const nutGeos: THREE.BufferGeometry[] = [];
  for (let k = 0; k < rng.int(3, 6); k++) {
    const a = rng.range(0, Math.PI * 2);
    nutGeos.push(new THREE.SphereGeometry(0.14, 8, 6).translate(top.x + Math.cos(a) * 0.22, top.y - 0.25, top.z + Math.sin(a) * 0.22));
  }
  nutGeos.push(boot);
  return { trunk, fronds, nuts: mergeGeometries(nutGeos)! };
}

export class Palms {
  readonly group = new THREE.Group();
  private uniforms = { uTime: { value: 0 } };

  constructor(spots: { x: number; y: number; z: number; s: number }[], seed = 5, lite = false) {
    const rng = new Random(seed);
    const variants = [buildVariant(rng, lite), buildVariant(rng, lite), buildVariant(rng, lite)];
    const bark = Tex.palmTrunk();
    const trunkMat = new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.92 });
    const leafMat = new THREE.MeshStandardMaterial({
      map: Tex.palmLeaf(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.65, metalness: 0, vertexColors: true,
    });
    const nutMat = new THREE.MeshStandardMaterial({ color: '#4a3a1c', roughness: 0.6 });
    leafMat.userData.wet = 'skin'; // nasse Wedel: dunkler, leichter Glanz (keine Pfützen-Spiegelung)
    // Wind: Wedel schwingen, stärker an den Spitzen (uv.y)
    leafMat.onBeforeCompile = (shader) => {
      atmosUniforms(shader, leafMat);
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uWind = ATMOS.wind;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec3 uWind;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = 0.0;
          #ifdef USE_INSTANCING
            ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
          #endif
          float tip = uv.y * uv.y;
          float ws = uWind.z;
          float gust = 0.65 + 0.35 * sin(uTime * 0.9 + ph * 0.5) + 0.2 * sin(uTime * 2.3 + ph);
          transformed.y += sin(uTime * (1.7 + ws * 2.5) + ph + position.x) * (0.18 + ws * 0.3) * tip;
          transformed.x += sin(uTime * (1.1 + ws * 3.0) + ph) * (0.12 + ws * 0.25) * tip;
          #ifdef USE_INSTANCING
            // Sturm: alle Wedel biegen sich in dieselbe Richtung (Weltrichtung in Instanz-Koordinaten)
            vec3 wl = transpose(mat3(instanceMatrix)) * vec3(uWind.x, 0.0, uWind.y);
            wl /= max(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), 1e-4);
            transformed += wl * ws * gust * 2.2 * tip;
            transformed.y -= ws * gust * 0.45 * tip;
          #endif`);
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
