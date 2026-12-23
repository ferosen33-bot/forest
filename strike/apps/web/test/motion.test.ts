import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BTN, WEAPONS, WEAPON_BY_ID, canReload, reloadSeconds, type WeaponSlot } from '@strike/shared';
import { SoftClock, clipFrame, fpData, reloadPlan, samplePose } from '../src/game/render/fpanim';
import { loadAll, rig, type Sample } from './vmRig';

/** Flüssigkeit der Ego-Ansicht: echte Waffenlogik (64 Ticks/s), Bilder mit 60, 144 und 240 Hz */
beforeAll(loadAll);

const all = WEAPONS.filter((w) => w.id !== 'claws');
type Rig = Awaited<ReturnType<typeof rig>>;
const hold = (r: Rig, buttons: number, s: number) => {
  (r.cmd as { buttons: number }).buttons = buttons;
  r.run(s);
  (r.cmd as { buttons: number }).buttons = 0;
};
/** Waffe in der Hand; `mag` Patronen */
async function ready(id: string, fps: number, mag?: number) {
  const r = await rig(fps, 0.05), slot = r.give(id, mag);
  if (slot === 3) r.give('p9');
  r.gun.active = (slot === 3 ? 2 : 3) as WeaponSlot;
  r.run(0.3);
  r.press(slot);
  return { r, slot };
}
/** Anteil der Bilder, in denen ein Punkt stehen bleibt, obwohl er davor und danach unterwegs ist; größter Tempowechsel (m/s) */
function judge(s: Sample[], points = ['gun', 'L_wrist', 'R_wrist', 'mag']) {
  let still = 0, jerk = 0, at = '';
  for (const k of points) {
    const v: THREE.Vector3[] = [];
    for (let i = 1; i < s.length; i++) if (s[i].p[k] && s[i - 1].p[k]) v.push(s[i].p[k].clone().sub(s[i - 1].p[k]).divideScalar(s[i].t - s[i - 1].t));
    const l = v.map((x) => x.length());
    let moving = 0, stuck = 0;
    for (let i = 2; i < v.length - 2; i++) {
      const near = (l[i - 2] + l[i - 1] + l[i + 1] + l[i + 2]) / 4;
      if (near > 0.05) {
        moving++;
        // (Umkehrpunkte zählen nicht: davor und danach geht es in dieselbe Richtung)
        if (l[i] < near * 0.15 && v[i - 1].dot(v[i + 1]) > 0) stuck++;
      }
    }
    for (let i = 1; i < v.length; i++) {
      const j = v[i].distanceTo(v[i - 1]);
      if (j > jerk) (jerk = j), (at = `${k} ${s[i].key} ${(s[i].t - s[0].t).toFixed(2)} s`);
    }
    if (moving > 20) still = Math.max(still, stuck / moving);
  }
  return { still, jerk, at };
}

describe('Ziehen und Nachladen laufen flüssig', () => {
  for (const fps of [60, 144, 240])
    it(`${fps} Hz: nichts stockt, nichts springt`, async () => {
      for (const w of all) {
        const { r, slot } = await ready(w.id, fps, Math.max(1, w.magSize >> 1));
        const check = (what: string) => {
          const q = judge(r.out);
          expect(q.still, `${w.id} ${what}: stehende Bilder`).toBeLessThan(0.05);
          // Bei 60 Hz liegen zwischen zwei Bildern 17 ms, da ist derselbe Schwung ein größerer Schritt
          expect(q.jerk, `${w.id} ${what}: ${q.at}`).toBeLessThan(fps < 100 ? 3.6 : 2.6);
          r.out.length = 0;
        };
        r.run(0.02);
        r.out.length = 0;
        r.run(w.drawTime + 0.5);
        check('ziehen');
        if (canReload(w))
          for (const empty of [false, true]) {
            r.gun.slots[slot as 1]!.mag = empty ? 0 : w.magSize >> 1;
            r.run(0.3);
            r.out.length = 0;
            hold(r, BTN.RELOAD, 0.03);
            expect(r.gun.reloadEnd, w.id).toBeGreaterThan(0);
            r.run(reloadSeconds(w, empty, r.gun.loads) + 0.5);
            expect(r.gun.slots[slot as 1]!.mag, w.id).toBe(w.magSize);
            check(empty ? 'nachladen (leer)' : 'nachladen');
          }
      }
    }, 60000);

  it('beim Wechseln ist die neue Waffe im ersten Bild noch unterhalb des Bildrands', async () => {
    for (const w of all) {
      const { r } = await ready(w.id, 144);
      while (!r.X.player || r.vm['def' as never] !== WEAPON_BY_ID[w.id]) r.run(0.001);
      const f = Math.tan((r.vm.camera.fov * Math.PI) / 360), first = r.out.at(-1)!;
      for (const k of ['muzzle', 'gun', 'R_wrist', 'R_point3']) {
        const p = first.p[k];
        if (p && p.z < -0.05) expect(p.y / (-p.z * f), `${w.id} ${k}`).toBeLessThan(-0.95);
      }
    }
  });

  it('Schuss gleich nach dem Nachladen oder Ziehen, schneller Wechsel: keine Haltung springt', async () => {
    for (const id of ['ak', 'p9', 'awm', 'breacher']) {
      const w = WEAPON_BY_ID[id], { r, slot } = await ready(id, 144, 1);
      r.run(w.drawTime + 0.03);
      r.out.length = 0;
      hold(r, BTN.ATTACK, 0.05); // Ziehen läuft noch aus
      r.run(w.fireInterval * 0.5);
      hold(r, BTN.RELOAD, 0.05);
      // Schrotflinte: mitten im Laden abdrücken; sonst sofort, wenn die Waffe wieder schießen darf
      if (w.shells) r.run(w.shells.start + 1.3 * w.shells.each);
      else while (r.gun.reloadEnd > 0) r.run(0.004);
      hold(r, BTN.ATTACK, 0.05);
      expect(r.gun.reloadEnd, id).toBe(0);
      r.run(0.6);
      for (let i = 1; i < r.out.length; i++)
        for (const k of ['gun', 'R_wrist', 'L_wrist']) expect(r.out[i].p[k].distanceTo(r.out[i - 1].p[k]), `${id} ${k} ${r.out[i].key}`).toBeLessThan(0.075);
      r.press(3);
      r.run(0.05);
      r.press(slot);
      r.run(w.drawTime + 0.4);
      expect(r.X.player.key, id).toMatch(/still|idle/);
    }
  });
});

describe('Bausteine der Wiedergabe', () => {
  it('SoftClock läuft mit den Bildern statt mit den Ticks und erkennt einen neuen Anfang', () => {
    const c = new SoftClock(), dt = 1 / 144;
    expect(c.follow(dt, 0)).toBe(true);
    let last = c.t;
    for (let i = 1; i < 300; i++) {
      // Spiellogik: 64 Schritte je Sekunde
      const fresh = c.follow(dt, Math.floor(i * dt * 64) / 64);
      expect(fresh).toBe(false);
      expect(c.t - last).toBeGreaterThan(dt * 0.6);
      expect(c.t - last).toBeLessThan(dt * 1.4);
      expect(Math.abs(c.t - i * dt)).toBeLessThan(0.02);
      last = c.t;
    }
    expect(c.follow(dt, 0)).toBe(true);
    expect(c.t).toBe(0);
  });

  it('zwischen den gespeicherten Bildern gibt es keine Knicke', () => {
    const d = fpData('ak')!, [a, b] = d.meta.clips.draw!, n = 8;
    const at = (f: number) => {
      const o = new Float32Array(d.meta.stride);
      samplePose(d, f, o, [a, b]);
      return o;
    };
    // größter Tempowechsel an den gespeicherten Bildern im Vergleich zu gerader Verbindung
    let soft = 0, hard = 0;
    for (let f = a + 1; f < b; f++) {
      const h = 1 / n, [p, q, r] = [at(f - h), at(f), at(f + h)], [P, R] = [at(f - 1), at(f + 1)];
      for (let c = 152; c < 161; c++) {
        soft = Math.max(soft, Math.abs((r[c] - 2 * q[c] + p[c]) / h));
        hard = Math.max(hard, Math.abs(R[c] - 2 * q[c] + P[c]));
      }
    }
    expect(soft).toBeLessThan(hard * 0.5);
  });

  it('lose Teile fliegen nicht durch die Waffe, sondern wechseln verdeckt den Platz', () => {
    const w = WEAPON_BY_ID.magnum, d = fpData('magnum')!, m = d.meta, j = m.parts.indexOf('bullet1');
    const o = 38 * 4 + 13 + j * 7, len = reloadSeconds(w, true, 6);
    const pose = new Float32Array(m.stride), way: number[] = [];
    let last: THREE.Vector3 | null = null;
    for (let t = 0; t < len; t += 1 / 240) {
      const f = clipFrame(m, 'reload', t, len, 0);
      samplePose(d, f.frame, pose, f.range);
      const p = new THREE.Vector3().fromArray(pose, o);
      if (last) way.push(p.distanceTo(last));
      last = p;
    }
    // genau ein Platzwechsel, sonst nur kurze Wege je Bild
    expect(way.filter((x) => x > 0.3)).toHaveLength(1);
    expect(way.filter((x) => x > 0.12 && x <= 0.3)).toHaveLength(0);
    expect(reloadPlan(w, true, 6).in[0]).toBeLessThan(len);
  });
});
