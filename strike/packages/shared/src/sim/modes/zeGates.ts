import type { Vec3 } from '../../math';
import { gateCenter } from '../controls';
import type { Simulation } from '../Simulation';
import { crossOf, type Wish } from '../tactics';
import type { SimPlayer } from '../types';

/**
 * Rolltore auf Zombie-Maps: Überlebende schließen sie von Hand hinter sich, Horde und Infizierte schlagen sie ein. Ein
 * durchbrochenes Tor bleibt bis zum Ende der Runde offen – aussperren lassen sich die Zombies also nur für eine Weile.
 */
export const ZE_GATE = {
  /** Schaden eines Krallenhiebs; die Horde schlägt mit ihrem normalen Schaden zu */
  claw: 40,
  /** Umweg (m), den die Horde um ein geschlossenes Tor herum läuft, statt es einzuschlagen */
  detour: 45,
  /** Bots schließen ein Tor: höchster Weg zum Schalter, nächste Bedrohung davor, so weit zurück wird auf Nachzügler gewartet (m) */
  walk: 13,
  threat: 32,
  mates: 38,
  /** Mindestabstand zweier Schaltvorgänge (s) und höchstens so viele je Runde und Tor */
  settle: 1.5,
  uses: 8,
  /** Ansage „gibt nach“ ab diesem Anteil des Schadens */
  warn: 0.55,
} as const;

export class ZeGates {
  /** Wegpunkte in der Öffnung jedes Tors */
  private readonly nodes: number[][];
  private readonly warned = new Set<number>();
  private closed: number[] = [];
  /** Aufschlag der Wegsuche: Wer kann, geht um ein geschlossenes Tor herum */
  cost: Float32Array | undefined;

  constructor(private readonly sim: Simulation) {
    this.nodes = (sim.map.gates ?? []).map((g) =>
      g.axis === 'x' ? sim.nav.nodesOverlapping({ x: g.a0, y: g.y0, z: g.c - 0.3 }, { x: g.a1, y: g.y1, z: g.c + 0.3 }) : sim.nav.nodesOverlapping({ x: g.c - 0.3, y: g.y0, z: g.a0 }, { x: g.c + 0.3, y: g.y1, z: g.a1 }),
    );
  }

  reset() {
    this.warned.clear();
    this.closed = [];
    this.cost = undefined;
  }

  /** Welche Tore gerade versperrt sind. true = seit dem letzten Mal hat sich etwas geändert */
  update(): boolean {
    const { controls } = this.sim;
    const now = this.nodes.flatMap((_, i) => (controls.blocks(i) ? [i] : []));
    if (now.length === this.closed.length && now.every((v, k) => v === this.closed[k])) return false;
    this.closed = now;
    this.cost = now.length ? new Float32Array(this.sim.nav.size) : undefined;
    for (const i of now) for (const n of this.nodes[i]) this.cost![n] = ZE_GATE.detour / 2;
    return true;
  }

  get shut() {
    return this.closed.length > 0;
  }

  /** Führt `f` aus, als wären die versperrten Tore Wände */
  walled<T>(f: () => T): T {
    const { blocked } = this.sim.nav;
    const mine = this.closed.flatMap((i) => this.nodes[i]).filter((n) => !blocked[n]);
    for (const n of mine) blocked[n] = 1;
    const r = f();
    for (const n of mine) blocked[n] = 0;
    return r;
  }

  /** Versperrtes Tor in Schlagweite, sonst −1 */
  near(p: Vec3, reach?: number) {
    return this.closed.length ? this.sim.controls.gateNear(p, reach) : -1;
  }

  strike(i: number, dmg: number) {
    const { sim } = this,
      def = sim.map.gates![i];
    if (sim.controls.strike(i, dmg)) sim.msg(`${def.name} ist durchbrochen!`, 'warn');
    else if (!this.warned.has(i) && sim.controls.gates[i].dmg > def.hp! * ZE_GATE.warn) {
      this.warned.add(i);
      sim.msg(`${def.name} gibt nach!`, 'warn');
    }
  }

  /**
   * Schließt dieser Bot jetzt ein Tor? Nur auf der Seite, auf der es weitergeht, wenn Zombies von der anderen Seite
   * nachkommen und dort niemand mehr zurück ist. `route`: Weg zum Ziel je Wegpunkt.
   */
  wish(p: SimPlayer, route: Float32Array | null, horde: readonly Vec3[]): Wish | null {
    const { sim } = this,
      at = p.move.pos;
    if (!route) return null;
    const rf = (v: Vec3) => {
      const n = sim.nav.nearest(v, 2);
      return n >= 0 ? route[n] : Infinity;
    };
    const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
    for (const [i, g] of (sim.map.gates ?? []).entries()) {
      const st = sim.controls.gates[i],
        c = gateCenter(g);
      if (!g.hp || st.broken || (st.closing && !st.halt) || st.uses >= ZE_GATE.uses || sim.time - st.at < ZE_GATE.settle || flat(c, at) > ZE_GATE.walk + 4) continue;
      const side = Math.sign(crossOf(g, at));
      const off = (s: number): Vec3 => (g.axis === 'x' ? { x: c.x, y: g.y0, z: g.c + s * 2 } : { x: g.c + s * 2, y: g.y0, z: c.z });
      if (!(rf(off(side)) < rf(off(-side)))) continue;
      const s = g.switches.findIndex((w) => Math.sign(crossOf(g, w.pos)) === side);
      if (s < 0) continue;
      const sw = g.switches[s],
        d = flat(sw.pos, at);
      if (d > ZE_GATE.walk) continue;
      const others = [...sim.players.values()].filter((o) => o !== p && o.alive);
      if (others.some((o) => o.team === 1 && ((o.bot && Math.sign(crossOf(g, o.move.pos)) === side && flat(sw.pos, o.move.pos) < d) || (Math.sign(crossOf(g, o.move.pos)) !== side && flat(o.move.pos, c) < ZE_GATE.mates)))) continue;
      const beyond = (v: Vec3) => Math.sign(crossOf(g, v)) !== side && flat(v, c) < ZE_GATE.threat;
      if (!horde.some(beyond) && !others.some((o) => o.team === 2 && beyond(o.move.pos))) continue;
      return { hit: { kind: 'gate', i, s, sw }, want: true };
    }
    return null;
  }
}
