import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { figure, loadFigures } from './figure';

beforeAll(loadFigures, 30000);

const DEG = 180 / Math.PI;
const range = (a: number[]) => Math.max(...a) - Math.min(...a);

/** Zwei Laufzyklen beobachten: Brust, Ellbogen, Streckung der Arme, Knick im Handgelenk (Grad) */
function watch(weapon: string, vx: number, vz: number, over = {}) {
  const f = figure(weapon, { vx, vz, ...over });
  f.run(1.2);
  const chest = { yaw: [] as number[], pitch: [] as number[], roll: [] as number[] };
  const el = { l: [] as number[], r: [] as number[] },
    reach = { l: [] as number[], r: [] as number[] },
    wrist = { l: [] as number[], r: [] as number[] };
  const fwd = new THREE.Vector3(),
    up = new THREE.Vector3(),
    right = new THREE.Vector3();
  const rest = figure(weapon, {}).bone('spine_03').getWorldQuaternion(new THREE.Quaternion()).invert();
  const q = new THREE.Quaternion();
  f.run(1.5, () => {
    // Drehung der Brust gegenüber dem Stand
    f.bone('spine_03').getWorldQuaternion(q).multiply(rest);
    fwd.set(0, 0, -1).applyQuaternion(q);
    up.set(0, 1, 0).applyQuaternion(q);
    right.set(1, 0, 0).applyQuaternion(q);
    chest.yaw.push(Math.atan2(-fwd.x, -fwd.z) * DEG);
    chest.pitch.push(Math.asin(fwd.y) * DEG);
    chest.roll.push(Math.asin(right.y) * DEG);
    for (const s of ['l', 'r'] as const) {
      const a = f.at(`upperarm_${s}`),
        b = f.at(`lowerarm_${s}`),
        c = f.at(`hand_${s}`);
      el[s].push(a.clone().sub(b).angleTo(c.clone().sub(b)) * DEG);
      reach[s].push(a.distanceTo(c) / (a.distanceTo(b) + b.distanceTo(c)));
      const h = new THREE.Vector3(0, 1, 0).applyQuaternion(f.bone(`hand_${s}`).getWorldQuaternion(q));
      wrist[s].push(c.sub(b).angleTo(h) * DEG);
    }
  });
  return { chest, el, reach, wrist };
}

const RUNS = [['steht', 0, 0, {}], ['geht', 0, -1.8, {}], ['rennt', 0, -5.4, {}], ['seitwärts', 4.5, 0, {}], ['links', -4.5, 0, {}], ['rückwärts', 0, 4, {}], ['geduckt', 0, -1.6, { duck: 1 }]] as const;

describe('Arme beim Laufen', () => {
  it.each(['ak', 'p9', 'knife'])('%s: Brust ruhig, Arme weder durchgestreckt noch zusammengeklappt', (w) => {
    const g = (a: number[]) => `${Math.min(...a).toFixed(0)}..${Math.max(...a).toFixed(0)}`;
    const free = w === 'knife', gun = w === 'ak', pistol = w === 'p9';
    for (const [n, x, z, o] of RUNS) {
      const m = watch(w, x, z, o);
      const text = `${w} ${n}: Brust ${g(m.chest.yaw)} / ${g(m.chest.pitch)} / ${g(m.chest.roll)} | Ellbogen L ${g(m.el.l)} R ${g(m.el.r)} | Streckung L ${Math.max(...m.reach.l).toFixed(2)} R ${Math.max(...m.reach.r).toFixed(2)} | Handgelenk L ${g(m.wrist.l)} R ${g(m.wrist.r)}`;
      if (process.env.MESSEN) console.log(text);
      // vor der Änderung drehte sich die Brust beim Rennen um 85 Grad je Laufzyklus hin und her
      expect(range(m.chest.yaw), text).toBeLessThan(free ? 30 : 16);
      // gesenktes Gewehr: Die Brust dreht sich aus dem Anschlag nach vorn und schwingt um diese Mitte
      const mid = gun && n === 'rennt' ? (Math.max(...m.chest.yaw) + Math.min(...m.chest.yaw)) / 2 : 0;
      expect(Math.abs(mid), text).toBeLessThan(22);
      expect(Math.max(...m.chest.yaw.map((v) => Math.abs(v - mid))), text).toBeLessThan(free ? 18 : 12);
      expect(range(m.chest.pitch), text).toBeLessThan(6);
      expect(range(m.chest.roll), text).toBeLessThan(8);
      // Ellbogen der Schusshand: vorher 16 bis 93 Grad mit dem Gewehr, 47 bis 175 mit der Pistole
      // (die Pistole wird mit fast gestrecktem Arm gehalten, da ändert schon 1 cm den Winkel stark)
      expect(range(m.el.r), text).toBeLessThan(free || pistol ? 32 : 22);
      expect(Math.min(...m.el.r), text).toBeGreaterThan(55);
      expect(Math.max(...m.reach.r), text).toBeLessThan(0.985);
      expect(Math.max(...m.reach.l), text).toBeLessThan(0.99);
      if (gun) expect(Math.max(...m.wrist.r), text).toBeLessThan(60);
    }
  });

  it('beim Rennen schwingt die Brust mit den Schritten, mit dem Gewehr im Anschlag viel weniger als gesenkt', () => {
    const free = range(watch('knife', 0, -5.4).chest.yaw), low = range(watch('ak', 0, -5.4).chest.yaw), gun = range(watch('ak', 0, -5.4, { firing: true }).chest.yaw);
    expect(free).toBeGreaterThan(12);
    expect(gun).toBeGreaterThan(4);
    expect(free).toBeGreaterThan(gun * 1.3);
    expect(low).toBeGreaterThan(gun * 1.3);
  });
});
