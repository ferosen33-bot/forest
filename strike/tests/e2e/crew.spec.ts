import { resolve } from 'node:path';
import { matchMaker, type Room } from '@colyseus/core';
import { ShiftMode } from '@strike/shared';
import { expect, test, type Page } from '@playwright/test';
import { createGameServer } from '../../apps/server/src/app';
import type { MatchRoom } from '../../apps/server/src/rooms/MatchRoom';
import { MemoryStore } from '../../apps/server/src/store';

/**
 * Gemeinsam spielen auf einem eigenen Server in diesem Prozess: So kann der Test eine laufende Schicht enden lassen, ohne dass
 * der echte Server dafür eine Hintertür bräuchte. Die Webfassung hat der Server aus playwright.config.ts schon gebaut.
 */
const PORT = Number(process.env.E2E_PORT ?? 2610) + 1;
const URL = `http://127.0.0.1:${PORT}`;
let server: ReturnType<typeof createGameServer>['server'];
test.beforeAll(async () => {
  ({ server } = createGameServer({ store: new MemoryStore(), webDist: resolve('apps/web/dist'), authBurst: 100 }));
  await server.listen(PORT, '127.0.0.1');
});
test.afterAll(() => server.gracefullyShutdown(false).catch(() => {}));

type Hud = { status: string; loading: boolean; roster: { id: number; name: string; bot: boolean }[]; round: { wait?: number } | null; result: { books?: { shift: { runs: number } }; shift?: unknown } | null };
type Win = { __strike: { hud: { get(): Hud }; info: { matchId: string } } };
const hud = (p: Page) => p.evaluate(() => (window as unknown as Win).__strike?.hud.get() ?? null);
const match = (p: Page) => p.evaluate(() => (window as unknown as Win).__strike?.info?.matchId ?? '');
const people = async (p: Page) => ((await hud(p))?.roster ?? []).filter((r) => !r.bot).length;
const ready = (p: Page) => expect.poll(async () => (await hud(p))?.loading ?? true, { timeout: 180_000 }).toBe(false);

const light = (p: Page) =>
  p.addInitScript(() => {
    localStorage.setItem('strike.hinweis.v1', '1');
    localStorage.setItem('strike.settings.v1', JSON.stringify({ home: 'menu', profile: 'competitive', shadows: 'off', effects: 'low', ssao: false, bloom: false, renderScale: 0.35, dynamicResolution: false }));
  });
const shoot = async (name: string, ...ps: Page[]) => {
  if (process.env.SHOTS) for (const [i, p] of ps.entries()) await p.screenshot({ path: `${process.env.SHOTS}/${name}${i}.png` });
};

test('Letzte Schicht mit einem Freund: Einladungslink, gemeinsame Schicht, Ergebnis im Konto, zusammen weiter im selben Raum', async ({ browser }) => {
  test.setTimeout(900_000); // zwei Browser laden die Bohrinsel ohne Grafikkarte je zweimal
  const open = async (name: string, path = '/') => {
    const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
    await light(page);
    await page.goto(URL + path);
    await page.click('[data-testid=login-open]');
    await page.fill('[data-testid=login-name]', name);
    await page.click('[data-testid=login-submit]');
    await expect(page.getByTestId('account-name')).toContainText(name, { timeout: 20_000 });
    return page;
  };
  const a = await open('Leiterin');
  // Von der Startfläche aus Freunde einladen
  await a.click('[data-testid=menu-play]');
  await a.click('[data-testid=mode-shift]');
  const card = a.getByTestId('crew-shift');
  await expect(card.getByTestId('crew-server')).toHaveAttribute('aria-checked', 'true');
  await card.getByTestId('crew-invite').click();
  await a.click('[data-testid=group-create]');
  const code = await a.getByTestId('group-code').first().textContent({ timeout: 20_000 });
  const b = await open('Freund', `/#gruppe=${code}`);
  await expect(a.getByTestId('group-members').first().locator('li')).toHaveCount(2, { timeout: 20_000 });

  // Mitglieder starten nicht selbst; die Leiterin startet für beide
  await b.click('[data-testid=menu-play]');
  await b.click('[data-testid=mode-shift]');
  await expect(b.getByTestId('crew-shift').getByTestId('crew-online')).toBeDisabled();
  await a.click('[data-testid=back]');
  await a.click('[data-testid=menu-play]');
  await a.click('[data-testid=mode-shift]');
  await expect(card).toContainText('Deine Gruppe (2)');
  await shoot('tor', a, b);
  // Der Server läuft hier mit: vom ersten Augenblick an mitschreiben, auf wie viele er wartet. Die Seiten antworten beim Laden
  // erst, wenn die Karte steht, also womöglich zu spät für einen einzelnen Blick darauf
  const held: { t: number; n: number; prep: boolean }[] = [];
  const t0 = Date.now();
  const watch = setInterval(async () => {
    const [r] = await matchMaker.query({ name: 'shift' });
    const sim = r && (matchMaker.getLocalRoomById(r.roomId) as Room as MatchRoom | undefined)?.sim;
    if (sim && held.at(-1)?.n !== sim.waiting) held.push({ t: Date.now() - t0, n: sim.waiting, prep: (sim.mode as ShiftMode).st === 'prep' });
  }, 50);
  await card.getByTestId('crew-online').click();
  for (const p of [a, b]) await p.waitForSelector('.game-canvas', { timeout: 60_000 });
  const rooms = await matchMaker.query({ name: 'shift' });
  expect(rooms).toHaveLength(1);
  const room = matchMaker.getLocalRoomById(rooms[0].roomId) as Room as MatchRoom;
  await expect.poll(() => people(a), { timeout: 30_000 }).toBe(2);
  await Promise.all([ready(a), ready(b)]);
  await expect.poll(() => room.sim.waiting, { timeout: 15_000 }).toBe(0);
  clearInterval(watch);
  // Die Vorbereitung hat auf beide gewartet und lief noch, als niemand mehr fehlte
  if (process.env.SHOTS) console.log('gewartet', JSON.stringify(held));
  expect(Math.max(...held.map((h) => h.n))).toBe(2);
  expect(held.at(-1)).toMatchObject({ n: 0, prep: true });
  const first = await match(a);
  expect(await match(b)).toBe(first);

  // Alle vier gehen über Bord: Die Schicht ist vorbei
  const mode = room.sim.mode as ShiftMode;
  for (const p of room.sim.players.values()) room.sim.killPlayer(p, null, 'sea', false, false, true);
  for (let i = 0; i < 64 * 40 && !mode.finished; i++) room.sim.step();
  for (const p of [a, b]) {
    await expect(p.getByTestId('shift-result')).toBeVisible({ timeout: 30_000 });
    expect((await hud(p))?.result?.books?.shift.runs).toBe(1);
  }
  // Wer am längsten dabei ist, wählt die Stufe
  await expect(b.getByTestId('shift-lead')).toContainText('Leiterin');
  await expect(a.getByTestId('shift-lead')).toHaveCount(0);

  await b.click('[data-testid=shift-again]');
  await expect(a.getByTestId('again-state')).toContainText('1 von 2 wollen weiter', { timeout: 15_000 });
  await expect(b.getByTestId('shift-again')).toBeDisabled();
  await shoot('ergebnis', a, b);
  await a.click('[data-testid=shift-again]');
  await expect.poll(() => match(a), { timeout: 60_000 }).not.toBe(first);
  await expect.poll(() => match(b), { timeout: 60_000 }).toBe(await match(a));
  await Promise.all([ready(a), ready(b)]);
  await expect.poll(() => room.sim.waiting, { timeout: 15_000 }).toBe(0);
  expect((await matchMaker.query({ name: 'shift' })).map((r) => r.roomId)).toEqual([room.roomId]);
  for (const p of [a, b]) {
    expect(await people(p)).toBe(2);
    expect((await hud(p))?.status).toBe('connected');
    expect((await hud(p))?.result).toBeNull();
    await expect(p.getByTestId('shift-bar')).toBeVisible();
  }
  await shoot('crew', a, b);
  for (const p of [a, b]) await p.context().close();
});

test('Freundesliste: anfragen, annehmen, einladen, mit einem Klick mitspielen', async ({ browser }) => {
  test.setTimeout(420_000);
  const open = async (name: string) => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    await light(page);
    await page.goto(URL);
    await page.click('[data-testid=login-open]');
    await page.getByRole('button', { name: 'Registrieren', exact: true }).click();
    await page.fill('[data-testid=login-name]', name);
    for (const f of await page.locator('[data-testid=login-form] input[type=password]').all()) await f.fill('passwort123');
    await page.click('[data-testid=login-submit]');
    await page.click('[data-testid=recovery-done]', { timeout: 20_000 });
    await page.click('[data-testid=group-open]');
    return page;
  };
  const [a, b] = [await open('Frida'), await open('Jonas')];
  await a.fill('[data-testid=friend-name]', 'jonas');
  await a.click('[data-testid=friend-ask]');
  await expect(a.getByTestId('friend-out')).toContainText('Jonas');
  await expect(b.getByTestId('friend-asks')).toHaveText('1');
  await expect(b.locator('.toast')).toContainText('Frida möchte mit dir befreundet sein');
  await shoot('anfrage', a, b);
  await b.click('[data-testid=friend-accept]');
  for (const [p, name] of [[a, 'Jonas'], [b, 'Frida']] as const) await expect(p.getByTestId(`friend-${name}`)).toContainText('online');

  // Einladen legt die Gruppe gleich mit an
  await a.getByTestId('friend-Jonas').getByTestId('friend-invite').click();
  await expect(b.getByTestId('invites')).toContainText('Frida lädt dich ein');
  await shoot('einladung', a, b);
  await b.click('[data-testid=invite-yes]');
  await expect(b.locator('.toast')).toContainText('Du bist jetzt in der Gruppe von Frida', { timeout: 20_000 });
  await b.click('[data-testid=group-open]');
  for (const p of [a, b]) await expect(p.getByTestId('group-members').first().locator('li')).toHaveCount(2, { timeout: 20_000 });
  await expect(b.getByTestId('invites')).toHaveCount(0);
  await shoot('gruppe', a, b);
  await b.click('[data-testid=group-leave]');
  await a.click('[data-testid=group-leave]');

  // Jonas spielt allein online los, Frida stößt mit einem Klick dazu
  await b.click('[data-testid=group-open]');
  await b.click('[data-testid=menu-play]');
  await b.click('[data-testid=mode-shift]');
  await b.getByTestId('crew-shift').getByTestId('crew-online').click();
  await expect(a.getByTestId('friend-Jonas')).toContainText('spielt Letzte Schicht', { timeout: 30_000 });
  // Eine Einladung kommt auch mitten im Match an
  await ready(b);
  await a.getByTestId('friend-Jonas').getByTestId('friend-invite').click();
  await expect(b.getByTestId('invites')).toContainText('Nach diesem Spiel geht es zusammen weiter', { timeout: 20_000 });
  await shoot('immatch', b);
  await a.getByTestId('friend-Jonas').getByTestId('friend-join').click();
  await a.waitForSelector('.game-canvas', { timeout: 60_000 });
  await expect.poll(() => match(a), { timeout: 60_000 }).not.toBe('');
  expect(await match(a)).toBe(await match(b));
  expect(await matchMaker.query({ name: 'shift' })).toHaveLength(1);
  await Promise.all([a.context().close(), b.context().close()]);
});

test('Sperrstunde ohne Server: Gastgeberin im Browser, Freund im selben Trupp, Ergebnis auf jedem Gerät, nächste Nacht zusammen', async ({ browser }) => {
  test.setTimeout(900_000);
  // Ein Kontext, zwei Tabs: Die Nachbildung des Kanals aus dem Tester läuft über BroadcastChannel (wie in strike.spec.ts)
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const [a, b] = [await ctx.newPage(), await ctx.newPage()];
  for (const p of [a, b]) {
    await light(p);
    await p.goto(`${URL}/?roommock=40`);
    await p.click('[data-testid=menu-friends]');
  }
  await a.fill('[data-testid=friends-name]', 'Anna');
  await b.fill('[data-testid=friends-name]', 'Ben');
  await a.getByLabel('Modus').selectOption('curfew');
  await shoot('freunde', a);
  await a.click('[data-testid=friends-host]');
  await expect(b.getByTestId('friends-games')).toContainText('Anna', { timeout: 20_000 });
  await b.click('[data-testid=friends-join]');
  await Promise.all([ready(a), ready(b)]);
  // Die Runde rechnet im Browser der Gastgeberin
  const sim = <T>(fn: string) => a.evaluate(`(${fn})(window.__strike.conn.localSim)`) as Promise<T>;
  await expect.poll(() => sim<number>('(s) => s.waiting'), { timeout: 30_000 }).toBe(0);
  // Die Spielerliste kommt höchstens einmal je Sekunde
  await expect.poll(() => people(b), { timeout: 15_000 }).toBe(2);
  expect(new Set(await sim<number[]>('(s) => [...s.players.values()].filter((p) => !p.bot).map((p) => p.squad)')).size).toBe(1);
  const first = await match(a);
  expect(await match(b)).toBe(first);

  // Der Zug fährt ab: Die Nacht ist vorbei
  await sim('(s) => { for (let i = 0; i < 8 && !s.mode.result; i++) { s.mode.stageEnd = s.time; for (let k = 0; k < 200 && !s.mode.result; k++) s.step(); } }');
  for (const p of [a, b]) await expect(p.getByTestId('night-result')).toBeVisible({ timeout: 60_000 });
  await b.click('[data-testid=night-again]');
  await expect(a.getByTestId('again-state')).toContainText('1 von 2 wollen weiter', { timeout: 15_000 });
  await shoot('nacht', a, b);
  await a.click('[data-testid=night-again]');
  await expect.poll(() => match(a), { timeout: 60_000 }).not.toBe(first);
  await expect.poll(() => match(b), { timeout: 60_000 }).toBe(await match(a));
  await Promise.all([ready(a), ready(b)]);
  await expect.poll(() => sim<number>('(s) => s.waiting'), { timeout: 30_000 }).toBe(0);
  for (const p of [a, b]) {
    await expect.poll(() => people(p), { timeout: 15_000 }).toBe(2);
    expect((await hud(p))?.result).toBeNull();
  }
  await shoot('nacht2', a, b);
  await ctx.close();
});
