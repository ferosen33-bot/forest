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

test('Letzte Schicht mit einem Freund: Einladungslink, gemeinsame Schicht, Ergebnis im Konto, zusammen weiter im selben Raum', async ({ browser }) => {
  test.setTimeout(900_000); // zwei Browser laden die Bohrinsel ohne Grafikkarte je zweimal
  const open = async (name: string, path = '/') => {
    const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
    await page.addInitScript(() => {
      localStorage.setItem('strike.hinweis.v1', '1');
      localStorage.setItem('strike.settings.v1', JSON.stringify({ home: 'menu', profile: 'competitive', shadows: 'off', effects: 'low', ssao: false, bloom: false, renderScale: 0.35, dynamicResolution: false }));
    });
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
  const card = a.getByTestId('crew-shift');
  await expect(card.getByTestId('crew-server')).toHaveAttribute('aria-checked', 'true');
  await card.getByTestId('crew-invite').click();
  await a.click('[data-testid=group-create]');
  const code = await a.getByTestId('group-code').first().textContent({ timeout: 20_000 });
  const b = await open('Freund', `/#gruppe=${code}`);
  await expect(a.getByTestId('group-members').first().locator('li')).toHaveCount(2, { timeout: 20_000 });

  // Mitglieder starten nicht selbst; die Leiterin startet für beide
  await b.click('[data-testid=menu-play]');
  await expect(b.getByTestId('crew-shift').getByTestId('crew-online')).toBeDisabled();
  await a.click('[data-testid=back]');
  await a.click('[data-testid=menu-play]');
  await expect(card).toContainText('Deine Gruppe (2)');
  await card.getByTestId('crew-online').click();
  for (const p of [a, b]) await p.waitForSelector('.game-canvas', { timeout: 60_000 });
  const rooms = await matchMaker.query({ name: 'shift' });
  expect(rooms).toHaveLength(1);
  const room = matchMaker.getLocalRoomById(rooms[0].roomId) as Room as MatchRoom;
  await expect.poll(() => people(a), { timeout: 30_000 }).toBe(2);
  // Die Vorbereitung wartet, bis beide geladen haben
  expect(room.sim.waiting).toBeGreaterThan(0);
  await Promise.all([ready(a), ready(b)]);
  await expect.poll(() => room.sim.waiting, { timeout: 15_000 }).toBe(0);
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
  if (process.env.SHOTS) for (const [i, p] of [a, b].entries()) await p.screenshot({ path: `${process.env.SHOTS}/crew${i}.png` });
  for (const p of [a, b]) await p.context().close();
});
