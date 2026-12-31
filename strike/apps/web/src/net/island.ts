/**
 * Gemeinsame Insel im Artefakt: Ohne Spielserver zeigt jede offene Seite ihre Figur über den Live-Kanal (Presence,
 * roomLink.ts). Jeder rechnet nur sich selbst, die anderen folgen als Figuren ihrem zuletzt gemeldeten Stand. Auf der
 * Insel gibt es nichts zu gewinnen – deshalb genügt es, fremde Angaben zu begrenzen, statt sie nachzurechnen.
 */
import { EMOTES, getMap, readBadge, sanitizeWear, TEAM_LOOKS, TICK_DT, type Badge, type EmoteId, type SimPlayer, type Simulation, type Team, type Wear, worldBounds } from '@strike/shared';
import { cleanName, LOBBY_TAG } from './friends';
import { getRoom, type RoomLike, type RoomPeer } from './roomLink';

/** So viele andere zeigt eine Seite höchstens */
const MAX_OTHERS = 23;
/** Eigener Stand höchstens so oft (s) */
const SEND_EVERY = 0.1;
/** Größere Sprünge (m) sind Schnellreisen: ohne Gleiten versetzen */
const LEAP = 5;

/** [Name, Seite, Aussehen, x, y, z, Blick, geduckt, am Boden, Handschuhe, Kleidung, Geste, Zähler, Chat, Zähler, Plakette] */
type Wire = [string, number, number, number, number, number, number, number, number, string, string, string, number, string, number, Badge | null];

export interface Guest {
  name: string;
  team: Team;
  look: number;
  pos: { x: number; y: number; z: number };
  yaw: number;
  duck: number;
  ground: boolean;
  wear: Wear;
  emote: EmoteId | null;
  emotes: number;
  text: string;
  texts: number;
  badge?: Badge;
}

const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
const line = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '').trim().slice(0, 120) : '');

/** Stand eines anderen lesen; null = nicht (mehr) auf der Insel */
export function readGuest(p: RoomPeer): Guest | null {
  const pr = p.presence as { s?: unknown; i?: unknown };
  if (p.sameTab || pr.s !== LOBBY_TAG || !Array.isArray(pr.i) || pr.i.length < 15) return null;
  const w = pr.i as unknown[],
    b = worldBounds(getMap('hub'));
  return {
    name: cleanName(w[0]),
    team: w[1] === 2 ? 2 : 1,
    look: Math.floor(num(w[2], 0, TEAM_LOOKS - 1)),
    pos: { x: num(w[3], b.min.x, b.max.x), y: num(w[4], (getMap('hub').hub?.sea ?? -4) - 1, 60), z: num(w[5], b.min.z, b.max.z) },
    yaw: num(w[6], -7, 7),
    duck: num(w[7], 0, 1),
    ground: w[8] === 1,
    wear: sanitizeWear({ glove: w[9], outfit: w[10] }),
    emote: EMOTES.find((e) => e === w[11]) ?? null,
    emotes: num(w[12], 0, 1e9),
    text: line(w[13]),
    texts: num(w[14], 0, 1e9),
    badge: readBadge(w[15]),
  };
}

export class Island {
  private room: RoomLike | null = null;
  private unsub: (() => void) | null = null;
  private gone = false;
  private puppets = new Map<string, { p: SimPlayer; g: Guest }>();
  private sentAt = -1;
  private sent = '';
  private emote: [string, number] = ['', 0];
  private text: [string, number] = ['', 0];

  constructor(
    private sim: Simulation,
    private you: number,
    room: Promise<RoomLike | null> = getRoom(),
  ) {
    void room.then((r) => {
      if (!r || this.gone) return;
      this.room = r;
      this.unsub = r.onPeers((c) => this.sync(c.peers));
      this.sync(r.peers());
    });
  }

  /** Geste und Chat gehen mit dem nächsten Stand hinaus; der Zähler macht Wiederholungen erkennbar */
  onEmote(id: string) {
    this.emote = [id, this.emote[1] + 1];
  }
  onChat(text: string) {
    this.text = [text, this.text[1] + 1];
  }

  private sync(peers: readonly RoomPeer[]) {
    if (this.gone) return;
    const here = new Set<string>();
    for (const peer of peers) {
      const g = readGuest(peer);
      if (!g) continue;
      const had = this.puppets.get(peer.peer);
      if (!had && this.puppets.size >= MAX_OTHERS) continue;
      here.add(peer.peer);
      if (!had) {
        const p = this.sim.addPlayer({ name: g.name, team: g.team });
        this.sim.spawnPlayer(p, { pos: g.pos, yaw: g.yaw }, true);
        this.puppets.set(peer.peer, { p, g });
        this.dress(p, g);
        continue;
      }
      if (g.emote && g.emotes !== had.g.emotes) this.sim.events.push({ e: 'emote', p: had.p.id, id: g.emote });
      if (g.text && g.texts !== had.g.texts) this.sim.events.push({ e: 'msg', text: g.text, kind: 'chat', from: g.name, p: had.p.id, team: false });
      had.g = g;
      this.dress(had.p, g);
    }
    for (const [id, x] of this.puppets)
      if (!here.has(id)) {
        this.sim.removePlayer(x.p.id);
        this.puppets.delete(id);
      }
  }

  private dress(p: SimPlayer, g: Guest) {
    p.name = g.name;
    p.team = g.team;
    p.look = g.look;
    p.wear = g.wear;
    p.badge = g.badge;
  }

  /** Nach jedem Schritt der Simulation: die anderen nachführen, den eigenen Stand melden */
  step() {
    const k = 1 - Math.exp(-TICK_DT * 11);
    for (const { p, g } of this.puppets.values()) {
      if (!p.alive) continue; // steht beim nächsten Schritt wieder
      const a = p.move.pos,
        d = { x: g.pos.x - a.x, y: g.pos.y - a.y, z: g.pos.z - a.z };
      p.move.onGround = g.ground;
      p.move.duck = g.duck;
      p.yaw = g.yaw;
      p.pitch = 0;
      if (Math.hypot(d.x, d.y, d.z) > LEAP) {
        this.sim.spawnPlayer(p, { pos: { ...g.pos }, yaw: g.yaw }, true);
        continue;
      }
      p.move.pos = { x: a.x + d.x * k, y: a.y + d.y * k, z: a.z + d.z * k };
      p.move.vel = { x: (d.x * k) / TICK_DT, y: 0, z: (d.z * k) / TICK_DT };
    }
    this.report();
  }

  private report() {
    const me = this.sim.players.get(this.you);
    if (!this.room || !me?.alive || this.sim.time - this.sentAt < SEND_EVERY) return;
    const r = (v: number) => Math.round(v * 100) / 100,
      q = me.move.pos;
    const i: Wire = [me.name, me.team, me.look, r(q.x), r(q.y), r(q.z), r(me.yaw), r(me.move.duck), me.move.onGround ? 1 : 0, me.wear?.glove ?? '', me.wear?.outfit ?? '', ...this.emote, ...this.text, me.badge ?? null];
    const key = JSON.stringify(i);
    if (key === this.sent) return;
    this.sent = key;
    this.sentAt = this.sim.time;
    void this.room.presence({ s: LOBBY_TAG, n: me.name, i }).catch(() => {
      this.sent = ''; // beim nächsten Mal noch einmal
    });
  }

  leave() {
    if (this.gone) return;
    this.gone = true;
    this.unsub?.();
    void this.room?.presence({ i: null }).catch(() => undefined);
  }
}
