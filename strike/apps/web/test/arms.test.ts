import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { figure, loadFigures } from './figure';

vi.mock('../src/game/render/weaponModels', async (orig) => ({ ...(await orig<object>()), buildWeaponModel: () => new THREE.Group() }));
beforeAll(loadFigures, 30000);

type Fig = ReturnType<typeof figure>;

/** Umfang des Arms an einer Stelle: mittlerer Abstand der Haut von der Knochenachse, posiert geteilt durch Ruhelage */
function girth(f: Fig, from: string, to: string, at: number) {
  let mesh: THREE.SkinnedMesh | null = null;
  f.c.root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh && (!mesh || m.geometry.getAttribute('position').count > mesh.geometry.getAttribute('position').count)) mesh = m;
  });
  const m = mesh!,
    { bones, boneInverses } = m.skeleton;
  const rest = (n: string) => new THREE.Vector3().setFromMatrixPosition(boneInverses[bones.findIndex((b) => b.name === n)].clone().invert());
  const a = rest(from),
    b = rest(to),
    A = f.at(from),
    B = f.at(to);
  const d = b.clone().sub(a),
    D = B.clone().sub(A);
  const L = d.length(),
    W = D.length();
  d.normalize();
  D.normalize();
  const pos = m.geometry.getAttribute('position'),
    si = m.geometry.getAttribute('skinIndex'),
    sw = m.geometry.getAttribute('skinWeight');
  /** Anteil, mit dem die Haut am Arm hängt (Taschen und Weste daneben zählen nicht) */
  const arm = (i: number) => [0, 1, 2, 3].reduce((n, k) => n + (/^(upperarm|lowerarm|hand|ua\d+|fa\d+|half_\w\w)_[lr]$/.test(bones[si.getComponent(i, k)].name) ? sw.getComponent(i, k) : 0), 0);
  const v = new THREE.Vector3(),
    off = new THREE.Vector3();
  let r0 = 0,
    r1 = 0,
    n = 0;
  for (let i = 0; i < pos.count; i++) {
    if (arm(i) < 0.6) continue;
    v.fromBufferAttribute(pos, i);
    off.copy(v).applyMatrix4(m.bindMatrix).sub(a);
    const t = off.dot(d) / L;
    if (Math.abs(t - at) > 0.1) continue;
    const r = off.addScaledVector(d, -t * L).length() / L;
    if (r > 0.42) continue;
    m.applyBoneTransform(i, v).applyMatrix4(m.matrixWorld).sub(A);
    v.addScaledVector(D, -v.dot(D));
    r0 += r;
    r1 += v.length() / W;
    n++;
  }
  expect(n).toBeGreaterThan(12);
  return r1 / r0;
}

describe('Arme behalten beim Zielen ihre Form', () => {
  for (const kind of ['aegis', 'raven'] as const)
    it(`${kind}: Schulter, Oberarm und Unterarm schnüren nicht ein`, () => {
      const f = figure('ak', {}, kind);
      const out: string[] = [];
      for (const s of ['l', 'r'])
        for (const [from, to] of [
          ['upperarm', 'lowerarm'],
          ['lowerarm', 'hand'],
        ])
          for (const t of [0.1, 0.25, 0.4, 0.55, 0.7, 0.85]) {
            const g = girth(f, `${from}_${s}`, `${to}_${s}`, t);
            out.push(`${from}_${s}@${t}=${g.toFixed(2)}`);
          }
      const min = (re: RegExp) => Math.min(...out.filter((o) => re.test(o)).map((o) => +o.split('=')[1]));
      // Ring direkt am Gelenk: die Innenseite der Falte (Achsel, Ellenbeuge) wird beim Anlegen zusammengedrückt, außen bleibt
      // die Form. Vor den Hilfsknochen lag die Schulter bei 0,67 rechts und 0,76 links, dort sah der Arm eingedrückt aus.
      expect(min(/^upperarm.*@0\.1=/), out.join(' ')).toBeGreaterThan(0.78);
      expect(min(/^lowerarm.*@0\.1=/), out.join(' ')).toBeGreaterThan(0.85);
      expect(min(/^upperarm.*@0\.(25|4)=/), out.join(' ')).toBeGreaterThan(0.86);
      expect(min(/^lowerarm.*@0\.(25|4|55|7|85)=/), out.join(' ')).toBeGreaterThan(0.88);
    });

  it('die Hilfsknochen folgen auch im Fall und in Ruhe den echten Knochen', () => {
    const f = figure('ak');
    f.s.alive = false;
    f.run(3);
    for (const s of ['l', 'r']) {
      expect(f.at(`half_el_${s}`).distanceTo(f.at(`lowerarm_${s}`))).toBeLessThan(1e-3);
      expect(f.at(`half_wr_${s}`).distanceTo(f.at(`hand_${s}`))).toBeLessThan(1e-3);
    }
  });
});
