import * as THREE from 'three';

/**
 * Hilfsknochen für Schulter, Ellbogen und Handgelenk.
 *
 * Das Skelett hat je Arm nur drei Gelenke. Beim Zielen sitzt damit die ganze Verdrehung (Oberarm bis 80°, Hand bis
 * 100°) auf einer Stelle, und lineares Skinning schnürt den Arm dort ein. Deshalb werden die Hautgewichte beim Laden
 * einmal umverteilt:
 * - Verdrehung verteilt sich über die Länge von Ober- und Unterarm (`ua0`, `ua5`, `fa5`, `fa10`),
 * - in jeder Beuge liegt ein Knochen mit halber Drehung (`half_*`), der das Volumen hält.
 * Animation, IK und Fallphysik kennen nur die echten Knochen; `ArmHelpers.update` leitet die Hilfsknochen daraus ab.
 */

const NAMES = ['half_sh', 'ua0', 'ua5', 'half_el', 'fa5', 'fa10', 'half_wr'] as const;
type Helper = (typeof NAMES)[number];
const SIDES = ['l', 'r'] as const;
export type Side = (typeof SIDES)[number];
const PARENT: Record<Helper, string> = { half_sh: 'clavicle', ua0: 'clavicle', ua5: 'clavicle', half_el: 'upperarm', fa5: 'lowerarm', fa10: 'lowerarm', half_wr: 'lowerarm' };
/** Knochen, dessen Ruhelage der Hilfsknochen übernimmt */
const LIKE: Record<Helper, string> = { half_sh: 'upperarm', ua0: 'upperarm', ua5: 'upperarm', half_el: 'lowerarm', fa5: 'lowerarm', fa10: 'lowerarm', half_wr: 'hand' };

/** Hängt die Hilfsknochen an das Vorlage-Skelett (vor dem ersten Klonen, Skelett in Ruhelage) */
export function addArmHelpers(mesh: THREE.SkinnedMesh) {
  const sk = mesh.skeleton;
  const bones = [...sk.bones],
    inv = [...sk.boneInverses];
  const find = (n: string) => sk.bones.findIndex((b) => b.name === n);
  for (const s of SIDES)
    for (const n of NAMES) {
      const p = find(`${PARENT[n]}_${s}`),
        l = find(`${LIKE[n]}_${s}`);
      const b = new THREE.Bone();
      b.name = `${n}_${s}`;
      sk.boneInverses[p].clone().multiply(sk.boneInverses[l].clone().invert()).decompose(b.position, b.quaternion, b.scale);
      sk.bones[p].add(b);
      bones.push(b);
      inv.push(sk.boneInverses[l].clone());
    }
  mesh.bind(new THREE.Skeleton(bones, inv), mesh.bindMatrix);
}

/** Verteilt die Hautgewichte einer Figur auf die Hilfsknochen (Reihenfolge der Knochen wie in `addArmHelpers`) */
export function spreadArmWeights(geo: THREE.BufferGeometry, mesh: THREE.SkinnedMesh) {
  const { bones, boneInverses } = mesh.skeleton;
  const id = new Map(bones.map((b, i) => [b.name, i]));
  const joint = (n: string) => new THREE.Vector3().setFromMatrixPosition(boneInverses[id.get(n)!].clone().invert());
  const pos = geo.getAttribute('position'),
    si = geo.getAttribute('skinIndex'),
    sw = geo.getAttribute('skinWeight');
  const index = new Uint16Array(pos.count * 4),
    weight = new Float32Array(pos.count * 4);
  const arms = SIDES.map((s) => {
    const sh = joint(`upperarm_${s}`),
      el = joint(`lowerarm_${s}`),
      wr = joint(`hand_${s}`);
    const hand = new Set<number>();
    bones[id.get(`hand_${s}`)!].traverse((o) => hand.add(id.get(o.name)!));
    return { b: (n: string) => id.get(`${n}_${s}`)!, sh, up: el.clone().sub(sh), el, lo: wr.clone().sub(el), hand };
  });
  const v = new THREE.Vector3(),
    w = new Map<number, number>();
  const add = (i: number, x: number) => x > 1e-5 && w.set(i, (w.get(i) ?? 0) + x);
  /** Anteil `x` auf die Stufen 0 / ½ / 1 der Verdrehung verteilen */
  const split = (x: number, t: number, a: number, b: number, c: number) => {
    if (t < 0.5) (add(a, x * (1 - 2 * t)), add(b, x * 2 * t));
    else (add(b, x * (2 - 2 * t)), add(c, x * (2 * t - 1)));
  };
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
    w.clear();
    for (let k = 0; k < 4; k++) add(si.getComponent(i, k), sw.getComponent(i, k));
    for (const A of arms) {
      const u = w.get(A.b('upperarm')) ?? 0,
        l = w.get(A.b('lowerarm')) ?? 0;
      let h = 0;
      for (const [k, x] of w) if (A.hand.has(k)) h += x;
      if (u + l + h < 1e-4) continue;
      let torso = 0;
      for (const x of w.values()) torso += x;
      torso = Math.max(0, torso - u - l - h);
      const mS = Math.min(u, torso),
        mE = Math.min(u, l),
        mW = Math.min(l, h);
      const keepT = torso > 0 ? 1 - mS / torso : 1,
        keepH = h > 0 ? 1 - mW / h : 1;
      const was = [...w];
      w.clear();
      for (const [k, x] of was) if (k !== A.b('upperarm') && k !== A.b('lowerarm')) add(k, x * (A.hand.has(k) ? keepH : keepT));
      add(A.b('half_sh'), 2 * mS);
      add(A.b('half_el'), 2 * mE);
      add(A.b('half_wr'), 2 * mW);
      const along = (o: THREE.Vector3, d: THREE.Vector3) => ((v.x - o.x) * d.x + (v.y - o.y) * d.y + (v.z - o.z) * d.z) / d.lengthSq();
      split(Math.max(0, u - mS - mE), ramp(0.08, 0.8, along(A.sh, A.up)), A.b('ua0'), A.b('ua5'), A.b('upperarm'));
      split(Math.max(0, l - mE - mW), ramp(0.15, 0.92, along(A.el, A.lo)), A.b('lowerarm'), A.b('fa5'), A.b('fa10'));
    }
    const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, b) => a + b[1], 0) || 1;
    top.forEach(([k, x], j) => ((index[i * 4 + j] = k), (weight[i * 4 + j] = x / sum)));
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
}

const ramp = (a: number, b: number, x: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));

const I = new THREE.Quaternion();
const D = new THREE.Quaternion(),
  T = new THREE.Quaternion(),
  Sw = new THREE.Quaternion(),
  Tmp = new THREE.Quaternion();

/** Zerlegt die Drehung eines Gelenks (im Elternraum) in Beugung `Sw` und Verdrehung `T` um `axis` */
function swingTwist(bone: THREE.Object3D, restInv: THREE.Quaternion, axis: THREE.Vector3) {
  D.copy(bone.quaternion).multiply(restInv);
  const p = D.x * axis.x + D.y * axis.y + D.z * axis.z;
  T.set(axis.x * p, axis.y * p, axis.z * p, D.w);
  if (T.lengthSq() < 1e-8) T.identity();
  else T.normalize();
  if (T.w < 0) T.set(-T.x, -T.y, -T.z, -T.w);
  Sw.copy(D).multiply(Tmp.copy(T).invert());
}

interface Joint {
  bone: THREE.Object3D;
  rest: THREE.Quaternion;
  restInv: THREE.Quaternion;
  /** Achse, um die verdreht wird, im Elternraum */
  axis: THREE.Vector3;
}

/** Hilfsknochen einer Figur */
export class ArmHelpers {
  private readonly arms: { sh: Joint; el: Joint; wr: Joint; h: Record<Helper, THREE.Object3D>; hinge: THREE.Vector3 }[];

  /** `root` muss in Ruhelage sein */
  constructor(root: THREE.Object3D) {
    root.updateMatrixWorld(true);
    const get = (n: string) => root.getObjectByName(n)!;
    const face = new THREE.Vector3(0, 0, 1).transformDirection(root.matrixWorld);
    this.arms = SIDES.map((s) => {
      const [u, l, h] = ['upperarm', 'lowerarm', 'hand'].map((n) => get(`${n}_${s}`));
      const joint = (bone: THREE.Object3D, axis: THREE.Vector3): Joint => ({ bone, rest: bone.quaternion.clone(), restInv: bone.quaternion.clone().invert(), axis: axis.normalize() });
      const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
      return {
        sh: joint(u, l.position.clone().applyQuaternion(u.quaternion)),
        el: joint(l, h.position.clone().applyQuaternion(l.quaternion)),
        wr: joint(h, h.position.clone()),
        h: Object.fromEntries(NAMES.map((n) => [n, get(`${n}_${s}`)])) as Record<Helper, THREE.Object3D>,
        // Ellbogen beugt aus der Ruhelage nach vorn
        hinge: at(l).sub(at(u)).cross(face).normalize().applyQuaternion(u.getWorldQuaternion(new THREE.Quaternion()).invert()),
      };
    });
  }

  /**
   * Oberarm um seine Achse drehen, bis der Ellbogen in seiner natürlichen Richtung knickt; der Unterarm beugt danach
   * unverdreht. Schulter, Ellbogen und Hand bleiben an ihrem Platz.
   */
  align(side: Side) {
    const { sh, el, wr, hinge } = this.arms[side === 'l' ? 0 : 1];
    const U = sh.bone.getWorldPosition(new THREE.Vector3()),
      E = el.bone.getWorldPosition(new THREE.Vector3()),
      W = wr.bone.getWorldPosition(new THREE.Vector3());
    const up = E.clone().sub(U).normalize(),
      lo = W.clone().sub(E).normalize();
    const want = new THREE.Vector3().crossVectors(up, lo);
    if (want.lengthSq() < 0.01) return;
    want.normalize();
    const q = sh.bone.getWorldQuaternion(new THREE.Quaternion());
    const now = hinge.clone().applyQuaternion(q);
    now.addScaledVector(up, -now.dot(up)).normalize();
    const angle = Math.atan2(new THREE.Vector3().crossVectors(now, want).dot(up), now.dot(want));
    sh.bone.quaternion.copy(sh.bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(new THREE.Quaternion().setFromAxisAngle(up, angle)).multiply(q));
    el.bone.quaternion.copy(el.rest);
    sh.bone.updateMatrixWorld(true);
    const e2 = wr.bone.getWorldPosition(new THREE.Vector3()).sub(E).normalize();
    const eq = el.bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromUnitVectors(e2, lo));
    el.bone.quaternion.copy(sh.bone.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(eq));
    el.bone.updateMatrixWorld(true);
  }

  update() {
    for (const { sh, el, wr, h } of this.arms) {
      swingTwist(sh.bone, sh.restInv, sh.axis);
      h.half_sh.quaternion.slerpQuaternions(I, Sw, 0.5).multiply(sh.rest);
      h.ua0.quaternion.copy(Sw).multiply(sh.rest);
      h.ua5.quaternion.slerpQuaternions(I, T, 0.5).premultiply(Sw).multiply(sh.rest);
      swingTwist(el.bone, el.restInv, el.axis);
      h.half_el.quaternion.slerpQuaternions(I, D.w < 0 ? D.set(-D.x, -D.y, -D.z, -D.w) : D, 0.5).multiply(el.rest);
      swingTwist(wr.bone, wr.restInv, wr.axis);
      h.fa5.quaternion.slerpQuaternions(I, T, 0.5);
      h.fa10.quaternion.copy(T);
      h.half_wr.quaternion.slerpQuaternions(I, Sw, 0.5).multiply(T).multiply(wr.rest);
    }
  }
}
