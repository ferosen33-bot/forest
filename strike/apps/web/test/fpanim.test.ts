import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WEAPONS, canReload, reloadSeconds } from '@strike/shared';
import { ARM_JOINTS, FpPlayer, cycleTime, fpData, reloadFrame, reloadPlan, samplePose, shotFrame, stillFrame, turnHands, type Clip } from '../src/game/render/fpanim';
import { initFpHands, FpHands } from '../src/game/render/fphands';
import { placeInView, verticalFov } from '../src/game/render/viewmodel';
import { armDrop, lookFrame, lookOf, track } from '../src/game/render/acting';
import { loadWeapon, readModel } from './weaponFile';

const all = WEAPONS.filter((w) => w.id !== 'claws');
const guns = all.filter((w) => canReload(w));
const models: Record<string, THREE.Group> = {};

beforeAll(async () => {
  await Promise.all(all.map(async (w) => (models[w.id] = await loadWeapon(w.id))));
  initFpHands((await readModel('characters/fphands')).scene);
});

/** Spieler mit Armen, Waffe und Teilen wie in der Ego-Ansicht */
function setup(id: string) {
  const P = new FpPlayer(fpData(id)!), hands = new FpHands('raven', new THREE.MeshBasicMaterial());
  const gun = models[id].clone(true), rig = new THREE.Group();
  rig.add(hands.object, gun);
  const parts = P.d.meta.parts.map((n) => gun.getObjectByName(n) ?? null);
  const at = (j: string) => hands.bones[ARM_JOINTS.indexOf(j)].getWorldPosition(new THREE.Vector3());
  const show = (frame: number) => {
    P.update(1, stillFrame(`${Math.random()}`, frame, 0));
    P.apply(hands.bones, gun, parts);
    rig.updateMatrixWorld(true);
  };
  return { P, m: P.d.meta, hands, gun, parts, rig, at, show };
}

describe('Bewegungen der Ego-Ansicht', () => {
  it('jede Waffe hat vollständige Daten: Ruhe, Ziehen und je nach Art Schuss, Nachladen, Schlag oder Wurf', () => {
    for (const w of all) {
      const d = fpData(w.id)!;
      expect(d, w.id).toBeTruthy();
      expect(d.data.length, w.id).toBe(d.meta.frames * d.meta.stride);
      const need: Clip[] = w.category === 'knife' ? ['slash', 'slash2', 'stab'] : w.category === 'grenade' ? ['hold', 'throw'] : ['fire', ...((w.category === 'shotgun' ? ['start', 'shell', 'end'] : ['reload']) as Clip[])];
      for (const c of ['idle', 'draw', ...need] as Clip[]) expect(d.meta.clips[c], `${w.id} ${c}`).toBeTruthy();
      for (const [c, [a, b]] of Object.entries(d.meta.clips)) expect(a >= 0 && b >= a && b < d.meta.frames, `${w.id} ${c}`).toBe(true);
    }
  });

  it('alle beweglichen Teile gibt es im Modell', () => {
    for (const w of all) {
      const { parts, m } = setup(w.id);
      m.parts.forEach((n, i) => expect(parts[i], `${w.id} ${n}`).toBeTruthy());
    }
  });

  it('Größe: die Waffe ist im Bild genau so lang wie eingestellt und liegt in der rechten Hand', () => {
    for (const w of guns) {
      const { m, show, at, gun } = setup(w.id);
      expect(Math.abs((m.len * m.unit) / w.visual.length - 1), w.id).toBeLessThan(0.02);
      show(m.clips.idle![0]);
      // Ursprung der Waffe = Griff; Mittelfinger liegt höchstens 6 cm daneben
      const d = at('R_middle1').distanceTo(gun.getWorldPosition(new THREE.Vector3())) * m.unit;
      expect(d, w.id).toBeLessThan(0.075);
    }
  });

  it('nichts springt: von Bild zu Bild bewegen sich Hände und Waffe höchstens 25 cm (Schläge und Würfe 50 cm)', () => {
    for (const w of all) {
      const { m, show, at, gun } = setup(w.id);
      for (const [c, [a, b]] of Object.entries(m.clips)) {
        const max = /slash|stab|throw/.test(c) ? 0.5 : 0.25;
        let last: THREE.Vector3[] | null = null;
        for (let f = a; f <= b; f++) {
          show(f);
          const now = [at('R_wrist'), at('L_wrist'), gun.getWorldPosition(new THREE.Vector3())];
          if (last) now.forEach((p, i) => expect(p.distanceTo(last![i]) * m.unit, `${w.id} ${c} Bild ${f} ${i}`).toBeLessThan(max));
          last = now;
        }
      }
    }
  });

  it('Nachladen beginnt und endet in der Ruhehaltung', () => {
    for (const w of guns) {
      const { P, m, show, at } = setup(w.id);
      show(m.clips.idle![0]);
      const rest = [at('R_wrist'), at('L_wrist')];
      for (const empty of [true, false])
        for (const r of [0, 1]) {
          const len = reloadSeconds(w, empty, w.magSize);
          // die Bewegung schwingt nach dem Ende der Sperre noch kurz aus
          show(reloadFrame(P.d, w, r ? len + 0.1 : 0, empty, w.magSize)?.frame ?? m.clips.idle![0]);
          [at('R_wrist'), at('L_wrist')].forEach((p, i) => expect(p.distanceTo(rest[i]) * m.unit, `${w.id} leer=${empty} r=${r} Hand ${i}`).toBeLessThan(0.06));
        }
    }
  });
});

describe('Skins auf den Modellen', () => {
  it('jede Waffe kennt ihre Grundhelligkeit; Linsen sind eigenes Glas', async () => {
    for (const w of all) {
      if (w.category === 'grenade') continue;
      const { json } = await readModel(`weapons/${w.id}`);
      expect(json.asset.extras.tone, w.id).toBeGreaterThan(0.001);
      expect(json.asset.extras.tone, w.id).toBeLessThan(0.3);
      if (['scout', 'awm', 'marksman'].includes(w.id)) expect(json.materials.map((m: { name: string }) => m.name), w.id).toContain('lens');
    }
  });
});

describe('Ablauf für Ton und Anzeige', () => {
  it('Zeiten liegen in der richtigen Reihenfolge; Schrotflinten laden Patrone für Patrone', () => {
    for (const w of guns)
      for (const empty of [true, false])
        for (const n of [1, w.magSize]) {
          const p = reloadPlan(w, empty, n), len = reloadSeconds(w, empty, n), t = [p.open ?? 0, p.out ?? 0, ...p.in, p.close ?? 0, p.bolt ?? len].filter(Boolean);
          for (let i = 1; i < t.length; i++) if (t[i] && t[i - 1]) expect(t[i], `${w.id} ${JSON.stringify(p)}`).toBeGreaterThan(t[i - 1]);
          expect(p.in.length, w.id).toBe(w.category === 'shotgun' ? n : 1);
          expect(Math.max(...p.in, p.bolt ?? 0), w.id).toBeLessThan(len);
        }
  });

  it('Schuss und Repetieren sind vor dem nächsten Schuss fertig; der Verschluss klackt dazwischen', () => {
    for (const w of guns) {
      const d = fpData(w.id)!;
      expect(shotFrame(d, 0, w.fireInterval, false)!.key).toBe('fire');
      if (!d.meta.clips.cycle) {
        expect(cycleTime(w.id, w.fireInterval), w.id).toBeNull();
        continue;
      }
      expect(shotFrame(d, w.fireInterval, w.fireInterval, false), w.id).toBeNull();
      const t = cycleTime(w.id, w.fireInterval)!;
      expect(t, w.id).toBeGreaterThan(0.1);
      expect(t, w.id).toBeLessThan(w.fireInterval);
      // letzter Schuss: nicht repetieren, gleich nachladen
      expect(shotFrame(d, w.fireInterval * 0.6, w.fireInterval, true), w.id).toBeNull();
    }
    expect(['awm', 'scout', 'breacher'].every((id) => fpData(id)!.meta.clips.cycle)).toBe(true);
  });

  it('Bastion: Deckel auf, leerer Kasten ab, neuer Gurt hinein, Deckel zu – in dieser Reihenfolge', () => {
    const { P, m, show, parts } = setup('bastion');
    const belt = Array.from({ length: 9 }, (_, i) => parts[m.parts.indexOf(`bullet${i}`)]!), lid = parts[m.parts.indexOf('lid')]!, box = parts[m.parts.indexOf('mag')]!;
    for (const b of belt) expect(b).toBeTruthy();
    const w = guns.find((x) => x.id === 'bastion')!, plan = reloadPlan(w, true, w.magSize);
    expect(plan.close).toBeGreaterThan(plan.in[0]);
    expect(plan.close).toBeLessThan(plan.bolt!);
    show(m.clips.idle![0]);
    const rest = { lid: lid.quaternion.clone(), box: box.position.clone(), belt: belt.map((b) => b.position.clone()) };
    const at = (t: number) => {
      show(reloadFrame(P.d, w, t, true, w.magSize)?.frame ?? m.clips.idle![0]);
      return { lid: lid.quaternion.angleTo(rest.lid), box: box.position.distanceTo(rest.box), belt: Math.max(...belt.map((b, i) => b.position.distanceTo(rest.belt[i]))) };
    };
    expect(at(plan.open! * 0.5).lid).toBeLessThan(0.1);
    const open = at((plan.out! + plan.in[0]) / 2);
    expect(open.lid).toBeGreaterThan(1);
    expect(open.box).toBeGreaterThan(0.1);
    const end = at(reloadSeconds(w, true, w.magSize) + 1);
    expect(end.lid).toBeLessThan(0.02);
    expect(end.box).toBeLessThan(0.01);
    expect(end.belt).toBeLessThan(0.01);
  });
});

describe('Waffe ansehen', () => {
  const PI2 = new THREE.Matrix4().makeRotationY(Math.PI);
  it('Hände bleiben am Griff, Schultern unten; danach ist alles wieder wie vorher', () => {
    for (const w of guns) {
      const { m, show, at, gun, hands, rig } = setup(w.id);
      show(m.clips.idle![0]);
      const rel = (j: string) => gun.worldToLocal(at(j));
      const before = [rel('R_wrist'), rel('L_wrist')], sh = at('L_arm').y, low = [at('R_wrist'), at('L_wrist')];
      for (const x of [0.2, 0.42, 0.62, 0.82]) {
        show(m.clips.idle![0]);
        const L = lookOf(fpData(w.id), w),
          [rx, ry, rz, px, py, pz] = track(L.view, x * L.len);
        const T = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(px / m.unit, py / m.unit, pz / m.unit);
        turnHands(hands.bones, gun, T.premultiply(PI2).multiply(PI2), 'both', armDrop(w.category, [0, 0, 0, 0, 0, pz]));
        rig.updateMatrixWorld(true);
        [rel('R_wrist'), rel('L_wrist')].forEach((p, i) => expect(p.distanceTo(before[i]) * w.visual.length, `${w.id} ${x} Hand ${i}`).toBeLessThan(0.002));
        expect(at('L_arm').y, w.id).toBeLessThan(sh);
      }
      show(m.clips.idle![0]);
      [at('R_wrist'), at('L_wrist')].forEach((p, i) => expect(p.distanceTo(low[i])).toBeLessThan(1e-3));
    }
  });
});

/** Anteil des Bildes (16:9, Sichtfeld 68), den Waffe und Hände verdecken: alle Dreiecke auf ein Raster gezeichnet */
function covered(rig: THREE.Object3D): number {
  const W = 128, H = 72, grid = new Uint8Array(W * H), cam = new THREE.PerspectiveCamera(verticalFov(68), W / H, 0.01, 10), v = new THREE.Vector3();
  rig.updateMatrixWorld(true);
  rig.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry, n = g.getAttribute('position').count, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      const z = -v.z;
      v.applyMatrix4(cam.projectionMatrix);
      p.set([(v.x * 0.5 + 0.5) * W, (v.y * 0.5 + 0.5) * H, z], i * 3);
    }
    const idx = g.index;
    for (let t = 0; t < (idx?.count ?? n); t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => (idx ? idx.getX(t + k) : t + k) * 3);
      if (Math.min(p[a + 2], p[b + 2], p[c + 2]) < 0.01) continue;
      const [ax, ay, bx, by, cx, cy] = [p[a], p[a + 1], p[b], p[b + 1], p[c], p[c + 1]], area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (!area) continue;
      for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y < Math.min(H, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x < Math.min(W, Math.max(ax, bx, cx)); x++) {
        const u = ((bx - x - 0.5) * (cy - y - 0.5) - (by - y - 0.5) * (cx - x - 0.5)) / area, w = ((cx - x - 0.5) * (ay - y - 0.5) - (cy - y - 0.5) * (ax - x - 0.5)) / area;
        if (u >= 0 && w >= 0 && u + w <= 1) grid[y * W + x] = 1;
      }
    }
  });
  return grid.reduce((a, b) => a + b, 0) / grid.length;
}

describe('Waffe ansehen: freie Sicht', () => {
  it('keine Waffe verdeckt beim Ansehen mehr als ein Viertel des Bildes', () => {
    const worst: Record<string, number> = {};
    for (const w of all.filter((q) => q.category !== 'grenade')) {
      const { m, show, gun, hands, rig } = setup(w.id);
      const pivot = placeInView(rig, w, m).add(new THREE.Vector3(0, 0, 0.12));
      gun.scale.setScalar(m.len / (models[w.id].userData.length as number));
      const L = lookOf(fpData(w.id), w);
      for (let x = 0.04; x < 0.97; x += 0.08) {
        show(lookFrame(fpData(w.id)!, L, x * L.len)?.frame ?? m.clips.idle![0]);
        const [rx, ry, rz, px, py, pz] = track(L.view, x * L.len);
        const T = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(px, py, pz);
        T.premultiply(new THREE.Matrix4().makeTranslation(pivot)).multiply(new THREE.Matrix4().makeTranslation(pivot.clone().negate()));
        rig.updateMatrix();
        turnHands(hands.bones, gun, T.premultiply(rig.matrix.clone().invert()).multiply(rig.matrix), 'both', armDrop(w.category, [0, 0, 0, 0, 0, pz]));
        worst[w.id] = Math.max(worst[w.id] ?? 0, covered(rig));
      }
    }
    for (const [id, k] of Object.entries(worst)) expect(k, `${id}: ${JSON.stringify(worst)}`).toBeLessThan(0.25);
  });
});

describe('Sichtfeld der Waffe', () => {
  it('68 bedeutet wie in CS waagerecht bei 4:3, also 54 Grad senkrecht', () => {
    expect(verticalFov(68)).toBeCloseTo(53.7, 1);
    expect(verticalFov(54)).toBeLessThan(verticalFov(68));
  });
});

describe('Mischen von Haltungen', () => {
  it('Zwischenbilder haben gültige Drehungen; Überblenden startet bei der gezeigten Haltung', () => {
    const d = fpData('ak')!, o = new Float32Array(d.meta.stride);
    samplePose(d, 20.4, o);
    for (let i = 0; i < ARM_JOINTS.length * 4; i += 4) expect(Math.hypot(o[i], o[i + 1], o[i + 2], o[i + 3])).toBeCloseTo(1, 3);
    const P = new FpPlayer(d);
    P.update(0.016, stillFrame('a', 0, 0));
    const a = P.pose.slice();
    P.update(0.001, stillFrame('b', 40, 0.2));
    // Lose Teile (Magazin) wechseln sofort; bei Drehungen sind q und -q dieselbe
    const parts = d.meta.parts.length * 7;
    for (let i = 0; i < a.length; i++) if (i < 165 || i >= 165 + parts) expect(Math.min(Math.abs(P.pose[i] - a[i]), Math.abs(P.pose[i] + a[i])), `${i}`).toBeLessThan(0.2);
  });
});
