/**
 * Kalibrierwerkzeug für die Aim-Analyse (ohne echte Spielerdaten).
 *
 *   npm run aim-calibrate -w @strike/server -- [--matches 8] [--minutes 6]
 *
 * Spielt Bot-Matches (5 gegen 5, Wettkampf, Sichtbarkeitsfilter an). In jedem Match steuern bis zu drei Bots
 * eine **simulierte Zielhilfe**: Sobald ein Gegner direkt sichtbar ist (gleiche Prüfung wie die Analyse), richtet
 * (und freie Sichtlinie auf den Kopf hat), richtet sie nach einer festen Verzögerung exakt auf den Kopf aus und schießt; die Laufwege kommen weiter vom Bot.
 * Varianten: „rage“ (0 ms), „schnell“ (90 ms), „menschlich“ (170 ms, Drehung auf 6° je Tick begrenzt).
 * Alle übrigen Bots gelten als ehrliche Spieler. Ausgabe: Verdachtswerte je Gruppe und je Schwelle Erkennungs-
 * und Fehlalarmquote (calibrationTable).
 *
 * Grenzen: Bots sind keine Menschen (Reaktion und Treffsicherheit sind eingestellt, nicht gemessen), und echte
 * Cheats verhalten sich anders als diese Nachbildung. Das Werkzeug zeigt, ob die Analyse grobe Zielhilfen trennt
 * und wie viele Daten sie dafür braucht – die endgültige Schwelle muss an geprüften echten Fällen festgelegt werden
 * (Admin-Oberfläche → Kalibrierung).
 */
import { BTN, MAPS, Simulation, anglesFromDir, type SimPlayer, type UserCmd } from '@strike/shared';
import { AIM, AimMonitor, calibrationTable, type AimReport } from '../src/anticheat';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const MATCHES = Number(arg('matches', '8'));
const MINUTES = Number(arg('minutes', '6'));
const BOMB = MAPS.filter((m) => m.mode === 'bomb').map((m) => m.id);

interface Variant {
  name: string;
  delay: number;
  maxStepDeg: number;
}
const VARIANTS: Variant[] = [
  { name: 'rage', delay: 0, maxStepDeg: 180 },
  { name: 'schnell', delay: 0.09, maxStepDeg: 180 },
  { name: 'menschlich', delay: 0.17, maxStepDeg: 6 },
];

function angDiff(a: number, b: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Ersetzt das Zielen eines Bots durch eine Zielhilfe. */
function cheat(sim: Simulation, p: SimPlayer, v: Variant) {
  const brain = p.brain as { think(dt: number): UserCmd };
  const orig = brain.think.bind(brain);
  const seen = new Map<number, number>();
  let tog = false;
  brain.think = (dt: number) => {
    const cmd = orig(dt);
    if (!p.alive || !sim.vis) return cmd;
    const eye = sim.eyePos(p);
    let best: SimPlayer | null = null;
    let bestD = Infinity;
    for (const e of sim.players.values()) {
      if (e.team === p.team || !e.alive || (e.team !== 1 && e.team !== 2)) continue;
      const h = sim.eyePos(e);
      // wie eine echte Zielhilfe: nur Gegner mit freier Sichtlinie auf den Kopf
      if (!sim.vis.seesDirectly(p.id, e.id) || !sim.world.lineOfSight(eye, h)) {
        seen.delete(e.id);
        continue;
      }
      if (!seen.has(e.id)) seen.set(e.id, sim.time);
      const d = Math.hypot(h.x - eye.x, h.y - eye.y, h.z - eye.z);
      if (sim.time - seen.get(e.id)! >= v.delay && d < bestD) {
        bestD = d;
        best = e;
      }
    }
    if (!best) return cmd;
    const h = sim.eyePos(best);
    const want = anglesFromDir({ x: h.x - eye.x, y: h.y - 0.05 - eye.y, z: h.z - eye.z });
    const lim = (v.maxStepDeg * Math.PI) / 180;
    const dy = angDiff(p.yaw, want.yaw);
    const dp = want.pitch - p.pitch;
    const k = Math.min(1, lim / Math.max(1e-6, Math.hypot(dy, dp)));
    const yaw = p.yaw + dy * k;
    const pitch = p.pitch + dp * k;
    const onTarget = k >= 1;
    // Abzug im Wechsel drücken/loslassen (Halbautomaten feuern nur bei neuem Druck)
    tog = !tog;
    return { ...cmd, yaw, pitch, buttons: onTarget && tog ? cmd.buttons | BTN.ATTACK : cmd.buttons & ~BTN.ATTACK };
  };
}

const groups = new Map<string, AimReport[]>();
const add = (g: string, r: AimReport) => (groups.get(g) ?? groups.set(g, []).get(g)!).push(r);

const t0 = Date.now();
for (let m = 0; m < MATCHES; m++) {
  const mapId = BOMB[m % BOMB.length];
  const sim = new Simulation({ mode: 'competitive', mapId, seed: 1000 + m, skipWarmup: true, visibilityFilter: true, botSkill: 0.6 } as never);
  for (let i = 0; i < 5; i++) sim.addBot(1);
  for (let i = 0; i < 5; i++) sim.addBot(2);
  (sim.mode as unknown as { startMatch(): void }).startMatch();
  // je Match eine Variante pro Team-Platz: Team 1 Platz 0 und Team 2 Platz 0 und 1 → drei Cheater, 7 ehrliche
  const label = new Map<number, string>();
  const t1 = [...sim.players.values()].filter((p) => p.team === 1);
  const t2 = [...sim.players.values()].filter((p) => p.team === 2);
  const cheaters = [t1[0], t2[0], t2[1]];
  cheaters.forEach((p, i) => {
    const v = VARIANTS[(i + m) % VARIANTS.length];
    cheat(sim, p, v);
    label.set(p.id, `Zielhilfe ${v.name}`);
  });
  const mon = new AimMonitor(sim);
  const asHuman = <T,>(fn: () => T) => {
    for (const p of sim.players.values()) (p as { bot: boolean }).bot = false;
    try {
      return fn();
    } finally {
      for (const p of sim.players.values()) (p as { bot: boolean }).bot = true;
    }
  };
  sim.onPlayerHit = (a, v, r, k, w) => asHuman(() => mon.onHit(a, v, r, k, w));
  for (let i = 0; i < 64 * 60 * MINUTES; i++) {
    sim.step();
    if (i % 2 === 0) {
      sim.takeEvents();
      sim.sharedSnapshot();
    }
    asHuman(() => mon.sample());
  }
  for (const r of asHuman(() => mon.reports())) add(label.get(r.pid) ?? 'ehrlich (Bot)', r);
  process.stdout.write(`Match ${m + 1}/${MATCHES} (${mapId}) fertig\n`);
}

const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)} %`);
console.log(`\n${MATCHES} Matches à ${MINUTES} min in ${((Date.now() - t0) / 1000).toFixed(0)} s. Meldeschwelle aktuell: ${AIM.flagScore}\n`);
for (const [g, rs] of groups) {
  const scores = rs.map((r) => r.score).sort((a, b) => a - b);
  const q = (p: number) => scores[Math.min(scores.length - 1, Math.floor(scores.length * p))];
  const kills = rs.reduce((s, r) => s + r.kills, 0) / rs.length;
  const withHs = rs.filter((r) => r.hsRate !== null);
  const withRt = rs.filter((r) => r.reactionMedianMs !== null);
  const hs = withHs.length ? withHs.reduce((s, r) => s + r.hsRate!, 0) / withHs.length : null;
  const rt = withRt.length ? Math.round(withRt.reduce((s, r) => s + r.reactionMedianMs!, 0) / withRt.length) : null;
  console.log(
    `${g.padEnd(22)} n=${String(rs.length).padStart(3)} · Wert Median ${q(0.5)} · 90 % ${q(0.9)} · max ${scores[scores.length - 1]} · ≥ Schwelle ${rs.filter((r) => r.score >= AIM.flagScore).length} · Ø Kills ${kills.toFixed(1)} · Kopf ${pct(hs)} · Reaktion ${rt ?? '–'} ms`,
  );
}
const cases = [...groups].flatMap(([g, rs]) => rs.map((r) => ({ score: r.score, verdict: (g.startsWith('Zielhilfe') ? 'confirmed' : 'dismissed') as 'confirmed' | 'dismissed' })));
console.log('\nSchwelle  erkannt  Fehlalarme  übersehen  Genauigkeit  Erkennungsrate');
for (const r of calibrationTable(cases)) {
  console.log(`${String(r.threshold).padStart(8)}  ${String(r.hits).padStart(7)}  ${String(r.falseAlarms).padStart(10)}  ${String(r.missed).padStart(9)}  ${pct(r.precision).padStart(11)}  ${pct(r.recall).padStart(14)}`);
}
