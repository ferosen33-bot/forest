import * as THREE from 'three';
import type { RigPiece, RigPieceKind } from '@strike/shared';
import { label, rnd, type Ctx } from './hubBuild';
import type { Col, PlaceKit, PlaceMat } from './placeKit';

/**
 * Bauten der Bohrinsel nach `map.rig.pieces`, in denselben Maßen wie die Kollision (packages/shared/src/maps/blacktide.ts).
 * Ortskoordinaten: Ursprung unten mittig, Vorderseite +z.
 */

const PI = Math.PI;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const SAFETY = 0xe0a21a,
  HULL = 0xd6d8d2,
  ORANGE = 0xe2551c,
  RUST = 0x7a4a34,
  STEEL = 0x5d676d,
  DARK = 0x23282c,
  RED = 0xb5281f,
  WORK = 0xffc98a,
  COLD = 0xcfe4ff;

/** Stab zwischen zwei Punkten: rund (r) oder als I-Träger (w) */
function rod(k: PlaceKit, a: THREE.Vector3, b: THREE.Vector3, r: number, color: Col, mat: PlaceMat = 'blech', seg = 8, r1 = r) {
  const d = b.clone().sub(a),
    L = d.length();
  if (L < 1e-3) return;
  const g = new THREE.CylinderGeometry(r1, r, L, seg, 1, r > 0.12);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(0.2, 3 * r), (uv.getY(i) * L) / 2);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  k.add(mat, g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color);
}
/** I-Träger entlang x oder z; y = Oberkante */
function beam(k: PlaceKit, axis: 'x' | 'z', a0: number, a1: number, c: number, top: number, h: number, w: number, color: Col = STEEL, mat: PlaceMat = 'metal_dark') {
  const m = (a0 + a1) / 2,
    L = a1 - a0,
    t = 0.035;
  if (L < 0.05) return;
  const b = (y: number, hh: number, ww: number) => (axis === 'x' ? k.box(mat, m, y, c, L, hh, ww, color) : k.box(mat, c, y, m, ww, hh, L, color));
  b(top - t, t, w);
  b(top - h, t, w);
  b(top - h + t, h - 2 * t, t);
}
/** warmes oder kaltes Arbeitslicht: Gehäuse mit leuchtender Scheibe nach unten */
function lamp(k: PlaceKit, x: number, y: number, z: number, L = 1.2, color: Col = COLD, axis: 'x' | 'z' = 'x', bright = 3) {
  const w = axis === 'x' ? L : 0.2,
    d = axis === 'x' ? 0.2 : L;
  k.box('blech', x, y, z, w, 0.1, d, 0x3a4146);
  k.box('glow', x, y - 0.022, z, w - 0.06, 0.02, d - 0.06, color, bright);
}
/** Handrad an einem Ventil, Achse nach +z */
function wheel(k: PlaceKit, x: number, y: number, z: number, r: number, color: Col = RED) {
  k.add('blech', new THREE.TorusGeometry(r, r * 0.13, 6, 18).translate(x, y, z), color);
  for (let i = 0; i < 3; i++) rod(k, V(x + Math.cos((i * PI) / 3) * r, y + Math.sin((i * PI) / 3) * r, z), V(x - Math.cos((i * PI) / 3) * r, y - Math.sin((i * PI) / 3) * r, z), r * 0.09, color, 'blech', 5);
  k.cyl('metal_dark', x, y, z - r * 0.3, r * 0.14, r * 0.14, r * 0.6, 0x8f979c, 1, 8, 'z');
}
/** Rohr mit Bögen und Flanschen durch die Punkte */
function pipe(k: PlaceKit, pts: THREE.Vector3[], r: number, color: Col, flange = 2.4) {
  const bend = Math.max(r * 1.6, 0.1);
  const curve = new THREE.CurvePath<THREE.Vector3>();
  let from = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i].clone().add(from.clone().sub(pts[i]).setLength(Math.min(bend, from.distanceTo(pts[i]) / 2))),
      b = pts[i].clone().add(pts[i + 1].clone().sub(pts[i]).setLength(Math.min(bend, pts[i + 1].distanceTo(pts[i]) / 2)));
    if (a.distanceTo(from) > 1e-3) curve.add(new THREE.LineCurve3(from, a));
    curve.add(new THREE.QuadraticBezierCurve3(a, pts[i], b));
    from = b;
  }
  curve.add(new THREE.LineCurve3(from, pts[pts.length - 1]));
  for (const c of curve.curves) {
    const straight = c instanceof THREE.LineCurve3;
    if (straight) {
      const a = c.v1,
        b = c.v2;
      rod(k, a, b, r, color, 'blech', 10);
      const L = a.distanceTo(b);
      for (let s = flange * 0.5; s < L; s += flange) {
        const p = a.clone().lerp(b, s / L),
          q = a.clone().lerp(b, Math.min(1, (s + 0.05) / L));
        rod(k, p, q, r * 1.55, 0x8c9498, 'metal_dark', 10);
      }
    } else k.add('blech', new THREE.TubeGeometry(c as THREE.Curve<THREE.Vector3>, 6, r, 10), color);
  }
}
/** schwarz-gelbe Warnstreifen auf einer Kante */
function stripes(k: PlaceKit, x0: number, x1: number, y: number, z: number, h: number, yaw = 0) {
  const L = x1 - x0,
    n = Math.max(2, Math.round(L / 0.36));
  for (let i = 0; i < n; i++) k.box('blech', x0 + (L * (i + 0.5)) / n, y, z, L / n, h, 0.012, i % 2 ? 0x15171a : SAFETY, 1, yaw ? [0, yaw, 0] : undefined);
}
/** Fenster mit runden Ecken wie auf einem Schiff: Rahmen und Schrauben */
function frame(k: PlaceKit, x: number, y: number, z: number, w: number, h: number, color: Col = 0x9aa3a6) {
  for (const s of [-1, 1]) {
    k.box('blech', x + s * (w / 2 + 0.04), y - 0.08, z, 0.08, h + 0.16, 0.05, color);
    k.box('blech', x, s < 0 ? y - 0.08 : y + h, z, w, 0.08, 0.05, color);
  }
  k.box('blech', x, y + h + 0.08, z + 0.05, w + 0.24, 0.03, 0.14, color);
}
/** stählerne Schwelle und Zarge um einen Durchgang der Breite w */
function doorway(k: PlaceKit, x: number, z: number, w: number, h: number, color: Col = ORANGE) {
  for (const s of [-1, 1]) k.box('blech', x + s * (w / 2 + 0.05), 0, z, 0.1, h + 0.1, 0.06, color);
  k.box('blech', x, h, z, w + 0.2, 0.1, 0.06, color);
  lamp(k, x, h + 0.34, z + 0.12, 0.7, WORK, 'x', 4);
  k.box('blech', x, h + 0.44, z + 0.1, 0.9, 0.04, 0.26, 0x3a4146);
}

type Fn = (c: Ctx, p: RigPiece) => void;
const rects = (s = '') => s.split(';').filter(Boolean).map((r) => r.split(',').map(Number) as [number, number, number, number]);

export const RIG_BUILD: Partial<Record<RigPieceKind, Fn>> = {
  // ------------------------------------------------------------------ Geländer, Treppen, Tragwerk
  rail({ k, detail }, p) {
    const L = p.size!.x,
      h = p.size!.y,
      n = Math.max(1, Math.round(L / 1.7)),
      seg = detail > 0.5 ? 8 : 5;
    for (let i = 0; i <= n; i++) {
      const x = -L / 2 + 0.04 + ((L - 0.08) * i) / n;
      rod(k, V(x, 0, 0), V(x, h, 0), 0.03, SAFETY, 'blech', seg);
      k.box('metal_dark', x, 0, 0, 0.12, 0.014, 0.1, 0x9aa1a5);
    }
    rod(k, V(-L / 2, h, 0), V(L / 2, h, 0), 0.034, SAFETY, 'blech', seg);
    rod(k, V(-L / 2, h * 0.53, 0), V(L / 2, h * 0.53, 0), 0.024, SAFETY, 'blech', seg);
    k.box('blech', 0, 0.02, 0, L, 0.12, 0.012, SAFETY);
  },
  stair({ k }, p) {
    const { x: W, y: H, z: L } = p.size!,
      sides = (p.text ?? '').split(':')[1]?.split(',').filter(Boolean).map(Number) ?? [];
    const len = Math.hypot(H, L),
      tilt = Math.atan2(H, L);
    for (const s of [-1, 1]) {
      // Wangen: U-Profil
      const x = s * (W / 2 - 0.02);
      const g = new THREE.BoxGeometry(0.05, 0.3, len + 0.1).rotateX(tilt).translate(x, H / 2 - 0.12, 0);
      k.add('plain', g, 0x4c565c);
      const lip = new THREE.BoxGeometry(0.1, 0.03, len + 0.1).rotateX(tilt);
      k.add('blech', lip.translate(x - s * 0.02, H / 2 + 0.05, 0), SAFETY);
    }
    for (const s of sides) {
      // Seite in Weltachsen gegeben: für Läufe entlang x liegt „+“ in Ortskoordinaten je nach Drehung links oder rechts
      const c = Math.cos(p.yaw),
        sn = Math.sin(p.yaw),
        side = Math.abs(c) > 0.5 ? s * Math.sign(c) : s * Math.sign(-sn);
      const x = side * (W / 2 - 0.05),
        n = Math.max(2, Math.round(len / 1.5));
      const at = (t: number, up: number) => V(x, H * t + up, L / 2 - L * t);
      for (let i = 0; i <= n; i++) rod(k, at(i / n, 0), at(i / n, 1.06), 0.028, SAFETY, 'blech', 7);
      rod(k, at(0, 1.06), at(1, 1.06), 0.034, SAFETY, 'blech', 7);
      rod(k, at(0, 0.56), at(1, 0.56), 0.024, SAFETY, 'blech', 7);
    }
  },
  legs(c, p) {
    const { k, detail } = c;
    const r = 2.55,
      H = p.size!.y;
    // Säule: unten dunkel vom Bewuchs, in der Spritzzone rostig, oben gelb
    const g = new THREE.CylinderGeometry(r, r, H, 40, 24, true).translate(0, H / 2, 0),
      pos = g.getAttribute('position'),
      col = new Float32Array(pos.count * 3),
      uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const weed = new THREE.Color(0x20281f),
      rust = new THREE.Color(0x7d5436),
      paint = new THREE.Color(0xc9942a),
      q = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i),
        n = rnd(i % 41, 3) * 1.8;
      q.copy(weed).lerp(rust, THREE.MathUtils.smoothstep(y + n, 4.5, 7)).lerp(paint, THREE.MathUtils.smoothstep(y + n, 8.5, 10.5) * 0.85);
      col.set([q.r, q.g, q.b], i * 3);
      uv.setXY(i, uv.getX(i) * 8, y / 2);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    k.add('blech', g);
    for (const y of [5.6, 10.4, H - 0.5]) k.cyl('blech', 0, y, 0, r + 0.09, r + 0.09, 0.32, 0x8b6a34, 1, 40);
    // Steigleiter außen
    const s = p.pos.x > 0 ? 1 : -1;
    for (const z of [-0.28, 0.28]) rod(k, V(s * (r + 0.18), 0.5, z), V(s * (r + 0.18), H, z), 0.03, SAFETY, 'blech', 6);
    if (detail > 0.4) for (let y = 1; y < H; y += 0.36) rod(k, V(s * (r + 0.18), y, -0.28), V(s * (r + 0.18), y, 0.28), 0.016, SAFETY, 'blech', 5);
    // Opferanoden
    for (let i = 0; i < 6; i++) k.box('metal_dark', Math.cos(i) * (r + 0.06), 2 + (i % 3) * 1.1, Math.sin(i) * (r + 0.06), 0.16, 1.4, 0.16, 0x9a9d96, 1, [0, -i, 0]);
    label(c, `B${p.pos.x < 0 ? (p.pos.z < 0 ? 1 : 2) : p.pos.z < 0 ? 3 : 4}`, 0, H - 2.4, (p.pos.z < 0 ? -1 : 1) * (r + 0.06), 1.5, 0xf4f1e6, 0.5, { px: 120, yaw: p.pos.z < 0 ? PI : 0 });
  },
  underdeck({ k, detail }, p) {
    const { x: W, z: D } = p.size!,
      holes = rects(p.text).map((h) => [h[0] - p.pos.x, h[1] - p.pos.z, h[2] - p.pos.x, h[3] - p.pos.z]);
    const main = W > 60,
      step = main ? 3.6 : 2.4,
      h = main ? 0.55 : 0.24;
    const runs = (axis: 'x' | 'z', c: number, a0: number, a1: number) => {
      let list: [number, number][] = [[a0, a1]];
      for (const q of holes) {
        const [lo, hi, s0, s1] = axis === 'x' ? [q[1], q[3], q[0], q[2]] : [q[0], q[2], q[1], q[3]];
        if (c < lo - 0.12 || c > hi + 0.12) continue;
        list = list.flatMap(([a, b]) => ([[a, Math.min(b, s0)], [Math.max(a, s1), b]] as [number, number][]).filter(([u, v]) => v - u > 0.1));
      }
      return list;
    };
    for (let z = -D / 2 + (main ? 0.4 : 0.15); z <= D / 2 - 0.1; z += Math.min(step, D - 0.35)) for (const [a, b] of runs('x', z, -W / 2 + 0.08, W / 2 - 0.08)) beam(k, 'x', a, b, z, 0, h, main ? 0.28 : 0.13, 0x59625f, 'blech');
    if (main) {
      for (let x = -W / 2 + 0.4; x <= W / 2; x += 8.7) for (const [a, b] of runs('z', x, -D / 2 + 0.1, D / 2 - 0.1)) beam(k, 'z', a, b, x, -h + 0.02, 0.62, 0.34, 0x59625f, 'blech');
      // Leitungen unter dem Deck
      if (detail > 0.4)
        for (const [z, col, r] of [[-7.4, 0x3f6d86, 0.16], [-6.9, 0x8a8f8c, 0.1], [8.6, 0x4f7a4b, 0.14], [9.1, 0xa8552a, 0.09], [3.2, 0x8a8f8c, 0.12]] as const)
          for (const [a, b] of runs('x', z, -W / 2 + 0.6, W / 2 - 0.6)) pipe(k, [V(a + 0.2, -0.92, z), V(b - 0.2, -0.92, z)], r, col, 5);
      // Bordwand: gelbe Kante mit Schatten, darunter die dunkle Schürze
      for (const s of [-1, 1]) {
        k.box('blech', 0, 0.02, s * (D / 2 + 0.03), W + 0.1, 0.48, 0.06, 0xc78f1c);
        k.box('blech', 0, -0.72, s * (D / 2 + 0.02), W, 0.74, 0.05, 0x3b4448);
        k.box('blech', s * (W / 2 + 0.03), 0.02, 0, 0.06, 0.48, D, 0xc78f1c);
        k.box('blech', s * (W / 2 + 0.02), -0.72, 0, 0.05, 0.74, D, 0x3b4448);
      }
    } else for (const s of [-1, 1]) (k.box('blech', 0, 0.0, s * (D / 2 + 0.012), W, p.size!.y - 0.01, 0.024, 0x6a6f6c), k.box('blech', s * (W / 2 + 0.012), 0.0, 0, 0.024, p.size!.y - 0.01, D, 0x6a6f6c));
  },
  post({ k }, p) {
    const r = Math.min(0.15, p.size!.x / 2);
    k.cyl('blech', 0, 0, 0, r, r, p.size!.y, 0x7b8688, 1, 14);
    k.box('metal_dark', 0, 0, 0, r * 3, 0.03, r * 3, 0x9aa1a5);
    k.box('metal_dark', 0, p.size!.y - 0.04, 0, r * 3, 0.04, r * 3, 0x9aa1a5);
    if (p.size!.y > 3) for (let i = 0; i < 4; i++) k.cyl('blech', 0, 0.12 + i * 0.24, 0, r + 0.006, r + 0.006, 0.24, i % 2 ? 0x15171a : SAFETY, 1, 14);
  },

  // ------------------------------------------------------------------ Bohrturm
  derrick({ k, detail, ...c }, p) {
    const H = p.size!.y,
      wide = (y: number) => (y < 6 ? 5 : THREE.MathUtils.lerp(5, 1.35, (y - 6) / (H - 6)));
    const levels = [0, 3, 6];
    for (let y = 9.4; y < H - 0.5; y += 3.4 - y * 0.03) levels.push(y);
    levels.push(H);
    const paint = (y: number) => (Math.floor(y / 6.8) % 2 ? HULL : RED);
    for (let i = 0; i < levels.length - 1; i++) {
      const y0 = levels[i],
        y1 = levels[i + 1],
        a = wide(y0),
        b = wide(y1),
        col = paint(y0 + 0.1);
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        rod(k, V(sx * a, y0, sz * a), V(sx * b, y1, sz * b), 0.17 - y0 * 0.002, col, 'blech', 4);
        const ex = sx === sz ? 1 : -1; // nächste Ecke im Uhrzeigersinn
        const nx = ex > 0 ? -sx : sx,
          nz = ex > 0 ? sz : -sz;
        rod(k, V(sx * b, y1, sz * b), V(nx * b, y1, nz * b), 0.075, col, 'blech', 6);
        if (i > 1) {
          rod(k, V(sx * a, y0, sz * a), V(nx * b, y1, nz * b), 0.05, col, 'blech', 5);
          rod(k, V(nx * a, y0, nz * a), V(sx * b, y1, sz * b), 0.05, col, 'blech', 5);
        }
        // Lichterketten an den Kanten: von weitem das Wahrzeichen der Insel
        const n = detail > 0.4 ? 3 : 1;
        for (let j = 0; j < n; j++) {
          const t = (j + 0.5) / n,
            r = THREE.MathUtils.lerp(a, b, t) + 0.16;
          k.box('glow', sx * r, THREE.MathUtils.lerp(y0, y1, t) - 0.12, sz * r, 0.07, 0.3, 0.07, COLD, 3.4);
        }
      }
    }
    // Bühnen im Turm
    for (const y of [levels[7], levels[10]].filter(Boolean)) {
      const r = wide(y);
      k.box('metal_dark', 0, y, r - 0.5, r * 2, 0.06, 1, 0x7c858a);
      k.box('metal_dark', 0, y, -r + 0.5, r * 2, 0.06, 1, 0x7c858a);
      for (const s of [-1, 1]) (rod(k, V(-r, y + 1.05, s * r), V(r, y + 1.05, s * r), 0.03, SAFETY), rod(k, V(-r, y + 0.55, s * r), V(r, y + 0.55, s * r), 0.025, SAFETY));
      for (let i = -3; i <= 3; i++) rod(k, V((r * i) / 3, y, r), V((r * i) / 3, y + 1.05, r), 0.025, SAFETY, 'blech', 5);
      lamp(k, 0, y - 0.14, 0, 1.6, COLD, 'x', 5);
    }
    // Kronenblock
    k.box('blech', 0, H, 0, 3.4, 0.5, 3.4, SAFETY);
    for (let i = -2; i <= 2; i++) k.cyl('metal_dark', i * 0.3, H + 0.95, 0, 0.72, 0.72, 0.12, 0x8f979c, 1, 24, 'x');
    k.box('glow', 0, H + 1.9, 0, 0.3, 0.42, 0.3, 0xff2a18, 7);
    rod(k, V(0, H + 0.5, 0), V(0, H + 1.9, 0), 0.06, DARK);
    // Seile, Flaschenzug, Antrieb und Gestänge
    for (const x of [-0.42, -0.14, 0.14, 0.42]) rod(k, V(x, 18.5, 0.2), V(x, H, 0.2), 0.018, 0x2b2f31, 'plain', 4);
    k.box('blech', 0, 16.7, 0, 1.3, 1.9, 0.8, SAFETY);
    for (const x of [-0.36, 0, 0.36]) k.cyl('metal_dark', x, 17.9, 0, 0.62, 0.62, 0.16, 0x7d868b, 1, 22, 'x');
    k.box('blech', 0, 13.7, 0, 1.7, 2.5, 1.3, 0x2f6a8a);
    k.box('blech', 0, 14.1, 0.68, 1.1, 1.3, 0.08, HULL);
    k.cyl('metal_dark', 0, 12.9, 0, 0.4, 0.5, 0.8, 0x9aa1a5, 1, 18);
    for (const s of [-1, 1]) rod(k, V(s * 0.55, 13, -0.75), V(s * 0.55, H - 2, -0.75), 0.07, STEEL, 'metal_dark', 6);
    rod(k, V(0, -8, 0), V(0, 13, 0), 0.085, 0xa4a9a8, 'metal_dark', 12);
    for (const y of [3.4, 8.2]) k.cyl('metal_dark', 0, y, 0, 0.13, 0.13, 0.42, 0xb9bebd, 1, 14);
    // Drehtisch
    k.cyl('metal_dark', 0, 0.02, 0, 1.24, 1.2, 0.1, 0x8a9296, 1, 36);
    k.cyl('blech', 0, 0.12, 0, 0.62, 0.55, 0.05, SAFETY, 1, 28);
    for (let i = 0; i < 12; i++) k.cyl('chrome', Math.cos((i * PI) / 6) * 0.98, 0.12, Math.sin((i * PI) / 6) * 0.98, 0.035, 0.035, 0.03, 0xb9bebd, 1, 8);
    // Gestängemagazin: stehende Rohre in der Nordwestecke
    if (detail > 0.3)
      for (let i = 0; i < 26; i++) {
        const x = -2.9 + (i % 9) * 0.24,
          z = -4.35 + Math.floor(i / 9) * 0.26;
        rod(k, V(x, 0, z), V(x * 0.86, 20 + (i % 3) * 0.12, z * 0.62), 0.07, i % 7 ? 0x72787a : 0x8a6a4a, 'metal_dark', 7);
      }
    // Namen am Turm
    for (const [x, z, yaw] of [[0, 5.12, 0], [5.12, 0, PI / 2], [0, -5.12, PI], [-5.12, 0, -PI / 2]] as const) {
      k.box('blech', x, 6.9, z, Math.abs(z) > 1 ? 7.4 : 0.08, 1.7, Math.abs(z) > 1 ? 0.08 : 7.4, 0x14181b);
      const o = 0.05;
      label({ k, detail, ...c }, 'BLACKTIDE', x + Math.sign(x) * o, 7.75, z + Math.sign(z) * o, 1.25, 0xffffff, 2.2, { px: 150, yaw });
    }
  },
  drawworks({ k }, p) {
    const { x: W, y: H, z: D } = p.size!;
    k.box('blech', 0, 0, 0, W, 0.16, D, DARK);
    for (const s of [-1, 1]) {
      k.box('blech', s * (W / 2 - 0.18), 0.16, 0, 0.3, H - 0.24, D - 0.2, 0x2f6a8a);
      k.box('blech', s * (W / 2 - 0.18), H - 0.1, 0, 0.34, 0.08, D - 0.16, SAFETY);
      k.cyl('metal_dark', s * (W / 2 - 0.5), 0.85, 0.1, 0.72, 0.72, 0.14, 0x8f979c, 1, 28, 'x');
    }
    k.cyl('metal_dark', 0, 0.85, 0.1, 0.44, 0.44, W - 1, 0x6e7478, 1, 24, 'x');
    for (let i = -8; i <= 8; i++) k.cyl('plain', i * 0.17, 0.85, 0.1, 0.52, 0.52, 0.12, i % 2 ? 0x34393b : 0x292d2f, 1, 20, 'x');
    k.box('blech', 0, 0.16, -D / 2 + 0.36, W - 0.8, 0.9, 0.6, 0x3c464b);
    for (let i = 0; i < 9; i++) k.box('blech', -W / 2 + 0.8 + i * 0.36, 0.3, -D / 2 + 0.05, 0.05, 0.62, 0.03, 0x59636a);
  },
  doghouse({ k, ...c }, p) {
    const { x: W, y: H, z: D } = p.size!;
    k.box('blech', 0, 0, 0, W, 0.1, D, DARK);
    for (const s of [-1, 1]) {
      // Seitenwände mit Fenstern: Brüstung, Sturz, Pfosten
      for (const [w, x, z, yaw] of [[W, 0, s * (D / 2 - 0.05), 0], [D - 0.2, s * (W / 2 - 0.05), 0, 1]] as const) {
        const b = (y: number, h: number, off: number, l: number, col: Col, t = 0.1) => (yaw ? k.box('blech', x, y, off, t, h, l, col) : k.box('blech', off, y, z, l, h, t, col));
        b(0.1, 0.95, 0, w, ORANGE);
        b(1.95, H - 2.05, 0, w, ORANGE);
        for (const q of [-1, 0, 1]) b(1.05, 0.9, q * (w / 2 - 0.08), 0.16, HULL);
        if (yaw) k.box('glass', x, 1.05, 0, 0.02, 0.9, w - 0.2, 0xbfe0ee);
        else k.box('glass', 0, 1.05, z, w - 0.2, 0.9, 0.02, 0xbfe0ee);
      }
    }
    k.box('blech', 0, H - 0.1, 0, W + 0.24, 0.1, D + 0.24, HULL);
    lamp(k, 0, H - 0.22, 0, 1.4, 0xfff0d2, 'x', 4);
    // Fahrstand mit Bildschirmen
    k.box('blech', -0.4, 0.1, 0.4, 1.5, 0.9, 0.6, 0x3a4348);
    for (let i = 0; i < 3; i++) k.box('glow', -0.9 + i * 0.5, 1.02, 0.5, 0.42, 0.32, 0.03, [0.2, 0.85, 1.1], 0.8, [-0.35, 0, 0]);
    k.box('stoff', -0.4, 0.1, -0.5, 0.55, 0.45, 0.55, 0x23292d);
    k.box('stoff', -0.4, 0.55, -0.76, 0.55, 0.7, 0.1, 0x23292d);
    label({ k, ...c }, 'FAHRSTAND', 0, 0.55, D / 2 + 0.006, 0.3, 0xffffff, 0.75, { px: 60 });
  },
  substructure({ k, detail, ...c }, p) {
    const { x: W, y: H, z: D } = p.size!;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const x = sx * (W / 2 - 0.6),
        z = sz * (D / 2 - 0.6);
      k.box('blech', x, 0, z, 0.86, H, 0.14, 0x9b3127);
      k.box('blech', x, 0, z - 0.36, 0.86, H, 0.14, 0x9b3127);
      k.box('blech', x, 0, z + 0.36, 0.86, H, 0.14, 0x9b3127);
      k.box('blech', x, 0, z, 0.16, H, 0.72, 0x9b3127);
      k.box('metal_dark', x, 0, z, 1.1, 0.05, 1.1, 0x9aa1a5);
      for (let i = 0; i < 4; i++) k.box('blech', x, 0.06 + i * 0.26, z + sz * 0.436, 0.862, 0.26, 0.012, i % 2 ? 0x15171a : SAFETY);
    }
    for (const s of [-1, 1]) {
      beam(k, 'x', -W / 2, W / 2, s * (D / 2 - 0.6), H, 0.62, 0.36, 0x9b3127, 'blech');
      beam(k, 'z', -D / 2, D / 2, s * (W / 2 - 0.6), H, 0.62, 0.36, 0x9b3127, 'blech');
      beam(k, 'z', -D / 2, D / 2, s * 3.9, H, 0.5, 0.3, 0x9b3127, 'blech');
      // Kopfbänder
      for (const z of [-1, 1]) rod(k, V(s * (W / 2 - 0.6), H - 1.1, z * (D / 2 - 1)), V(s * (W / 2 - 0.6), H - 0.2, z * (D / 2 - 2.4)), 0.09, 0x9b3127);
    }
    for (let z = -D / 2 + 2.4; z < D / 2 - 1; z += 2.5) beam(k, 'x', -W / 2 + 0.7, W / 2 - 0.7, z, H, 0.34, 0.2, 0x7e2a22, 'blech');
    // Bohrlochabsperrung im Mondpool
    const bop = (y: number, r: number, h: number, col: Col) => k.cyl('blech', 0, y, 0, r, r, h, col, 1, 26);
    bop(-3.4, 0.75, 0.9, 0xc98f1b);
    bop(-2.5, 1.02, 0.22, 0x8d7b3b);
    for (const y of [-2.1, -1.2, -0.3]) {
      k.box('blech', 0, y, 0, 3.1, 0.62, 0.9, 0xd19a22);
      k.box('blech', 0, y - 0.06, 0, 1.4, 0.74, 1.3, 0xc48a18);
      for (const s of [-1, 1]) (k.cyl('blech', s * 1.75, y + 0.31, 0, 0.3, 0.3, 0.5, 0xb5281f, 1, 16, 'x'), k.cyl('chrome', s * 2.04, y + 0.31, 0, 0.09, 0.09, 0.22, 0xc0c5c7, 1, 10, 'x'));
    }
    bop(0.4, 0.62, 0.9, 0x2f6a8a);
    bop(1.3, 0.86, 0.2, 0x8d9498);
    bop(1.5, 0.42, H - 1.5, 0x8d9498);
    if (detail > 0.3) for (const [x, z, col] of [[1.6, 1.5, 0x3f6d86], [-1.5, 1.7, 0x4f7a4b], [-1.7, -1.4, 0xa8552a]] as const) pipe(k, [V(x * 0.4, 0.8, z * 0.3), V(x, 0.8, z), V(x, H - 0.8, z), V(x * 2.4, H - 0.8, z)], 0.09, col, 1.6);
    for (const [x, z] of [[-6, -4.5], [6, -4.5], [-6, 4.5], [6, 4.5]] as const) lamp(k, x, 3.28, z, 1.4, COLD, 'x', 3.4);
    label({ k, detail, ...c }, 'KEIN ZUTRITT OHNE HELM', 0, H - 0.31, D / 2 - 0.4, 0.3, SAFETY, 0.7, { px: 56 });
  },
  riser({ k }, p) {
    const H = p.size!.y;
    k.cyl('blech', 0, 0, 0, 0.6, 0.6, H, 0xb7bcb6, 1, 24);
    for (let y = 1; y < H - 3; y += 2.6) (k.cyl('metal_dark', 0, y, 0, 0.78, 0.78, 0.22, 0x8f979c, 1, 24), k.cyl('blech', 0, y + 0.8, 0, 0.72, 0.72, 0.9, 0xc4621f, 1, 24));
    for (const a of [0.4, 2.5, 4.6]) rod(k, V(Math.cos(a) * 0.86, 0, Math.sin(a) * 0.86), V(Math.cos(a) * 0.86, H, Math.sin(a) * 0.86), 0.07, 0x5c656a);
  },

  // ------------------------------------------------------------------ Wohnblock
  quarters({ k, detail, ...c }, p) {
    const { x: W, z: D } = p.size!,
      front = W / 2, // Ostseite zum Hof
      zz = (z: number) => z - p.pos.z,
      xx = (x: number) => x - p.pos.x;
    const ctx: Ctx = { k, detail, ...c };
    const side = (at: THREE.Matrix4, fn: (k2: Ctx) => void) => {
      const keep = { ...p.pos };
      const m = new THREE.Matrix4().makeTranslation(keep.x, keep.y, keep.z).multiply(at),
        pos = new THREE.Vector3(),
        q = new THREE.Quaternion();
      m.decompose(pos, q, new THREE.Vector3());
      k.place(pos.x, pos.y, pos.z, new THREE.Euler().setFromQuaternion(q, 'YXZ').y);
      ctx.at = m.clone();
      fn(ctx);
      k.place(keep.x, keep.y, keep.z);
      ctx.at = new THREE.Matrix4().makeTranslation(keep.x, keep.y, keep.z);
    };
    /** Außenwand: Ursprung auf ihrer Mitte am Boden, +z zeigt nach außen; links/rechts wie von außen gesehen */
    const face = (L: number, name: 'e' | 'w' | 'n' | 's') => (q: Ctx) => {
      const flip = name === 'e' || name === 'n' ? -1 : 1; // Kartenkoordinate → Ortskoordinate entlang der Wand
      const open = OPEN[name];
      for (const y0 of [0, 4])
        for (const [a, b, lo, hi] of open[y0 ? 1 : 0]) {
          const mid = flip * ((a + b) / 2 - (name === 'e' || name === 'w' ? p.pos.z : p.pos.x)),
            w = b - a;
          k.shift(mid, y0, 0);
          if (lo) frame(k, 0, lo, 0.02, w, hi - lo);
          else doorway(k, 0, 0.03, w, hi);
          k.shift(-mid, -y0, 0);
        }
      const holes = [...open[0].map((o) => [...o, 0]), ...open[1].map((o) => [...o, 4])].map(([a, b, , , y]) => ({ y, c: flip * ((a + b) / 2 - (name === 'e' || name === 'w' ? p.pos.z : p.pos.x)), w: (b - a) / 2 + 0.25 }));
      const free = (x: number, w: number, y: number) => !holes.some((h) => h.y === y && Math.abs(h.c - x) < h.w + w);
      // Sicken der Blechwand, Deckskante, farbige Bänder
      if (detail > 0.3) for (let x = -L / 2 + 0.5; x < L / 2; x += 1.0) for (const y0 of [0, 4]) if (free(x, 0.03, y0)) k.box('blech', x, y0 + 0.12, 0.012, 0.05, 3.3, 0.028, 0xb9beba);
      k.box('blech', 0, 3.6, 0.03, L + 0.1, 0.4, 0.09, 0x4b565b);
      k.box('blech', 0, 7.25, 0.02, L + 0.06, 0.35, 0.06, ORANGE);
      for (const y0 of [0, 4]) for (let x = -L / 2; x < L / 2 - 0.01; x += 0.5) if (free(x + 0.25, 0.25, y0)) k.box('blech', x + 0.25, y0 + 0.0, 0.016, 0.5, 0.3, 0.036, 0x4b565b);
      // Leitungen, Rettungsringe, Lüfter
      for (let i = 0; i < Math.round(L / 6); i++) {
        const x = -L / 2 + 2 + i * 5.7 + rnd(i, L) * 1.6,
          y0 = i % 2 ? 4 : 0;
        if (!free(x, 0.55, y0)) continue;
        if (i % 3 === 0) {
          k.add('blech', new THREE.TorusGeometry(0.33, 0.085, 8, 22).translate(x, y0 + 1.6, 0.1), 0xe8541c);
          for (let a = 0; a < 4; a++) k.add('blech', new THREE.TorusGeometry(0.33, 0.089, 8, 4, 0.36).rotateZ((a * PI) / 2 + 0.6).translate(x, y0 + 1.6, 0.1), 0xf2efe8);
        } else if (i % 3 === 1) {
          k.box('blech', x, y0 + 2.2, 0.16, 0.95, 0.75, 0.32, 0xb7bdb9);
          for (let j = 0; j < 7; j++) k.box('blech', x, y0 + 2.26 + j * 0.095, 0.325, 0.83, 0.035, 0.02, 0x6a7376);
        } else {
          k.box('blech', x, y0 + 1.1, 0.09, 0.55, 0.8, 0.18, 0x7d868a);
          k.box('glow', x + 0.16, y0 + 1.72, 0.185, 0.05, 0.05, 0.01, [0.2, 1.2, 0.35], 1.6);
          rod(k, V(x, y0 + 1.9, 0.06), V(x, y0 + 3.6, 0.06), 0.03, 0x7d868a);
        }
      }
      void q;
    };
    // Innenverkleidung: helle Kunststoffplatten, unten ein abwischbarer Sockel – mit denselben Öffnungen
    const T = 0.31;
    const lining = (name: 'e' | 'w' | 'n' | 's', c: number, a0: number, a1: number) => {
      const alongX = name === 'n' || name === 's',
        put = (y0: number, a: number, b: number, lo: number, hi: number) => {
          for (const [l, h, tone] of [[lo, Math.min(hi, 1.15), 0x7f9c98], [Math.max(lo, 1.15), hi, 0xdcded6]] as const) {
            if (h - l < 0.02 || b - a < 0.02) continue;
            const m = (a + b) / 2;
            if (alongX) k.box('blech', xx(m), y0 + l, c, b - a, h - l, 0.03, tone);
            else k.box('blech', c, y0 + l, zz(m), 0.03, h - l, b - a, tone);
          }
          if (lo < 1.15 && hi > 1.15) k.box('metal_dark', alongX ? xx((a + b) / 2) : c, y0 + 1.13, alongX ? c : zz((a + b) / 2), alongX ? b - a : 0.045, 0.04, alongX ? 0.045 : b - a, 0xa8b0ae);
        };
      for (const f of [0, 1] as const) {
        const y0 = f * 4 + 0.012;
        let at = a0;
        for (const [a, b, lo, hi] of [...OPEN[name][f]].sort((u, v) => u[0] - v[0])) {
          put(y0, at, a, 0, 3.58);
          if (lo) put(y0, a, b, 0, lo);
          put(y0, a, b, hi, 3.58);
          at = b;
        }
        put(y0, at, a1, 0, 3.58);
      }
    };
    lining('e', W / 2 - T, p.pos.z - D / 2 + 0.3, p.pos.z + D / 2 - 0.3);
    lining('w', -W / 2 + T, p.pos.z - D / 2 + 0.3, p.pos.z + D / 2 - 0.3);
    lining('n', -D / 2 + T, p.pos.x - W / 2 + 0.3, p.pos.x + W / 2 - 0.3);
    lining('s', D / 2 - T, p.pos.x - W / 2 + 0.3, p.pos.x + W / 2 - 0.3);
    // Decken: weiße Kassetten zwischen den Leuchten
    k.box('blech', 0, 7.585, 0, W - 0.62, 0.012, D - 0.62, 0xc9ccc4);
    // unten bleibt das Treppenloch frei
    for (const [x0, x1, z0, z1] of [[-30.98, -18.3, -11.7, 13.7], [-33.7, -30.98, -11.7, 4.1], [-33.7, -30.98, 12.5, 13.7]] as const) k.box('blech', xx((x0 + x1) / 2), 3.585, zz((z0 + z1) / 2), x1 - x0, 0.012, z1 - z0, 0xc9ccc4);
    side(new THREE.Matrix4().makeRotationY(PI / 2).setPosition(front, 0, 0), (q) => {
      face(D, 'e')(q);
      label(q, 'KANTINE', -(5.3 - 1), 2.98, 0.075, 0.34, 0xffffff, 0.9, { px: 64 });
      label(q, 'UMKLEIDE', 8.7, 2.98, 0.075, 0.34, 0xffffff, 0.9, { px: 64 });
      label(q, 'LEITSTAND', 8.7, 6.98, 0.075, 0.34, 0xffffff, 0.9, { px: 64 });
    });
    side(new THREE.Matrix4().makeRotationY(-PI / 2).setPosition(-W / 2, 0, 0), (q) => {
      face(D, 'w')(q);
      label(q, 'BLACKTIDE', 0, 5.4, 0.09, 1.7, 0xffffff, 0.8, { px: 150 });
    });
    side(new THREE.Matrix4().makeRotationY(PI).setPosition(0, 0, -D / 2), face(W, 'n'));
    side(new THREE.Matrix4().setPosition(0, 0, D / 2), (q) => {
      face(W, 's')(q);
      label(q, 'DECK 1', -5.4, 2.2, 0.05, 0.6, 0x2b3338, 0.5, { px: 90 });
    });
    // Treppenhaus und Decken innen: Leuchten, Kabelbahnen
    for (const [x, z, y] of [[-28, 4, 0], [-22, 4, 0], [-26, 10.6, 0], [-29, -7, 0], [-22, -7, 0]] as const) lamp(k, xx(x), y + 3.5, zz(z), 1.5, 0xfff0d8, 'x', 3.6);
    for (const [x, z, col] of [[-29, -5, 0xa8d8ff], [-22, -5, 0xa8d8ff], [-26, 8.4, 0xffd0a0]] as const) lamp(k, xx(x), 7.5, zz(z), 1.5, col, 'x', 3.2);
    if (detail > 0.3)
      for (const [x, y] of [[-30.3, 3.3], [-20.4, 3.3], [-32.4, 7.3]] as const) {
        k.box('metal_dark', xx(x), y, 0, 0.36, 0.05, D - 1, 0x7c858a);
        for (let i = 0; i < 4; i++) rod(k, V(xx(x) - 0.12 + i * 0.08, y + 0.08, -D / 2 + 0.6), V(xx(x) - 0.12 + i * 0.08, y + 0.08, D / 2 - 0.6), 0.022, [0x1c2023, 0x2c5a78, 0x9a3a26, 0x1c2023][i], 'plain', 5);
      }
  },
  mess({ k, ...c }, p) {
    const at = (x: number, z: number) => [x - p.pos.x, z - p.pos.z] as const;
    for (const [tx, tz] of [[-27.6, 1.6], [-22.4, 1.6], [-27.6, 9.4]] as const) {
      const [x, z] = at(tx, tz);
      k.box('wood', x, 0.73, z, 2.6, 0.05, 0.9, 0xc8a87c);
      k.box('metal', x, 0.7, z, 2.5, 0.03, 0.8, 0x8a9296);
      for (const s of [-1, 1]) {
        k.box('blech', x + s * 0.95, 0, z, 0.08, 0.7, 0.5, 0x555f64);
        k.box('wood', x, 0.44, z + s * 0.75, 2.4, 0.05, 0.3, 0xb8946a);
        for (const q of [-0.9, 0.9]) k.box('blech', x + q, 0, z + s * 0.75, 0.06, 0.44, 0.24, 0x555f64);
      }
      for (let i = 0; i < 4; i++) {
        const ox = x - 0.9 + i * 0.6,
          oz = z + (i % 2 ? 0.2 : -0.18);
        if (rnd(i, tx + tz) > 0.35) k.cyl('gloss', ox, 0.78, oz, 0.13, 0.14, 0.02, 0xe9e6dc, 1, 20);
        k.cyl('gloss', ox + 0.24, 0.78, oz + 0.06, 0.036, 0.042, 0.1, [0xb5281f, 0x2f6a8a, 0xe9e6dc][i % 3], 1, 14);
      }
    }
    // Theke mit Warmhaltebecken
    const [x, z] = at(-27.5, 13);
    k.box('metal', x, 0, z, 4.2, 0.95, 0.8, 0xaab1b3);
    k.box('chrome', x, 0.95, z, 4.3, 0.05, 0.9, 0xb9bfc1);
    for (let i = 0; i < 4; i++) k.box('chrome', x - 1.4 + i * 0.9, 0.98, z - 0.05, 0.72, 0.06, 0.46, [0x8a5a34, 0xc8a24a, 0x6d7a3a, 0x9a9f9e][i], 0.9);
    k.box('glass', x, 1.1, z - 0.42, 4.0, 0.4, 0.02, 0xcfe4ea);
    label({ k, ...c }, 'HEUTE: EINTOPF', x, 2.4, z + 0.52, 0.32, 0x1d4a40, 0.95, { yaw: PI, px: 64 });
    // Dienstplan und Uhr an der Trennwand
    const [wx, wz] = at(-20.6, -2.07);
    k.box('blech', wx, 1.2, wz, 1.9, 1.2, 0.03, 0xe9e6dc);
    for (let i = 0; i < 6; i++) k.box('plain', wx - 0.5, 1.32 + i * 0.16, wz + 0.018, 0.7, 0.04, 0.004, 0x5b6468);
    label({ k, ...c }, 'SCHICHTPLAN', wx, 2.26, wz + 0.024, 0.13, 0x23282c, 0.6, { px: 44 });
    k.cyl('gloss', wx + 1.6, 2.2, wz + 0.02, 0.2, 0.2, 0.05, 0xf2efe8, 1, 28, 'z');
    k.box('plain', wx + 1.6, 2.2, wz + 0.05, 0.015, 0.14, 0.006, 0x111416);
    k.box('plain', wx + 1.65, 2.195, wz + 0.05, 0.1, 0.015, 0.006, 0x111416);
  },
  control({ k, detail, ...c }, p) {
    const at = (x: number, z: number) => [x - p.pos.x, z - p.pos.z] as const;
    const [x, z] = at(-19.6, -1.7);
    // Pult entlang des Fensters
    k.box('blech', x, 0, z, 1.2, 0.8, 7, 0x39434a);
    k.box('blech', x, 0.8, z, 1.3, 0.06, 7.1, 0xc9cec9);
    const scr = [[0.15, 0.9, 1.25], [0.2, 1.1, 0.55], [1.2, 0.62, 0.15], [0.15, 0.7, 1.3], [1.15, 0.2, 0.12]] as const;
    for (let i = 0; i < 6; i++) {
      const sz = z - 2.8 + i * 1.12;
      k.box('blech', x - 0.12, 0.86, sz, 0.08, 0.5, 0.92, 0x15191c, 1, [0, 0, 0.14]);
      k.box('glow', x - 0.175, 0.9, sz, 0.01, 0.42, 0.84, scr[i % 5], 0.5, [0, 0, 0.14]);
      for (let j = 0; j < 4; j++) k.box('glow', x - 0.184, 0.95 + j * 0.09, sz - 0.18 + rnd(i, j) * 0.3, 0.006, 0.02, 0.2 + rnd(j, i) * 0.4, [1.4, 1.6, 1.6], 0.75, [0, 0, 0.14]);
      for (let j = 0; j < 6; j++) k.box('glow', x - 0.46, 0.861, sz - 0.34 + j * 0.13, 0.03, 0.012, 0.03, scr[(i + j) % 5], 1.3);
    }
    // Drehstühle
    for (const cz of [-3.4, 0.2]) {
      const [sx, sz] = at(-21.1, cz);
      k.cyl('chrome', sx, 0.05, sz, 0.035, 0.035, 0.42, 0xb0b6b8, 1, 10);
      k.box('stoff', sx, 0.47, sz, 0.5, 0.09, 0.5, 0x23292d);
      k.box('stoff', sx - 0.24, 0.56, sz, 0.07, 0.66, 0.46, 0x23292d);
      for (let i = 0; i < 5; i++) rod(k, V(sx, 0.07, sz), V(sx + Math.cos(i * 1.257) * 0.3, 0.04, sz + Math.sin(i * 1.257) * 0.3), 0.022, DARK);
    }
    // Kartentisch mit leuchtender Seekarte
    const [mx, mz] = at(-26.2, -5.6);
    k.box('blech', mx, 0, mz, 2.6, 0.86, 1.8, 0x39434a);
    k.box('blech', mx, 0.86, mz, 2.8, 0.05, 2, 0x15191c);
    k.box('glow', mx, 0.905, mz, 2.5, 0.01, 1.7, [0.05, 0.22, 0.3], 0.7);
    for (let i = 0; i < 5; i++) k.add('glow', new THREE.TorusGeometry(0.16 + i * 0.13, 0.006, 4, 40).rotateX(-PI / 2).translate(mx + 0.3, 0.92, mz), [0.3, 1.2, 1.4], 0.6);
    k.box('glow', mx + 0.3, 0.92, mz, 0.05, 0.02, 0.05, [2.4, 0.4, 0.2], 1);
    // Funkgerät, Schränke, Tafel an der Trennwand
    const [fx, fz] = at(-31.6, 2.6);
    k.box('blech', fx, 0, fz, 2.2, 2, 0.6, 0x5a656a);
    for (let i = 0; i < 3; i++) (k.box('blech', fx - 0.7 + i * 0.7, 0.2, fz - 0.31, 0.62, 1.6, 0.02, 0x3a4449), k.box('glow', fx - 0.7 + i * 0.7, 1.5, fz - 0.325, 0.36, 0.05, 0.01, scr[i], 1));
    if (detail > 0.3) {
      const [wx, wz] = at(-33.66, -1.2);
      k.box('blech', wx, 1.0, wz, 0.04, 1.3, 2, 0x14191c);
      for (let i = 0; i < 7; i++) k.box('glow', wx + 0.025, 1.14 + i * 0.16, wz - 0.1 + rnd(i, 9) * 0.3, 0.01, 0.04, 1.1 + rnd(i, 4) * 0.5, scr[i % 3], 0.6);
    }
    label({ k, detail, ...c }, 'NOTRUF', x - 0.62, 0.55, at(0, -1.6)[1], 0.18, ORANGE, 1.4, { yaw: -PI / 2, px: 60 });
  },
  bunks({ k }, p) {
    const at = (x: number, z: number) => [x - p.pos.x, z - p.pos.z] as const;
    const bunk = (x: number, z: number, W: number, D: number, tone: number) => {
      const long = D > W;
      for (const y of [0.32, 1.22]) {
        k.box('blech', x, y, z, W, 0.06, D, 0x7d868a);
        k.box('stoff', x, y + 0.06, z, W - 0.08, 0.14, D - 0.08, 0xd9d6cc);
        if (long) (k.box('stoff', x, y + 0.2, z + 0.35, W - 0.06, 0.05, D * 0.62, tone), k.box('stoff', x, y + 0.2, z - D / 2 + 0.28, W * 0.6, 0.1, 0.36, 0xe9e6dc));
        else (k.box('stoff', x + 0.3, y + 0.2, z, W * 0.62, 0.05, D - 0.06, tone), k.box('stoff', x - W / 2 + 0.28, y + 0.2, z, 0.36, 0.1, D * 0.6, 0xe9e6dc));
      }
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) k.box('blech', x + sx * (W / 2 - 0.03), 0, z + sz * (D / 2 - 0.03), 0.06, 1.8, 0.06, 0x59636a);
    };
    for (const [x, tone] of [[-28.6, 0x2f5a74], [-19.6, 0x8a3a26]] as const) {
      const [a, b] = at(x, 12.3);
      bunk(a, b, 1, 2.2, tone);
    }
    const [a, b] = at(-18.85, 5.7);
    bunk(a, b, 0.9, 3.4, 0x4f6a42);
    // Teppich, Hocker, Bilder
    const [tx, tz] = at(-24, 9);
    k.box('stoff', tx, 0, tz, 3.6, 0.015, 2.6, 0x3f4a52);
    k.cyl('wood', tx + 1, 0, tz - 0.4, 0.2, 0.2, 0.45, 0xb8946a, 1, 18);
  },

  // ------------------------------------------------------------------ Hubschrauberdeck
  helideck({ k, detail }, p) {
    const R = p.size!.x,
      K = p.size!.y;
    // Stützen des überhängenden Teils
    for (const [x, z] of [[-9, -6], [-9, 6], [-5, -9], [-5, 9], [-11, 0]] as const) rod(k, V(-3.2, -6, z * 0.75), V(x, -0.6, z), 0.16, STEEL, 'blech', 8);
    for (let z = -11; z <= 11; z += 2.75) {
      const hw = R - Math.max(0, Math.abs(z) - (R - K)) - 0.4;
      beam(k, 'x', -Math.max(hw, 2), 13, z, -0.4, 0.42, 0.24, 0x59625f, 'blech');
    }
    for (const x of [-7, -3.3]) beam(k, 'z', -10, 10, x, -0.82, 0.5, 0.3, 0x59625f, 'blech');
    // Randfeuer und Fangnetz
    const edge: [number, number][] = [];
    for (let i = 0; i <= 13; i++) {
      const z = -R + i * 2,
        hw = R - Math.max(0, Math.abs(z) - (R - K));
      edge.push([-Math.max(hw, 3), z]);
    }
    for (const [x, z] of edge) {
      k.cyl('blech', x + 0.35, 0, z * 0.985, 0.1, 0.09, 0.12, SAFETY, 1, 12);
      k.sphere('glow', x + 0.35, 0.16, z * 0.985, 0.07, [0.35, 1.7, 0.6], 2.4, 1);
    }
    for (let i = 0; i < edge.length - 1; i++) {
      const [x0, z0] = edge[i],
        [x1, z1] = edge[i + 1],
        out = 1.55;
      rod(k, V(x0 - out, 0.2, z0), V(x1 - out, 0.2, z1), 0.035, SAFETY);
      rod(k, V(x0, -0.42, z0), V(x0 - out, 0.2, z0), 0.03, SAFETY);
      if (detail > 0.3) for (let q = 1; q < 5; q++) rod(k, V(x0 - (out * q) / 5, -0.4 + 0.6 * (q / 5), z0), V(x1 - (out * q) / 5, -0.4 + 0.6 * (q / 5), z1), 0.01, 0x9aa1a0, 'plain', 4);
    }
    // Windsack
    rod(k, V(11.8, 0, -11), V(11.8, 5.2, -11), 0.05, HULL);
    k.box('glow', 11.8, 5.2, -11, 0.12, 0.16, 0.12, 0xff2a18, 6);
  },

  // ------------------------------------------------------------------ Pumpenhalle, Werkstatt
  mudhall({ k, detail, ...c }, p) {
    const { x: W, y: H, z: D } = p.size!;
    const ctx: Ctx = { k, detail, ...c };
    // Außenhaut: Sicken und Band, Tore gerahmt
    const holes: Record<string, [number, number][]> = { n: [[-4.5, -1.9]], s: [[-1.5, 1.3]], w: [[1.9, 4.7], [-4, -2]], e: [[1.3, 3.3]] };
    const run = (axis: 'x' | 'z', c0: number, sign: number, L: number, gap: [number, number][]) => {
      for (let a = -L / 2 + 0.4; a < L / 2; a += 0.8) {
        if (gap.some(([g0, g1]) => a > g0 - 0.12 && a < g1 + 0.12)) continue;
        if (axis === 'x') k.box('blech', a, 0.1, c0 + sign * 0.015, 0.06, H - 0.2, 0.03, 0x6d8a7c);
        else k.box('blech', c0 + sign * 0.015, 0.1, a, 0.03, H - 0.2, 0.06, 0x6d8a7c);
      }
      if (axis === 'x') k.box('blech', 0, H - 0.42, c0 + sign * 0.025, L + 0.06, 0.4, 0.05, ORANGE);
      else k.box('blech', c0 + sign * 0.025, H - 0.42, 0, 0.05, 0.4, L + 0.06, ORANGE);
    };
    run('x', -D / 2, -1, W, holes.n);
    run('x', D / 2, 1, W, holes.s);
    run('z', -W / 2, -1, D, holes.w);
    run('z', W / 2, 1, D, holes.e);
    k.shift(0, 0, D / 2 + 0.03);
    k.shift(-0.1, 0, 0);
    doorway(k, 0, 0, 2.8, 2.8);
    k.shift(0.1, 0, 0);
    label(ctx, 'PUMPENHALLE', 3.7, 3.4, D / 2 + 0.07, 0.36, 0xffffff, 0.85, { px: 64 });
    k.shift(0, 0, -D / 2 - 0.03);
    // Deckenträger und Leuchten
    for (let x = -W / 2 + 1.4; x < W / 2; x += 2.5) beam(k, 'z', -D / 2 + 0.3, D / 2 - 0.3, x, H, 0.3, 0.2, 0x59625f, 'blech');
    for (const [x, z] of [[21, -14], [28, -13], [25, -20.6]] as const) lamp(k, x - p.pos.x, 3.12, z - p.pos.z, 1.6, 0xe4ffe0, 'x', 4);
    // Rohre an der Ostwand und über die Tanks
    pipe(k, [V(W / 2 - 0.7, 0.4, -D / 2 + 0.6), V(W / 2 - 0.7, 3.0, -D / 2 + 0.6), V(W / 2 - 0.7, 3.0, D / 2 - 0.7), V(W / 2 - 0.7, 0.4, D / 2 - 0.7)], 0.16, 0x4f7a4b, 2);
    pipe(k, [V(-3.5, 1.2, -0.8), V(-3.5, 2.8, -0.8), V(2.2, 2.8, -0.8), V(2.2, 2.35, -0.8)], 0.13, 0x3f6d86, 2);
    pipe(k, [V(-W / 2 + 0.5, 0.3, -5.6), V(-W / 2 + 0.5, 2.9, -5.6), V(4, 2.9, -5.6)], 0.1, 0xa8552a, 2);
  },
  mudtank({ k, ...c }, p) {
    const { x: W, y: H, z: D } = p.size!;
    k.box('blech', 0, 0.12, 0, W, H - 0.2, D, 0x4d6f63);
    k.box('metal_dark', 0, 0, 0, W - 0.2, 0.12, D - 0.2, 0x5b646a);
    for (let i = 0; i <= 4; i++) for (const s of [-1, 1]) k.box('blech', -W / 2 + (W * i) / 4, 0.12, s * (D / 2 + 0.03), 0.08, H - 0.2, 0.08, 0x3f5d53);
    for (const s of [-1, 1]) (k.box('blech', 0, H - 0.12, s * (D / 2 - 0.02), W + 0.1, 0.1, 0.12, SAFETY), k.box('blech', s * (W / 2 - 0.02), H - 0.12, 0, 0.12, 0.1, D, SAFETY));
    k.box('gloss', 0, H - 0.22, 0, W - 0.2, 0.02, D - 0.2, 0x3a332a);
    k.cyl('blech', W / 2 - 0.5, H - 0.1, 0, 0.26, 0.26, 0.2, 0x2f6a8a, 1, 18);
    wheel(k, -W / 2 + 0.6, 0.8, D / 2 + 0.16, 0.2);
    label({ k, ...c }, 'SPÜLUNG', 0.35, 1.35, D / 2 + 0.075, 0.34, 0xf2efe8, 0.6, { px: 72 });
  },
  pump({ k }, p) {
    const { x: W, y: H, z: D } = p.size!;
    k.box('blech', 0, 0, 0, W, 0.18, D, DARK);
    k.cyl('blech', 0, 0.78, -0.5, 0.46, 0.46, 1.0, 0x2f6a8a, 1, 24, 'z');
    for (let i = 0; i < 14; i++) k.box('blech', Math.cos((i * PI) / 7) * 0.48, 0.76 + Math.sin((i * PI) / 7) * 0.48, -0.5, 0.03, 0.05, 0.9, 0x2a5e7a);
    k.box('blech', 0.3, 1.18, -0.5, 0.4, H - 1.2, 0.4, 0x39434a);
    k.cyl('metal_dark', 0, 0.78, 0.16, 0.12, 0.12, 0.4, 0xaeb4b6, 1, 14, 'z');
    k.cyl('blech', 0, 0.74, 0.62, 0.5, 0.42, 0.42, 0xb5281f, 1, 26, 'z');
    k.cyl('blech', 0, 1.0, 0.62, 0.16, 0.16, H - 1.0, 0xb5281f, 1, 16);
    k.cyl('metal_dark', 0, H - 0.08, 0.62, 0.26, 0.26, 0.07, 0x9aa1a5, 1, 18);
    k.cyl('blech', 0, 0.74, D / 2 - 0.12, 0.2, 0.2, 0.3, 0x8d9498, 1, 16, 'z');
    wheel(k, 0, 0.74, D / 2 + 0.06, 0.2, SAFETY);
    k.box('glow', 0.3, 1.3, -0.29, 0.12, 0.05, 0.01, [0.2, 1.4, 0.4], 1.4);
  },
  workshop({ k, detail, ...c }, p) {
    const { x: W, y: H, z: D } = p.size!;
    const ctx: Ctx = { k, detail, ...c };
    for (const s of [-1, 1]) {
      for (let a = -W / 2 + 0.4; a < W / 2; a += 0.8) if (s > 0 || a < -1.1 || a > 1.9) if (s < 0 || a < -4.2 || a > -1.8) k.box('blech', a, 0.1, s * (D / 2 + 0.015), 0.06, H - 0.1, 0.03, 0xa88a4c);
      k.box('blech', 0, H - 0.02, s * (D / 2 + 0.04), W + 0.2, 0.44, 0.08, 0x4b565b);
      k.box('blech', s * (W / 2 + 0.04), H - 0.02, 0, 0.08, 0.44, D + 0.2, 0x4b565b);
    }
    k.shift(0.4, 0, -D / 2 - 0.03);
    doorway(k, 0, -0.0, 2.8, 2.6, SAFETY);
    k.shift(-0.4, 0, D / 2 + 0.03);
    label(ctx, 'WERKSTATT', -3.6, 3.02, -D / 2 - 0.04, 0.4, 0xffffff, 0.85, { yaw: PI, px: 72 });
    for (const s of [-1, 1]) lamp(k, s * 3, 3.2, -0.1, 1.8, 0xfff0d8, 'x', 4);
    // Werkbank, Lochwand, Schraubstock
    const bx = 4,
      bz = 2.6;
    k.box('wood', bx, 0.88, bz, 2.8, 0.07, 1, 0xa8845a);
    for (const s of [-1, 1]) k.box('blech', bx + s * 1.2, 0, bz, 0.5, 0.88, 0.8, 0xb5281f);
    k.box('blech', bx, 1.25, D / 2 - 0.33, 2.8, 1.2, 0.03, 0x59636a);
    for (let i = 0; i < 9; i++) k.box(i % 3 ? 'chrome' : 'blech', bx - 1.2 + i * 0.3, 1.5 + (i % 2) * 0.35, D / 2 - 0.36, 0.05, 0.32 + rnd(i, 2) * 0.2, 0.03, i % 3 ? 0xb9bfc1 : 0xb5281f, 1, [0, 0, (rnd(i, 5) - 0.5) * 0.3]);
    k.box('metal_dark', bx - 0.9, 0.95, bz - 0.3, 0.2, 0.2, 0.32, 0x4a5a66);
    // Regal mit Kisten
    for (let y = 0; y < 4; y++) k.box('metal_dark', -5.2, 0.1 + y * 0.6, 1.6, 0.7, 0.03, 2.6, 0x8a9296);
    for (let i = 0; i < 9; i++) k.box('plain', -5.2, 0.13 + (i % 3) * 0.6, 0.7 + Math.floor(i / 3) * 0.85, 0.5, 0.32, 0.6, [0x2f5a74, 0xb5281f, 0x6b6f60][(i * 5) % 3]);
  },

  // ------------------------------------------------------------------ Kran, Fackel, Boote, Kleingerät
  crane({ k, ...c }, p) {
    const H = p.size!.y;
    // Der Sockel selbst ist ein Kollisionskörper mit eigener Oberfläche; hier Ringe, Leiter und der Kabinenkranz
    for (const y of [0, 2.6, 5.2, H - 0.3]) k.box('blech', 0, y, 0, 3.32, 0.3, 3.32, 0x9a6c14);
    k.cyl('metal_dark', 0, H, 0, 1.8, 1.8, 0.4, 0x6e777c, 1, 36);
    for (const z of [-0.25, 0.25]) rod(k, V(-1.68, 0.3, z - 0.9), V(-1.68, H, z - 0.9), 0.03, HULL);
    for (let y = 0.6; y < H; y += 0.36) rod(k, V(-1.68, y, -1.15), V(-1.68, y, -0.65), 0.018, HULL, 'blech', 5);
    label({ k, ...c }, 'K1', 0, 3.9, 1.63, 1.3, 0x1b1f22, 0.45, { px: 130 });
    label({ k, ...c }, 'MAX 40 T', 0, 2.95, 1.63, 0.36, 0x1b1f22, 0.45, { px: 72 });
  },
  flare({ k }, p) {
    // Fackelausleger: Dreigurt-Fachwerk schräg nach Nordosten hinaus
    const to = V(p.to!.x - p.pos.x, p.to!.y - p.pos.y, p.to!.z - p.pos.z),
      dir = to.clone().normalize(),
      side = V(-dir.z, 0, dir.x).normalize(),
      up = side.clone().cross(dir).normalize(),
      L = to.length(),
      n = 16;
    const node = (i: number, j: number) => {
      const t = i / n,
        r = THREE.MathUtils.lerp(0.95, 0.3, t),
        a = PI / 2 + (j * PI * 2) / 3;
      return dir.clone().multiplyScalar(L * t).addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).add(V(0, 1.9 * (1 - t), 0));
    };
    for (let j = 0; j < 3; j++)
      for (let i = 0; i < n; i++) {
        const col = Math.floor(i / 2) % 2 ? HULL : RED;
        rod(k, node(i, j), node(i + 1, j), 0.075, col, 'blech', 6);
        rod(k, node(i, j), node(i + 1, (j + 1) % 3), 0.04, col, 'blech', 5);
        rod(k, node(i + 1, j), node(i + 1, (j + 1) % 3), 0.04, col, 'blech', 5);
      }
    pipe(k, [V(-1.6, 0.6, 1.2), V(0, 1.9, 0), dir.clone().multiplyScalar(L)], 0.14, 0x8d9498, 6);
    k.cyl('metal_dark', to.x, to.y, to.z, 0.24, 0.42, 1.1, 0x6b5a4c, 1, 20);
    k.box('blech', 0, 0, 0, 1.6, 0.4, 1.6, DARK);
    for (const s of [-1, 1]) rod(k, V(s * 0.7, 0.3, 0.7), node(3, 2), 0.1, STEEL);
  },
  lampmast({ k }, p) {
    const H = p.size!.y;
    k.cyl('blech', 0, 0, 0, 0.14, 0.09, H, 0x6d777b, 1, 12);
    k.box('metal_dark', 0, 0, 0, 0.5, 0.05, 0.5, 0x9aa1a5);
    k.box('blech', 0, H - 0.1, 0, 1.9, 0.1, 0.12, 0x4b565b);
    for (const x of [-0.65, 0, 0.65]) {
      k.box('blech', x, H - 0.42, -0.14, 0.5, 0.36, 0.2, 0x2b3236, 1, [-0.5, 0, 0]);
      k.box('glow', x, H - 0.42, -0.25, 0.42, 0.28, 0.02, WORK, 7, [-0.5, 0, 0]);
    }
  },
  lifeboat({ k, ...c }, p) {
    const { x: W, z: D } = p.size!;
    // Rumpf und Haube als gestreckte Drehkörper
    const hull = new THREE.SphereGeometry(1, 36, 18, 0, PI * 2, PI / 2, PI / 2).scale(W / 2, 1.35, D / 2).translate(0, 1.35, 0);
    k.add('blech', hull, 0xe8541c);
    k.add('blech', new THREE.SphereGeometry(1, 36, 14, 0, PI * 2, 0, PI / 2).scale(W / 2 - 0.1, 1.35, D / 2 - 0.12).translate(0, 1.5, 0), 0xf07026);
    k.add('blech', new THREE.TorusGeometry(1, 0.05, 6, 48).rotateX(PI / 2).scale(W / 2, 1.8, D / 2).translate(0, 1.42, 0), HULL);
    k.box('blech', 1.5, 2.3, 0, 1.3, 0.75, 1.3, 0xf07026);
    for (const s of [-1, 1]) (k.box('gloss', 1.5, 2.55, s * 0.655, 0.9, 0.3, 0.01, 0x10181d), k.box('gloss', 1.5 + s * 0.655, 2.55, 0, 0.01, 0.3, 0.9, 0x10181d));
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) k.cyl('gloss', -2.4 + i * 0.85, 1.95, s * (D / 2 - 0.42 + Math.abs(i - 2) * -0.05), 0.13, 0.13, 0.06, 0x10181d, 1, 14, 'z');
    // Davits
    for (const x of [-2.3, 2.3]) {
      rod(k, V(x, -0.4, D / 2 + 0.1), V(x, 3.6, D / 2 + 0.1), 0.13, HULL);
      rod(k, V(x, 3.6, D / 2 + 0.1), V(x, 3.9, -0.2), 0.12, HULL);
      rod(k, V(x, 2.6, 0), V(x, 3.85, 0), 0.03, DARK);
    }
    label({ k, ...c }, 'BLACKTIDE', 0, 1.05, -D / 2 - 0.02 + 0.1, 0.34, 0xffffff, 0.8, { yaw: PI, px: 72 });
  },
  piperack({ k }, p) {
    const { x: W, y: H, z: D } = p.size!;
    for (const s of [-1, 0, 1]) (k.box('blech', s * (W / 2 - 0.4), 0, 0, 0.16, 0.16, D, 0x4b565b), [-1, 1].forEach((q) => k.box('blech', s * (W / 2 - 0.4), 0, q * (D / 2 - 0.05), 0.12, H + 0.1, 0.1, SAFETY)));
    const r = 0.135,
      n = Math.floor((D - 0.3) / (2 * r));
    for (let row = 0; row < 4; row++)
      for (let i = 0; i < n - row; i++) {
        const z = -((n - row - 1) * r) + i * 2 * r,
          y = 0.16 + r + row * r * 1.75;
        const off = (rnd(row, i) - 0.5) * 0.24,
          tone = [0x7a6552, 0x6b6f70, 0x8a7058, 0x5d6466][Math.floor(rnd(i, row + 7) * 4)];
        k.cyl('blech', off, y, z, r, r, W - 0.3, tone, 1, 10, 'x');
        for (const s of [-1, 1]) (k.cyl('blech', off + s * (W / 2 - 0.22), y, z, r + 0.012, r + 0.012, 0.2, i % 5 ? 0x9b3127 : SAFETY, 1, 10, 'x'), k.cyl('plain', off + s * (W / 2 - 0.118), y, z, r * 0.72, r * 0.72, 0.012, 0x08090a, 1, 10, 'x'));
      }
  },
  winch({ k }, p) {
    const { x: W, y: H, z: D } = p.size!;
    k.box('blech', 0, 0, 0, W, 0.14, D, DARK);
    if (p.text === 'fan') {
      k.box('blech', 0, 0.14, 0, W, H - 0.3, D, 0xb7bdb9);
      k.cyl('blech', 0, H - 0.16, 0, W * 0.42, W * 0.42, 0.16, 0x59636a, 1, 30);
      k.cyl('plain', 0, H - 0.02, 0, W * 0.38, W * 0.38, 0.02, 0x101316, 1, 30);
      for (let i = 0; i < 6; i++) k.box('metal_dark', Math.cos((i * PI) / 3) * W * 0.18, H - 0.015, Math.sin((i * PI) / 3) * W * 0.18, W * 0.34, 0.02, 0.16, 0x8a9296, 1, [0.2, (-i * PI) / 3, 0]);
      for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.box('blech', 0, 0.28 + i * 0.13, s * (D / 2 + 0.012), W - 0.3, 0.05, 0.02, 0x7a8384);
      return;
    }
    for (const s of [-1, 1]) k.box('blech', s * (W / 2 - 0.14), 0.14, 0, 0.16, H - 0.2, D - 0.5, SAFETY);
    k.cyl('metal_dark', 0, H * 0.52, 0, 0.32, 0.32, W - 0.5, 0x6e7478, 1, 22, 'x');
    for (let i = -7; i <= 7; i++) k.cyl('plain', i * 0.115, H * 0.52, 0, 0.42 - Math.abs(i % 3) * 0.02, 0.42 - Math.abs(i % 3) * 0.02, 0.09, i % 2 ? 0x34393b : 0x2a2e30, 1, 18, 'x');
    k.cyl('blech', W / 2 - 0.02, H * 0.52, 0, 0.24, 0.24, 0.3, 0x2f6a8a, 1, 16, 'x');
    wheel(k, -W / 2 + 0.3, H * 0.62, D / 2 - 0.12, 0.17);
  },
  manifold({ k }, p) {
    const { x: W, y: H, z: D } = p.size!;
    for (const s of [-1, 1]) k.box('blech', 0, 0, s * (D / 2 - 0.2), W, 0.1, 0.16, DARK);
    const cols = [0x3f6d86, 0xa8552a, 0x4f7a4b];
    for (let i = 0; i < 3; i++) {
      const z = (i - 1) * 1.05;
      k.cyl('blech', 0, 0.1, z, 0.16, 0.16, H - 0.3, cols[i], 1, 14);
      k.cyl('metal_dark', 0, 0.42, z, 0.27, 0.27, 0.07, 0x9aa1a5, 1, 16);
      k.cyl('blech', 0, 0.55, z, 0.27, 0.27, 0.34, cols[i], 1, 16);
      k.add('blech', new THREE.TorusGeometry(0.22, 0.03, 6, 18).rotateX(PI / 2).translate(0, H - 0.06, z), RED);
      rod(k, V(0, H - 0.3, z), V(0, H - 0.06, z), 0.03, 0xb0b6b8, 'metal_dark');
      rod(k, V(-0.22, H - 0.06, z), V(0.22, H - 0.06, z), 0.02, RED);
    }
    k.cyl('blech', 0, 0.3, 0, 0.13, 0.13, D, 0x8d9498, 1, 14, 'z');
    k.cyl('blech', 0.32, 0.72, 0, 0.1, 0.1, D - 0.3, 0x8d9498, 1, 12, 'z');
  },
  locker({ k, ...c }, p) {
    // Der Schein des Schranks (frei/leer) kommt aus shiftFx.ts
    const med = p.text === 'med',
      col = med ? 0xe9ece8 : 0x59683a;
    k.box('blech', 0, 0.75, 0.12, 0.95, 1.05, 0.24, col);
    k.box('blech', 0, 0.78, 0.245, 0.89, 0.99, 0.014, med ? 0xdfe3df : 0x4e5c33);
    k.box('chrome', 0.36, 1.22, 0.265, 0.03, 0.16, 0.03, 0xb9bfc1);
    for (const y of [0.92, 1.56]) k.box('metal_dark', -0.455, y, 0.255, 0.05, 0.12, 0.03, 0x8f979c);
    const ctx: Ctx = { k, ...c };
    if (med) {
      // grünes Erste-Hilfe-Zeichen (Herz und Puls), kein Kreuz
      const s = new THREE.Shape().moveTo(0, -0.15).bezierCurveTo(-0.24, 0.02, -0.17, 0.2, 0, 0.08).bezierCurveTo(0.17, 0.2, 0.24, 0.02, 0, -0.15);
      k.slab('blech', s, 0, 1.38, 0.252, 0.008, 0x1f9a58);
      label(ctx, 'ERSTE HILFE', 0, 1.02, 0.262, 0.11, 0x1f7a48, 0.75, { px: 48 });
    } else {
      for (let i = 0; i < 3; i++) (k.cyl('blech', -0.13 + i * 0.13, 1.26, 0.262, 0.036, 0.036, 0.2, 0xd9b13a, 1, 10), k.cyl('blech', -0.13 + i * 0.13, 1.46, 0.262, 0.036, 0.004, 0.07, 0xb06a35, 1, 10));
      label(ctx, 'MUNITION', 0, 1.02, 0.262, 0.13, 0xf0e2b8, 0.8, { px: 48 });
    }
  },
  task({ k, ...c }, p) {
    // Schaltkasten mit Hebel; Anzeige und Lichtsäule kommen aus shiftFx.ts
    k.box('blech', 0, 0, 0.1, 0.12, 1.0, 0.12, 0x4b565b);
    k.box('blech', 0, 0.85, 0.12, 0.72, 0.8, 0.22, 0xd9a21c);
    k.box('blech', 0, 0.89, 0.236, 0.64, 0.72, 0.014, 0x2a3135);
    stripes(k, -0.36, 0.36, 1.65, 0.12, 0.05);
    k.cyl('blech', 0.17, 1.12, 0.27, 0.075, 0.075, 0.05, RED, 1, 18, 'z');
    rod(k, V(-0.14, 1.05, 0.25), V(-0.14, 1.32, 0.36), 0.022, 0xb9bfc1, 'chrome');
    k.sphere('gloss', -0.14, 1.33, 0.365, 0.04, RED, 1, 2);
    const s = (p.text ?? '').split(' ')[0].toUpperCase();
    label({ k, ...c }, s, 0, 1.5, 0.25, 0.09, 0xffffff, 1, { px: 44 });
  },
};
/** Öffnungen des Wohnblocks [von, bis, unten, oben] je Seite und Geschoss, wie in maps/blacktide.ts */
const OPEN: Record<'n' | 'e' | 's' | 'w', [number, number, number, number][][]> = {
  n: [[[-28, -25.4, 0, 2.5]], [[-32, -29, 0.9, 2.5], [-28, -25.4, 0, 2.5]]],
  e: [[[-9, -6.4, 0, 2.5], [-0.6, 1.8, 1, 2.3], [4, 6.6, 0, 2.5], [9, 11.4, 1, 2.3]], [[-9, -6.4, 0, 2.5], [-5.4, -1.4, 0.9, 2.6], [-0.8, 2.4, 0.9, 2.6], [8, 10, 1, 2.3]]],
  s: [[[-24, -21.4, 0, 2.5]], [[-22.4, -20.4, 0, 2.5]]],
  w: [[[-0.8, 1.6, 1, 2.3]], [[-8, -4, 0.9, 2.5], [7, 9, 1, 2.3]]],
};

/** Verstrebungen zwischen den vier Säulen und unter dem Hubschrauberdeck */
export function bracing(k: PlaceKit) {
  k.place(0, 0, 0);
  const L = [V(-26, 0, -8), V(26, 0, -8), V(26, 0, 21), V(-26, 0, 20)];
  for (let i = 0; i < 4; i++) {
    const a = L[i],
      b = L[(i + 1) % 4],
      m = a.clone().lerp(b, 0.5);
    const at = (p: THREE.Vector3, y: number) => V(p.x, y, p.z);
    rod(k, at(a, -10.6), at(b, -10.6), 0.55, 0x4c4336, 'blech', 16);
    rod(k, at(a, -10.6), at(m, -1.2), 0.38, 0x7a6334, 'blech', 14);
    rod(k, at(b, -10.6), at(m, -1.2), 0.38, 0x7a6334, 'blech', 14);
  }
}
