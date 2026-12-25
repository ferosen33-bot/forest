import * as THREE from 'three';
import { FIRE, SMOKE, WEAPON_BY_ID, type FlightPath, type GrenadeKind, type NadeSpot, type Vec3 } from '@strike/shared';

/** Farbe je Granate – dieselbe in der Welt, auf der Minikarte und im Menü */
export const NADE_COLOR: Record<GrenadeKind, string> = { smoke: '#bcd4ea', flash: '#ffe25a', frag: '#ff6a55', fire: '#ffa12e' };
export const NADE_SHORT: Record<GrenadeKind, string> = { smoke: 'Rauch', flash: 'Blend', frag: 'Splitter', fire: 'Brand' };
/** Wirkungskreis am Boden (m); die Blendgranate hat keinen festen */
const REACH: Record<GrenadeKind, number> = { smoke: SMOKE.blast.radius, fire: FIRE.radius, frag: WEAPON_BY_ID.frag.range, flash: 0 };

const MAX = 180;
/** Bis hierhin blendet der gezeichnete Anfang der Bahn von der Hand auf die wahre Bahn über (Punkte) */
const FROM_HAND = 14;

/**
 * Band entlang der Flugbahn, in Bildpunkten gleich breit. Wird zweimal gezeichnet: kräftig, wo man es sieht,
 * und blass, wo eine Wand davor ist.
 */
class Ribbon {
  readonly group = new THREE.Group();
  private geo = new THREE.BufferGeometry();
  private at: THREE.BufferAttribute[];
  private mats: THREE.ShaderMaterial[];

  constructor(width: number, order: number) {
    this.at = ['position', 'prev', 'next'].map((n) => {
      const a = new THREE.BufferAttribute(new Float32Array(MAX * 6), 3).setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(n, a);
      return a;
    });
    const side = new Float32Array(MAX * 4),
      idx: number[] = [];
    for (let i = 0; i < MAX; i++) {
      side.set([-1, i, 1, i], i * 4);
      if (i < MAX - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    this.geo.setAttribute('side', new THREE.BufferAttribute(side, 2));
    this.geo.setIndex(idx);
    this.mats = [false, true].map(
      (hidden) =>
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          depthFunc: hidden ? THREE.GreaterDepth : THREE.LessEqualDepth,
          uniforms: { color: { value: new THREE.Color() }, opacity: { value: 1 }, weak: { value: hidden ? 0.3 : 1 }, width: { value: width }, res: { value: new THREE.Vector2(1, 1) }, time: { value: 0 } },
          vertexShader: `
            attribute vec3 prev, next; attribute vec2 side;
            uniform vec2 res; uniform float width;
            varying float vSide, vAt;
            void main() {
              vec4 c = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
              vec4 a = projectionMatrix * modelViewMatrix * vec4(prev, 1.0);
              vec4 b = projectionMatrix * modelViewMatrix * vec4(next, 1.0);
              vec2 d = (b.xy / max(b.w, 0.05) - a.xy / max(a.w, 0.05)) * res;
              float l = length(d);
              vec2 n = l > 1e-4 ? vec2(-d.y, d.x) / l : vec2(0.0, 1.0);
              c.xy += n * side.x * width / res * c.w;
              vSide = side.x; vAt = side.y;
              gl_Position = c;
            }`,
          // Striche wandern in Flugrichtung
          fragmentShader: `
            uniform vec3 color; uniform float opacity, weak, time;
            varying float vSide, vAt;
            void main() {
              float edge = 1.0 - smoothstep(0.45, 1.0, abs(vSide));
              float dash = smoothstep(0.0, 0.12, 0.7 - abs(fract(vAt / 6.0 - time * 1.6) - 0.5) * 2.0);
              gl_FragColor = vec4(color, opacity * weak * edge * mix(0.35, 1.0, dash));
            }`,
        }),
    );
    for (const m of this.mats) {
      const mesh = new THREE.Mesh(this.geo, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.group.add(mesh);
    }
    this.set([{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }]);
  }

  /** `hand`: Versatz des gezeichneten Anfangs, damit die Bahn nicht genau in der Bildmitte beginnt */
  set(pts: Vec3[], hand?: THREE.Vector3) {
    const n = Math.min(MAX, pts.length);
    const [cur, prev, next] = this.at.map((a) => a.array as Float32Array);
    const p = (i: number, out: Float32Array, o: number) => {
      const v = pts[i],
        k = hand ? Math.max(0, 1 - i / FROM_HAND) ** 2 : 0;
      out[o] = out[o + 3] = v.x + (hand ? hand.x * k : 0);
      out[o + 1] = out[o + 4] = v.y + (hand ? hand.y * k : 0);
      out[o + 2] = out[o + 5] = v.z + (hand ? hand.z * k : 0);
    };
    for (let i = 0; i < n; i++) {
      p(i, cur, i * 6);
      p(Math.max(0, i - 1), prev, i * 6);
      p(Math.min(n - 1, i + 1), next, i * 6);
    }
    for (const a of this.at) a.needsUpdate = true;
    this.geo.setDrawRange(0, Math.max(0, n - 1) * 6);
  }

  look(color: string, opacity: number) {
    for (const m of this.mats) {
      (m.uniforms.color.value as THREE.Color).set(color).multiplyScalar(1.5);
      m.uniforms.opacity.value = opacity;
    }
  }
  frame(time: number, w: number, h: number) {
    for (const m of this.mats) {
      m.uniforms.time.value = time;
      (m.uniforms.res.value as THREE.Vector2).set(w, h);
    }
  }
  dispose() {
    this.geo.dispose();
    for (const m of this.mats) m.dispose();
  }
}

function sprite(w: number, h: number, depthTest: boolean, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest, depthWrite: false, transparent: true, sizeAttenuation: false, fog: false }));
  s.renderOrder = 12;
  return s;
}

const ring = (r: number, w: number) => new THREE.RingGeometry(r - w, r, 56).rotateX(-Math.PI / 2);
const flat = (color: string, opacity: number, depthTest = true) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });

/** Zündpunkt: Zielzeichen in fester Bildgröße (auch hinter Wänden) und der Wirkungskreis am Boden */
class Landing {
  readonly group = new THREE.Group();
  private mark: THREE.Sprite;
  private disc: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private edge: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  constructor() {
    this.mark = sprite(64, 64, false, (g) => {
      for (const [w, col] of [
        [9, 'rgba(0,0,0,0.6)'],
        [4.5, '#fff'],
      ] as const) {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        g.arc(32, 32, 19, 0, Math.PI * 2);
        g.moveTo(32, 6);
        g.lineTo(32, 20);
        g.moveTo(32, 44);
        g.lineTo(32, 58);
        g.moveTo(6, 32);
        g.lineTo(20, 32);
        g.moveTo(44, 32);
        g.lineTo(58, 32);
        g.stroke();
      }
    });
    this.mark.scale.set(0.05, 0.05, 1);
    this.edge = new THREE.Mesh(ring(1, 0.025), flat('#fff', 0.8));
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 56).rotateX(-Math.PI / 2), flat('#fff', 0.1));
    this.edge.renderOrder = this.disc.renderOrder = 9;
    this.group.add(this.mark, this.disc, this.edge);
  }

  /** `floor`: Höhe des Bodens darunter, null = keiner in der Nähe */
  set(kind: GrenadeKind, end: Vec3, floor: number | null, strength: number) {
    this.mark.position.set(end.x, end.y, end.z);
    this.mark.material.color.set(NADE_COLOR[kind]);
    this.mark.material.opacity = strength;
    const r = REACH[kind];
    this.edge.visible = this.disc.visible = floor !== null && r > 0;
    if (floor === null) return;
    for (const m of [this.edge, this.disc]) {
      m.position.set(end.x, floor + 0.04, end.z);
      m.scale.setScalar(r || 1);
      m.material.color.set(NADE_COLOR[kind]);
    }
    this.edge.material.opacity = 0.75 * strength;
    this.disc.material.opacity = 0.09 * strength;
  }
  dispose() {
    this.mark.material.map?.dispose();
    this.mark.material.dispose();
    for (const m of [this.edge, this.disc]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}

interface SpotMark {
  spot: NadeSpot;
  root: THREE.Group;
  tag: THREE.Sprite;
}

/** Ab hier blenden die Schilder der Wurfstellen aus (m) */
const TAG_FAR = 38;

/** Alles, was die Granatenübung in die Welt zeichnet: Flugbahnen, Zündpunkt, Wurfstellen und der Zielkreis */
export class NadeOverlay {
  readonly group = new THREE.Group();
  private preview = new Ribbon(3.4, 11);
  private last = new Ribbon(2.6, 10);
  private friend = new Ribbon(2.6, 10);
  private next = new Landing();
  private done = new Landing();
  private friendDone = new Landing();
  private aim: THREE.Sprite;
  private marks: SpotMark[] = [];
  private spotGeo = [ring(0.46, 0.06), new THREE.CircleGeometry(0.4, 40).rotateX(-Math.PI / 2)];
  private spotMats = new Map<GrenadeKind, THREE.Material[]>();
  private hand = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.aim = sprite(128, 128, false, (g) => {
      for (const [w, col] of [
        [11, 'rgba(0,0,0,0.55)'],
        [5, '#fff'],
      ] as const) {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        g.arc(64, 64, 50, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = col;
        g.beginPath();
        g.arc(64, 64, w * 0.75, 0, Math.PI * 2);
        g.fill();
      }
    });
    this.aim.scale.set(0.075, 0.075, 1);
    this.aim.renderOrder = 13;
    this.group.add(this.preview.group, this.last.group, this.friend.group, this.next.group, this.done.group, this.friendDone.group, this.aim);
    for (const o of [this.last.group, this.done.group, this.friend.group, this.friendDone.group, this.aim]) o.visible = false;
    this.group.name = 'nades';
    // erst sichtbar, wenn geladen ist (Spiegelbilder der Umgebung entstehen vorher)
    this.group.visible = false;
    scene.add(this.group);
  }

  private spotMat(k: GrenadeKind) {
    let m = this.spotMats.get(k);
    if (!m) this.spotMats.set(k, (m = [flat(NADE_COLOR[k], 0.95), flat(NADE_COLOR[k], 0.16)]));
    return m;
  }

  /** Alle Wurfstellen neu setzen (gespeichert, umbenannt, gelöscht, geteilt) */
  setSpots(spots: readonly NadeSpot[]) {
    for (const m of this.marks) {
      m.root.removeFromParent();
      m.tag.material.map?.dispose();
      m.tag.material.dispose();
    }
    this.marks = [];
    for (const spot of spots) {
      // Eigene und geteilte tragen ihren Namen auf dem Schild
      const label = spot.name || NADE_SHORT[spot.kind];
      const root = new THREE.Group();
      root.position.set(spot.from.x, spot.from.y + 0.03, spot.from.z);
      this.spotGeo.forEach((g, i) => {
        const m = new THREE.Mesh(g, this.spotMat(spot.kind)[i]);
        m.renderOrder = 8;
        root.add(m);
      });
      const tag = sprite(224, 56, true, (g) => {
        g.fillStyle = 'rgba(9,13,20,0.78)';
        g.fillRect(0, 4, 224, 48);
        g.fillStyle = NADE_COLOR[spot.kind];
        g.fillRect(0, 4, 8, 48);
        g.font = '700 32px "Chakra Petch", "Segoe UI", system-ui, sans-serif';
        g.textBaseline = 'middle';
        g.fillText(spot.id, 22, 30);
        const x = 34 + g.measureText(spot.id).width;
        g.fillStyle = '#fff';
        g.font = '600 27px "Chakra Petch", "Segoe UI", system-ui, sans-serif';
        g.fillText(label.length > 13 ? `${label.slice(0, 12)}…` : label, x, 30, 218 - x);
      });
      tag.scale.set(0.15, 0.0375, 1);
      tag.position.y = 1.15;
      root.add(tag);
      this.group.add(root);
      this.marks.push({ spot, root, tag });
    }
  }

  /** `strong`: Stift gezogen, der nächste Klick wirft wirklich so */
  setPreview(kind: GrenadeKind, path: FlightPath | null, floor: number | null, strong: boolean, yaw: number) {
    this.preview.group.visible = this.next.group.visible = !!path;
    if (!path) return;
    this.hand.set(Math.cos(yaw) * 0.2, -0.16, -Math.sin(yaw) * 0.2);
    this.preview.set(path.pts, this.hand);
    this.preview.look(NADE_COLOR[kind], strong ? 1 : 0.6);
    this.next.set(kind, path.end, floor, strong ? 1 : 0.7);
  }

  setLast(kind: GrenadeKind, path: FlightPath | null, floor: number | null) {
    this.last.group.visible = this.done.group.visible = !!path;
    if (!path) return;
    this.last.set(path.pts);
    this.last.look('#ffffff', 0.4);
    this.done.set(kind, path.end, floor, 0.4);
  }

  /** Wurf eines Freundes: in der Farbe der Granate statt weiß */
  setFriend(kind: GrenadeKind, path: FlightPath | null, floor: number | null) {
    this.friend.group.visible = this.friendDone.group.visible = !!path;
    if (!path) return;
    this.friend.set(path.pts);
    this.friend.look(NADE_COLOR[kind], 0.55);
    this.friendDone.set(kind, path.end, floor, 0.55);
  }

  /** Wohin von einer Wurfstelle aus gezielt wird (Richtung ab dem Auge), null = keine in der Nähe */
  setAim(eye: Vec3, dir: Vec3 | null, kind: GrenadeKind) {
    this.aim.visible = !!dir;
    if (!dir) return;
    this.aim.position.set(eye.x + dir.x * 12, eye.y + dir.y * 12, eye.z + dir.z * 12);
    this.aim.material.color.set(NADE_COLOR[kind]);
  }

  update(time: number, camera: THREE.Camera, w: number, h: number) {
    this.preview.frame(time, w, h);
    this.last.frame(0, w, h);
    this.friend.frame(time, w, h);
    for (const m of this.marks) {
      const d = m.root.position.distanceTo(camera.position);
      m.root.visible = d < TAG_FAR * 1.4;
      // unter den eigenen Füßen stört das Schild
      m.tag.visible = d < TAG_FAR && d > 2.2;
      m.tag.material.opacity = Math.min(1, (TAG_FAR - d) / 8);
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.preview.dispose();
    this.last.dispose();
    this.friend.dispose();
    this.next.dispose();
    this.done.dispose();
    this.friendDone.dispose();
    this.aim.material.map?.dispose();
    this.aim.material.dispose();
    for (const m of this.marks) {
      m.tag.material.map?.dispose();
      m.tag.material.dispose();
    }
    for (const x of [...this.spotGeo, ...[...this.spotMats.values()].flat()]) x.dispose();
  }
}
