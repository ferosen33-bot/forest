import * as THREE from 'three';
import { PERSON, type EmoteId, type HubFolk, type Person } from '@strike/shared';
import { CharacterModel, type CharKind } from './render/characters';
import { pin, unpin } from './render/namePlate';
import { preloadCharacters, type Figure } from './render/rig';

/** So nah (m) spricht man jemanden an, wird begrüßt, dreht er sich um, wird er geladen bzw. bewegt */
export const TALK = 2.5;
const HELLO = 5.5,
  TURN = 6.5,
  LOAD = 75,
  MOVE = 48;
/** So lange (s) grüßt dieselbe Person nicht noch einmal von sich aus */
const HELLO_AGAIN = 150;
/** Zeichen für einen neuen Auftrag: so weit über dem Kopf (in eigenen Höhen); steht das Schild, rückt es darüber */
const LIFT = -0.5,
  OVER = -1.3;
const KIND: Record<1 | 2 | 3, CharKind> = { 1: 'raven', 2: 'aegis', 3: 'survivor' };
/** Wer beim Warten die Arme verschränkt */
const FOLDS = new Set(['bollwerk', 'amboss', 'uhu', 'polar', 'kutter']);

interface One {
  at: HubFolk;
  who: Person;
  model: CharacterModel | null;
  loading: boolean;
  yaw: number;
  turning: boolean;
  hello: number;
  /** nächste Regung im Leerlauf */
  next: number;
  seed: number;
  mark: THREE.Sprite;
  /** Schild nur zeigen, wenn keine Wand davor steht: zuletzt geprüft, Ergebnis */
  lookAt: number;
  free: boolean;
}

const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Sprechblase mit Ausrufezeichen: Hier wartet ein Auftrag. Eine Zeichnung je Farbe. */
function bubble(color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  g.beginPath();
  g.roundRect(7, 5, 50, 40, 9);
  g.moveTo(24, 44);
  g.lineTo(32, 58);
  g.lineTo(40, 44);
  g.closePath();
  g.lineWidth = 7;
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(4,8,12,0.8)';
  g.stroke();
  g.fillStyle = color;
  g.fill();
  g.fillStyle = '#071018';
  g.fillRect(28.5, 12, 7, 16);
  g.fillRect(28.5, 32, 7, 7);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false, fog: false, toneMapped: false }));
  s.scale.setScalar(0.056);
  s.center.set(0.5, LIFT);
  s.position.y = 2.02;
  s.renderOrder = 10;
  s.visible = false;
  return s;
}

/**
 * Die Leute von SIGNAL BAY: stehen an ihren Plätzen, drehen sich um, wenn jemand kommt, grüßen und warten mit Aufträgen.
 * Nur auf dem eigenen Rechner; der Server kennt sie als feste Körper (maps/hub.ts).
 */
export class HubPeople {
  readonly group = new THREE.Group();
  private list: One[];
  private gone = false;
  private jobs = new Set<string>();
  /** Person, mit der man gerade spricht */
  talk: string | null = null;
  onHello: (who: string) => void = () => {};

  constructor(
    folk: readonly HubFolk[],
    private lod: (m: CharacterModel, x: number, y: number, z: number) => void,
    private sight: (x: number, y: number, z: number) => boolean = () => true,
  ) {
    this.group.name = 'hub:folk';
    this.list = folk
      .filter((f) => PERSON[f.who])
      .map((at, i) => {
        const who = PERSON[at.who],
          mark = bubble(who.color);
        const spot = new THREE.Object3D();
        spot.position.set(at.pos.x, at.pos.y, at.pos.z);
        this.group.add(spot);
        pin(mark, spot);
        return { at, who, model: null, loading: false, yaw: at.yaw, turning: false, hello: -Infinity, next: 4 + i * 1.7, seed: 200 + i * 7, mark, lookAt: -i * 0.03, free: false };
      });
  }

  /** Wer einen neuen Auftrag für einen hat */
  offers(ids: Iterable<string>) {
    this.jobs = new Set(ids);
  }

  /** Nächste Person in Rufweite; `yaw` = eigene Blickrichtung. `busy`: man steht zugleich an einer Station */
  near(p: { x: number; y: number; z: number }, yaw: number, busy: boolean): string | null {
    let best: string | null = null,
      d = TALK;
    for (const o of this.list) {
      const dx = o.at.pos.x - p.x,
        dz = o.at.pos.z - p.z,
        q = Math.hypot(dx, dz);
      if (q >= d || Math.abs(o.at.pos.y - p.y) > 1.4) continue;
      // Wer an einer Station steht, muss hinsehen, damit E die Person meint
      if (busy && (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / (q || 1) < 0.86) continue;
      d = q;
      best = o.who.id;
    }
    return best;
  }

  emote(who: string, id: EmoteId) {
    this.list.find((o) => o.who.id === who)?.model?.emote(id);
  }

  /** Kamera im Gespräch: vor dem Gesicht, die Person steht links im Bild, rechts ist Platz für den Text */
  shot(wide: number): { pos: THREE.Vector3; look: THREE.Vector3 } | null {
    const o = this.list.find((x) => x.who.id === this.talk);
    if (!o) return null;
    const f = new THREE.Vector3(-Math.sin(o.yaw), 0, -Math.cos(o.yaw)),
      r = new THREE.Vector3(-f.z, 0, f.x), // aus Sicht der Kamera nach links
      head = new THREE.Vector3(o.at.pos.x, o.at.pos.y + 1.52, o.at.pos.z);
    const off = 0.2 * Math.min(2.2, wide);
    return { pos: head.clone().addScaledVector(f, 1.42).addScaledVector(r, -0.1).add(new THREE.Vector3(0, 0.06, 0)), look: head.clone().addScaledVector(r, -off) };
  }

  update(eye: THREE.Vector3, me: THREE.Vector3, camera: THREE.PerspectiveCamera, dt: number, t: number) {
    for (const o of this.list) {
      const p = o.at.pos,
        d = Math.hypot(p.x - me.x, p.z - me.z) + Math.abs(p.y - me.y),
        far = Math.hypot(p.x - eye.x, p.z - eye.z);
      if (!o.model) {
        o.mark.visible = false;
        if (!o.loading && far < LOAD) this.load(o);
        continue;
      }
      const m = o.model;
      m.root.visible = far < 120;
      const seen = this.talk === o.who.id,
        to = seen || d < TURN ? Math.atan2(p.x - me.x, p.z - me.z) : o.at.yaw;
      // Erst drehen, wenn es sich lohnt: Kleine Schritte des Gegenübers lassen niemanden zappeln
      const w = turn(o.yaw, to);
      if (seen || Math.abs(w) > 0.35 || o.turning) {
        o.turning = Math.abs(w) > 0.04;
        o.yaw += Math.sign(w) * Math.min(Math.abs(w), dt * 2.6);
      }
      if (d < HELLO && t - o.hello > HELLO_AGAIN && !this.talk) {
        o.hello = t;
        m.emote('wave');
        o.next = t + 5;
        this.onHello(o.who.id);
      }
      if (t > o.next) {
        o.next = t + 9 + ((o.seed * 7.3 + t) % 8);
        if (!m.emoting && FOLDS.has(o.who.id) && !seen) m.emote('fold');
      }
      if (far < MOVE) {
        this.lod(m, p.x, p.y, p.z);
        m.update({ x: p.x, y: p.y, z: p.z, yaw: o.yaw, pitch: -0.02, duck: 0, alive: true, onGround: true, vx: 0, vz: 0, firing: false, reload: null, planting: false, weapon: null }, dt, t + o.seed);
      }
      if (far < 26 && t - o.lookAt > 0.22) {
        o.lookAt = t;
        o.free = this.sight(p.x, p.y + 1.75, p.z);
      }
      m.updateNameTag(camera, this.talk || far > 26 ? 0 : far, camera.aspect, t, o.free);
      o.mark.visible = !this.talk && this.jobs.has(o.who.id) && far > 1.6 && far < 70;
      o.mark.material.opacity = Math.min(1, (74 - far) / 12);
      o.mark.center.y = LIFT + OVER * (m.plate?.shown ?? 0) - 0.06 * Math.sin(t * 2.4 + o.seed);
    }
  }
  /** Für die Namensstaffelung zusammen mit den Spielern */
  tagged() {
    return this.list.flatMap((o) => (o.model?.root.visible ? [o.model] : []));
  }

  /** Eine Figur nach der anderen: Beim Betreten soll nichts ruckeln */
  private queue: Promise<unknown> = Promise.resolve();
  private load(o: One) {
    o.loading = true;
    const kind = KIND[o.who.side],
      fig = (o.who.look ? `${kind}${o.who.look + 1}` : kind) as Figure;
    this.queue = this.queue
      .then(() => preloadCharacters([fig]))
      .then(() => {
        if (this.gone) return;
        const m = (o.model = new CharacterModel(kind, 1, o.seed, o.who.look));
        m.setNameTag({ name: o.who.name, color: o.who.color, sub: o.who.job });
        this.group.add(m.root);
      })
      .catch(() => {
        // Datei gerade nicht zu bekommen: beim nächsten Vorbeikommen noch einmal
        setTimeout(() => (o.loading = false), 20_000);
      });
  }

  dispose() {
    this.gone = true;
    for (const o of this.list) {
      o.model?.dispose();
      unpin(o.mark);
      o.mark.material.map?.dispose();
      o.mark.material.dispose();
    }
    this.group.removeFromParent();
  }
}
