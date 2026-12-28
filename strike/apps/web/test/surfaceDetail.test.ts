import { hedgeGeometry } from '../src/game/render/hedge';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DETAIL_KINDS, dressBare, fillColors, fineDetail, grainOf, isBare, surfaceDetail, texelDensity, weave } from '../src/game/render/surfaceDetail';
import { batchMeshes } from '../src/game/render/batch';
import { meterUv } from '../src/game/render/dressing';
import { harborWater } from '../src/game/render/sea';
import { ballastBed, RAIL_TOP } from '../src/game/render/zoneDecor';
import { surfaceMaterial } from '../src/game/render/textures';
import { PHOTO_TEXTURES } from '../src/game/render/assetManifest.gen';
import { getMap, MAPS, type MaterialId } from '@strike/shared';

// das Blatt selbst wird hier nicht geladen
vi.mock('../src/game/render/download', async (orig) => ({ ...(await orig<object>()), getImage: () => new Promise(() => {}) }));

const std = (p: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial(p);
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

describe('Oberfläche für Teile ohne eigenes Bild', () => {
  it('erkennt, welche Materialien eine brauchen', () => {
    const t = new THREE.Texture();
    expect(isBare(std({ color: 0x336699 }))).toBe(true);
    expect(isBare(std({ map: t }))).toBe(false);
    expect(isBare(std({ normalMap: t }))).toBe(false);
    expect(isBare(std({ transparent: true, opacity: 0.4 }))).toBe(false);
    expect(isBare(std({ emissive: 0xffeecc }))).toBe(false);
    expect(isBare(std({ userData: { smooth: true } }))).toBe(false);
    expect(isBare(new THREE.MeshBasicMaterial())).toBe(false);
  });

  it('versorgt alle Teile unter einer Gruppe, Halme und Papier ausgenommen', () => {
    const g = new THREE.Group(),
      a = std(),
      shared = std({ metalness: 1 }),
      grass = std();
    const blade = new THREE.InstancedMesh(box(1, 1, 1), grass, 1);
    blade.name = 'grass';
    g.add(new THREE.Mesh(box(1, 1, 1), a), new THREE.Mesh(box(1, 1, 1), shared), new THREE.Mesh(box(1, 1, 1), shared), blade);
    expect(dressBare(g)).toBe(2);
    expect(a.userData.detail && shared.userData.detail).toBe(true);
    expect(grass.userData.detail).toBeUndefined();
  });

  it('greift an allen Stellen des Shaders von three.js und lässt vorhandene Anpassungen stehen', () => {
    const m = std(),
      was = vi.fn();
    m.onBeforeCompile = was;
    m.customProgramCacheKey = () => 'eigen';
    surfaceDetail(m);
    surfaceDetail(m); // zweites Mal ohne Wirkung
    const lib = THREE.ShaderLib.standard,
      sh = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: {} as Record<string, unknown> };
    m.onBeforeCompile(sh as never, null as never);
    expect(was).toHaveBeenCalledOnce();
    expect(m.customProgramCacheKey()).toBe('eigen|detail');
    expect(sh.vertexShader.match(/vSdL = /g)).toHaveLength(1);
    for (const part of ['sdT = textureGrad', 'roughnessFactor = clamp', 'normal = normalize(normal + (sdTa']) expect(sh.fragmentShader.split(part)).toHaveLength(2);
    expect(Object.keys(sh.uniforms).sort()).toEqual(['uSdMap', 'uSdMat', 'uSdTint']);
  });

  it('kopierte Materialien gelten nicht als versorgt', () => {
    const m = surfaceDetail(std()),
      c = m.clone();
    surfaceDetail(c);
    expect(c.customProgramCacheKey()).toContain('|detail');
  });

  it('merkt sich die längste Kante je Teil, auch nach Drehen und Zusammenfassen', () => {
    const g = box(0.1, 0.1, 3);
    grainOf(g);
    expect(g.getAttribute('grain').getX(0)).toBe(2);
    const root = new THREE.Group(),
      mat = std();
    mat.userData.plain = '0.5:0';
    const pole = new THREE.Mesh(box(0.1, 4, 0.1), mat),
      rail = new THREE.Mesh(box(0.1, 0.1, 3), mat);
    rail.rotation.y = Math.PI / 2;
    root.add(pole, rail);
    batchMeshes(root, [...root.children], new Set(), () => std({ vertexColors: true }));
    const a = (root.children[0] as THREE.Mesh).geometry.getAttribute('grain');
    expect([a.getX(0), a.getX(a.count - 1)]).toEqual([1, 0]);
  });

  it('setzt die beiden Blätter zu Schichten zusammen', () => {
    // 2 Spalten × 1 Zeile, Kacheln zu 2 Bildpunkten
    const a = new Uint8ClampedArray(4 * 2 * 4).map((_, i) => (i % 4 === 0 ? (i / 4) | 0 : 9)),
      b = new Uint8ClampedArray(4 * 2 * 4).fill(7);
    const o = weave(a, b, 2, 2, 2);
    expect([0, 1, 2, 3].map((i) => o[i * 4])).toEqual([0, 1, 4, 5]);
    expect([4, 5, 6, 7].map((i) => o[i * 4])).toEqual([2, 3, 6, 7]);
    expect([o[1], o[2], o[3]]).toEqual([9, 7, 7]);
  });

  it('die Blätter liegen bei und haben je Oberfläche ein Feld von 512 Bildpunkten', () => {
    for (const f of ['a', 'b']) {
      const d = fs.readFileSync(path.resolve(__dirname, `../public/assets/detail/${f}.webp`));
      expect(d.toString('latin1', 8, 15)).toBe('WEBPVP8');
      // VP8 (verlustbehaftet): Breite und Höhe stehen ab Byte 26
      expect([d.readUInt16LE(26) & 0x3fff, d.readUInt16LE(28) & 0x3fff]).toEqual([1024, (512 * DETAIL_KINDS.length) / 2]);
    }
  });

  it('ergänzt fehlende Eckfarben in Weiß – sonst zeichnet die Grafikkarte die Fläche schwarz', () => {
    const g = new THREE.Group(),
      colored = box(1, 1, 1);
    colored.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colored.getAttribute('position').count * 3).fill(0.4), 3));
    const pipe = new THREE.Mesh(box(1, 1, 1), std({ vertexColors: true })),
      wall = new THREE.Mesh(colored, std({ vertexColors: true })),
      plain = new THREE.Mesh(box(1, 1, 1), std());
    g.add(pipe, wall, plain);
    expect(fillColors(g)).toBe(1);
    const c = pipe.geometry.getAttribute('color');
    expect([c.getX(0), c.getY(5), c.getZ(23)]).toEqual([1, 1, 1]);
    expect(wall.geometry.getAttribute('color').getX(0)).toBeCloseTo(0.4);
    expect(plain.geometry.getAttribute('color')).toBeUndefined();
    expect(fillColors(g)).toBe(0);
  });

  it('Träger und Rohre: Bild in Metern statt über die ganze Länge gezogen, Maserung längs', () => {
    const beam = box(0.16, 0.22, 10);
    meterUv(beam, 2.5);
    const uv = beam.getAttribute('uv'),
      p = beam.getAttribute('position');
    for (let i = 0; i < uv.count; i++) {
      const cap = Math.abs(beam.getAttribute('normal').getZ(i)) > 0.5;
      if (!cap) expect(uv.getX(i)).toBeCloseTo(p.getZ(i) / 2.5);
    }
    expect(beam.getAttribute('color').getX(0)).toBe(1);
  });
});

describe('Böden', () => {
  it('kein begehbarer Boden ist fast schwarz', () => {
    const floors = new Map<MaterialId, string>();
    for (const id of [...MAPS.map((m) => m.id), 'hub' as const])
      for (const b of getMap(id).brushes) if (!b.noCollide && b.max.y - b.min.y <= 1.2 && (b.max.x - b.min.x) * (b.max.z - b.min.z) >= 40) floors.set(b.mat, id);
    expect(floors.size).toBeGreaterThan(8);
    for (const [mat, map] of floors) {
      const avg = PHOTO_TEXTURES[mat]?.avg;
      if (!avg) continue; // gezeichnete Flächen (Gitter, Glas) und eingefärbte Container haben kein eigenes Foto
      const m = surfaceMaterial(mat, 'high');
      expect(m.metalness, `${mat} (${map}): reines Metall ist in Räumen schwarz`).toBeLessThanOrEqual(PHOTO_TEXTURES[mat].source.includes('Plate') ? 0.4 : 1);
      const c = new THREE.Color().setRGB(avg[0] / 255, avg[1] / 255, avg[2] / 255, THREE.SRGBColorSpace).multiply(m.color);
      expect(c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722, `${mat} (${map})`).toBeGreaterThan(0.1);
    }
  });

  it('texelDensity misst Bildpunkte je Meter, auch bei Kacheln und Skalierung', () => {
    const g = new THREE.PlaneGeometry(2, 2),
      m = new THREE.MeshStandardMaterial({ map: new THREE.Texture({ width: 1024, height: 1024 } as unknown as HTMLImageElement) });
    expect(texelDensity(g, m, new THREE.Matrix4())).toBeCloseTo(512, 0);
    expect(texelDensity(g, m, new THREE.Matrix4().makeScale(4, 4, 4))).toBeCloseTo(128, 0);
    m.map!.repeat.set(2, 2);
    expect(texelDensity(g, m, new THREE.Matrix4())).toBeCloseTo(1024, 0);
    expect(texelDensity(g, new THREE.MeshStandardMaterial(), new THREE.Matrix4())).toBe(0);
  });

  it('fineDetail legt die feine Oberfläche über das Bild, ohne es zu ersetzen', () => {
    const m = fineDetail(new THREE.MeshStandardMaterial({ map: new THREE.Texture() }), 'lack', 0.8),
      sh = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    m.onBeforeCompile(sh as never, null as never);
    expect(sh.uniforms.uSdFine.value).toBe(0.8);
    for (const part of ['uniform float uSdFine;', 'diffuseColor.rgb *= max(0.0', 'sdT.g * 2.0 - 1.0) * 0.4 * uSdFine', '* 1.3 * uSdFine;']) expect(sh.fragmentShader, part).toContain(part);
    expect(sh.fragmentShader).toContain('#include <map_fragment>');
    expect(m.customProgramCacheKey()).toContain('|fine');
  });

  it('das Gleisbett liegt unter der Schiene, zeigt nach oben und läuft am Rand durchsichtig aus', () => {
    const g = ballastBed(16, 0, -30, 60, 0),
      p = g.getAttribute('position'),
      n = g.getAttribute('normal'),
      c = g.getAttribute('color');
    let edge = 0;
    for (let i = 0; i < p.count; i++) {
      expect(p.getY(i)).toBeLessThan(RAIL_TOP / 2);
      expect(n.getY(i)).toBeGreaterThan(0.9);
      expect(p.getZ(i)).toBeGreaterThanOrEqual(-30.001);
      expect(p.getZ(i)).toBeLessThanOrEqual(30.001);
      if (Math.abs(p.getX(i) - 16) > 1.9) expect(c.getW(i)).toBe(0), edge++;
    }
    expect(edge).toBe((p.count / 5) * 2);
  });

  it('das Hafenbecken bekommt Wellen (alle Stellen im Shader gefunden)', () => {
    const { material, animate } = harborWater();
    const sh = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(sh as never, null as never);
    expect(sh.vertexShader).toContain('vSea = (modelMatrix');
    for (const s of ['uniform sampler2D tWave', 'seaFar = smoothstep', 'vec2 seaS']) expect(sh.fragmentShader).toContain(s);
    animate(3);
    expect(sh.uniforms.uT.value).toBe(3);
  });
});

describe('Hecke im Pflanzkübel', () => {
  const { core, leaves } = hedgeGeometry(0.81, 0.34, 0.33);
  it('besteht aus vielen einzelnen Blättern, die höchstens 3 cm überstehen (kein Versteck)', () => {
    leaves.computeBoundingBox();
    const b = leaves.boundingBox!;
    expect(leaves.getAttribute('position').count / 6).toBeGreaterThan(700);
    expect(leaves.getAttribute('position').count / 3).toBeLessThan(3000);
    expect(Math.max(b.max.x, -b.min.x)).toBeLessThan(0.405 + 0.03);
    expect(Math.max(b.max.z, -b.min.z)).toBeLessThan(0.165 + 0.03);
    expect(b.max.y).toBeLessThan(0.34 + 0.03);
  });
  it('hat Farben und Normalen für jedes Blatt und einen kleineren Kern', () => {
    const c = leaves.getAttribute('color');
    let g = 0;
    for (let i = 0; i < c.count; i++) g += Number(c.getY(i) > c.getX(i) && c.getY(i) > c.getZ(i));
    expect(g).toBe(c.count);
    expect([...leaves.getAttribute('normal').array].every(Number.isFinite)).toBe(true);
    core.computeBoundingBox();
    expect(core.boundingBox!.max.x).toBeLessThan(0.38);
    expect(core.boundingBox!.min.y).toBeCloseTo(0, 6);
  });
});
