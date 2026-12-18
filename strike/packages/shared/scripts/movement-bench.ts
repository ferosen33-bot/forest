/**
 * Reproduzierbarer Bewegungstest auf der Trainingsmap (PROVING GROUNDS).
 * Läuft rein deterministisch mit festem Tick (64 Hz) – identische Ergebnisse auf Server und Client.
 *
 *   npm run bench:movement
 *
 * Gibt Messwerte aus und beendet sich mit Code 1, wenn eine Prüfung fehlschlägt.
 */
import { CollisionWorld, MOVEMENT, TICK_DT, applyTagging, getMap, horizontalSpeed, maxGroundSpeed, newMoveState, stepMove, type MoveInput, type MoveState } from '../src/index';

const world = new CollisionWorld(getMap('training'));
const YAW_NEG_Z = 0; // Blick Richtung -Z
const YAW_POS_Z = Math.PI;
const YAW_POS_X = -Math.PI / 2;

type InputFn = (tick: number, s: MoveState) => Partial<MoveInput>;

function settle(s: MoveState) {
  for (let i = 0; i < 32; i++) stepMove(s, { forward: 0, side: 0, jump: false, crouch: false, walk: false, yaw: 0, speedScale: 1 }, world, TICK_DT);
}

function sim(start: { x: number; y: number; z: number }, ticks: number, fn: InputFn, onTick?: (t: number, s: MoveState) => boolean | void) {
  const s = newMoveState({ ...start });
  settle(s);
  for (let t = 0; t < ticks; t++) {
    const i = { forward: 0, side: 0, jump: false, crouch: false, walk: false, yaw: 0, speedScale: 1, ...fn(t, s) };
    stepMove(s, i, world, TICK_DT);
    if (onTick?.(t, s)) break;
  }
  return s;
}

interface Row {
  name: string;
  value: string;
  ok: boolean;
  expect: string;
}
const rows: Row[] = [];
const check = (name: string, value: number, unit: string, ok: boolean, expect: string) => rows.push({ name, value: `${value.toFixed(3)} ${unit}`, ok, expect });

const vmax = maxGroundSpeed({ walk: false, speedScale: 1 }, 0);

// 1) Beschleunigung auf 95 % der Maximalgeschwindigkeit
{
  let tAcc = -1;
  sim({ x: 23, y: 0, z: 38 }, 256, () => ({ forward: 1, yaw: YAW_NEG_Z }), (t, s) => {
    if (horizontalSpeed(s) >= vmax * 0.95) {
      tAcc = (t + 1) * TICK_DT;
      return true;
    }
  });
  check('Beschleunigung 0 → 95 % (Messer)', tAcc, 's', tAcc > 0.15 && tAcc < 0.8, '0,15–0,8 s');
}

// 2) Abbremsen: Loslassen vs. Gegenlenken (Counter-Strafe) bis unter 34 % (Schwelle für volle Genauigkeit)
{
  const stopTime = (counter: boolean) => {
    let phase = 0,
      t0 = 0,
      res = -1;
    sim({ x: 23, y: 0, z: 0 }, 400, () => {
      if (phase === 0) return { side: 1, yaw: YAW_NEG_Z };
      return { side: counter ? -1 : 0, yaw: YAW_NEG_Z };
    }, (t, s) => {
      if (phase === 0 && horizontalSpeed(s) >= vmax * 0.99) {
        phase = 1;
        t0 = t;
      } else if (phase === 1 && horizontalSpeed(s) < vmax * 0.34) {
        res = (t - t0) * TICK_DT;
        return true;
      }
    });
    return res;
  };
  const release = stopTime(false);
  const counter = stopTime(true);
  check('Stopp durch Loslassen', release, 's', release > 0 && release < 0.35, '< 0,35 s');
  check('Stopp durch Gegenlenken', counter, 's', counter > 0 && counter < release, 'schneller als Loslassen');
}

// 3) Sprung im Stand und im Lauf
{
  let apex = 0,
    air = 0,
    jumped = false,
    landedAt = -1;
  const startZ = 30;
  const s = sim({ x: 23, y: 0, z: startZ }, 300, (t) => ({ forward: 1, yaw: YAW_NEG_Z, jump: t >= 60 && t < 62 }), (t, st) => {
    if (t >= 60 && !st.onGround) {
      jumped = true;
      air++;
      apex = Math.max(apex, st.pos.y);
    } else if (jumped && st.onGround && landedAt < 0) {
      landedAt = t;
      return true;
    }
  });
  const theo = (MOVEMENT.jumpVelocity * MOVEMENT.jumpVelocity) / (2 * MOVEMENT.gravity);
  check('Sprunghöhe (Scheitel)', apex, 'm', Math.abs(apex - theo) < 0.05, `≈ ${theo.toFixed(2)} m (v²/2g)`);
  check('Flugzeit', air * TICK_DT, 's', Math.abs(air * TICK_DT - (2 * MOVEMENT.jumpVelocity) / MOVEMENT.gravity) < 0.05, `≈ ${((2 * MOVEMENT.jumpVelocity) / MOVEMENT.gravity).toFixed(2)} s`);
  void s;
}

// 4) Hindernisse: 0,45 m (Stufe ohne Sprung), 0,9 m (Sprung), 1,3 m (Duck-Sprung)
{
  // Höchster Bodenkontakt über der Kiste (x 40–44) – danach läuft die Figur weiter und fällt wieder herunter
  const climb = (z: number, mode: 'walk' | 'jump' | 'crouchjump') => {
    let top = 0;
    sim({ x: 35.5, y: 0, z }, 240, (_t, st) => {
      const near = st.pos.x > 38.6 && st.pos.x < 39.5;
      return {
        forward: 1,
        yaw: YAW_POS_X,
        jump: mode !== 'walk' && near && st.onGround,
        crouch: mode === 'crouchjump' && !st.onGround,
      };
    }, (_t, st) => {
      if (st.onGround && st.pos.x > 40.4 && st.pos.x < 43.6) top = Math.max(top, st.pos.y);
    });
    return top;
  };
  const h1 = climb(32, 'walk');
  const h2 = climb(25.2, 'jump'); // z 25,2: neben der Slalomsäule
  const h3 = climb(16, 'crouchjump');
  const h3n = climb(16, 'jump');
  check('Kiste 0,45 m ohne Sprung', h1, 'm', Math.abs(h1 - 0.45) < 0.02, 'oben (0,45)');
  check('Kiste 0,9 m mit Sprung', h2, 'm', Math.abs(h2 - 0.9) < 0.02, 'oben (0,9)');
  check('Kiste 1,3 m mit Duck-Sprung', h3, 'm', Math.abs(h3 - 1.3) < 0.02, 'oben (1,3)');
  check('Kiste 1,3 m ohne Ducken', h3n, 'm', h3n < 0.5, 'nicht erreichbar');
}

// 5) Treppe und Rampe zur Galerie (2,4 m)
{
  const stopAtGallery = (_t: number, st: MoveState) => st.pos.z > -24.5;
  const stairs = sim({ x: 41, y: 0, z: -44 }, 320, () => ({ forward: 1, yaw: YAW_POS_Z }), stopAtGallery);
  const ramp = sim({ x: 32, y: 0, z: -44 }, 320, () => ({ forward: 1, yaw: YAW_POS_Z }), stopAtGallery);
  check('Treppe hinauf (Endhöhe)', stairs.pos.y, 'm', Math.abs(stairs.pos.y - 2.4) < 0.03, '2,4 m');
  check('Rampe hinauf (Endhöhe)', ramp.pos.y, 'm', Math.abs(ramp.pos.y - 2.4) < 0.03, '2,4 m');
}

// 5b) Taktik-Shooter-Mechaniken: Landungs-Ermüdung, Bhop-Grenze, Duck-Spam, Treffer-Verlangsamung
{
  // Sprung aus vollem Lauf: Tempo-Tiefpunkt nach der Landung und Zeit bis wieder 97 %
  let landed = -1,
    low = Infinity,
    back = -1;
  sim({ x: 23, y: 0, z: 38 }, 64 + 128, (t) => ({ forward: 1, yaw: YAW_NEG_Z, jump: t === 64 }), (t, s) => {
    if (t <= 64) return;
    if (landed < 0 && s.onGround && t > 66) landed = t;
    if (landed >= 0) {
      low = Math.min(low, horizontalSpeed(s) / vmax);
      if (back < 0 && t > landed + 2 && horizontalSpeed(s) >= vmax * 0.97) back = (t - landed) * TICK_DT;
    }
  });
  check('Landung: Tempo-Tiefpunkt (Anteil v_max)', low, '', low > 0.7 && low < 0.9, '0,7–0,9');
  check('Landung: wieder 97 % nach', back, 's', back > 0.1 && back < 0.5, '0,1–0,5 s');
  // Dauersprung mit Strafen: Absprung nie über 1,1 × v_max
  let maxTakeoff = 0,
    wasGround = true;
  sim({ x: 23, y: 0, z: 38 }, 64 + 64 * 4, (t) => ({ forward: t < 64 ? 1 : 0, side: t < 64 ? 0 : Math.floor(t / 20) % 2 ? 1 : -1, jump: t >= 64 && t % 2 === 0, yaw: YAW_NEG_Z + Math.sin(t / 20) * 0.5 }), (_t, s) => {
    if (wasGround && !s.onGround) maxTakeoff = Math.max(maxTakeoff, horizontalSpeed(s) / vmax);
    wasGround = s.onGround;
  });
  check('Bhop: höchstes Absprungtempo (Anteil v_max)', maxTakeoff, '', maxTakeoff <= MOVEMENT.bhopCap + 1e-6, `≤ ${MOVEMENT.bhopCap}`);
  // Ducken einmalig vs. nach 4× Duck-Spam
  const duckTime = (spam: number) => {
    let n = 0,
      started = -1;
    sim({ x: 23, y: 0, z: 38 }, 200, (t) => ({ crouch: t < spam * 4 ? t % 4 < 2 : t >= spam * 4 + 6 }), (t, s) => {
      if (t >= spam * 4 + 6) {
        if (started < 0) started = t;
        n = t - started + 1;
        if (s.duck >= 1) return true;
      }
    });
    return n * TICK_DT;
  };
  const d0 = duckTime(0),
    d4 = duckTime(4);
  check('Ducken (einmal)', d0, 's', Math.abs(d0 - MOVEMENT.duckTime) < 0.02, `≈ ${MOVEMENT.duckTime} s`);
  check('Ducken nach 4× Duck-Spam', d4, 's', d4 > d0 * 2.5, '> 2,5 × einmal');
  // Treffer (27 Schaden) im vollen Lauf: Tiefpunkt und Erholung
  let tLow = Infinity,
    tBack = -1;
  sim({ x: 23, y: 0, z: 38 }, 64 + 128, () => ({ forward: 1, yaw: YAW_NEG_Z }), (t, s) => {
    if (t === 63) applyTagging(s, 27);
    if (t < 64) return;
    tLow = Math.min(tLow, horizontalSpeed(s) / vmax);
    if (tBack < 0 && t > 70 && horizontalSpeed(s) >= vmax * 0.97) tBack = (t - 63) * TICK_DT;
  });
  check('Treffer 27 HP: Tempo-Tiefpunkt (Anteil v_max)', tLow, '', tLow > 0.6 && tLow < 0.85, '0,6–0,85');
  check('Treffer 27 HP: wieder 97 % nach', tBack, 's', tBack > 0.2 && tBack < 1, '0,2–1 s');
}

// 6) Determinismus: kompletter Parcours zweimal → bitgleiche Endzustände
{
  const course = () => {
    const s = sim({ x: 23, y: 0, z: 38 }, 1500, (t) => ({ forward: t % 300 < 250 ? 1 : 0, side: Math.sin(t / 37) > 0.3 ? 1 : 0, jump: t % 97 === 0, crouch: t % 400 > 360, yaw: Math.sin(t / 120) * 0.4 }));
    return [s.pos.x, s.pos.y, s.pos.z, s.vel.x, s.vel.y, s.vel.z].map((v) => v.toString()).join(',');
  };
  const a = course(),
    b = course();
  rows.push({ name: 'Determinismus (2 Läufe, 1500 Ticks)', value: a === b ? 'identisch' : 'ABWEICHUNG', ok: a === b, expect: 'identisch' });
}

// 7) Rechenzeit pro Bewegungstick
{
  const s = newMoveState({ x: 23, y: 0, z: 38 });
  const N = 200000;
  const t0 = performance.now();
  for (let t = 0; t < N; t++) {
    stepMove(s, { forward: 1, side: (t >> 6) & 1 ? 1 : -1, jump: t % 64 === 0, crouch: false, walk: false, yaw: (t % 4000) * 0.0016, speedScale: 1 }, world, TICK_DT);
    if (s.pos.z < -40 || s.pos.z > 40) s.pos = { x: 23, y: 0, z: 38 };
  }
  const us = ((performance.now() - t0) * 1000) / N;
  check('Rechenzeit stepMove', us, 'µs/Tick', us < 50, '< 50 µs (Budget: 15,6 ms/Tick)');
}

const w = Math.max(...rows.map((r) => r.name.length));
console.log(`\nPROJECT STRIKE – Bewegungstest (Tickrate ${Math.round(1 / TICK_DT)} Hz, v_max Messer ${vmax.toFixed(2)} m/s)\n`);
for (const r of rows) console.log(`${r.ok ? 'OK  ' : 'FAIL'}  ${r.name.padEnd(w)}  ${r.value.padStart(16)}   (erwartet: ${r.expect})`);
const failed = rows.filter((r) => !r.ok).length;
console.log(`\n${rows.length - failed}/${rows.length} Prüfungen bestanden.`);
process.exit(failed ? 1 : 0);
