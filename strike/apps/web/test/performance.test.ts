import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ResolutionPilot } from '../src/game/render/resolutionPilot';
import { RefreshMeter } from '../src/game/refreshRate';
import { lightRangeChunk } from '../src/game/render/lightRange';
import { buildDepthFill, canFill } from '../src/game/render/depthFill';
import { ShadowCache } from '../src/game/render/shadowCache';
import { showAll } from '../src/game/render/warmDraw';
import { findStalls, type FrameNote } from '../src/game/benchmark';

describe('Dynamische Auflösung', () => {
  /** Grafikkarte, deren Zeit mit der Zahl der Bildpunkte wächst; läuft bis zum Gleichgewicht */
  const settle = (full: number, hz: number, native: number, cpu = 3, frames = 4000) => {
    const p = new ResolutionPilot();
    let changes = 0;
    for (let i = 0; i < frames; i++) {
      const gpu = full * p.scale * p.scale;
      const period = 1000 / hz;
      if (p.frame(Math.ceil(Math.max(gpu, cpu) / period) * period, gpu, hz, native)) changes++;
    }
    return { scale: p.scale, gpu: full * p.scale * p.scale, changes };
  };

  it('senkt die Überschärfe, bis ein 144-Hz-Bildschirm jedes Bild bekommt', () => {
    const r = settle(8, 144, 0.8);
    expect(r.gpu).toBeLessThan(1000 / 144);
    expect(r.scale).toBeGreaterThanOrEqual(0.8);
  });
  it('geht für mehr als 60 FPS nicht unter die Bildschirmauflösung', () => {
    expect(settle(14, 144, 0.8).scale).toBeCloseTo(0.8, 5);
  });
  it('geht darunter, wenn sonst 60 FPS nicht zu halten sind', () => {
    const r = settle(40, 144, 0.8);
    expect(r.scale).toBeLessThan(0.8);
    expect(r.gpu).toBeLessThan(1000 / 60);
  });
  it('lässt die Schärfe in Ruhe, wenn der Prozessor bremst', () => {
    expect(settle(4, 144, 0.8, 25).scale).toBe(1);
  });
  it('pendelt nicht', () => {
    for (const full of [5.6, 6, 7, 8, 9, 12, 20, 30]) expect(settle(full, 144, 0.8).changes).toBeLessThanOrEqual(4);
  });
  it('wechselt bei schwankender Last höchstens alle 20 Sekunden wieder nach oben', () => {
    // Blick abwechselnd auf eine schwere und eine leichte Szene, alle 3 Sekunden, 3 Minuten lang bei 144 Hz
    const p = new ResolutionPilot();
    const ups: number[] = [];
    let t = 0;
    for (let i = 0; i < 180 * 144; i++) {
      const full = Math.floor(t / 3000) % 2 ? 4 : 9;
      const before = p.scale;
      if (p.frame(1000 / 144, full * p.scale * p.scale, 144, 0.8) && p.scale > before) ups.push(t);
      t += 1000 / 144;
    }
    for (let i = 1; i < ups.length; i++) expect(ups[i] - ups[i - 1]).toBeGreaterThan(20000);
    expect(ups.length).toBeLessThanOrEqual(5);
  });
  it('hält ohne Messung der Grafikkarte wie bisher etwa 60 FPS', () => {
    const p = new ResolutionPilot();
    for (let i = 0; i < 3000; i++) p.frame(30 * p.scale * p.scale, null, 60, 1);
    expect(30 * p.scale * p.scale).toBeLessThan(19);
  });
});

describe('Bildwiederholrate', () => {
  it('erkennt 144 Hz, auch wenn viele Bilder zwei Takte brauchen', () => {
    const m = new RefreshMeter();
    for (let i = 0; i < 240; i++) m.note((1000 / 144) * (i % 4 === 0 ? 1 : 2));
    expect(m.hz).toBe(144);
  });
  it('bleibt bei 60 Hz auf 60', () => {
    const m = new RefreshMeter();
    for (let i = 0; i < 240; i++) m.note(16.67 * (i % 9 === 0 ? 2 : 1));
    expect(m.hz).toBe(60);
  });
});

describe('Lampen nur in Reichweite', () => {
  it('passt zum Shader-Baustein der verwendeten three.js-Fassung', () => {
    const src = lightRangeChunk(THREE.ShaderChunk.lights_fragment_begin);
    expect(src).toContain('lampReach * lampReach');
    // Spot- und Richtungslichter unverändert
    expect(src.match(/#pragma unroll_loop_start/g)!.length).toBe(THREE.ShaderChunk.lights_fragment_begin.match(/#pragma unroll_loop_start/g)!.length);
  });
});

const wall = (name: string, mat: THREE.Material = new THREE.MeshStandardMaterial()) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  m.name = name;
  m.castShadow = true;
  return m;
};

describe('Tiefe der Mauern vorab', () => {
  it('nimmt nur, was immer und lückenlos zu sehen ist', () => {
    expect(canFill(wall('brushes:concrete'))).toBe(true);
    expect(canFill(wall('static:x'))).toBe(true);
    expect(canFill(wall('tor'))).toBe(false);
    expect(canFill(wall('brushes:glas', new THREE.MeshStandardMaterial({ transparent: true })))).toBe(false);
    expect(canFill(wall('brushes:gitter', new THREE.MeshStandardMaterial({ alphaTest: 0.5 })))).toBe(false);
    // Tücher im Wind: die Tiefe stünde still und risse Löcher in die Wand dahinter
    const cloth = new THREE.MeshStandardMaterial();
    cloth.userData.sways = true;
    expect(canFill(wall('brushes:tuch', cloth))).toBe(false);
    const hidden = wall('brushes:x');
    hidden.visible = false;
    expect(canFill(hidden)).toBe(false);
  });
  it('fasst alles in ein Netz in Weltlage zusammen, gespiegelte Teile mit richtiger Vorderseite', () => {
    const root = new THREE.Group();
    const a = wall('brushes:a');
    a.position.set(5, 0, 0);
    const b = wall('brushes:b');
    b.scale.x = -1;
    root.add(a, b, wall('tor'));
    const f = buildDepthFill(root)!;
    const p = f.geometry.getAttribute('position');
    expect(p.count).toBe(72);
    f.geometry.computeBoundingBox();
    expect(f.geometry.boundingBox!.max.x).toBeCloseTo(5.5);
    // Vorderseiten zeigen nach außen (Rauminhalt über den Umlaufsinn positiv)
    let vol = 0;
    const v = [0, 1, 2].map(() => new THREE.Vector3());
    for (let i = 36; i < 72; i += 3) {
      v.forEach((x, k) => x.fromBufferAttribute(p, i + k));
      vol += v[0].dot(v[1].clone().cross(v[2])) / 6;
    }
    expect(vol).toBeCloseTo(1, 4);
  });
});

describe('Schatten-Zwischenspeicher', () => {
  /** Renderer-Attrappe: hält fest, was gezeichnet und kopiert wird */
  const setup = () => {
    const drawn: string[][] = [];
    const log = { copies: 0, clears: 0 };
    const offset = { state: false, driver: false };
    const sides: Record<string, [THREE.Side | null, boolean]> = {};
    const gl = {
      READ_FRAMEBUFFER: 1, DRAW_FRAMEBUFFER: 2, DEPTH_BUFFER_BIT: 4, NEAREST: 8, POLYGON_OFFSET_FILL: 16,
      blitFramebuffer: () => log.copies++,
      enable: () => (offset.driver = true),
      disable: () => (offset.driver = false),
    };
    const scene = new THREE.Scene(),
      root = new THREE.Group(),
      sun = new THREE.DirectionalLight();
    const r = {
      clear: () => log.clears++,
      getContext: () => gl,
      getRenderTarget: () => null,
      getActiveCubeFace: () => 0,
      getActiveMipmapLevel: () => 0,
      setRenderTarget: () => undefined,
      initRenderTarget: () => undefined,
      properties: { get: () => ({}) },
      state: {
        setScissorTest() {},
        bindFramebuffer() {},
        buffers: { depth: { setMask() {} } },
        setPolygonOffset: (on: boolean) => (offset.state = offset.driver = on),
        disable: () => offset.state && (offset.state = offset.driver = false),
      },
      shadowMap: {
        enabled: true,
        autoUpdate: true,
        needsUpdate: false,
        render(_l: unknown, s: THREE.Object3D) {
          sun.shadow.map ??= Object.assign(new THREE.WebGLRenderTarget(64, 64), { depthTexture: new THREE.DepthTexture(64, 64, THREE.UnsignedIntType) }) as never;
          r.clear();
          const l: string[] = [];
          s.traverseVisible((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || !o.castShadow) return;
            l.push(o.name);
            sides[o.name] = [(m.material as THREE.Material).shadowSide, offset.driver];
          });
          drawn.push(l.sort());
        },
      },
    };
    scene.add(root);
    const door = wall('tor'),
      house = wall('haus'),
      player = wall('spieler');
    root.add(house, door);
    scene.add(player);
    const cache = new ShadowCache(r as unknown as THREE.WebGLRenderer, scene, root, sun);
    const frame = () => {
      scene.updateMatrixWorld();
      drawn.length = 0;
      (r.shadowMap.render as (...a: unknown[]) => void)([sun], scene, new THREE.PerspectiveCamera());
    };
    return { cache, frame, drawn, log, door, house, player, r, sides, offset };
  };

  it('zeichnet Festes einmal und danach nur noch Bewegliches', () => {
    const t = setup();
    t.frame();
    expect(t.drawn).toEqual([['haus', 'tor'], ['spieler']]);
    t.frame();
    t.frame();
    expect(t.drawn).toEqual([['spieler']]);
    expect(t.cache.rebuilds).toBe(1);
    expect(t.log.clears).toBe(1); // nur beim Erneuern geleert
  });
  it('ein Tor, das aufgeht, wirft weiter an der richtigen Stelle Schatten', () => {
    const t = setup();
    t.frame();
    t.door.position.y = 2;
    t.frame();
    expect(t.drawn).toEqual([['haus'], ['spieler', 'tor']]);
    t.door.position.y = 3;
    t.frame();
    expect(t.drawn).toEqual([['spieler', 'tor']]);
    expect(t.cache.rebuilds).toBe(2);
  });
  it('Ausgeblendetes verschwindet auch aus dem Schatten', () => {
    const t = setup();
    t.frame();
    t.house.visible = false;
    t.frame();
    expect(t.drawn).toEqual([['tor'], ['spieler']]);
  });
  it('Mauern werfen Schatten mit der Außenseite: kein Sonnenstreifen an den Raumkanten', () => {
    const t = setup();
    t.frame();
    expect(t.sides.haus).toEqual([THREE.DoubleSide, true]); // Außen- und Innenseite, nach Neigung versetzt
    expect(t.sides.spieler).toEqual([null, false]); // Bewegliches wie bisher
    expect((t.house.material as THREE.Material).shadowSide).toBeNull();
    expect(t.offset).toEqual({ state: false, driver: false });
  });
  it('gibt den Renderer beim Verlassen unverändert zurück', () => {
    const t = setup();
    t.frame();
    t.cache.dispose();
    expect(t.house.castShadow && t.door.castShadow).toBe(true);
    t.frame();
    expect(t.drawn).toEqual([['haus', 'spieler', 'tor']]);
  });
});

describe('Alles einmal zeichnen', () => {
  it('blendet Verstecktes ein und stellt den alten Zustand genau wieder her', () => {
    const s = new THREE.Scene();
    const g = new THREE.Group();
    g.visible = false;
    const m = wall('x');
    m.visible = false;
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 3);
    im.count = 0;
    im.frustumCulled = false;
    const lamp = new THREE.PointLight();
    lamp.visible = false;
    g.add(m, im);
    s.add(g, lamp);
    const back = showAll(s);
    expect([g.visible, m.visible, m.frustumCulled, im.count, lamp.visible]).toEqual([true, true, false, 1, false]);
    back();
    expect([g.visible, m.visible, m.frustumCulled, im.count, im.frustumCulled]).toEqual([false, false, true, 0, false]);
  });
});

describe('Aussetzer einordnen', () => {
  const n = (o: Partial<FrameNote> = {}): FrameNote => ({ cpu: 3, sim: 0.3, draw: 2, gpu: 5, programs: 60, textures: 200, geometries: 300, heap: 1e8, ...o });
  it('findet Zeitpunkt und Ursache', () => {
    const frames = Array(200).fill(7) as number[];
    const notes = frames.map(() => n());
    frames[100] = 90;
    notes[99] = n({ cpu: 80, draw: 78, programs: 62 });
    for (let i = 100; i < 200; i++) notes[i] = n({ programs: 62 });
    const s = findStalls(frames, notes);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ ms: 90, at: 0.8 });
    expect(s[0].why).toContain('Zeichnen 78 ms');
    expect(s[0].why).toContain('2 neue Shader');
  });
  it('meldet nichts, wenn alles gleichmäßig läuft', () => {
    expect(findStalls(Array(100).fill(14), Array(100).fill(n()))).toEqual([]);
  });
});
