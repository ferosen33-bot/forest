import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CollisionWorld, getMap, MAPS } from '@strike/shared';
import { decodeGi, fromFile, GI_CELL, GI_CELL_Y, type GiFile } from '../src/game/render/gi/format';
import { planProbes } from '../src/game/render/gi/probePlan';
import { GiVolume, installGiShaders } from '../src/game/render/gi/volume';
import { InstanceCull } from '../src/game/render/instanceCull';
import { Viewmodel } from '../src/game/render/viewmodel';

vi.mock('../src/game/render/flash', () => ({ flashAtlas: () => new THREE.Texture(), shuffleFlash: () => undefined }));

const load = (id: string) => decodeGi(fromFile(JSON.parse(readFileSync(new URL(`../public/assets/gi/${id}.json`, import.meta.url), 'utf8')) as GiFile));

describe('Spiegelaufnahmen', () => {
  it.each(MAPS.map((m) => m.id))('%s: Punkte stehen frei, sehen ihre Umgebung und decken die Map ab', (id) => {
    const map = getMap(id),
      w = new CollisionWorld(map),
      g = load(id),
      plan = planProbes(w, g, 24);
    expect(plan.probes.length).toBeGreaterThanOrEqual(12);
    expect(plan.probes.length).toBeLessThanOrEqual(24);
    for (const { p, min, max } of plan.probes) {
      expect(w.hullOverlaps(p[0], p[1] - 1.4, p[2], 0.3, 1.6)).toBe(false);
      for (let a = 0; a < 3; a++) {
        expect(min[a]).toBeLessThan(p[a]);
        expect(max[a]).toBeGreaterThan(p[a]);
      }
    }
    const rivers = map.decor.filter((d) => d.kind === 'water');
    let free = 0,
      has = 0,
      checked = 0;
    for (let i = 0; i < g.valid.length; i++) {
      if (!g.valid[i]) {
        expect(plan.a[i]).toBe(0);
        continue;
      }
      // Mitten über dem Fluss steht niemand, dort genügt der Himmel als Spiegelbild
      const px = g.min[0] + ((i % g.nx) + 0.5) * GI_CELL,
        pz = g.min[2] + ((Math.floor(i / g.nx) % g.nz) + 0.5) * GI_CELL;
      if (rivers.some((d) => px > d.pos.x && px < d.to!.x && pz > d.pos.z && pz < d.to!.z) && !plan.a[i]) continue;
      free++;
      if (plan.a[i]) has++;
      if (plan.b[i]) expect(plan.a[i]).not.toBe(plan.b[i]);
      // Stichprobe: durch Wände hindurch gilt keine Aufnahme
      if (plan.a[i] && i % 97 === 0) {
        const q = { x: g.min[0] + ((i % g.nx) + 0.5) * GI_CELL, y: g.min[1] + (Math.floor(i / (g.nx * g.nz)) + 0.5) * GI_CELL_Y, z: g.min[2] + ((Math.floor(i / g.nx) % g.nz) + 0.5) * GI_CELL };
        const [x, y, z] = plan.probes[plan.a[i] - 1].p;
        expect(w.lineOfSight(q, { x, y, z })).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(has / free).toBeGreaterThan(0.85);
  });

  it('ohne Aufnahmen bleibt alles leer', () => {
    const plan = planProbes(new CollisionWorld(getMap('training')), load('training'), 0);
    expect(plan.probes).toEqual([]);
    expect(plan.a.some(Boolean)).toBe(false);
  });

  it('das Lichtvolumen trägt die Zuordnung, ohne sein Licht zu ändern', () => {
    const g = load('training'),
      v = new GiVolume(g);
    const px = v.texture.image.data as Uint16Array,
      before = px.slice();
    const plan = planProbes(new CollisionWorld(getMap('training')), g, 6);
    v.setProbes(plan);
    const step = (g.nz + 2) * g.ny * g.nx * 4;
    let differ = 0;
    for (let i = 0; i < px.length; i++) {
      if (px[i] === before[i]) continue;
      differ++;
      expect(i % 4).toBe(3);
      expect(i).toBeGreaterThanOrEqual(step);
    }
    expect(differ).toBeGreaterThan(1000);
    const x = 40,
      y = 1,
      z = 50,
      o = (((z + 1) * g.ny + y) * g.nx + x) * 4 + 3;
    expect(THREE.DataUtils.fromHalfFloat(px[o + step])).toBe(plan.a[(y * g.nz + z) * g.nx + x]);
    expect(THREE.DataUtils.fromHalfFloat(px[o + 2 * step])).toBe(plan.b[(y * g.nz + z) * g.nx + x]);
    v.setProbes(null);
    expect(px).toEqual(before);
  });

  it('alle Materialien teilen sich eine Textur mit den Aufnahmen', () => {
    installGiShaders();
    const u = THREE.ShaderLib.physical.uniforms as Record<string, THREE.IUniform>;
    const a = THREE.UniformsUtils.clone(u) as typeof u,
      b = THREE.UniformsUtils.clone(u) as typeof u;
    expect(a.probeMaps.value).toBe(b.probeMaps.value);
    expect((a.probeMaps.value as THREE.Texture).isTexture).toBe(true);
    expect(THREE.ShaderChunk.lights_fragment_maps).toContain('probeRead( giPick.x');
  });

  it('für eine Aufnahme zählen alle Exemplare, danach nur die sichtbaren', () => {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 6);
    for (let i = 0; i < 6; i++) im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, i < 3 ? -10 - i : 10 + i));
    const c = new InstanceCull(im);
    const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    cam.updateMatrixWorld();
    const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    c.update(f);
    expect(im.count).toBe(3);
    c.showAll();
    expect(im.count).toBe(6);
    const m = new THREE.Matrix4();
    expect([0, 1, 2, 3, 4, 5].map((i) => (im.getMatrixAt(i, m), m.elements[14]))).toEqual([-10, -11, -12, 13, 14, 15]);
    c.update(f);
    expect(im.count).toBe(3);
  });
});

describe('Licht auf Waffe und Armen', () => {
  const at = () => {
    const vm = new Viewmodel(68, null, 'raven');
    const sun = new THREE.DirectionalLight(0xffeecc, 3);
    const gi = new GiVolume(load('training'));
    vm.setPlace({ gi, sun, dir: new THREE.Vector3(0, 1, 0), shadow: 1024 });
    return { vm, gi };
  };
  it('kommt aus dem Volumen der Map und bleibt bei jeder Blickrichtung aus derselben Himmelsrichtung', () => {
    const { vm, gi } = at();
    const grids = vm.scene.children.filter((c) => (c as unknown as { isLightProbeGrid?: boolean }).isLightProbeGrid);
    expect(grids).toHaveLength(1);
    expect((grids[0] as unknown as GiVolume).texture).toBe(gi.texture);
    const key = vm.scene.children.find((c) => (c as THREE.DirectionalLight).isDirectionalLight && (c as THREE.DirectionalLight).castShadow) as THREE.DirectionalLight;
    const world = new THREE.Scene(),
      cam = new THREE.PerspectiveCamera();
    for (const yaw of [0, 1, 2.5]) {
      cam.position.set(20, 1.6, -30);
      cam.rotation.set(-0.3, yaw, 0, 'YXZ');
      vm.follow(cam, world);
      const d = key.position.clone().sub(key.target.position).normalize();
      expect(d.distanceTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(1e-6);
      expect(vm.camera.position.distanceTo(cam.position)).toBe(0);
      expect(vm.camera.quaternion.angleTo(cam.quaternion)).toBeLessThan(1e-6);
      // der beschattete Bereich liegt vor dem Auge
      cam.updateMatrixWorld();
      expect(cam.worldToLocal(key.target.position.clone()).z).toBeLessThan(-0.2);
    }
  });
  it('im Schatten der Häuser leuchtet keine Sonne und die Schattenkarte ruht; die Lampenzahl bleibt gleich', () => {
    const { vm } = at();
    const count = () => {
      let n = 0;
      vm.scene.traverse((o) => (n += (o as THREE.Light).isLight ? 1 : 0));
      return n;
    };
    const n = count(),
      c = new THREE.Color(1, 1, 1);
    const key = vm.scene.children.find((o) => (o as THREE.DirectionalLight).castShadow) as THREE.DirectionalLight;
    vm.setLight(c, c, 1, 1);
    expect(key.intensity).toBe(3);
    expect(key.shadow.autoUpdate).toBe(true);
    vm.setLight(c, c, 0.2, 0);
    expect(key.intensity).toBe(0);
    expect(key.shadow.autoUpdate).toBe(false);
    expect(count()).toBe(n);
  });
});
