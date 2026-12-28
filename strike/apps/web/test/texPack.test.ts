import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TexPacker, installPackedNormals, packFormats, packLater, packModel } from '../src/game/render/texPack';

const DIR = join(__dirname, '../public/assets/textures');

/** Bildgröße aus dem Kopf einer JPEG-Datei */
function jpegSize(file: string): [number, number] {
  const b = readFileSync(file);
  for (let i = 2; i < b.length; ) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error(file);
}
/** ebenso für WebP (verlustbehaftet, mit oder ohne erweiterten Kopf) */
function webpSize(file: string): [number, number] {
  const b = readFileSync(file),
    kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (kind !== 'VP8 ') throw new Error(file);
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}
const sizeOf = (f: string) => (f.endsWith('.webp') ? webpSize(f) : jpegSize(f));

/** Genug WebGL2, um den Ablauf zu prüfen; das Ergebnis der Rechnung selbst ist nur auf einer Grafikkarte zu sehen */
function fakeGl(ext: boolean) {
  const made: object[] = [],
    gone: unknown[] = [],
    levels: [number, number, number, number][] = [],
    formats: number[] = [];
  const names: Record<string, unknown> = {
    getExtension: (n: string) =>
      n === 'EXT_texture_compression_bptc' && ext
        ? { COMPRESSED_RGBA_BPTC_UNORM_EXT: 0x8e8c, COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT: 0x8e8d }
        : n === 'EXT_texture_compression_rgtc' && ext
          ? { COMPRESSED_RED_GREEN_RGTC2_EXT: 0x8dbd }
          : null,
    createTexture: () => (made.push({}), made[made.length - 1]),
    deleteTexture: (t: unknown) => gone.push(t),
    getProgramParameter: () => true,
    texStorage2D: (_t: number, _l: number, f: number) => formats.push(f),
    compressedTexSubImage2D: (_t: number, l: number, _x: number, _y: number, w: number, h: number, _f: number, n: number) => levels.push([l, w, h, n]),
    RGBA32UI: 1,
  };
  const gl = new Proxy(names, { get: (o, k: string) => o[k] ?? (/^[A-Z0-9_]+$/.test(k) ? 0 : () => ({})) }) as unknown as WebGL2RenderingContext;
  return { gl, made, gone, levels, formats };
}
function fakeRenderer(gl: WebGL2RenderingContext) {
  const map = new WeakMap<object, { __webglTexture?: object }>();
  const get = (t: object) => map.get(t) ?? (map.set(t, {}), map.get(t)!);
  const uploads: THREE.Texture[] = [];
  const handles = new Map<unknown, object>();
  const r = {
    getContext: () => gl,
    properties: { get },
    resetState: vi.fn(),
    initTexture: (t: THREE.Texture) => {
      uploads.push(t);
      if (!handles.has(t.source)) handles.set(t.source, { alt: true });
      get(t).__webglTexture = handles.get(t.source);
    },
  };
  return { r: r as unknown as THREE.WebGLRenderer, get, uploads };
}
const picture = (w = 2048, h = w) => {
  const t = new THREE.Texture({ width: w, height: h, complete: true } as unknown as HTMLImageElement);
  t.needsUpdate = true;
  return t;
};

describe('Texturen packen', () => {
  it('braucht beide Formate und eine echte Grafikkarte', () => {
    expect(packFormats(fakeGl(false).gl)).toBeNull();
    expect(packFormats(fakeGl(true).gl)).toEqual({ bc7: 0x8e8c, bc7s: 0x8e8d, bc5: 0x8dbd });
    const { r } = fakeRenderer(fakeGl(true).gl);
    expect(new TexPacker(r, 'ANGLE (NVIDIA GeForce RTX 2070 Direct3D11)').able).toBe(true);
    expect(new TexPacker(r, 'ANGLE (Google, Vulkan 1.3 (SwiftShader Device))').able).toBe(false);
    expect(new TexPacker(fakeRenderer(fakeGl(false).gl).r, 'ANGLE (Apple M1)').able).toBe(false);
  });

  it('ersetzt Farbe und Normale durch alle Stufen in einem Viertel des Speichers und gibt die alten frei', async () => {
    const g = fakeGl(true),
      { r, get } = fakeRenderer(g.gl);
    const col = picture(),
      nrm = picture();
    col.colorSpace = THREE.SRGBColorSpace;
    packLater(col, 'color');
    packLater(nrm, 'normal');
    const p = new TexPacker(r, 'RTX');
    await p.run();
    expect(g.formats.filter((f) => f > 1)).toEqual([0x8e8d, 0x8dbd]);
    expect(g.levels.length).toBe(24); // je 2048 … 1
    expect(g.levels[0]).toEqual([0, 2048, 2048, 2048 * 2048]);
    expect(g.levels[11]).toEqual([11, 1, 1, 16]);
    expect(p.stats.count).toBe(2);
    expect(p.stats.after / p.stats.before).toBeCloseTo(0.25, 3);
    expect(g.gone.filter((t) => (t as { alt?: boolean }).alt).length).toBe(2);
    expect(g.gone).not.toContain(get(col).__webglTexture);
    // zweiter Durchlauf: nichts mehr zu tun, nach dem Freigeben wieder
    await p.run();
    expect(p.stats.count).toBe(2);
    col.dispose();
    await p.run();
    expect(p.stats.count).toBe(3);
  });

  it('stellt Texturobjekte mit demselben Bild gemeinsam um', async () => {
    const g = fakeGl(true),
      { r, get } = fakeRenderer(g.gl);
    const a = picture(512),
      b = a.clone();
    b.needsUpdate = true;
    packLater(a, 'color');
    packLater(b, 'color');
    await new TexPacker(r, 'RTX').run();
    expect(g.levels.filter(([l, w]) => l === 0 && w === 512).length).toBe(1);
    expect(get(a).__webglTexture).toBe(get(b).__webglTexture);
    expect(g.gone).not.toContain(get(a).__webglTexture);
  });

  it('lässt Durchsichtiges, Kleines und noch Ladendes in Ruhe', async () => {
    const g = fakeGl(true),
      { r, uploads } = fakeRenderer(g.gl);
    const glass = picture(),
      leaf = picture(),
      skin = picture(),
      loading = new THREE.Texture();
    const geo = new THREE.BufferGeometry(),
      o = new THREE.Group();
    o.add(
      new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: glass, transparent: true })),
      new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: leaf, alphaTest: 0.5 })),
      new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: skin, roughnessMap: loading, normalMap: picture(64) })),
    );
    packModel(o);
    await new TexPacker(r, 'RTX').run();
    expect(uploads).toContain(skin);
    for (const t of [glass, leaf, loading]) expect(uploads).not.toContain(t);
  });

  it('three.js rechnet die dritte Achse jeder Normale aus', () => {
    expect(THREE.ShaderChunk.normal_fragment_maps).toContain('USE_PACKED_NORMALMAP');
    installPackedNormals();
    expect(THREE.ShaderChunk.normal_fragment_maps).not.toContain('USE_PACKED_NORMALMAP');
    expect(THREE.ShaderChunk.normal_fragment_maps).toMatch(/#if 1\s+mapN = vec3\( mapN\.xy, sqrt/);
  });
});

describe('Auflösung der Flächentexturen', () => {
  const info = JSON.parse(readFileSync(join(DIR, 'textures.json'), 'utf8')) as Record<string, unknown>;
  it('Dateien sind quadratisch, durch vier teilbar und passen zueinander', () => {
    const files = readdirSync(DIR).filter((f) => /_(nrm|nr|arm)\.jpg$|_col\.webp$/.test(f));
    expect(files.length).toBeGreaterThan(60);
    const big = files.filter((f) => {
      const [w, h] = sizeOf(join(DIR, f));
      expect(w, f).toBe(h);
      expect(w % 4, f).toBe(0);
      if (/_nrm|_nr\./.test(f)) expect(sizeOf(join(DIR, f.replace(/_nrm?\.jpg/, '_col.webp')))[0], f).toBe(w);
      return w === 2048;
    });
    expect(big.length).toBeGreaterThan(40);
    expect(Object.keys(info).length).toBeGreaterThan(0);
  });
});

describe('Wettkampf-Profil', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('halbiert 2048er-Bilder und stellt sie wieder her', async () => {
    vi.resetModules();
    const draw = vi.fn(),
      tone: string[] = [];
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: draw, fillRect: () => undefined, set fillStyle(c: string) { tone.push(c); } }) }) });
    const jobs: (() => void)[] = [];
    vi.stubGlobal(
      'Image',
      class {
        width = 0;
        height = 0;
        onload?: () => void;
        set src(url: string) {
          jobs.push(() => ((this.width = this.height = url.includes('klein') ? 1024 : 2048), this.onload?.()));
        }
      },
    );
    const A = await import('../src/game/render/assets');
    A.setTextureDetail(false);
    const big = A.loadTexture('textures/pavement_col.webp', true),
      small = A.loadTexture('klein_col.jpg', true);
    const w = (t: THREE.Texture) => (t.image as { width: number }).width;
    // bis die Bilder da sind: ein Bildpunkt in der mittleren Farbe statt Schwarz
    expect([w(big), w(small)]).toEqual([1, 1]);
    expect(tone[0]).toBe('rgb(127,116,102)');
    const gone = vi.fn();
    big.addEventListener('dispose', gone);
    await vi.waitFor(() => expect(jobs).toHaveLength(2));
    jobs.forEach((j) => j());
    await vi.waitFor(() => expect([w(big), w(small)]).toEqual([1024, 1024]));
    expect(gone).toHaveBeenCalledTimes(1); // neue Größe, neuer Speicherplatz
    expect(draw).toHaveBeenCalledTimes(1);
    A.setTextureDetail(true);
    expect([w(big), w(small)]).toEqual([2048, 1024]);
    A.setTextureDetail(false);
    expect(w(big)).toBe(1024);
  });
});

describe('Kartenwechsel', () => {
  it('packt Bilder einer früheren Map nur, wenn die laufende sie benutzt', async () => {
    const { gl } = fakeGl(true),
      { r } = fakeRenderer(gl);
    const T = await import('../src/game/render/texPack');
    const [old, both, used, always] = [picture(), picture(), picture(), picture()];
    for (const t of [old, both, used]) T.packLater(t, 'color', true);
    T.packLater(always, 'color');
    T.packNewMap();
    T.packWanted(both);
    const under = new THREE.MeshStandardMaterial();
    under.userData.tex = [used];
    const scene = new THREE.Group().add(new THREE.Mesh(new THREE.BufferGeometry(), under));
    const packer = new T.TexPacker(r);
    await packer.run(() => true, scene);
    expect(packer.stats.count).toBe(3);
    T.packWanted(old);
    await packer.run(() => true, scene);
    expect(packer.stats.count).toBe(4);
  });
});
