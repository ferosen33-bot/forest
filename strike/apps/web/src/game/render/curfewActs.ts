import * as THREE from 'three';
import { BOXES, CURFEW, POD, RARITIES, type CurfewDef, type CurfewSnap } from '@strike/shared';
import type { Beam } from './blackoutPass';
import type { DarkSpot } from './darkPass';
import { text, type Ctx } from './placeInk';
import type { PlaceKit } from './placeKit';

/**
 * SPERRSTUNDE, Ereignisse der Nacht: Abwurf am Fallschirm, Rohrpost an den Hauswänden, Alarmleuchte auf dem Haupttresor,
 * Spieluhren, brennendes Thermit und der Lichtstrahl über seltener Beute.
 */
const STEEL = 0x8d979f,
  ORANGE = 0xe8642a;
/** Höhe, aus der die Kapsel fällt (m) */
const SKY = 52;
const TOYS = 6;

function podBody(k: PlaceKit) {
  const { w, h } = POD;
  k.place(0, 0, 0);
  k.box('blech', 0, 0.05, 0, w - 0.06, 0.05, w - 0.06, 0x2c343a);
  for (const s of [-1, 1]) {
    k.box('blech', 0, 0.05, s * (w / 2 - 0.04), w - 0.06, h * 0.72, 0.06, ORANGE);
    k.box('blech', s * (w / 2 - 0.04), 0.05, 0, 0.06, h * 0.72, w - 0.12, ORANGE);
    for (const z of [-1, 1]) {
      k.box('chrome', s * (w / 2 - 0.05), 0, z * (w / 2 - 0.05), 0.12, h * 0.8, 0.12, STEEL, 0.75);
      k.cyl('plain', s * (w / 2 - 0.05), 0, z * (w / 2 - 0.05), 0.09, 0.09, 0.04, 0x101214, 1, 12);
    }
    for (const x of [-0.24, 0, 0.24]) k.box('blech', x, 0.16, s * (w / 2 - 0.004), 0.07, h * 0.5, 0.03, 0x2c343a);
    k.box('glow', 0, 0.12, s * (w / 2 + 0.002), w * 0.5, 0.03, 0.01, 0xffa030, 1.5);
  }
  k.box('plain', 0, 0.1, 0, w - 0.16, 0.02, w - 0.16, 0x14181b);
}
function podLid(k: PlaceKit) {
  // Drehpunkt: hintere Oberkante
  const { w, h } = POD;
  k.place(0, 0, w / 2);
  k.box('blech', 0, 0, 0, w, h * 0.2, w, 0x2c343a);
  k.box('blech', 0, h * 0.2, 0, w - 0.16, 0.04, w - 0.16, ORANGE);
  for (const s of [-1, 1]) k.box('chrome', s * 0.3, -0.12, w / 2 + 0.012, 0.08, 0.2, 0.03, STEEL);
  k.cyl('chrome', 0, h * 0.2 + 0.04, 0, 0.07, 0.06, 0.06, STEEL, 1, 16);
}
/** Fallschirm: 12 Bahnen, abwechselnd hell und orange, dazu die Leinen; Ursprung = Kapsel oben */
function chute(k: PlaceKit) {
  const N = 12,
    R = 2.5,
    Y = 4.6;
  k.place(0, 0, 0);
  for (let i = 0; i < N; i++) {
    const g = new THREE.SphereGeometry(R, 3, 7, (i / N) * Math.PI * 2, (Math.PI * 2) / N, 0, Math.PI * 0.46);
    const p = g.getAttribute('position');
    for (let j = 0; j < p.count; j++) {
      // Bahnen wölben sich, der Rand flattert
      const a = Math.atan2(p.getZ(j), p.getX(j)),
        b = 1 + 0.05 * Math.sin(a * N) * (1 - p.getY(j) / R);
      p.setXYZ(j, p.getX(j) * b, p.getY(j) * 0.62, p.getZ(j) * b);
    }
    g.computeVertexNormals();
    k.add('leaf', g.translate(0, Y, 0), i % 2 ? ORANGE : 0xe9e4d8);
    const a = (i / N) * Math.PI * 2;
    k.tube('cloth', [new THREE.Vector3(Math.cos(a) * 0.3, 0.1, Math.sin(a) * 0.3), new THREE.Vector3(Math.cos(a) * 1.4, Y * 0.5, Math.sin(a) * 1.4), new THREE.Vector3(Math.cos(a) * R * 0.98, Y + 0.12, Math.sin(a) * R * 0.98)], 0.012, 0x1a1e22, 4, 4);
  }
}

/** Rohrpost: Blechkasten an der Wand mit Sichtfenster und Klappe, das Rohr läuft nach oben weg. Rückseite bei z = 0, zeigt nach +Z */
function tubeStation(k: PlaceKit, x: number, y: number, z: number, yaw: number) {
  k.place(x, y, z, yaw);
  k.box('blech', 0, 0.75, 0.13, 0.62, 0.95, 0.26, 0x1f5f68);
  for (const s of [-1, 1]) k.box('chrome', s * 0.31, 0.75, 0.13, 0.03, 0.96, 0.275, STEEL, 0.8);
  k.box('chrome', 0, 0.73, 0.13, 0.66, 0.03, 0.29, STEEL, 0.8);
  k.box('chrome', 0, 1.69, 0.13, 0.66, 0.03, 0.29, STEEL, 0.8);
  // Klappe mit Griff
  k.box('gloss', 0, 0.86, 0.265, 0.4, 0.34, 0.02, 0xb87a1c);
  k.box('chrome', 0, 1.1, 0.29, 0.26, 0.03, 0.03, STEEL);
  // Glasrohr mit Kapsel darin, dann Messingrohr die Wand hinauf
  k.cyl('glass', 0, 1.72, 0.13, 0.1, 0.1, 0.7, 0xbfe4f0, 1, 20);
  k.cyl('gloss', 0, 1.8, 0.13, 0.078, 0.078, 0.26, 0xd9a441, 1, 18);
  for (const h of [1.72, 2.42]) k.cyl('chrome', 0, h - 0.02, 0.13, 0.125, 0.125, 0.06, 0xd0a860, 1, 20);
  k.cyl('chrome', 0, 2.46, 0.13, 0.1, 0.1, 2.3, 0xb98f4a, 0.9, 20);
  for (const h of [3.1, 4.3]) k.box('metal_dark', 0, h, 0.07, 0.3, 0.05, 0.16, 0x59636a);
  k.box('glow', 0.2, 1.58, 0.268, 0.06, 0.03, 0.01, 0x6affb0, 1.6);
}
function tubeSign() {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 128;
  const c = cv.getContext('2d') as Ctx;
  c.fillStyle = '#10333a';
  c.fillRect(0, 0, 512, 128);
  c.fillStyle = '#ffd98a';
  text(c, 'ROHRPOST', 256, 52, 440, 72);
  c.fillStyle = '#e8f3f4';
  text(c, 'EINE SENDUNG JE NACHT', 256, 104, 420, 28);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Spieluhr: Holzkästchen, Messingdeckel, Kurbel, Tänzerin (dreht sich) */
function toyBox(k: PlaceKit) {
  k.place(0, 0, 0);
  k.box('gloss', 0, 0.01, 0, 0.26, 0.14, 0.2, 0x5a2e1c);
  k.box('chrome', 0, 0, 0, 0.28, 0.02, 0.22, 0xd0a860);
  k.box('chrome', 0, 0.15, 0, 0.27, 0.012, 0.21, 0xd0a860);
  k.box('gloss', 0, 0.16, -0.1, 0.26, 0.17, 0.014, 0x5a2e1c, 1, [-0.3, 0, 0]);
  k.cyl('chrome', 0.15, 0.08, 0, 0.012, 0.012, 0.05, 0xd0a860, 1, 10, 'x');
  k.box('chrome', 0.175, 0.03, 0, 0.012, 0.07, 0.012, 0xd0a860);
  k.box('glow', 0, 0.06, 0.102, 0.16, 0.012, 0.006, 0xffc860, 1.6);
}
function dancer(k: PlaceKit) {
  k.place(0, 0, 0);
  k.cyl('chrome', 0, 0, 0, 0.05, 0.045, 0.01, 0xd0a860, 1, 20);
  k.lathe('plain', 0, 0.01, 0, [[0.006, 0], [0.006, 0.055], [0.05, 0.06], [0.014, 0.082], [0.018, 0.105], [0.006, 0.115]], 0xf2e6e0, 1, 18);
  k.sphere('plain', 0, 0.136, 0, 0.014, 0xe7c3ab, 1, 1);
  for (const s of [-1, 1]) k.tube('plain', [new THREE.Vector3(s * 0.014, 0.105, 0), new THREE.Vector3(s * 0.04, 0.13, 0), new THREE.Vector3(s * 0.012, 0.165, 0)], 0.004, 0xe7c3ab, 8, 5);
}

/** Leuchtender Dunst: volle Kraft dort, wo man durch die Mitte des Körpers sieht, zum Rand hin nichts; `color` am Punkt = Verlauf */
const haze = (color: THREE.Color, soft: number) =>
  new THREE.ShaderMaterial({
    uniforms: { tint: { value: color } },
    vertexShader: `attribute float fade; varying float vF; varying vec3 vN, vV;
void main() { vec4 p = modelViewMatrix * vec4( position, 1.0 ); vF = fade; vN = normalMatrix * normal; vV = - p.xyz; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform vec3 tint; varying float vF; varying vec3 vN, vV;
void main() { float e = abs( dot( normalize( vN ), normalize( vV ) ) ); gl_FragColor = vec4( tint * vF * pow( e, ${soft.toFixed(1)} ), 1.0 ); }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
  });

/** Lichtstrahl bei Licht: Röhre, die nach oben verblasst. Im Stromausfall zeichnet ihn der Durchgang in blackoutPass.ts */
function shaft() {
  const g = new THREE.CylinderGeometry(0.2, 0.13, 1, 20, 8, true).translate(0, 0.5, 0),
    p = g.getAttribute('position'),
    c = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) c[i] = Math.pow(1 - p.getY(i), 2.4);
  g.setAttribute('fade', new THREE.BufferAttribute(c, 1));
  return g;
}

interface Pod {
  root: THREE.Group;
  lid: THREE.Object3D;
  silk: THREE.Object3D;
  lamp: THREE.Mesh;
  open: number;
  down: number;
}

export class CurfewActs {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly pods: Pod[] = [];
  private readonly toys: { root: THREE.Group; doll: THREE.Object3D }[] = [];
  private readonly siren = new THREE.Group();
  private readonly dome: THREE.Mesh;
  private readonly flame: THREE.Mesh[] = [];
  private readonly shafts: THREE.Mesh[] = [];
  private readonly sign: THREE.MeshBasicMaterial;
  /** brennendes Thermit: Orte, an denen Funken sprühen */
  readonly burning: THREE.Vector3[] = [];

  constructor(
    private readonly def: CurfewDef,
    kit: () => PlaceKit,
  ) {
    const take = (fn: (k: PlaceKit) => void) => {
      const k = kit();
      fn(k);
      const b = k.build()!;
      this.geometries.push(...b.geometries);
      b.group.traverse((o) => {
        o.userData.dynamic = true;
        (o as THREE.Mesh).castShadow = false;
      });
      return b.group;
    };
    const bulb = new THREE.SphereGeometry(0.075, 14, 10);
    this.geometries.push(bulb);
    const glow = (hex: number) => {
      const m = new THREE.Mesh(bulb, new THREE.MeshBasicMaterial({ color: hex }));
      m.userData.dynamic = true;
      return m;
    };
    const body = take(podBody),
      lid = take(podLid),
      silk = take(chute);
    for (const at of def.drops) {
      const root = new THREE.Group(),
        p: Pod = { root, lid: lid.clone(), silk: silk.clone(), lamp: glow(0xffffff), open: 0, down: 0 };
      p.lid.position.set(0, POD.h * 0.76, -POD.w / 2);
      p.silk.position.y = POD.h;
      p.lamp.position.set(0, POD.h * 1.12, 0);
      root.add(body.clone(), p.lid, p.silk, p.lamp);
      root.position.set(at.x, at.y, at.z);
      root.visible = false;
      this.pods.push(p);
      this.group.add(root);
    }
    if (def.tubes.length) {
      this.group.add(take((k) => def.tubes.forEach((t) => tubeStation(k, t.pos.x, t.pos.y, t.pos.z, t.yaw))));
    }
    this.sign = new THREE.MeshBasicMaterial({ map: tubeSign() });
    const plate = new THREE.PlaneGeometry(0.62, 0.155);
    this.geometries.push(plate);
    for (const t of def.tubes) {
      const m = new THREE.Mesh(plate, this.sign);
      m.position.set(t.pos.x + Math.sin(t.yaw) * 0.264, t.pos.y + 1.4, t.pos.z + Math.cos(t.yaw) * 0.264);
      m.rotation.y = t.yaw;
      m.userData.dynamic = true;
      this.group.add(m);
    }
    const box = take(toyBox),
      doll = take(dancer);
    for (let i = 0; i < TOYS; i++) {
      const root = new THREE.Group(),
        d = doll.clone();
      d.position.y = 0.16;
      root.add(box.clone(), d);
      root.scale.setScalar(1.35);
      root.visible = false;
      this.toys.push({ root, doll: d });
      this.group.add(root);
    }
    // Alarmleuchte: Kuppel und zwei umlaufende Strahlen
    this.dome = glow(0xffffff);
    this.dome.scale.setScalar(1.5);
    const ray = new THREE.ConeGeometry(0.62, 3.4, 24, 6, true).translate(0, -1.7, 0).rotateX(Math.PI / 2),
      rp = ray.getAttribute('position'),
      rc = new Float32Array(rp.count);
    // Spitze an der Leuchte (z = 0), zum weiten Ende hin aus
    for (let i = 0; i < rp.count; i++) rc[i] = Math.pow(Math.max(0, 1 - Math.abs(rp.getZ(i)) / 3.4), 1.8);
    ray.setAttribute('fade', new THREE.BufferAttribute(rc, 1));
    this.geometries.push(ray);
    const rm = haze(new THREE.Color(0.75, 0.05, 0.03), 2.5);
    for (const a of [0, Math.PI]) {
      const m = new THREE.Mesh(ray, rm);
      m.rotation.y = a;
      m.userData.dynamic = true;
      this.siren.add(m);
    }
    this.siren.add(this.dome);
    this.siren.visible = false;
    this.group.add(this.siren);
    for (let i = 0; i < 3; i++) {
      const m = glow(0xffffff);
      m.visible = false;
      this.flame.push(m);
      this.group.add(m);
    }
    const sg = shaft();
    this.geometries.push(sg);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(sg, haze(new THREE.Color(), 3));
      m.visible = false;
      m.userData.dynamic = true;
      this.shafts.push(m);
      this.group.add(m);
    }
  }

  private lit = 0;
  private beam(beams: Beam[], x: number, y: number, z: number, h: number, color: THREE.Color, k: number) {
    const m = this.shafts[this.lit++];
    if (m) {
      m.visible = true;
      m.position.set(x, y, z);
      m.scale.set(1, h, 1);
      ((m.material as THREE.ShaderMaterial).uniforms.tint.value as THREE.Color).copy(color).multiplyScalar(0.55 * k);
    }
    beams.push({ x, z, y0: y, y1: y + h, c: [color.r * k, color.g * k, color.b * k] });
  }

  update(s: CurfewSnap | null, dt: number, now: number, tick: number, spots: DarkSpot[], beams: Beam[]) {
    this.lit = 0;
    this.burning.length = 0;
    // Abwurf
    this.pods.forEach((p, k) => {
      const d = s?.d?.find((q) => q[0] === k);
      p.root.visible = !!d;
      if (!d) return void ((p.open = 0), (p.down = 0));
      const at = this.def.drops[k],
        t = (tick - d[2]) / 64;
      const h = d[1] === 0 ? Math.max(0, 1 - t / CURFEW.drop.fall) : 0;
      p.root.position.set(at.x + Math.sin(now * 0.9) * h * 1.4, at.y + SKY * h, at.z + Math.cos(now * 0.7) * h * 1.2);
      p.root.rotation.set(Math.sin(now * 1.3) * 0.09 * Math.min(1, h * 4), h * 2.2, Math.cos(now * 1.1) * 0.09 * Math.min(1, h * 4));
      p.down = d[1] === 0 ? 0 : Math.min(1, p.down + dt / 1.5);
      // Der Schirm fällt neben der Kapsel zusammen
      p.silk.visible = p.down < 1;
      p.silk.scale.set(1 + p.down * 0.25, Math.max(0.02, 1 - p.down), 1 + p.down * 0.25);
      p.silk.rotation.z = p.down * 0.7;
      p.open = d[1] === 2 ? Math.min(1, p.open + dt / 0.7) : 0;
      p.lid.rotation.x = -1.95 * p.open * p.open * (3 - 2 * p.open);
      const on = d[1] < 2 && now % 0.8 < 0.4;
      (p.lamp.material as THREE.MeshBasicMaterial).color.setRGB(on ? 4 : 0.2, on ? 1.5 : 0.06, on ? 0.3 : 0.02);
      p.lamp.visible = d[1] < 2;
      if (d[1] === 2) return;
      const y = p.root.position.y;
      spots.push({ p: { x: p.root.position.x, y: y + 1.05, z: p.root.position.z }, r: 4.5, c: on ? [1.1, 0.45, 0.12] : [0.3, 0.12, 0.03] });
      if (d[1] === 1) this.beam(beams, at.x, at.y + 1, at.z, 26, COL.set(0xff8a3c), 0.8);
    });
    // Alarm-Tresor
    const al = s?.al;
    this.siren.visible = !!al;
    if (al) {
      const c = this.def.boxes[al[0]],
        h = BOXES[c.kind].h,
        beat = 0.5 + 0.5 * Math.sin(now * 9);
      this.siren.position.set(c.pos.x, c.pos.y + h + 0.06, c.pos.z);
      this.siren.rotation.y = now * 5.5;
      (this.dome.material as THREE.MeshBasicMaterial).color.setRGB(1.5 + 3 * beat, 0.12, 0.08);
      spots.push({ p: { x: c.pos.x, y: c.pos.y + h + 0.3, z: c.pos.z }, r: 6, c: [0.5 + 1.1 * beat, 0.05, 0.03] });
      this.beam(beams, c.pos.x, c.pos.y + h, c.pos.z, 20, COL.set(0xff2a1a), 0.6 + 0.4 * beat);
    }
    // Spieluhren
    this.toys.forEach((q, i) => {
      const l = s?.l?.[i];
      q.root.visible = !!l;
      if (!l) return;
      q.root.position.set(l[1] / 100, l[2] / 100 - 0.06, l[3] / 100);
      if (l[4]) {
        q.root.rotation.set(0, l[0] * 1.7, 0);
        q.doll.rotation.y = now * 2.6;
        spots.push({ p: { x: l[1] / 100, y: l[2] / 100 + 0.3, z: l[3] / 100 }, r: 2.4 + 0.3 * Math.sin(now * 5), c: [0.75, 0.52, 0.2] });
      } else q.root.rotation.set(now * 7, l[0], now * 5);
    });
    // Thermit
    this.flame.forEach((m, i) => {
      const h = s?.h?.[i];
      m.visible = !!h;
      if (!h) return;
      const c = this.def.boxes[h[0]],
        k = BOXES[c.kind],
        f = 0.75 + 0.5 * Math.random();
      m.position.set(c.pos.x + Math.sin(c.yaw) * (k.d / 2 + 0.04), c.pos.y + k.h * 0.55, c.pos.z + Math.cos(c.yaw) * (k.d / 2 + 0.04));
      m.scale.setScalar(1.1 * f);
      (m.material as THREE.MeshBasicMaterial).color.setRGB(9 * f, 6 * f, 3.2 * f);
      this.burning.push(m.position);
      spots.push({ p: { x: m.position.x + Math.sin(c.yaw) * 0.3, y: m.position.y, z: m.position.z + Math.cos(c.yaw) * 0.3 }, r: 5 * f, c: [2.4 * f, 1.6 * f, 0.8 * f] });
    });
    // Beute am Boden: je seltener, desto heller; ab Legendär ein Strahl, den man von Weitem sieht
    for (const g of s?.g ?? []) {
      const c = COL.set(RARITIES[g[5]].color),
        [x, y, z] = [g[1] / 100, g[2] / 100, g[3] / 100],
        k = 0.22 + g[5] * 0.16;
      spots.push({ p: { x, y: y + 0.2, z }, r: 0.8 + g[5] * 0.28, c: [c.r * k, c.g * k, c.b * k] });
      if (g[5] >= 3) this.beam(beams, x, y, z, g[5] === 4 ? 16 : 7, c, g[5] === 4 ? 1.3 + 0.3 * Math.sin(now * 4) : 0.75);
    }
    for (let i = this.lit; i < this.shafts.length; i++) this.shafts[i].visible = false;
  }

  dispose() {
    this.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if ((m instanceof THREE.MeshBasicMaterial || m instanceof THREE.ShaderMaterial) && !m.name.startsWith('place:')) m.dispose();
    });
    this.sign.map?.dispose();
    for (const g of this.geometries) g.dispose();
    this.group.removeFromParent();
  }
}
const COL = new THREE.Color();
