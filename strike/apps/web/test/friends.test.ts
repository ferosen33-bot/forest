import { appendFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { FriendsClient, FriendsHost, friendsStats, lobbyGames, packBundle, visibleTo, type Bundle } from '../src/net/friends';
import { decodePacked, encodePacked, PRESENCE_LIMIT, type NamedRoom, type PeersChange, type RoomLike, type RoomPeer } from '../src/net/roomLink';
import type { ConnHandlers, ResultMsg } from '../src/net/connection';
import { BTN, CurfewMode, GAME, NadePractice, ShiftMode, type AgainState, Simulation, throwPath, type NadePlan, type SimEvent, type Snapshot } from '@strike/shared';

/**
 * In-Memory-Nachbildung des Plattform-Raums: Presence wird je Teilnehmer gebündelt (neuester Stand gewinnt) und erst
 * beim nächsten `flush()` verteilt – so wie die Plattform Zwischenstände verschluckt.
 */
class Hub {
  rooms = new Map<string, Map<string, Record<string, unknown>>>();
  listeners: { room: string; peer: string; fn: (c: PeersChange) => void }[] = [];
  pending = new Set<string>();
  bytes = 0;
  sends = 0;
  member(room: string) {
    let r = this.rooms.get(room);
    if (!r) this.rooms.set(room, (r = new Map()));
    return r;
  }
  view(room: string, me: string): RoomPeer[] {
    return [...this.member(room)].map(([peer, presence]) => ({ peer, isMe: peer === me, sameTab: peer === me, presence }));
  }
  flush() {
    for (const room of this.pending) {
      for (const l of this.listeners.filter((x) => x.room === room)) {
        const peers = this.view(room, l.peer);
        l.fn({ peers, joined: [], left: [], updated: peers.filter((p) => !p.sameTab) });
      }
    }
    this.pending.clear();
  }
  chan(room: string, peer: string): NamedRoom {
    const members = this.member(room);
    members.set(peer, {});
    return {
      name: room,
      presence: async (patch) => {
        const next = { ...members.get(peer) };
        for (const [k, v] of Object.entries(patch)) if (v === null) delete next[k];
        else next[k] = v;
        const n = new TextEncoder().encode(JSON.stringify(next)).length;
        if (n > PRESENCE_LIMIT) throw { code: 'invalid_argument', message: 'zu groß' };
        this.bytes += n;
        this.sends++;
        members.set(peer, next);
        this.pending.add(room);
      },
      peers: () => this.view(room, peer),
      onPeers: (fn) => {
        const l = { room, peer, fn };
        this.listeners.push(l);
        const peers = this.view(room, peer);
        queueMicrotask(() => fn({ peers, joined: peers, left: [], updated: [] }));
        return () => void (this.listeners = this.listeners.filter((x) => x !== l));
      },
      connected: () => true,
      leave: async () => {
        members.delete(peer);
        this.listeners = this.listeners.filter((x) => !(x.room === room && x.peer === peer));
        for (const l of this.listeners.filter((x) => x.room === room)) {
          const peers = this.view(room, l.peer);
          l.fn({ peers, joined: [], left: [{ peer, isMe: false, sameTab: false, presence: {} }], updated: [] });
        }
      },
    };
  }
  lobby(peer: string): RoomLike {
    const c = this.chan('', peer);
    return { ...c, join: async (name: string) => this.chan(name, peer) };
  }
}

interface Rec {
  info: { you: number; mapId: string; matchId: string }[];
  again: AgainState[];
  snaps: Snapshot[];
  events: SimEvent[];
  results: ResultMsg[];
  pongs: number;
  status: string[];
}
const recorder = (): [ConnHandlers, Rec] => {
  const r: Rec = { info: [], again: [], snaps: [], events: [], results: [], pongs: 0, status: [] };
  return [
    {
      onInfo: (i) => r.info.push(i),
      onSnapshot: (s) => r.snaps.push(s),
      onEvents: (e) => r.events.push(...e),
      onRoster: () => undefined,
      onResult: (x) => r.results.push(x),
      onPong: () => r.pongs++,
      onAgain: (a) => r.again.push(a),
      onStatus: (s) => r.status.push(s),
    },
    r,
  ];
};

const tick = () => new Promise((r) => setTimeout(r, 0));
/** Host-Zeit vorrücken lassen, Pakete zustellen und Dekodierung abwarten. */
async function run(hub: Hub, host: FriendsHost, frames: number, each?: (f: number) => void) {
  for (let f = 0; f < frames; f++) {
    each?.(f);
    (host as unknown as { advance(dt: number): void }).advance(1 / 30);
    await tick();
    await tick();
    hub.flush();
    for (let i = 0; i < 4; i++) await tick();
  }
}

describe('Freunde-Spiel (Host im Browser, Presence-Kanal)', () => {
  it('Mitspieler tritt bei, bekommt eigene Spieler-ID und Snapshots, seine Eingaben bewegen ihn beim Host', async () => {
    const hub = new Hub();
    const hostLobby = hub.lobby('H');
    const host = new FriendsHost({ mode: 'casual', mapId: 'dustfront', playerName: 'Anna', bots: 2, botSkill: 0.3 }, 'abcde', hostLobby, await hostLobby.join('strike-abcde'));
    const [hh] = recorder();
    host.setHandlers(hh);
    await run(hub, host, 2);
    // Lobby zeigt das Spiel
    const games = lobbyGames(hub.view('', 'C'));
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({ code: 'abcde', host: 'Anna', mode: 'casual', mapId: 'dustfront', humans: 1 });

    const cl = hub.lobby('C');
    const client = new FriendsClient(games[0], cl, await cl.join('strike-abcde'), 'Ben\u202e<b>');
    await tick();
    hub.flush();
    await run(hub, host, 3);
    const [ch, rec] = recorder();
    client.setHandlers(ch);
    await run(hub, host, 3);

    const humans = [...host.localSim.players.values()].filter((p) => !p.bot);
    expect(humans.map((p) => p.name).sort()).toEqual(['Anna', 'Ben<b>']);
    // Bots füllen auf 2 pro Team auf und sind gekennzeichnet
    expect([...host.localSim.players.values()].filter((p) => p.bot).every((p) => p.name.startsWith('BOT '))).toBe(true);
    expect(host.localSim.players.size).toBe(4);
    const ben = humans.find((p) => p.name === 'Ben<b>')!;
    expect(rec.info.at(-1)?.you).toBe(ben.id);
    expect(rec.snaps.length).toBeGreaterThan(0);
    expect(rec.snaps.at(-1)!.me).not.toBeNull();

    // Warten bis Freeze-Time vorbei ist, dann vorwärts laufen
    for (let i = 0; i < 64 * 180 && host.localSim.mode.roundInfo(null).phase !== 'live'; i++) host.localSim.step();
    expect(host.localSim.mode.roundInfo(null).phase).toBe('live');
    const start = { ...ben.move.pos };
    let seq = 1;
    await run(hub, host, 30, () => {
      const cmds = [0, 1].map(() => ({ seq: seq++, buttons: BTN.FORWARD, yaw: 0, pitch: 0, viewTick: host.localSim.tick, sw: 0 }));
      client.sendCmds(cmds);
    });
    const moved = Math.hypot(ben.move.pos.x - start.x, ben.move.pos.z - start.z);
    expect(moved).toBeGreaterThan(1);
    // ack folgt den Kommandos
    expect(rec.snaps.at(-1)!.ack).toBeGreaterThan(20);
    expect(rec.pongs).toBeGreaterThan(0);

    // Kauf über Presence (Sequenznummer verhindert Doppelkauf)
    expect(hub.sends).toBeGreaterThan(0);
    const leaving = client.leave();
    await tick();
    hub.flush(); // „q: 1“ (absichtliches Verlassen) erreicht den Host vor dem Kanal-Austritt
    await leaving;
    await run(hub, host, 2);
    expect([...host.localSim.players.values()].some((p) => p.name === 'Ben<b>')).toBe(false);
    expect(host.localSim.players.size).toBe(4); // Bot ersetzt den Platz
    await host.leave();
  });

  it('Beitreten wartet, solange der Host noch lädt, und endet sofort bei Spielende oder Abbruch', async () => {
    vi.useFakeTimers();
    try {
      const hub = new Hub();
      const chan = hub.chan('strike-zzzzz', 'H');
      await chan.presence({ h: 1, k: 0 }); // angemeldet, aber die Seite steht noch still
      const game = { code: 'zzzzz', host: 'Anna', mode: 'casual', mapId: 'dustfront', humans: 1, max: 10, peer: 'H' } as const;
      const join = (peer: string, signal?: AbortSignal) => {
        const c = new FriendsClient(game, hub.lobby(peer), hub.chan('strike-zzzzz', peer), peer);
        let state = 'wartet';
        void c.connected(signal).then(
          () => (state = 'drin'),
          (e: Error) => (state = e.message),
        );
        return { state: () => state };
      };
      const ctl = new AbortController();
      const [ben, cem, dia] = [join('B'), join('C', ctl.signal), join('D')];
      await vi.advanceTimersByTimeAsync(40_000);
      expect([ben, cem, dia].map((x) => x.state())).toEqual(['wartet', 'wartet', 'wartet']);
      ctl.abort();
      await vi.advanceTimersByTimeAsync(0);
      expect(cem.state()).toBe('Abgebrochen');
      await chan.presence({ k: 1, z: encodePacked({ k: 1, sh: {}, p: {} }) });
      hub.flush();
      await vi.advanceTimersByTimeAsync(0);
      expect([ben.state(), dia.state()]).toEqual(['drin', 'drin']);
      const eva = join('E');
      await vi.advanceTimersByTimeAsync(10);
      await chan.presence({ end: 1, z: null });
      const fay = join('F');
      hub.flush();
      await vi.advanceTimersByTimeAsync(10);
      expect(eva.state()).toBe('drin');
      expect(fay.state()).toBe('Der Host hat das Spiel beendet');
      const other = hub.chan('strike-yyyyy', 'H');
      await other.presence({ h: 1 });
      const gus = new FriendsClient({ ...game, code: 'yyyyy' }, hub.lobby('G'), hub.chan('strike-yyyyy', 'G'), 'G');
      const late = gus.connected().catch((e: Error) => e.message);
      await vi.advanceTimersByTimeAsync(80_000);
      expect(await late).toMatch(/antwortet nicht/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('kurzer Kanal-Aussetzer: Mitspieler bleibt im Spiel und übernimmt seinen Platz wieder', async () => {
    const hub = new Hub();
    const hl = hub.lobby('H');
    const host = new FriendsHost({ mode: 'zombie', mapId: 'ze_outbreak', playerName: 'Anna', bots: 2, botSkill: 0.3 }, 'zzzzz', hl, await hl.join('strike-zzzzz'));
    host.setHandlers(recorder()[0]);
    const raw = hub.chan('strike-zzzzz', 'C');
    await raw.presence({ n: 'Ben', t: 1 });
    await run(hub, host, 2);
    const ben = () => [...host.localSim.players.values()].find((p) => p.name === 'Ben');
    expect(ben()?.connected).toBe(true);
    await raw.leave(); // ohne „q: 1“ – wie ein Verbindungsabbruch
    await run(hub, host, 2);
    expect(ben()?.connected).toBe(false);
    const back = hub.chan('strike-zzzzz', 'C');
    await back.presence({ n: 'Ben', t: 2 });
    await run(hub, host, 2);
    expect(ben()?.connected).toBe(true);
    expect([...host.localSim.players.values()].filter((p) => p.name === 'Ben')).toHaveLength(1);
    await host.leave();
  });

  it('Spielerliste kommt an, auch wenn der ausgelastete Host mehrere Bündel pro Zustellung erzeugt (neuestes gewinnt)', async () => {
    const hub = new Hub();
    const hl = hub.lobby('H');
    const host = new FriendsHost({ mode: 'casual', mapId: 'dustfront', playerName: 'Anna', bots: 2, botSkill: 0.3 }, 'rrrrr', hl, await hl.join('strike-rrrrr'));
    host.setHandlers(recorder()[0]);
    await run(hub, host, 2);
    const cl = hub.lobby('C');
    const client = new FriendsClient(lobbyGames(hub.view('', 'C'))[0], cl, await cl.join('strike-rrrrr'), 'Ben');
    const [ch] = recorder();
    let roster: string[] = [];
    client.setHandlers({ ...ch, onRoster: (r) => (roster = r.filter((e) => !e.bot).map((e) => e.name).sort()) });
    // Pro Zustellung 0,2 s Spielzeit (≈ 4 Bündel): nur das jeweils letzte erreicht den Mitspieler
    for (let f = 0; f < 6; f++) {
      (host as unknown as { advance(dt: number): void }).advance(0.2);
      for (let i = 0; i < 3; i++) await tick();
      hub.flush();
      for (let i = 0; i < 4; i++) await tick();
    }
    // Liste mit beiden Menschen ist angekommen und bestätigt – danach schickt der Host sie nicht mehr mit jedem Bündel
    expect(roster).toEqual(['Anna', 'Ben']);
    const last = decodePacked<Bundle>((hub.view('strike-rrrrr', 'C').find((p) => p.peer === 'H')!.presence as { z: string }).z);
    expect(last.rv).toBeGreaterThan(0);
    expect(last.ro).toBeUndefined();
    await client.leave();
    await host.leave();
  });

  it('Host-Bündel passen auch im vollen 5v5 mit Kämpfen in das 4-KiB-Presence-Limit', async () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', seed: 7, botSkill: 0.9 });
    const peers: number[] = [];
    for (let i = 0; i < 9; i++) peers.push(sim.addBot((i % 2 ? 1 : 2) as 1 | 2).id);
    sim.addBot(1);
    let worst = 0;
    let cut = 0;
    let kills = 0;
    const hist: [number, SimEvent[]][] = [];
    for (let t = 0; t < 64 * 180; t++) {
      sim.step();
      if (sim.tick % 3) continue;
      const ev = sim.takeEvents();
      kills += ev.filter((e) => e.e === 'kill').length;
      hist.push([t, ev.filter((e) => !['shot', 'impact', 'snd', 'hit', 'tgt', 'nade', 'radio'].includes(e.e))]);
      if (hist.length > 4) hist.shift();
      const shared = sim.sharedSnapshot();
      const r = sim.mode.roundInfo(null);
      const p: Bundle['p'] = {};
      peers.forEach((id, i) => {
        const s = sim.snapshotFor(id, shared);
        p[`peer${i}xxxxxxxxxxxx`] = [id, s.ack, s.me, 0, 123456];
      });
      const b: Bundle = { k: t, sh: shared, r, p, ev: hist.slice(), cv: ev.filter((e) => ['shot', 'impact', 'snd', 'hit', 'tgt', 'nade', 'radio'].includes(e.e)), inf: { matchId: 'x', mode: 'casual', ranked: false, mapId: 'dustfront', tickRate: 64, rules: { roundsToWin: 9, roundsPerHalf: 8, friendlyFire: false } } };
      if (t % 64 === 0) b.ro = { 1: sim.roster(1), 2: sim.roster(2), 0: sim.roster(0) };
      const z = await packBundle(b);
      expect(z).not.toBeNull();
      const full = await encodePacked(b);
      if (full.length !== z!.length) cut++;
      worst = Math.max(worst, JSON.stringify({ h: 1, k: t, z }).length);
    }
    expect(kills).toBeGreaterThan(3);
    expect(worst).toBeLessThanOrEqual(PRESENCE_LIMIT);
    console.log(`[friends] größtes Host-Presence-Objekt: ${worst} B, gekürzte Bündel: ${cut}, Kills: ${kills}`);
  }, 60_000);

  it('Kodierung ist verlustfrei und Sichtbarkeit folgt den Server-Regeln', async () => {
    const v = { a: [1, 2.5, 'ä€'], b: { c: null } };
    expect(await decodePacked(await encodePacked(v))).toEqual(v);
    const sideOf = (id: number) => (id > 90 ? undefined : { team: (id < 10 ? 1 : 2) as 1 | 2 });
    // SPERRSTUNDE: Teamchat, Funk und Käufe bleiben im Trupp; Infizierte jagen gemeinsam
    const squads = (id: number) => ({ team: (id === 9 || id === 6 ? 2 : 1) as 1 | 2, squad: Math.floor((id - 1) / 3) });
    const say = (p: number) => ({ e: 'msg', text: 'x', kind: 'chat', p, team: true, teamId: squads(p).team }) as SimEvent;
    expect([1, 2, 3, 4, 6].map((id) => visibleTo(say(2), id, squads))).toEqual([true, true, true, false, false]);
    expect(visibleTo({ e: 'radio', p: 2, id: 'go' } as unknown as SimEvent, 4, squads)).toBe(false);
    expect(visibleTo({ e: 'flash', p: 3, amount: 1, dur: 1 }, 3, sideOf)).toBe(true);
    expect(visibleTo({ e: 'flash', p: 3, amount: 1, dur: 1 }, 4, sideOf)).toBe(false);
    expect(visibleTo({ e: 'buy', p: 3, item: 'ak', ok: true }, 12, sideOf)).toBe(false);
    expect(visibleTo({ e: 'msg', text: 'x', kind: 'chat', team: true, teamId: 2 } as SimEvent, 3, sideOf)).toBe(false);
    expect(visibleTo({ e: 'msg', text: 'x', kind: 'chat', team: false }, 3, sideOf)).toBe(true);
  });

  /** Gastgeber und Freunde in einem Modus mit festen Plätzen, alle fertig geladen */
  async function crew(mode: 'curfew' | 'shift', names: string[]) {
    const hub = new Hub(),
      lobby = hub.lobby('H');
    const host = new FriendsHost({ mode, mapId: mode === 'curfew' ? 'neon' : 'blacktide', playerName: 'Anna', bots: 0, botSkill: 0.5 }, 'crew1', lobby, await lobby.join('strike-crew1'));
    const own = recorder();
    host.setHandlers(own[0]);
    await run(hub, host, 1);
    const guests: { name: string; c: FriendsClient; r: Rec; h: ConnHandlers }[] = [];
    for (const name of names) {
      const l = hub.lobby(name),
        c = new FriendsClient(lobbyGames(hub.view('', name))[0], l, await l.join('strike-crew1'), name);
      await tick();
      hub.flush();
      await run(hub, host, 2);
      const [h, r] = recorder();
      c.setHandlers(h);
      guests.push({ name, c, r, h });
    }
    await run(hub, host, 2);
    return { hub, host, own: own[1], ownH: own[0], guests };
  }
  const inner = (h: FriendsHost) => h as unknown as { crowd: { endedAt: number; againAt: number } };

  it('LETZTE SCHICHT mit Freunden: warten, bis alle geladen haben, Karte wählen, Ergebnis, zusammen weiter; wer nicht will, steigt später ein', async () => {
    const { hub, host, own, ownH, guests } = await crew('shift', ['Ben', 'Cem', 'Dana', 'Evi']);
    // Vier Plätze: Evi kommt nicht mehr hinein, Bots gibt es keine mehr
    const [ben, cem, dana, evi] = guests;
    expect(evi.r.info).toHaveLength(0);
    expect([...host.localSim.players.values()].map((p) => p.name).sort()).toEqual(['Anna', 'Ben', 'Cem', 'Dana']);
    expect(host.localSim.mode).toBeInstanceOf(ShiftMode);
    await evi.c.leave();

    // Vorbereitung hält an, bis alle bereit sind
    expect(host.localSim.waiting).toBe(4);
    host.ready();
    for (const g of [ben, cem, dana]) g.c.ready();
    await run(hub, host, 45);
    expect(host.localSim.waiting).toBe(0);
    expect(ben.r.snaps.at(-1)!.r.sf).toMatchObject({ st: 'prep' });

    // Eine Karte wählen kommt beim Gastgeber an, Unsinn nicht
    const m = host.localSim.mode as ShiftMode,
      you = ben.r.info[0].you;
    ben.c.shift({ pick: 1 });
    cem.c.shift({ pick: 99 });
    dana.c.shift('x' as never);
    await run(hub, host, 2);
    expect(m.crew.get(you)!.pick).toBe(1);
    expect(m.crew.get(cem.r.info[0].you)!.pick).toBe(-1);

    // Teamchat kommt an: ein Bild bis zum Gastgeber, dann höchstens zwei, bis er wieder sendet (jeder dritte Tick, zwei Ticks je Bild)
    ben.c.chat('zu mir', true);
    await run(hub, host, 3);
    expect(cem.r.events.some((e) => e.e === 'msg' && e.text === 'zu mir')).toBe(true);

    const end = async () => {
      const sim = host.localSim,
        mode = sim.mode as ShiftMode;
      for (const p of sim.players.values()) sim.killPlayer(p, null, 'sea', false, false, true);
      for (let i = 0; i < 64 * 40 && !mode.finished; i++) sim.step();
      await run(hub, host, 4);
    };
    await end();
    for (const r of [own, ben.r, cem.r, dana.r]) {
      expect(r.results).toHaveLength(1);
      expect(r.results[0].result.shift).toMatchObject({ win: false, tier: 0 });
      expect(r.results[0].late).toBeUndefined();
    }
    // Der Gastgeber wählt die Stufe, die anderen sehen seinen Namen
    await run(hub, host, 32);
    expect(own.again.at(-1)).toMatchObject({ n: 0, of: 4, tier: 0, lead: 'Anna', me: true });
    expect(ben.r.again.at(-1)).toMatchObject({ lead: 'Anna' });
    expect(ben.r.again.at(-1)!.me).toBeUndefined();

    // Drei wollen weiter, Dana sieht sich noch das Ergebnis an
    host.more({});
    ben.c.more({});
    cem.c.more({});
    await run(hub, host, 4);
    expect(ben.r.again.at(-1)).toMatchObject({ n: 3, of: 4 });
    inner(host).crowd.againAt -= 30_000;
    inner(host).crowd.endedAt -= 30_000;
    // Wie im Spiel: Bei neuer Runde hört erst das nächste Spiel wieder zu
    const first = own.info.length;
    await run(hub, host, 40);
    expect(own.info.length).toBe(first + 1);
    expect(own.info.at(-1)!.matchId).toBe('friends-crew1-1');
    host.hold();
    host.setHandlers(ownH);
    expect(own.info.at(-1)!.matchId).toBe('friends-crew1-1');
    expect(ben.r.info.at(-1)!.matchId).toBe('friends-crew1-1');
    expect([...host.localSim.players.values()].filter((p) => !p.bot).map((p) => p.name).sort()).toEqual(['Anna', 'Ben', 'Cem']);
    expect(host.localSim.players.size).toBe(4);
    expect(dana.r.info.at(-1)!.matchId).toBe('friends-crew1');
    expect(dana.r.again.at(-1)).toMatchObject({ live: true });
    const seen = dana.r.snaps.length;
    await run(hub, host, 4);
    expect(dana.r.snaps.length).toBe(seen);
    // … und steigt mit einem Klick ein
    dana.c.more({});
    await run(hub, host, 4);
    expect(dana.r.info.at(-1)!.matchId).toBe('friends-crew1-1');
    expect(dana.r.snaps.length).toBeGreaterThan(seen);
    expect([...host.localSim.players.values()].some((p) => p.bot)).toBe(false);

    // Zweites Ergebnis zählt ganz neu
    await end();
    for (const r of [own, ben.r, dana.r]) expect(r.results).toHaveLength(2);

    // Wer geht, macht Platz für einen Bot
    await ben.c.leave();
    await run(hub, host, 2);
    expect([...host.localSim.players.values()].some((p) => p.name === 'Ben')).toBe(false);
    for (const g of [cem, dana]) await g.c.leave();
    await host.leave();
  }, 60_000);

  it('SPERRSTUNDE zu sechst: zwei Trupps, Pakete passen in den Kanal, Werkzeug und Zählwerke, Spätkommer ohne Wertung', async () => {
    const { hub, host, own, guests } = await crew('curfew', ['Ben', 'Cem', 'Dana', 'Evi', 'Finn']);
    const sim = host.localSim,
      mode = sim.mode as CurfewMode,
      squads = [...sim.players.values()].filter((p) => !p.bot).map((p) => p.squad!);
    expect(sim.players.size).toBe(12);
    expect(squads).toHaveLength(6);
    expect(new Set(squads).size).toBe(2);
    host.ready();
    for (const g of guests) g.c.ready();
    // Eine ganze Nacht mit allen sechs: Größe jedes Pakets messen
    const sizes: number[] = [];
    let lost = 0;
    const pres = hub.rooms.get('strike-crew1')!;
    const t0 = friendsStats.dropped,
      trim0 = [...friendsStats.trim];
    while (!mode.result && sim.time < 600) {
      for (let i = 0; i < 6; i++) (host as unknown as { advance(dt: number): void }).advance(1 / 30);
      await tick();
      sizes.push(new TextEncoder().encode(JSON.stringify(pres.get('H'))).length);
      hub.flush();
      // Menschen stehen nur herum; damit die Nacht lebendig bleibt, reicht das Treiben der sechs Bots und der Horde
    }
    lost = friendsStats.dropped - t0;
    sizes.sort((a, b) => a - b);
    const trim = friendsStats.trim.map((n, i) => n - trim0[i]);
    if (process.env.MEASURE) appendFileSync(process.env.MEASURE, JSON.stringify({ median: sizes[sizes.length >> 1], max: sizes.at(-1), lost, trim, time: sim.time }) + '\n');
    console.log(`[friends] Sperrstunde zu sechst: Median ${sizes[sizes.length >> 1]} B, größtes ${sizes.at(-1)} B, verworfen ${lost} von ${sizes.length * 4}`);
    expect(sizes.at(-1)).toBeLessThanOrEqual(PRESENCE_LIMIT);
    expect(lost).toBe(0);
    expect(mode.result).toBeTruthy();
    await run(hub, host, 200);
    for (const r of [own, ...guests.map((g) => g.r)]) {
      expect(r.results).toHaveLength(1);
      expect(r.results[0].result.curfew).toBeTruthy();
    }
    for (const g of guests) expect(g.c.nightTally()).toMatchObject({ crates: expect.any(Number) });
    expect(own.again.at(-1)!.night).not.toBe(mode.night);
    for (const g of guests) await g.c.leave();
    await host.leave();
  }, 90_000);

  it('Granatenübung zu zweit: Mitspieler springt an eine Wurfstelle, wirft, sieht dieselbe Bahn und bekommt geteilte Stellen', async () => {
    const hub = new Hub();
    const hl = hub.lobby('H');
    const host = new FriendsHost({ mode: 'practice', mapId: 'dustfront', playerName: 'Anna', bots: 5, botSkill: 0.5 }, 'nades', hl, await hl.join('strike-nades'));
    const [hh, hostRec] = recorder();
    host.setHandlers(hh);
    await run(hub, host, 2);
    const [game] = lobbyGames(hub.view('', 'C'));
    expect(game).toMatchObject({ mode: 'practice', humans: 1, max: 5 });
    const cl = hub.lobby('C');
    const guest = new FriendsClient(game, cl, await cl.join('strike-nades'), 'Ben');
    await tick();
    hub.flush();
    await run(hub, host, 3);
    const [gh, rec] = recorder();
    guest.setHandlers(gh);
    await run(hub, host, 3);

    // keine Bots, alle in einem Team, beide in der Granatenübung
    const sim = host.localSim;
    expect(sim.mode).toBeInstanceOf(NadePractice);
    expect([...sim.players.values()].map((p) => [p.name, p.bot, p.team])).toEqual([['Anna', false, 1], ['Ben', false, 1]]);
    const ben = [...sim.players.values()][1];
    // Der Mitspieler sucht die Wurfstellen selbst und findet dieselben wie der Host
    while (!guest.nades!.search(50));
    while (!host.nades!.search(50));
    expect(guest.nades!.spots).toEqual(host.nades!.spots);

    // Er springt an eine davon; Eingaben mit altem Blick stören nicht, bis sein Bild die Stelle zeigt
    const o = guest.nades!.spots![0];
    const plan: NadePlan = { name: '', kind: o.kind, lob: o.lob, stance: 0, from: o.from, yaw: o.yaw, pitch: o.pitch, land: o.land };
    let seq = 1,
      look = { yaw: 2, pitch: 0.5 },
      sp = rec.snaps.at(-1)!.me!.sp,
      seen = rec.snaps.length,
      btn = 0;
    const send = () => {
      // wie im Spiel (predict.ts): Jedes Bild zählt, und ein neuer Einstieg übernimmt den Blick des Hosts. Auf einem ausgelasteten
      // Rechner kommen viele auf einmal an; im letzten davon gilt nach FACE_TIME schon wieder der alte Blick
      for (; seen < rec.snaps.length; seen++) {
        const { me } = rec.snaps[seen];
        if (me && me.sp !== sp) (sp = me.sp), (look = { yaw: me.yaw!, pitch: me.pitch! });
      }
      guest.sendCmds([0, 1].map(() => ({ seq: seq++, buttons: btn, ...look, viewTick: rec.snaps.at(-1)!.t, sw: 0 })));
    };
    await run(hub, host, 10, send);
    expect(guest.nade({ a: 'go', s: plan })).toBe(true);
    // Bis sein Bild die Stelle zeigt: Das Entpacken läuft nebenher und braucht auf einem ausgelasteten Rechner länger als ein paar Bilder
    const before = sp;
    for (let f = 0; f < 200 && sp === before; f++) await run(hub, host, 1, send);
    await run(hub, host, 12, send);
    expect(Math.hypot(ben.move.pos.x - o.from.x, ben.move.pos.z - o.from.z)).toBeLessThan(0.05);
    expect(look.pitch).toBeCloseTo(o.pitch, 5);
    expect(ben.pitch).toBeCloseTo(o.pitch, 5);

    // Wurf: beide sehen denselben, und jeder rechnet dieselbe Bahn daraus
    btn = o.lob ? BTN.ATTACK2 : BTN.ATTACK;
    await run(hub, host, 8, send);
    btn = 0;
    await run(hub, host, 20, send);
    const thrown = (r: Rec) => r.events.filter((e) => e.e === 'thrown');
    expect(thrown(rec)).toHaveLength(1);
    expect(thrown(hostRec)).toHaveLength(1);
    const [mine] = thrown(rec);
    expect(mine.p).toBe(ben.id);
    const { end } = throwPath(guest.nades!.world, mine.t);
    expect(Math.hypot(end.x - o.land.x, end.z - o.land.z)).toBeLessThan(0.75);

    // Teilen erreicht den anderen; Unfug wird verworfen, ohne den Spieler zu bewegen
    guest.nade({ a: 'share', s: { ...plan, name: 'Rauch Mitte' } });
    await run(hub, host, 4, send);
    expect(hostRec.events.find((e) => e.e === 'spot')).toMatchObject({ p: ben.id, s: { name: 'Rauch Mitte', kind: o.kind } });
    const at = { ...ben.move.pos };
    guest.nade({ a: 'go', s: { ...plan, from: { x: 5000, y: 0, z: 0 } } });
    await run(hub, host, 4, send);
    expect(ben.move.pos).toEqual(at);
    await guest.leave();
    await host.leave();
  });

  it('Lobby ignoriert ungültige oder fremde Presence-Einträge', () => {
    const P = (peer: string, presence: Record<string, unknown>): RoomPeer => ({ peer, isMe: false, sameTab: false, presence });
    const games = lobbyGames([
      P('a', { s: 'strike', g: { c: 'abc12', m: 'zombie', map: 'ze_outbreak', n: 'X', h: 2, mx: 16 } }),
      P('b', { s: 'strike', g: { c: '<script>', m: 'casual', map: 'dustfront' } }),
      P('c', { s: 'other', g: { c: 'abc12', m: 'casual', map: 'dustfront' } }),
      P('d', { s: 'strike', g: { c: 'abc13', m: 'competitive', map: 'dustfront' } }),
      P('e', { s: 'strike', g: { c: 'abc14', m: 'casual', map: 'nope' } }),
      { peer: 'f', isMe: true, sameTab: true, presence: { s: 'strike', g: { c: 'abc15', m: 'casual', map: 'dustfront' } } },
    ]);
    expect(games.map((g) => g.code)).toEqual(['abc12']);
    expect(GAME.tickRate % 1).toBe(0);
  });
});
