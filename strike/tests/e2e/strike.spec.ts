import { expect, test, type Page } from '@playwright/test';

/** Niedrige Grafik für Software-Rendering im Container */
async function lowGraphics(page: Page, extra: Record<string, unknown> = {}) {
  await page.addInitScript((x) => {
    if (!localStorage.getItem('strike.settings.v1'))
      localStorage.setItem('strike.settings.v1', JSON.stringify({ profile: 'competitive', shadows: 'off', effects: 'low', ssao: false, bloom: false, renderScale: 0.5, dynamicResolution: false, ...x }));
  }, extra);
}

type Hud = { alive: boolean; mag: number; mode: string; buyOpen: boolean; status: string; roster: { name: string; bot: boolean; team: number; money: number }[]; team: number; training: { shots: number } };
const hud = (page: Page) => page.evaluate(() => (window as unknown as { __strike: { hud: { get(): Hud } } }).__strike.hud.get());
const pos = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __strike: { pred: { move: { pos: { x: number; y: number; z: number } } } } }).__strike.pred.move.pos }));

async function enterGame(page: Page) {
  await page.waitForSelector('.game-canvas');
  await page.waitForSelector('[data-testid=loading]', { state: 'detached', timeout: 90_000 });
  await page.click('[data-testid=resume]');
  await expect.poll(() => page.evaluate(() => document.pointerLockElement !== null)).toBe(true);
}

test('Hauptmenü: Server online, alle Bereiche erreichbar', async ({ page }) => {
  await lowGraphics(page);
  await page.goto('/');
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await expect(page.locator('.server-state.online')).toBeVisible();
  for (const id of ['play', 'ranked', 'unranked', 'zombie', 'loadout', 'profile', 'leaderboard', 'stats', 'settings', 'servers', 'exit']) {
    await page.click(`[data-testid=menu-${id}]`);
    await expect(page.locator('.panel h2').first()).toBeVisible();
    await page.click('[data-testid=back]');
    await expect(page.getByTestId('main-menu')).toBeVisible();
  }
  // Rangliste zeigt keine erfundenen Einträge
  await page.click('[data-testid=menu-leaderboard]');
  await expect(page.getByTestId('leaderboard')).toContainText('Noch keine platzierten Spieler');
});

test('Credits nennen die CC-BY-Autoren der Waffen-, Prop- und Fahrzeugmodelle', async ({ page }) => {
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=menu-credits]');
  const c = page.getByTestId('credits');
  await expect(c).toContainText('CC BY 4.0');
  // 13 Waffen + 4 Props + Rettungshubschrauber
  await expect(c.locator('tbody tr')).toHaveCount(18);
  await expect(c).toContainText('Billy Jackman');
  await expect(c).toContainText('jmarcos28');
  await expect(c).toContainText('blueskinrulez');
  await page.click('[data-testid=back]');
  await expect(page.getByTestId('main-menu')).toBeVisible();
});

test('Einstellungen werden lokal gespeichert', async ({ page }) => {
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=menu-settings]');
  const num = page.locator('.row.slider', { hasText: 'Mausempfindlichkeit' }).locator('input.num');
  await num.fill('2.35');
  await page.click('[data-testid=settings-tab-keys]');
  await page.click('[data-testid=key-reload]');
  await page.keyboard.press('KeyT');
  await page.reload();
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('strike.settings.v1')!));
  expect(s.sensitivity).toBe(2.35);
  expect(s.keys.reload).toBe('KeyT');
});

test('Training: Bewegung, Schießen, Nachladen, Kaufmenü', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=menu-play]');
  await page.click('[data-testid=play-training]');
  await enterGame(page);
  await expect(page.getByTestId('vitals')).toBeVisible();
  const p0 = await pos(page);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyW');
  const p1 = await pos(page);
  expect(Math.hypot(p1.x - p0.x, p1.z - p0.z)).toBeGreaterThan(1);
  const mag0 = (await hud(page)).mag;
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect.poll(async () => (await hud(page)).mag).toBeLessThan(mag0);
  expect((await hud(page)).training.shots).toBeGreaterThan(0);
  await page.keyboard.press('KeyB');
  await expect(page.getByTestId('buy-menu')).toBeVisible();
  await page.click('[data-testid=buy-awm]');
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __strike: { hud: { get(): { weaponId: string } } } }).__strike.hud.get().weaponId))).toBe('awm');
  // Umgebungsatmo: Thema gesetzt und Raumerkennung läuft (Wert 0..1, nicht mehr der Startwert −1)
  const amb = await page.evaluate(() => {
    const g = (window as unknown as { __strike: { ambEnc: number; audio: { ambienceState: { theme: string | null } } } }).__strike;
    return { enc: g.ambEnc, theme: g.audio.ambienceState.theme };
  });
  expect(amb.theme).toBe('training');
  expect(amb.enc).toBeGreaterThanOrEqual(0);
  expect(amb.enc).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('Online Unranked: Gast, Beitritt, Bots gekennzeichnet, Gegnergeld verborgen', async ({ page }) => {
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=login-open]');
  await page.fill('[data-testid=login-name]', 'E2E');
  await page.click('[data-testid=login-submit]');
  await expect(page.getByTestId('account-name')).toContainText('E2E#');
  await page.click('[data-testid=menu-unranked]');
  await page.click('[data-testid=unranked-join]');
  await enterGame(page);
  await expect.poll(async () => (await hud(page)).roster.length).toBe(10);
  const h = await hud(page);
  expect(h.mode).toBe('casual');
  expect(h.status).toBe('connected');
  const bots = h.roster.filter((r) => r.bot);
  expect(bots.length).toBe(9);
  for (const b of bots) expect(b.name.startsWith('BOT ')).toBe(true);
  for (const r of h.roster) if (r.team !== h.team) expect(r.money).toBe(-1);
  await page.evaluate(() => document.exitPointerLock());
  await page.click('[data-testid=leave]');
  await expect(page.locator('.menu-root')).toBeVisible();
});

test('Zombie Escape: privater Server erscheint nicht in der Liste', async ({ page, request }) => {
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=login-open]');
  await page.fill('[data-testid=login-name]', 'ZedE2E');
  await page.click('[data-testid=login-submit]');
  await page.click('[data-testid=menu-zombie]');
  await page.click('[data-testid=ze-create-open]');
  await page.locator('[data-testid=ze-create] input[type=checkbox]').check();
  await page.click('[data-testid=ze-create-submit]');
  await page.waitForSelector('.game-canvas');
  await page.waitForSelector('[data-testid=loading]', { state: 'detached', timeout: 90_000 });
  await expect.poll(async () => (await hud(page)).mode).toBe('zombie');
  const list = await (await request.get('/api/servers?mode=zombie')).json();
  expect(list.servers.find((s: { name: string }) => s.name.startsWith('ZedE2E'))).toBeUndefined();
});

test('Ranked: Gäste werden abgewiesen', async ({ page }) => {
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=login-open]');
  await page.fill('[data-testid=login-name]', 'GastR');
  await page.click('[data-testid=login-submit]');
  await page.click('[data-testid=menu-ranked]');
  await expect(page.locator('.panel')).toContainText('Ranked erfordert ein registriertes Konto');
  await expect(page.getByTestId('ranked-queue')).toHaveCount(0);
});

test('Ranked (1v1-Testkonfiguration): Registrierung, Warteschlange, Ready-Check, Match ohne Bots', async ({ browser }) => {
  const players = await Promise.all(
    ['RankA', 'RankB'].map(async (base) => {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await lowGraphics(page);
      await page.goto('/');
      await page.click('[data-testid=login-open]');
      await page.click('.login-form .tabs button:has-text("Registrieren")');
      const name = `${base}${Date.now() % 100000}`;
      await page.fill('[data-testid=login-name]', name);
      const pw = page.locator('.login-form input[type=password]');
      await pw.nth(0).fill('sicheres-passwort-1');
      await pw.nth(1).fill('sicheres-passwort-1');
      await page.click('[data-testid=login-submit]');
      await expect(page.getByTestId('account-name')).toHaveText(name);
      await page.click('[data-testid=menu-ranked]');
      await expect(page.getByTestId('rank-name')).toHaveText('Unplatziert');
      return { ctx, page };
    }),
  );
  for (const p of players) await p.page.click('[data-testid=ranked-queue]');
  for (const p of players) await expect(p.page.getByTestId('ready-check')).toBeVisible({ timeout: 20_000 });
  for (const p of players) await p.page.click('[data-testid=ready-accept]');
  for (const p of players) {
    // Zwei Software-WebGL-Seiten (SwiftShader) kompilieren gleichzeitig alle Shader: gemessen ~20 s bis zum Spielbild
    await p.page.waitForSelector('.game-canvas', { timeout: 60_000 });
    await expect.poll(async () => (await hud(p.page)).mode, { timeout: 60_000 }).toBe('competitive');
    const h = await hud(p.page);
    expect(h.roster.length).toBe(2);
    expect(h.roster.some((r) => r.bot)).toBe(false);
  }
  for (const p of players) await p.ctx.close();
});

test('Mit Freunden (Live-Kanal-Nachbildung): Hosten, Beitreten, gemeinsames Spiel', async ({ browser }) => {
  test.setTimeout(300_000);
  // Ein Kontext, zwei Tabs: die Nachbildung des Artefakt-Kanals läuft über BroadcastChannel (?roommock=40 → 40 ms Latenz)
  const ctx = await browser.newContext();
  const [A, B] = [await ctx.newPage(), await ctx.newPage()];
  for (const p of [A, B]) {
    await lowGraphics(p, { netOverlay: true });
    await p.goto('/?roommock=40');
    await p.click('[data-testid=menu-friends]');
  }
  await A.fill('[data-testid=friends-name]', 'Anna');
  await B.fill('[data-testid=friends-name]', 'Ben');
  await expect(B.getByTestId('friends-here')).toContainText('2 Personen');
  await A.click('[data-testid=friends-host]');
  await expect(B.getByTestId('friends-join')).toBeVisible({ timeout: 20_000 });
  await expect(B.getByTestId('friends-games')).toContainText('Anna');
  await B.click('[data-testid=friends-join]');
  for (const p of [B, A]) {
    await p.bringToFront();
    await expect.poll(() => p.evaluate(() => !!document.querySelector('.game-canvas') && !document.querySelector('[data-testid=loading]')), { timeout: 150_000 }).toBe(true);
  }
  await B.bringToFront();
  // Beide Menschen im Spiel, Bots gekennzeichnet, Daten kommen regelmäßig an
  await expect.poll(async () => (await hud(B)).roster.filter((r) => !r.bot).map((r) => r.name).sort().join(','), { timeout: 20_000 }).toBe('Anna,Ben');
  const h = await hud(B);
  expect(h.roster.filter((r) => r.bot).every((r) => r.name.startsWith('BOT '))).toBe(true);
  expect(h.status).toBe('connected');
  await expect.poll(async () => (await B.evaluate(() => (window as unknown as { __strike: { hud: { get(): { net: { snapHz: number } } } } }).__strike.hud.get().net.snapHz)), { timeout: 20_000 }).toBeGreaterThan(3);
  await ctx.close();
});
