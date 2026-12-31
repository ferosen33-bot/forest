import { expect, test, type Page } from '@playwright/test';

/**
 * Niedrige Grafik für Software-Rendering im Container; der Starthinweis gilt als bestätigt (er hat einen eigenen Test).
 * Die meisten Tests nehmen das einfache Menü; die begehbare Basis hat eigene (`home: 'hub'`).
 */
async function lowGraphics(page: Page, extra: Record<string, unknown> = {}) {
  await page.addInitScript((x) => {
    localStorage.setItem('strike.hinweis.v1', '1');
    if (!localStorage.getItem('strike.settings.v1'))
      localStorage.setItem('strike.settings.v1', JSON.stringify({ home: 'menu', profile: 'competitive', shadows: 'off', effects: 'low', ssao: false, bloom: false, renderScale: 0.5, dynamicResolution: false, ...x }));
  }, extra);
}

type Hud = { alive: boolean; mag: number; mode: string; buyOpen: boolean; status: string; roster: { name: string; bot: boolean; team: number; money: number }[]; team: number; training: { shots: number } };
const hud = (page: Page) => page.evaluate(() => (window as unknown as { __strike: { hud: { get(): Hud } } }).__strike.hud.get());
const pos = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __strike: { pred: { move: { pos: { x: number; y: number; z: number } } } } }).__strike.pred.move.pos }));

/** Konto anlegen und den einmalig gezeigten Wiederherstellungscode zurückgeben */
async function register(page: Page, name: string, password = 'sicheres-passwort-1') {
  await page.click('[data-testid=login-open]');
  await page.click('.login-form .tabs button:has-text("Registrieren")');
  await page.fill('[data-testid=login-name]', name);
  const pw = page.locator('.login-form input[type=password]');
  await pw.nth(0).fill(password);
  await pw.nth(1).fill(password);
  await page.click('[data-testid=login-submit]');
  const code = (await page.getByTestId('recovery-code').textContent({ timeout: 20_000 }))!;
  await page.click('[data-testid=recovery-done]');
  // zwei Browser zeichnen gleichzeitig das Menü ohne Grafikkarte
  await expect(page.getByTestId('account-name')).toHaveText(name, { timeout: 20_000 });
  return code;
}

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
  for (const id of ['play', 'ranked', 'unranked', 'zombie', 'loadout', 'outfit', 'cases', 'profile', 'leaderboard', 'stats', 'replays', 'settings', 'servers', 'exit']) {
    await page.click(`[data-testid=menu-${id}]`);
    // Waffenkammer, Atelier und Depot sind eigene Räume mit 3D-Bühne, der Rest sind Fenster
    await expect(page.locator('.panel h2, .vault h2').first()).toBeVisible();
    await page.click('[data-testid=back]');
    await expect(page.getByTestId('main-menu')).toBeVisible();
  }
  // Rangliste zeigt keine erfundenen Einträge
  await page.click('[data-testid=menu-leaderboard]');
  await expect(page.getByTestId('leaderboard')).toContainText('Noch keine platzierten Spieler');
});

/** Basis geladen, Maus gefangen: Man kann loslaufen */
async function onIsland(page: Page) {
  await page.waitForSelector('[data-testid=hub]');
  // Ohne Grafikkarte lädt eine Insel allein rund 70 s; zeichnet daneben schon eine zweite, dauert es länger als 90 s
  await page.waitForSelector('[data-testid=loading]', { state: 'detached', timeout: 180_000 });
  if (await page.evaluate(() => document.pointerLockElement === null)) await page.locator('.game-canvas').click();
  await expect.poll(() => page.evaluate(() => document.pointerLockElement !== null), { timeout: 15_000 }).toBe(true);
}

test('Basis: anmelden, betreten, andere Spieler sehen, Geste, Chat, Karte, durch ein Tor ins Match und zurück', async ({ browser }) => {
  test.setTimeout(720_000); // dreimal Insel und einmal Karte laden, zeitweise zwei Browser zugleich, ohne Grafikkarte
  const open = async () => {
    const page = await (await browser.newContext()).newPage();
    await lowGraphics(page, { home: 'hub' });
    await page.goto('/');
    await expect(page.getByTestId('title')).toBeVisible();
    return page;
  };
  const [a, b] = [await open(), await open()];
  // Neues Konto auf dem Titelbild: Der Wiederherstellungscode liegt über der Insel und lässt sich bestätigen
  const name = `Insel${Date.now() % 100000}`;
  await a.click('.login-form .tabs button:has-text("Registrieren")');
  await a.fill('[data-testid=login-name]', name);
  for (const k of [0, 1]) await a.locator('.login-form input[type=password]').nth(k).fill('sicheres-passwort-1');
  await a.click('[data-testid=login-submit]');
  await expect(a.getByTestId('recovery-code')).toBeVisible({ timeout: 20_000 });
  await a.waitForSelector('[data-testid=loading]', { state: 'detached', timeout: 90_000 });
  await a.click('[data-testid=recovery-done]');
  await onIsland(a);
  await expect(a.getByTestId('hub-people')).toContainText('allein');

  await b.click('.login-form .tabs button:has-text("Gast")');
  await b.fill('[data-testid=login-name]', 'Besuch');
  await b.click('[data-testid=login-submit]');
  await onIsland(b);
  for (const p of [a, b]) await expect(p.getByTestId('hub-people')).toContainText('2 Spieler', { timeout: 20_000 });

  // Geste und Chat kommen beim anderen an
  type G = { you: number; modelOf(id: number): { rig?: { emoting: string | null } } | null; hud: { get(): Hud } };
  const id = await a.evaluate(() => (window as unknown as { __strike: G }).__strike.you);
  await a.keyboard.press('KeyX');
  await expect(a.getByTestId('hub-emotes')).toBeVisible();
  await a.keyboard.press('Digit2');
  await expect.poll(() => b.evaluate((n) => (window as unknown as { __strike: G }).__strike.modelOf(n)?.rig?.emoting ?? null, id), { timeout: 15_000 }).toBe('dance');
  await a.keyboard.press('KeyY');
  await expect(a.locator('.chat input')).toBeFocused();
  await a.keyboard.type('Hallo Insel');
  await a.keyboard.press('Enter');
  await expect(b.locator('.chat .line', { hasText: 'Hallo Insel' })).toBeVisible();

  // Karte: hinreisen, dann zu Fuß durch das Tor
  await a.keyboard.press('KeyM');
  await a.click('[data-testid=travel-dustfront]');
  await expect.poll(async () => (await pos(a)).x, { timeout: 15_000 }).toBeGreaterThan(45);
  await onIsland(a);
  await a.keyboard.down('KeyW');
  await expect(a.getByTestId('gate')).toContainText('DUSTFRONT', { timeout: 30_000 });
  await a.keyboard.up('KeyW');
  await a.click('[data-testid=gate-mode-deathmatch]');
  await a.click('[data-testid=gate-online]');
  // Nebenan zeichnet der zweite Browser weiter die Insel, beide teilen sich ohne Grafikkarte dieselben Kerne
  await a.waitForSelector('[data-testid=roundbar]', { timeout: 180_000 });
  expect((await hud(a)).mode).toBe('deathmatch');
  await expect(b.getByTestId('hub-people')).toContainText('allein', { timeout: 20_000 });
  await b.context().close();

  // Verlassen führt zurück auf die Insel, vor dasselbe Tor
  await a.waitForSelector('[data-testid=loading]', { state: 'detached', timeout: 90_000 });
  await a.evaluate(() => (window as unknown as { __strike: { leave(): Promise<void> } }).__strike.leave());
  await onIsland(a);
  await expect.poll(async () => (await pos(a)).x, { timeout: 15_000 }).toBeGreaterThan(45);
  await a.context().close(); // sonst zeichnet die Insel während der nächsten Tests weiter
});

test('Basis ohne Anmeldung: allein auf der Insel, Auskunft, Einstellungen, einfaches Menü und zurück', async ({ page }) => {
  test.setTimeout(300_000); // lädt die Insel zweimal, ohne Grafikkarte dauert das
  await lowGraphics(page, { home: 'hub', playerName: 'Solist' });
  await page.goto('/');
  await page.click('.title-box button:has-text("Ohne Anmeldung")');
  await page.click('[data-testid=enter-hub]');
  await onIsland(page);
  await expect(page.getByTestId('hub-people')).toContainText('allein');
  await page.keyboard.press('KeyM');
  await page.click('[data-testid=quick-info]');
  await expect(page.getByTestId('info')).toContainText('WAFFENKAMMER');
  await page.click('[data-testid=info-credits]');
  await expect(page.getByTestId('credits')).toBeVisible();
  // Esc schließt den Bildschirm, die Insel läuft weiter
  await page.keyboard.press('Escape');
  await expect(page.locator('.hub-panel')).toHaveCount(0);
  await onIsland(page);
  await page.keyboard.press('KeyM');
  await page.click('[data-testid=quick-ranked]');
  await expect(page.locator('.hub-panel')).toContainText('Ranked');
  await page.click('[data-testid=back]');
  await onIsland(page);
  await page.keyboard.press('KeyM');
  await page.click('[data-testid=quick-info]');
  await page.click('[data-testid=info-simple]');
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await page.click('[data-testid=menu-hub]');
  await expect(page.getByTestId('hub')).toBeVisible();
});

test('Starthinweis vor dem ersten Spiel, Impressum, Datenschutz und Regeln, Daten auf dem Gerät löschen', async ({ page }) => {
  await page.goto('/');
  const notice = page.getByTestId('start-notice');
  await expect(notice).toContainText('ab 16 Jahren');
  await expect(notice).toContainText('Lichtblitze');
  await expect(notice).toContainText('keine amtliche Freigabe');
  await expect(page.getByTestId('main-menu')).toHaveCount(0);
  // Pflichtseiten sind schon vor der Bestätigung lesbar; der Testserver hat keinen Betreiber und erfindet auch keinen
  await page.click('[data-testid=legal-imprint]');
  await expect(page.getByTestId('no-operator')).toBeVisible();
  await page.click('[data-testid=back]');
  await expect(page.getByTestId('title')).toHaveCount(0);
  await page.click('[data-testid=notice-ok]');
  await expect(page.getByTestId('title')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('title')).toBeVisible();
  await expect(notice).toHaveCount(0);

  await page.click('.title-foot [data-testid=legal-rules]');
  await expect(page.getByTestId('page-rules')).toContainText('Keine Schummelprogramme');
  await page.click('.menu-foot [data-testid=legal-privacy]');
  const privacy = page.getByTestId('page-privacy');
  for (const t of ['30 Tage', 'bei Gästen 2 Tage', 'stun.l.google.com', 'keine Cookies']) await expect(privacy).toContainText(t);
  expect(await page.context().cookies()).toEqual([]);
  await page.click('[data-testid=wipe]');
  await page.click('[data-testid=wipe-confirm]');
  await expect(notice).toBeVisible(); // alles weg, auch die Bestätigung
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /session|career|nades|bench/.test(k)))).toEqual([]);
});

test('Konto: Wiederherstellungscode, Passwort vergessen und ändern, Daten herunterladen, löschen, Hilfe vom Betreiber', async ({ page, browser }) => {
  await lowGraphics(page);
  await page.goto('/');
  const name = `Konto${Date.now() % 100000}`;
  const code = await register(page, name, 'altes-passwort-1');
  expect(code).toMatch(/^([0-9A-Z]{5}-){3}[0-9A-Z]{5}$/);
  await page.getByRole('button', { name: 'Abmelden' }).click();

  // Passwort vergessen: falscher Code, dann der richtige in Kleinbuchstaben ohne Striche
  await page.click('[data-testid=login-open]');
  await page.click('.login-form .tabs button:has-text("Anmelden")');
  await page.click('[data-testid=login-forgot]');
  await page.fill('[data-testid=login-name]', name);
  const pw = page.locator('.login-form input[type=password]');
  await pw.nth(0).fill('neues-passwort-2');
  await pw.nth(1).fill('neues-passwort-2');
  await page.fill('[data-testid=login-code]', '00000-00000-00000-00000');
  await page.click('[data-testid=login-submit]');
  await expect(page.locator('.login-form .error')).toContainText('Wiederherstellungscode falsch');
  await page.fill('[data-testid=login-code]', code.toLowerCase().replaceAll('-', ''));
  await page.click('[data-testid=login-submit]');
  await expect(page.getByTestId('recovery-code')).not.toHaveText(code);
  await page.click('[data-testid=recovery-done]');
  await expect(page.getByTestId('account-name')).toHaveText(name);

  await page.click('[data-testid=menu-profile]');
  await page.click('[data-testid=acc-change]');
  await page.fill('[data-testid=acc-old]', 'neues-passwort-2');
  await page.fill('[data-testid=acc-password]', 'drittes-passwort-3');
  await page.fill('[data-testid=acc-again]', 'drittes-passwort-3');
  await page.click('[data-testid=account-submit]');
  await expect(page.locator('.toast')).toContainText('Passwort geändert');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=acc-data]')]);
  const { readFileSync } = await import('node:fs');
  expect(JSON.parse(readFileSync((await file.path())!, 'utf8')).konto).toMatchObject({ name, gast: false });

  // Der Betreiber kann auf Anfrage einen neuen Code erzeugen
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await admin.goto('/#admin'); // ohne Starthinweis
  await admin.fill('[data-testid=admin-token]', 'e2e-nur-test-admin-token-000000');
  await admin.click('[data-testid=admin-login]');
  await admin.click('[data-testid=admin-tab-accounts]');
  await admin.fill('[data-testid=admin-account-name]', name);
  await admin.click('[data-testid=admin-account-recovery]');
  await expect(admin.getByTestId('admin-account-msg')).toContainText(`Wiederherstellungscode für ${name}`);
  await ctx.close();

  // Löschen: erst mit richtigem Passwort, danach ist man abgemeldet und der Zugang weg
  await page.click('[data-testid=acc-delete]');
  await page.fill('[data-testid=acc-old]', 'falsch-falsch');
  await page.click('[data-testid=account-submit]');
  await expect(page.locator('.account-form .error')).toContainText('Passwort falsch');
  await page.fill('[data-testid=acc-old]', 'drittes-passwort-3');
  await page.click('[data-testid=account-submit]');
  await expect(page.locator('.toast')).toContainText('Konto wurde gelöscht');
  await expect(page.getByTestId('login-open')).toBeVisible();
  await page.locator('.center-box .tabs button:has-text("Anmelden")').click();
  await page.fill('.center-box [data-testid=login-name]', name);
  await page.fill('.center-box input[type=password]', 'drittes-passwort-3');
  await page.click('.center-box [data-testid=login-submit]');
  await expect(page.locator('.center-box .error')).toContainText('falsch');
});

test('Credits nennen die CC-BY-Autoren der Modelle und Geräusche', async ({ page }) => {
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=menu-credits]');
  const c = page.getByTestId('credits');
  await expect(c).toContainText('CC BY 4.0');
  // 13 Schusswaffen + Messer + 4 Granaten, 17 Figuren, 4 Zeilen Ego-Arme, Props (davon 7 Zeilen Pflanzen von Terrarium), 31 Zeilen Geräusche
  await expect(c.locator('tbody tr')).toHaveCount(140);
  for (const a of ['TechArtBGN', 'MozzarellaARC', 'SirWyrm', 'reinsamba']) await expect(c).toContainText(a); // Terrarium
  for (const a of ['Net Med', 'Dreadler', 'w4dek', 'Ryan.Qin', 'mapleaber', '42manako']) await expect(c).toContainText(a); // Orte der Zombie-Maps
  for (const a of ['CGEffex', 'IlDucci', 'InspectorJ', 'tberger2168', 'Nanashi', 'CC BY 3.0', 'FSD50K']) await expect(c).toContainText(a);
  await expect(c).toContainText('Berk Gedik');
  for (const a of ['R.Linden', 'Yaroslav Dubovikov', 'Вячеслав', 'Lyskilde', 'Mehdi Shahsavan', 'Mkc', 'sixonetwo']) await expect(c).toContainText(a);
  await expect(c).toContainText('evolveduk');
  for (const a of ['DanlyVostok', 'LxNazarov', 'LokitoBlu', 'A2555']) await expect(c).toContainText(a);
  for (const a of ['S.W.A.T. Operator', 'Polish soldier', 'buh', 'VassKacsoHunor', 'Simon Coenen']) await expect(c).toContainText(a);
  await expect(c).toContainText('bobeer');
  await expect(c).toContainText('Colin.Greenall');
  await expect(c).toContainText('vanillatography');
  await expect(c).toContainText('Rashad Ibrahimli');
  await expect(c).toContainText('Renafox');
  for (const a of ['DJMaesen', 'fps AK animated', 'Arms throwing']) await expect(c).toContainText(a);
  await expect(c).toContainText('jmarcos28');
  await expect(c).toContainText('blueskinrulez');
  // Lizenztexte der Programmbibliotheken: entstehen beim Bauen, erscheinen beim Aufklappen
  const libs = page.getByTestId('lib-licenses');
  await libs.locator('summary').click();
  for (const t of ['three - ', 'postprocessing - ', '@colyseus/sdk - ', 'Permission is hereby granted', 'SIL OPEN FONT LICENSE']) await expect(libs).toContainText(t);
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

test('Fadenkreuz-Code übernehmen und Waffen-Skin wählen (bleibt nach Neuladen)', async ({ page }) => {
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=menu-settings]');
  await page.click('[data-testid=settings-tab-crosshair]');
  await page.fill('[data-testid=xh-import]', 'XH1_1_ff00aa_7.5_-1_1.5_85_0_1');
  await page.click('[data-testid=xh-apply]');
  await expect(page.getByTestId('xh-code')).toHaveValue('XH1_1_ff00aa_7.5_-1_1.5_85_0_1');
  await page.fill('[data-testid=xh-import]', 'Unsinn');
  await page.click('[data-testid=xh-apply]');
  await expect(page.getByTestId('xh-msg')).toHaveText('Ungültiger Code');
  await page.click('[data-testid=back]');
  await page.click('[data-testid=menu-loadout]');
  await page.click('[data-testid=skin-carbon]');
  // gesperrter Skin: nur Vorschau mit Ziel, die Auswahl bleibt; gesperrter Rahmen ist nicht wählbar
  await page.click('[data-testid=skin-gold]');
  await expect(page.getByTestId('skin-peek')).toContainText('150 Kopfschüsse');
  await page.click('[data-testid=back]');
  await page.click('[data-testid=menu-outfit]');
  await page.click('[data-testid=tab-frame]');
  await expect(page.getByTestId('frame-f_steel')).toBeDisabled();
  await page.reload();
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('strike.settings.v1')!));
  expect(s.crosshair).toMatchObject({ style: 'dot', color: '#ff00aa', gap: -1, opacity: 0.85, outline: false });
  expect(s.skins).toEqual({ ak: 'carbon' });
  expect(s.emblemFrame).toBe('');
});

/** Kiste öffnen und die Drehung überspringen; liefert den Namen des Fundes */
async function openCase(page: Page, id: string) {
  await page.click(`[data-testid=case-${id}]`);
  await page.click('[data-testid=case-open]');
  // Die Bühne lädt ohne Grafikkarte eine Weile: so lange Esc drücken, bis der Fund liegt
  await expect
    .poll(
      async () => {
        if (await page.getByTestId('loot').isVisible()) return true;
        await page.keyboard.press('Escape');
        return false;
      },
      { timeout: 60_000, intervals: [700] },
    )
    .toBe(true);
  return (await page.getByTestId('loot-name').textContent())!;
}

test('Kisten ohne Konto: auf der Insel zum Depot gehen, öffnen, anlegen, aus Splittern bauen, im Spiel tragen', async ({ page }) => {
  test.setTimeout(300_000);
  await lowGraphics(page, { home: 'hub', playerName: 'Sammler' });
  await page.goto('/');
  await page.click('.title-box button:has-text("Ohne Anmeldung")');
  await page.click('[data-testid=enter-hub]');
  await onIsland(page);
  await page.keyboard.press('KeyM');
  await page.click('[data-testid=travel-cases]');
  await expect.poll(async () => (await pos(page)).x, { timeout: 15_000 }).toBeGreaterThan(40);
  await onIsland(page);
  await page.keyboard.down('KeyW');
  await expect(page.getByTestId('hub-prompt')).toContainText('DEPOT', { timeout: 30_000 });
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('depot')).toBeVisible();
  // Zum Kennenlernen zwei Marken; die Chancen stehen offen da und ergeben zusammen 100 %
  await expect(page.getByTestId('tokens')).toHaveText('2');
  const odds = await page.locator('[data-testid^=odds-]').allTextContents();
  expect(odds).toHaveLength(5);
  expect(odds.reduce((n, o) => n + parseFloat(o.replace(',', '.')), 0)).toBeCloseTo(100, 5);

  const found = await openCase(page, 'harbor');
  expect(found.length).toBeGreaterThan(2);
  await expect(page.getByTestId('tokens')).toHaveText('1');
  await page.click('[data-testid=loot-equip]');
  await expect(page.getByTestId('loot-on')).toBeVisible();
  await page.click('[data-testid=loot-close]');
  const saved = await page.evaluate(() => ({ s: JSON.parse(localStorage.getItem('strike.settings.v1')!), b: JSON.parse(localStorage.getItem('strike.items.v1')!) }));
  expect(saved.b.items).toHaveLength(1);
  expect(saved.b.supply).toMatchObject({ tokens: 1, opened: 1 });
  expect([...Object.values(saved.s.skins), ...Object.values(saved.s.wear)]).toContain(saved.b.items[0]);
  // Esc führt zurück auf die Insel
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('depot')).toBeHidden();
  await onIsland(page);

  // Nach dem Neuladen ist alles noch da; Fehlendes wird aus Splittern gebaut und angelegt
  await page.evaluate(() => {
    const b = JSON.parse(localStorage.getItem('strike.items.v1')!);
    localStorage.setItem('strike.items.v1', JSON.stringify({ ...b, supply: { ...b.supply, shards: 700 } }));
    const s = JSON.parse(localStorage.getItem('strike.settings.v1')!);
    localStorage.setItem('strike.settings.v1', JSON.stringify({ ...s, home: 'menu' }));
  });
  await page.reload();
  await page.click('[data-testid=menu-outfit]');
  await expect(page.getByTestId('shards')).toHaveText('700');
  if (!saved.b.items.includes('o_weave')) {
    await page.click('[data-testid=item-o_weave]');
    await page.click('[data-testid=craft]');
    await expect(page.getByTestId('shards')).toHaveText('460');
  }
  await page.click('[data-testid=item-o_weave]');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('strike.settings.v1')!).wear.outfit)).toBe('o_weave');
  await page.click('[data-testid=back]');
  await page.click('[data-testid=menu-play]');
  await page.click('[data-testid=mode-drill]');
  await page.click('[data-testid=play-training]');
  await enterGame(page);
  await expect.poll(() => page.evaluate(() => {
      const g = (window as unknown as { __strike: { you: number; wearOf(id: number): { outfit?: string } | undefined } }).__strike;
      return g.wearOf(g.you)?.outfit;
    })).toBe('o_weave');
});

test('Leute und Stufen: auf der Insel mit WESPE reden, Auftrag annehmen, Deathmatch, Abrechnung mit Aufstieg, Kapitel erledigt, bleibt nach Neuladen', async ({ page }) => {
  test.setTimeout(420_000); // Insel und eine Karte laden, ohne Grafikkarte
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await lowGraphics(page, { home: 'hub', playerName: 'Neuling' });
  await page.goto('/');
  await page.click('.title-box button:has-text("Ohne Anmeldung")');
  await page.click('[data-testid=enter-hub]');
  // Beim Laden stehen Ort, eigene Karte und ein Tipp da
  await expect(page.getByTestId('loading')).toContainText('SIGNAL BAY');
  await expect(page.getByTestId('loading')).toContainText('Tipp');
  await onIsland(page);
  await page.keyboard.press('KeyM');
  await page.click('[data-testid=travel-training]');
  await expect.poll(async () => (await pos(page)).z, { timeout: 15_000 }).toBeLessThan(-30);
  await onIsland(page);
  // Zu WESPE umdrehen und hingehen
  await page.evaluate(() => {
    const g = (window as unknown as { __strike: { pred: { move: { pos: { x: number; z: number } } }; input: { yaw: number }; mapDef: { hub: { folk: { who: string; pos: { x: number; z: number } }[] } } } }).__strike;
    const w = g.mapDef.hub.folk.find((f) => f.who === 'wespe')!.pos,
      p = g.pred.move.pos;
    g.input.yaw = Math.atan2(-(w.x - p.x), -(w.z - p.z));
  });
  await page.keyboard.down('KeyW');
  await expect(page.getByTestId('hub-prompt')).toContainText('Mit WESPE reden', { timeout: 30_000 });
  await page.keyboard.press('KeyE');
  await page.keyboard.up('KeyW');
  const talk = page.getByTestId('hub-talk');
  await expect(talk).toContainText('Kapitel 1: Warmlaufen');
  await talk.getByTestId('job-take').click();
  await expect(talk.getByTestId('job-drop')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(talk).toHaveCount(0);
  await onIsland(page);
  await page.keyboard.press('KeyM');
  await page.click('[data-testid=quick-info]');
  await page.click('[data-testid=info-simple]');
  await expect(page.getByTestId('main-menu')).toBeVisible();

  // Akte: der Auftrag läuft, wer erst später etwas zu sagen hat, sagt das
  await page.click('[data-testid=menu-card]');
  await page.click('[data-testid=file-people]');
  await expect(page.getByTestId('people-wespe')).toContainText('Auftrag läuft');
  await expect(page.getByTestId('people-rune')).toContainText('ab Stufe 10');
  await page.click('[data-testid=back]');

  await page.click('[data-testid=menu-play]');
  await page.click('[data-testid=mode-deathmatch]');
  await page.click('[data-testid=play-offline-frag]');
  await enterGame(page);
  // Match beenden, als wäre es gespielt: 17 Abschüsse, 12 davon mit dem Sturmgewehr, nach 21 Minuten
  await page.evaluate(() => {
    type P = { team: number; stats: Record<string, unknown> };
    const g = (window as unknown as { __strike: { you: number; conn: { localSim: { players: Map<number, P> }; startedAt: number; finish(t: number): void } } }).__strike;
    const me = g.conn.localSim.players.get(g.you)!;
    Object.assign(me.stats, { kills: 17, deaths: 9, assists: 3, hs: 6, guns: { m4: 12, p9: 5 } });
    g.conn.startedAt = Date.now() - 21 * 60_000;
    g.conn.finish(me.team);
  });
  await expect(page.getByTestId('dossier-gain')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('gain-job-wespe')).toContainText('Erledigt', { timeout: 20_000 });
  await expect(page.getByTestId('level-up')).toContainText('Stufe 2', { timeout: 20_000 });
  await expect(page.getByTestId('level-up')).toContainText('Kistenmarke');
  const book = await page.evaluate(() => ({ d: JSON.parse(localStorage.getItem('strike.dossier.v1')!), i: JSON.parse(localStorage.getItem('strike.items.v1')!) }));
  expect(book.d).toMatchObject({ bonds: { wespe: 1 }, jobs: {}, guns: { m4: 12, p9: 5 } });
  expect(book.d.xp).toBeGreaterThanOrEqual(450);
  // zwei Marken zum Kennenlernen, dazu Aufstieg und Kapitel
  expect(book.i.supply.tokens).toBeGreaterThanOrEqual(4);
  await page.click('[data-testid=result-leave]');

  await page.reload();
  await page.click('[data-testid=menu-card]');
  await expect(page.getByTestId('file')).toContainText('Stufe 2');
  await page.click('[data-testid=file-people]');
  await expect(page.getByTestId('people-wespe')).toContainText('Kapitel 2 von 4');
  await page.click('[data-testid=file-guns]');
  await expect(page.getByTestId('file')).toContainText('12 / 25');
  expect(errors).toEqual([]);
});

test('Kisten im Konto: Der Server zieht, bucht ab und merkt sich den Fund; ohne Marke und Splitter gibt es nichts', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await lowGraphics(page);
  await page.goto('/');
  await register(page, `Kiste${Date.now() % 100000}`);
  await page.click('[data-testid=menu-cases]');
  await expect(page.getByTestId('tokens')).toHaveText('2');
  const found = await openCase(page, 'night');
  await expect(page.getByTestId('tokens')).toHaveText('1');
  const call = (path: string, body?: object) =>
    page.evaluate(
      async ([u, b]) => {
        const t = localStorage.getItem('strike.session.v1');
        const r = await fetch(u as string, { method: b ? 'POST' : 'GET', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, ...(b ? { body: b as string } : {}) });
        return { status: r.status, body: await r.json() };
      },
      [`${baseURL}${path}`, body ? JSON.stringify(body) : ''] as const,
    );
  const me = await call('/api/me');
  expect(me.status).toBe(200);
  expect(me.body.supply).toMatchObject({ tokens: 1, opened: 1 });
  expect(me.body.career.items).toHaveLength(1);
  // Bauen ohne genug Splitter und Öffnen ohne Marke lehnt der Server ab
  const missing = me.body.career.items[0] === 'p_prisma' ? 'p_opal' : 'p_prisma';
  expect((await call('/api/cases/craft', { item: missing })).status).toBeGreaterThanOrEqual(400);
  expect((await call('/api/cases/open', { case: 'night' })).status).toBe(200);
  expect((await call('/api/cases/open', { case: 'night' })).status).toBeGreaterThanOrEqual(400);
  await page.reload();
  await page.click('[data-testid=menu-cases]');
  await expect(page.getByTestId('tokens')).toHaveText('0');
  await expect(page.getByTestId('case-open')).toBeDisabled();
  await page.click('[data-testid=case-night]');
  await expect(page.locator('.item-tile:not(.locked)', { hasText: found })).not.toHaveCount(0);
});

test('Menü-Figur folgt Team und Loadout; Team-Vorstellung zum Matchstart gegen Bots', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Die Vorstellung gibt es erst ab Effektstufe „mittel“
  await lowGraphics(page, { effects: 'medium', playerName: 'Vorsteller' });
  await page.goto('/');
  const stage = page.getByTestId('menu-stage');
  await expect(stage).toHaveClass(/ready/, { timeout: 60_000 });
  await expect(stage).toContainText('Ravager AR');
  await page.click('[data-testid=stage-team-2]');
  await expect(stage).not.toContainText('Ravager AR');
  await expect(page.getByTestId('stage-team-2')).toHaveAttribute('aria-pressed', 'true');
  // Aussehen wählen: gemerkt je Team
  await expect(page.getByTestId('stage-look-auto')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-testid=stage-look-3]');
  await expect(page.getByTestId('stage-look-3')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('strike.settings.v1') ?? '{}').looks)).toEqual({ 1: -1, 2: 2, 3: -1 });
  // Überlebende aus Zombie Escape haben eigene Figuren
  await page.click('[data-testid=stage-team-3]');
  await expect(page.getByTestId('stage-look-auto')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-testid=stage-look-2]');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('strike.settings.v1') ?? '{}').looks)).toEqual({ 1: -1, 2: 2, 3: 1 });

  await page.click('[data-testid=menu-play]');
  await page.click('[data-testid=play-offline-bots]');
  const intro = page.getByTestId('team-intro');
  await expect(intro).toBeVisible({ timeout: 90_000 });
  const names = await intro.locator('.intro-names b').allTextContents();
  expect(names).toHaveLength(5);
  expect(names.filter((n) => n.startsWith('BOT '))).toHaveLength(4);
  expect(names[2]).toBe('Vorsteller');
  // Sie räumt das Bild von selbst wieder frei
  await expect(intro).toHaveCount(0, { timeout: 30_000 });
  expect(errors).toEqual([]);
});

test('Training: Bewegung, Schießen, Nachladen, Kaufmenü', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=menu-play]');
  await page.click('[data-testid=mode-drill]');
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

test('Sperrstunde: Werkzeug und Aufträge am Tor, Kiste aufbohren, Stromausfall, als Infizierter weiterspielen, letzter Zug, Abrechnung, noch eine Nacht', async ({ page }) => {
  test.setTimeout(600_000); // Insel und Karte (zweimal) laden ohne Grafikkarte, dazu die Bohrzeit und der Rückweg als Infizierter
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await lowGraphics(page, { home: 'hub', playerName: 'Einbrecher' });
  await page.goto('/');
  await page.click('.title-box button:has-text("Ohne Anmeldung")');
  await page.click('[data-testid=enter-hub]');
  await onIsland(page);
  await page.keyboard.press('KeyM');
  await page.click('[data-testid=quick-curfew]');
  await expect(page.getByTestId('gate')).toContainText('Stromausfall');
  await expect(page.getByTestId('gate')).toContainText('Alle sind als BOT gekennzeichnet');
  // erste Nacht: ohne Besonderheit, Stufe 1, drei Aufträge, zwei der vier Werkzeuge
  await expect(page.getByTestId('night-next')).toContainText('Klare Nacht');
  await expect(page.getByTestId('night-level')).toHaveAttribute('data-level', '1');
  await expect(page.getByTestId('night-job')).toHaveCount(3);
  await expect(page.getByTestId('night-tool-thermite')).toBeDisabled();
  await page.click('[data-testid=night-tool-stim]');
  // einmal tauschen: ein anderer Auftrag, danach ist Schluss für diese Nacht
  const job = page.getByTestId('night-job').first(),
    before = await job.getAttribute('data-job');
  await job.getByTestId('night-swap').click();
  await expect(job).not.toHaveAttribute('data-job', before!);
  await expect(page.getByTestId('night-swap')).toHaveCount(0);
  await page.click('[data-testid=gate-bots]');
  await enterGame(page);

  await expect(page.getByTestId('curfew-night')).toContainText('Klare Nacht');
  await expect(page.getByTestId('curfew-gadget')).toContainText('Adrenalin');
  await expect(page.getByTestId('curfew-jobs').locator('li')).toHaveCount(3);
  // vier Dreiertrupps, elf davon sind gekennzeichnete Bots
  await expect(page.getByTestId('curfew-bar')).toContainText('Ausrüsten');
  await expect(page.locator('.cf-squad')).toHaveCount(4);
  const roster = (await hud(page)).roster;
  expect(roster).toHaveLength(12);
  expect(roster.filter((r) => r.bot && r.name.startsWith('BOT'))).toHaveLength(11);
  await page.keyboard.press('KeyB');
  await expect(page.getByTestId('buy-menu')).toBeVisible();
  await page.keyboard.press('KeyB');
  await expect(page.getByTestId('buy-menu')).toHaveCount(0);

  type V = { x: number; y: number; z: number };
  type Cf = {
    you: number;
    input: { yaw: number; pitch: number };
    conn: {
      localSim: {
        time: number;
        players: Map<number, { id: number; name: string; alive: boolean; team: number; protectUntil: number; move: { pos: V; vel: V } }>;
        killPlayer(p: unknown, by: unknown, weapon: string): void;
        mode: { stage: number; stageEnd: number; def: { boxes: { kind: number; pos: V; yaw: number }[] }; purse(id: number): { items: number[] } };
      };
    };
  };
  /** Laufenden Abschnitt beenden, statt Minuten zu warten */
  const next = () =>
    page.evaluate(() => {
      const { localSim: sim } = (window as unknown as { __strike: Cf }).__strike.conn;
      sim.mode.stageEnd = sim.time;
    });
  const bag = () =>
    page.evaluate(() => {
      const g = (window as unknown as { __strike: Cf }).__strike;
      return g.conn.localSim.mode.purse(g.you).items.length;
    });

  await next();
  await expect(page.getByTestId('curfew-stage')).toContainText('Einstieg');
  // vor eine Lagerkiste stellen (die Bots sind weit weg) und E halten
  await page.evaluate(() => {
    const g = (window as unknown as { __strike: Cf }).__strike,
      sim = g.conn.localSim,
      me = sim.players.get(g.you)!,
      far = (b: { pos: V }) => Math.min(...[...sim.players.values()].filter((p) => p !== me).map((p) => Math.hypot(p.move.pos.x - b.pos.x, p.move.pos.z - b.pos.z)));
    const box = sim.mode.def.boxes.filter((b) => b.kind === 0).sort((a, b) => far(b) - far(a))[0];
    me.protectUntil = sim.time + 60;
    me.move.pos = { x: box.pos.x + Math.sin(box.yaw) * 1.2, y: box.pos.y + 0.02, z: box.pos.z + Math.cos(box.yaw) * 1.2 };
    me.move.vel = { x: 0, y: 0, z: 0 };
    g.input.yaw = box.yaw;
    g.input.pitch = -0.4;
  });
  await page.keyboard.down('KeyE');
  await expect(page.getByTestId('curfew-use')).toContainText('Lagerkiste');
  await expect(page.getByTestId('curfew-drill')).toBeVisible();
  await expect.poll(bag, { timeout: 60_000 }).toBeGreaterThan(0);
  await page.keyboard.up('KeyE');
  await expect(page.getByTestId('curfew-bag').locator('.loot-pic').first()).toBeVisible();

  await next();
  await expect(page.getByTestId('curfew-stage')).toContainText('Stromausfall');
  await expect(page.getByTestId('curfew-lamp')).toBeVisible();
  await page.keyboard.press('KeyT');
  await expect(page.locator('.cf-lamp.on')).toBeVisible();

  // Tod nach dem Stromausfall: Die Beute bleibt liegen, weiter geht es als Infizierter
  await page.evaluate(() => {
    const g = (window as unknown as { __strike: Cf }).__strike,
      sim = g.conn.localSim,
      me = sim.players.get(g.you)!;
    me.protectUntil = 0;
    sim.killPlayer(me, null, 'frag');
  });
  await expect(page.getByTestId('curfew-back')).toBeVisible();
  await expect(page.getByTestId('curfew-gold')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('vitals')).toContainText('Infizierter');
  expect(await bag()).toBe(0);
  expect((await hud(page)).team).toBe(2);

  await next();
  await expect(page.getByTestId('curfew-stage')).toContainText('Letzter Zug');
  await expect(page.getByTestId('curfew-seats')).toContainText('Plätze');
  await next();
  const result = page.getByTestId('result');
  await expect(result).toBeVisible({ timeout: 90_000 });
  for (const n of ['Rot', 'Blau', 'Gelb', 'Grün']) await expect(result).toContainText(`Trupp ${n}`);
  await expect(result).toContainText('Infiziert');
  await expect(result.locator('tr:has-text("BOT")')).toHaveCount(11);
  // Abrechnung: Ruf ist gutgeschrieben und steht auf diesem Gerät
  await expect(page.locator('[data-testid=night-result][data-done="1"]')).toBeVisible({ timeout: 60_000 });
  await expect(result).toContainText('Nacht gespielt');
  const book = () => page.evaluate(() => JSON.parse(localStorage.getItem('strike.night.v1')!) as { fame: number; nights: number; next: number; jobs: unknown[]; tool: number });
  const b = await book();
  expect(b).toMatchObject({ nights: 1, tool: 1 });
  expect(b.fame).toBeGreaterThanOrEqual(15);
  expect(b.next).not.toBe(0);
  expect(b.jobs).toHaveLength(3);
  // „Noch eine Nacht“ startet sofort das nächste Match, mit der angekündigten Lage
  const name = await result.getByTestId('night-next').locator('b').innerText();
  await page.click('[data-testid=night-again]');
  await expect(result).toHaveCount(0, { timeout: 60_000 });
  // ohne Pausenmenü: Die Maus gehört nach dem Laden gleich wieder dem Spiel
  await page.waitForSelector('[data-testid=loading]', { state: 'detached', timeout: 90_000 });
  await expect.poll(() => page.evaluate(() => document.pointerLockElement !== null), { timeout: 20_000 }).toBe(true);
  await expect(page.getByTestId('resume')).toHaveCount(0);
  await expect(page.getByTestId('curfew-night')).toContainText(name);
  await expect(page.getByTestId('curfew-stage')).toContainText('Ausrüsten');
  expect((await book()).nights).toBe(1);
  await page.evaluate(() => document.exitPointerLock());
  await page.click('[data-testid=leave]');
  await expect(page.getByTestId('hub')).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('Letzte Schicht: Tor auf der Insel, Karte wählen, bereit, Welle, Abstimmung, am Boden, Ergebnis, noch eine Schicht', async ({ page }) => {
  test.setTimeout(600_000); // Insel und Bohrinsel laden ohne Grafikkarte
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await lowGraphics(page, { home: 'hub', playerName: 'Schichtler' });
  await page.goto('/');
  await page.click('.title-box button:has-text("Ohne Anmeldung")');
  await page.click('[data-testid=enter-hub]');
  await onIsland(page);
  await page.keyboard.press('KeyM');
  await page.click('[data-testid=quick-blacktide]');
  const gate = page.getByTestId('gate');
  await expect(gate).toContainText('BLACKTIDE');
  await expect(gate).toContainText('Drei als BOT gekennzeichnete Kollegen');
  // erste Schicht: nur die unterste Stufe ist offen, noch nichts entdeckt
  await expect(page.getByTestId('shift-tier-0')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('shift-tier-1')).toBeDisabled();
  await expect(page.getByTestId('shift-board')).toContainText('0 von 31 entdeckt');
  await page.click('[data-testid=gate-local]');
  await enterGame(page);

  type Sim = {
    time: number;
    players: Map<number, { id: number; name: string; alive: boolean; bot: unknown; protectUntil: number }>;
    killPlayer(v: unknown, by: unknown, weapon: string, head: boolean, wall: boolean): void;
    mode: { st: string; wave: number; stageEnd: number; queue: number; crew: Map<number, { up: Record<string, number>; until: number }>; horde: { list: { length: number } } };
  };
  type Shift = { you: number; conn: { localSim: Sim } };
  const state = () =>
    page.evaluate(() => {
      const g = (window as unknown as { __strike: Shift }).__strike,
        m = g.conn.localSim.mode;
      return { st: m.st, wave: m.wave, up: Object.values(m.crew.get(g.you)!.up).reduce((a, b) => a + b, 0) };
    });
  // Vorbereitung: drei Karten, Taste 2 nimmt die mittlere
  const roster = (await hud(page)).roster;
  expect(roster).toHaveLength(4);
  expect(roster.filter((r) => r.bot && r.name.startsWith('BOT'))).toHaveLength(3);
  await expect(page.getByTestId('shift-choice')).toHaveAttribute('data-step', 'pick');
  await expect(page.locator('.sh-card')).toHaveCount(3);
  expect((await state()).up).toBe(0);
  await page.keyboard.press('Digit2');
  await expect.poll(async () => (await state()).up).toBe(1);
  await expect(page.locator('.sh-ups .up-chip')).toHaveCount(1);
  // alles darf gekauft werden, danach „bereit“: Die Welle beginnt nach drei Sekunden statt nach zwanzig
  await page.keyboard.press('KeyB');
  await expect(page.getByTestId('buy-menu')).toBeVisible();
  await page.keyboard.press('KeyB');
  await expect(page.getByTestId('buy-menu')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.pointerLockElement !== null)).toBe(true);
  await expect(page.getByTestId('shift-ready')).toBeVisible();
  await page.keyboard.press('KeyJ');
  await expect.poll(state, { timeout: 30_000 }).toMatchObject({ st: 'wave', wave: 1 });
  await expect(page.getByTestId('shift-bar')).toContainText('Gegner übrig');

  /** Welle beenden, statt sie auszuspielen */
  const clear = () =>
    page.evaluate(() => {
      const m = (window as unknown as { __strike: Shift }).__strike.conn.localSim.mode;
      m.queue = 0;
      m.horde.list.length = 0;
    });
  await clear();
  await expect.poll(async () => (await state()).st, { timeout: 20_000 }).toBe('rest');
  await page.getByTestId('shift-card-0').waitFor();
  await page.keyboard.press('Digit1');
  await expect.poll(async () => (await state()).up).toBeGreaterThanOrEqual(2);
  // Abstimmung: ruhige See
  await expect(page.getByTestId('shift-choice')).toHaveAttribute('data-step', 'vote');
  await expect(page.getByTestId('shift-danger')).toContainText('Sturm');
  await page.keyboard.press('Digit1');
  await page.getByTestId('shift-ready').waitFor();
  await page.keyboard.press('KeyJ');
  await expect.poll(state, { timeout: 30_000 }).toMatchObject({ st: 'wave', wave: 2 });

  // Fällt man, liegt man am Boden; liegen alle, ist die Schicht vorbei
  const kill = (all: boolean) =>
    page.evaluate((all) => {
      const g = (window as unknown as { __strike: Shift }).__strike,
        sim = g.conn.localSim;
      for (const p of sim.players.values())
        if (p.alive && (all || p.id === g.you)) {
          p.protectUntil = 0;
          sim.killPlayer(p, null, 'zombie', false, false);
        }
    }, all);
  await kill(false);
  await expect(page.getByTestId('shift-down')).toContainText('Du liegst am Boden');
  await kill(true);
  const result = page.getByTestId('result');
  await expect(result).toBeVisible({ timeout: 60_000 });
  await expect(result).toContainText('Untergegangen');
  await expect(page.locator('[data-testid=shift-result][data-done="1"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('shift-result')).toHaveAttribute('data-waves', '1');
  await expect(page.getByTestId('shift-verdict')).toContainText('Welle 2 war zu viel');
  await expect(result.locator('.sr-crew tbody tr')).toHaveCount(4);
  const book = () => page.evaluate(() => JSON.parse(localStorage.getItem('strike.shift.v1')!) as { runs: number; best: number[]; seen: string[] });
  const b = await book();
  expect(b).toMatchObject({ runs: 1, best: [1, 0, 0, 0, 0] });
  expect(b.seen.length).toBeGreaterThanOrEqual(1);
  // „Noch eine Schicht“: gleich weiter, ohne Verbesserungen
  await page.click('[data-testid=shift-again]');
  await expect(result).toHaveCount(0, { timeout: 60_000 });
  await page.waitForSelector('[data-testid=loading]', { state: 'detached', timeout: 90_000 });
  await expect.poll(state, { timeout: 30_000 }).toMatchObject({ st: 'prep', up: 0 });
  await page.evaluate(() => document.exitPointerLock());
  await page.click('[data-testid=leave]');
  await expect(page.getByTestId('hub')).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('Granatenübung: von einer Wurfstelle der Bots werfen, aufräumen, zurück zum letzten Wurf', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=menu-play]');
  await page.click('[data-testid=mode-drill]');
  await page.click('[data-testid=play-map-dustfront]');
  await page.click('[data-testid=play-nades]');
  await enterGame(page);
  await page.keyboard.press('KeyT');
  await expect(page.getByTestId('nade-menu')).toBeVisible();
  await page.getByTestId('nade-A1').click({ timeout: 60_000 });
  await expect(page.getByTestId('nade-menu')).toBeHidden();
  await expect(page.getByTestId('nade-near')).toContainText('A1');
  await expect.poll(() => page.evaluate(() => document.pointerLockElement !== null)).toBe(true);
  const from = await pos(page);
  const smokes = () => page.evaluate(() => (window as unknown as { __strike: { conn: { localSim: { smokes: unknown[] } } } }).__strike.conn.localSim.smokes.length);
  await page.waitForTimeout(800);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await page.mouse.up();
  await expect(page.getByTestId('nade-last')).toContainText('Genau im Ziel von A1', { timeout: 20_000 });
  await expect.poll(smokes, { timeout: 20_000 }).toBe(1); // die Anzeige kommt schon beim Wurf, der Rauch erst nach dem Zünden
  // Wurf mit C speichern, im Menü umbenennen, hinspringen; nach dem Neuladen ist er noch da (Speicher dieses Browsers)
  await page.keyboard.press('KeyC');
  await expect(page.getByTestId('nade-note')).toContainText('Gespeichert als E1');
  await page.keyboard.press('KeyT');
  const name = page.getByTestId('nade-name-E1');
  await name.fill('Mein Test tief');
  await name.press('Enter');
  await expect(page.getByTestId('nade-menu')).toBeVisible();
  await page.getByTestId('nade-E1').click();
  await expect(page.getByTestId('nade-near')).toContainText('E1: Mein Test tief');
  expect(await page.evaluate(() => localStorage.getItem('strike.nades.v1'))).toContain('Mein Test tief');
  // Granate kommt nach; weglaufen und mit H zurück an dieselbe Stelle
  await expect.poll(() => page.evaluate(() => (window as unknown as { __strike: { hud: { get(): { nade: { held: string } } } } }).__strike.hud.get().nade.held)).toBe('smoke');
  await page.keyboard.down('KeyS');
  await expect.poll(async () => Math.hypot((await pos(page)).x - from.x, (await pos(page)).z - from.z), { timeout: 20_000 }).toBeGreaterThan(0.5);
  await page.keyboard.up('KeyS');
  await page.keyboard.press('KeyH');
  await expect.poll(async () => Math.hypot((await pos(page)).x - from.x, (await pos(page)).z - from.z)).toBeLessThan(0.05);
  await page.keyboard.press('KeyK');
  await expect.poll(smokes).toBe(0);
  await expect(page.getByTestId('nade-last')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Grundkurs: Schritte werden durch echtes Spielen abgehakt', async ({ page }) => {
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=menu-play]');
  await page.click('[data-testid=mode-drill]');
  await page.click('[data-testid=play-tutorial]');
  await enterGame(page);
  const cur = page.getByTestId('tutorial-current');
  await expect(cur).toHaveText('Umsehen');
  // Umsehen: Blickrichtung über die Eingabe drehen (Pointer-Lock-Mausbewegungen lassen sich headless nicht zuverlässig erzeugen)
  for (let i = 1; i <= 45; i++) {
    await page.evaluate((y) => ((window as unknown as { __strike: { input: { yaw: number } } }).__strike.input.yaw = y), i * 0.15);
    await page.waitForTimeout(30);
  }
  await expect(cur).toHaveText('Laufen');
  await page.keyboard.down('KeyW');
  await expect(cur).toHaveText('Springen', { timeout: 15_000 });
  await page.keyboard.up('KeyW');
  await page.keyboard.press('Space');
  await expect(cur).toHaveText('Ducken');
  await page.keyboard.down('ControlLeft');
  await expect(cur).toHaveText('Schleichen', { timeout: 10_000 });
  await page.keyboard.up('ControlLeft');
  await expect(page.getByTestId('tutorial')).toContainText('5 / 11');
});

test('Aufzeichnung: Match gegen Bots landet auf dem Gerät und lässt sich ansehen, spulen und löschen', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await lowGraphics(page, { playerName: 'Zeuge' });
  await page.goto('/');
  await page.click('[data-testid=menu-play]');
  await page.click('[data-testid=play-offline-bots]');
  await enterGame(page);
  // Gut eine Minute Spielzeit ohne Bilder dazwischen: Die Simulation läuft vor, aufgezeichnet wird wie sonst
  await page.evaluate(async () => {
    const g = (window as unknown as { __strike: { conn: { pump(dt: number): void } } }).__strike;
    for (let i = 0; i < 640; i++) {
      g.conn.pump(0.125);
      if (i % 40 === 0) await new Promise((r) => setTimeout(r));
    }
  });
  await page.evaluate(() => document.exitPointerLock());
  await page.click('[data-testid=leave]');
  await expect(page.locator('.menu-root')).toBeVisible();
  await page.click('[data-testid=back]');
  await page.click('[data-testid=menu-replays]');
  const list = page.getByTestId('replays-local');
  await expect(list.getByTestId('replay-watch')).toHaveCount(1);
  await expect(list).toContainText('nicht zu Ende gespielt');
  await list.getByTestId('replay-watch').click();
  await expect(page.getByTestId('replay-bar')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('pause')).toHaveCount(0);
  type R = { tick: number; playing: boolean; head: { from: number; to: number } };
  const rp = () => page.evaluate(() => ((r) => ({ tick: r.tick, playing: r.playing, from: r.head.from, to: r.head.to }))((window as unknown as { __strike: { conn: { replay: R } } }).__strike.conn.replay));
  const t0 = await rp();
  await expect.poll(async () => (await rp()).tick).toBeGreaterThan(t0.tick);
  await expect(page.getByTestId('spectate-name')).toHaveText('Zeuge');
  // Auf 75 % springen, anhalten: Die Zeit steht
  const line = (await page.getByTestId('replay-line').boundingBox())!;
  await page.mouse.click(line.x + line.width * 0.75, line.y + line.height / 2);
  await expect.poll(async () => ((x) => (x.tick - x.from) / (x.to - x.from))(await rp())).toBeGreaterThan(0.7);
  await page.keyboard.press('p');
  await expect.poll(async () => (await rp()).playing).toBe(false);
  const stop = (await rp()).tick;
  await page.waitForTimeout(1000);
  expect((await rp()).tick).toBe(stop);
  // Ein anderer Spieler, auch vom Gegner. Wer an dieser Stelle schon ausgeschieden ist, lässt sich nicht wählen
  const other = page.locator('.rp-team button:enabled', { hasText: 'BOT ' }).last();
  await page.keyboard.press(await other.locator('kbd').innerText());
  await expect(page.getByTestId('spectate-name')).toContainText('BOT ');
  await page.click('[data-testid=replay-exit]');
  await list.getByTestId('replay-delete').click();
  await expect(list).toHaveCount(0);
  await expect(page.getByText('Noch keine Aufzeichnung')).toBeVisible();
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

test('Stillstehende Seite: 55 s ohne Lebenszeichen trennen nicht; verlorene Sitzung holt denselben Spieler zurück', async ({ page }) => {
  test.setTimeout(200_000);
  await lowGraphics(page);
  await page.goto('/');
  await page.click('[data-testid=login-open]');
  await page.fill('[data-testid=login-name]', 'Stillstand');
  await page.click('[data-testid=login-submit]');
  await expect(page.getByTestId('account-name')).toContainText('Stillstand#', { timeout: 20_000 });
  await page.click('[data-testid=menu-unranked]');
  await page.click('[data-testid=unranked-join]');
  await enterGame(page);
  type W = { __drops: number; __strike: { you: number; conn: { room: { sessionId: string; reconnectionToken: string; leave(c: boolean): void; onDrop(f: () => void): void } } } };
  const me = () => page.evaluate(() => (window as unknown as W).__strike.you);
  const session = () => page.evaluate(() => (window as unknown as W).__strike.conn.room.sessionId);
  const you = await me(),
    first = await session();
  // Hauptthread steht still wie beim Laden auf einem langsamen Rechner. Früher trennte der Server nach rund 40 s.
  await page.evaluate(() => {
    const w = window as unknown as W;
    w.__drops = 0;
    w.__strike.conn.room.onDrop(() => w.__drops++);
    for (const end = performance.now() + 55_000; performance.now() < end; );
  });
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => (window as unknown as W).__drops)).toBe(0);
  expect((await hud(page)).status).toBe('connected');
  expect(await me()).toBe(you);
  // Sitzung nicht wiederherstellbar (falscher Schlüssel) → neuer Beitritt über die Raum-ID, derselbe Spieler
  await page.evaluate(() => {
    const { room } = (window as unknown as W).__strike.conn;
    room.reconnectionToken = room.reconnectionToken.replace(/:.*/, ':ungueltig');
    room.leave(false);
  });
  await expect.poll(session, { timeout: 20_000 }).not.toBe(first);
  await expect.poll(async () => (await hud(page)).status, { timeout: 10_000 }).toBe('connected');
  expect(await me()).toBe(you);
  await expect(page.getByTestId('disconnected')).toHaveCount(0);
  await expect.poll(async () => (await hud(page)).roster.filter((r) => !r.bot).length).toBe(1);
});

type VoiceSt = { transmitting: boolean; mic: string; peers: { pid: number; state: string; speaking: boolean; muted: boolean }[] } | null;
const voice = (page: Page) => page.evaluate(() => (window as unknown as { __strike: { hud: { get(): { voice: VoiceSt } } } }).__strike.hud.get().voice);
type VStats = { codec: string; fmtp: string; sent: number; recv: number; lost: number; jitterMs: number; rttMs: number; local: string; remote: string }[];
const vstats = (page: Page) => page.evaluate(() => (window as unknown as { __strike: { voice: { stats(): Promise<VStats> } } }).__strike.voice.stats());

test('Gruppe: Einladungslink, der Leiter startet, beide landen im selben Match und Team', async ({ browser }) => {
  test.setTimeout(200_000);
  const pages: Page[] = [];
  const login = async (page: Page, name: string) => {
    await page.click('[data-testid=login-open]');
    await page.getByTestId('login-name').fill(name);
    await page.click('[data-testid=login-submit]');
    await expect(page.getByTestId('account-name')).toContainText(name, { timeout: 20_000 });
  };
  for (let i = 0; i < 2; i++) {
    const page = await (await browser.newContext()).newPage();
    await lowGraphics(page);
    pages.push(page);
  }
  const [a, b] = pages;
  await a.goto('/');
  await login(a, 'Leiterin');
  await a.click('[data-testid=group-open]');
  await a.click('[data-testid=group-create]');
  const code = await a.getByTestId('group-code').textContent({ timeout: 20_000 });
  expect(code).toMatch(/^[A-Z2-9]{6}$/);
  // Link öffnen, ohne angemeldet zu sein: erst der Hinweis, nach dem Gastnamen automatisch in der Gruppe
  await b.goto(`/#gruppe=${code}`);
  await expect(b.getByTestId('group-invite')).toContainText(code!, { timeout: 20_000 });
  await login(b, 'Gastfreund');
  await b.click('[data-testid=group-open]');
  await expect(b.getByTestId('group-members').locator('li')).toHaveCount(2, { timeout: 20_000 });
  await expect(a.getByTestId('group-members')).toContainText('Gastfreund');
  // Nach dem Neuladen ist man wieder dabei
  await b.reload();
  await b.click('[data-testid=group-open]', { timeout: 20_000 });
  await expect(b.getByTestId('group-members').locator('li')).toHaveCount(2, { timeout: 20_000 });
  // Mitglieder starten nicht selbst
  await b.click('[data-testid=menu-unranked]');
  await expect(b.getByTestId('unranked-join')).toBeDisabled();
  await a.click('[data-testid=menu-unranked]');
  await a.click('[data-testid=unranked-join]');
  for (const p of pages) {
    // zwei Browser zeichnen gleichzeitig ohne Grafikkarte
    await p.waitForSelector('.game-canvas', { timeout: 60_000 });
    await p.waitForSelector('[data-testid=loading]', { state: 'detached', timeout: 90_000 });
  }
  const names = async (p: Page) => (await hud(p)).roster.filter((r) => !r.bot).map((r) => [r.name.replace(/#.*/, ''), r.team]);
  await expect.poll(async () => (await names(a)).length, { timeout: 20_000 }).toBe(2);
  const r = Object.fromEntries(await names(a)) as Record<string, number>;
  expect(r.Leiterin).toBe(r.Gastfreund);
  for (const p of pages) await p.context().close();
});

test('Team-Voice: zwei Browser im selben Team, Push-to-Talk mit Test-Mikrofon, Sprechanzeige beim Partner', async ({ browser }) => {
  // Zwei Browser mit Software-WebGL auf einer Maschine: bis 3,2 min gemessen
  test.setTimeout(300_000);
  const players = await Promise.all(
    ['VoxA', 'VoxB'].map(async (base) => {
      const ctx = await browser.newContext({ permissions: ['microphone'] });
      const page = await ctx.newPage();
      await lowGraphics(page);
      await page.goto('/');
      await page.click('[data-testid=login-open]');
      await page.fill('[data-testid=login-name]', base);
      await page.click('[data-testid=login-submit]');
      await expect(page.getByTestId('account-name')).toContainText(`${base}#`, { timeout: 20_000 });
      return { ctx, page };
    }),
  );
  const [A, B] = players.map((p) => p.page);
  // nacheinander beitreten, damit beide sicher im selben Raum landen
  await A.click('[data-testid=menu-unranked]');
  await A.click('[data-testid=unranked-join]');
  await A.waitForSelector('.game-canvas', { timeout: 60_000 });
  await B.click('[data-testid=menu-unranked]');
  await B.click('[data-testid=unranked-join]');
  for (const p of [A, B]) await enterGame(p);
  // B wechselt ins Team von A (Unranked erlaubt Teamwechsel)
  const teamA = (await hud(A)).team;
  if ((await hud(B)).team !== teamA) await B.evaluate((t) => (window as unknown as { __strike: { chooseTeam(t: number): void } }).__strike.chooseTeam(t), teamA);
  await expect.poll(async () => (await hud(B)).team, { timeout: 10_000 }).toBe(teamA);
  // Wer 80 s stillsteht, wird aus dem Match genommen: beide gehen zwischendurch ein paar Schritte
  const step = async () => {
    for (const p of [A, B]) await p.keyboard.press('KeyW', { delay: 400 });
  };
  await step();
  // WebRTC-Verbindung kommt zustande (Signalisierung über den Gameserver)
  for (const p of [A, B]) await expect.poll(async () => (await voice(p))?.peers.map((x) => x.state).join(), { timeout: 30_000 }).toBe('connected');

  await step();
  // A hält die Sprechtaste (V) → A sendet, B sieht A sprechen
  await A.keyboard.down('KeyV');
  await expect.poll(async () => (await voice(A))?.transmitting, { timeout: 10_000 }).toBe(true);
  expect((await voice(A))?.mic).toBe('ok');
  await expect.poll(async () => (await voice(B))?.peers[0]?.speaking, { timeout: 15_000 }).toBe(true);
  await expect(B.getByTestId('voice-speaking')).toBeVisible();
  await expect(A.getByTestId('voice-tx')).toBeVisible();
  const s0 = (await vstats(A))[0];
  await A.waitForTimeout(3000);
  const sa = (await vstats(A))[0];
  const sb = (await vstats(B))[0];
  console.log('[voice] A→B', JSON.stringify(sa), 'B empfängt', JSON.stringify(sb), `Nutzlast beim Senden: ${(((sa.sent - s0.sent) * 8) / 3000).toFixed(1)} kbit/s`);
  expect(sa.codec).toBe('audio/opus');
  expect(sa.fmtp).toContain('useinbandfec=1');
  expect(sb.recv).toBeGreaterThan(2000);

  await step();
  // Taste los → A sendet nicht mehr, B sieht niemanden mehr sprechen
  await A.keyboard.up('KeyV');
  await expect.poll(async () => (await voice(A))?.transmitting, { timeout: 5_000 }).toBe(false);
  await expect.poll(async () => (await voice(B))?.peers[0]?.speaking, { timeout: 5_000 }).toBe(false);
  const q0 = (await vstats(A))[0];
  await A.waitForTimeout(3000);
  const q1 = (await vstats(A))[0];
  console.log(`[voice] Nutzlast ohne Sprechen: ${(((q1.sent - q0.sent) * 8) / 3000).toFixed(1)} kbit/s`);
  await step();
  // Textchat: Beleidigungen kommen nur als „***“ an
  const say = (text: string) => A.evaluate((t) => (window as unknown as { __strike: { sendChat(t: string, team: boolean): void } }).__strike.sendChat(t, false), text);
  const said = (p: Page) => p.evaluate(() => (window as unknown as { __strike: { hud: { get(): { chat: { from?: string; text: string }[] } } } }).__strike.hud.get().chat.filter((c) => c.from).map((c) => c.text));
  await say('du wichser');
  await expect.poll(() => said(B), { timeout: 10_000 }).toContain('du ***');
  // B schaltet A im Pausenmenü stumm: Stimme und Text
  const a = (await voice(B))!.peers[0].pid;
  await B.evaluate(() => document.exitPointerLock());
  await B.getByTestId(`mute-${a}`).click();
  await expect.poll(async () => (await voice(B))?.peers[0]?.muted).toBe(true);
  await say('hört mich jemand');
  await expect.poll(() => said(A), { timeout: 10_000 }).toContain('hört mich jemand');
  await step();
  // Auch die laufend neue Spielerliste hebt die Stummschaltung nicht auf
  await B.waitForTimeout(2500);
  expect(await said(B)).not.toContain('hört mich jemand');
  expect((await voice(B))?.peers[0]?.muted).toBe(true);
  await B.getByTestId(`mute-${a}`).click();
  await expect.poll(async () => (await voice(B))?.peers[0]?.muted).toBe(false);
  for (const p of players) await p.ctx.close();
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
  // einzeln 1,6–1,7 min gemessen, die üblichen 2 min sind zu knapp
  test.setTimeout(200_000);
  const players = await Promise.all(
    ['RankA', 'RankB'].map(async (base) => {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await lowGraphics(page);
      await page.goto('/');
      const name = `${base}${Date.now() % 100000}`;
      await register(page, name);
      await page.click('[data-testid=menu-ranked]');
      await expect(page.getByTestId('rank-name')).toHaveText('Unplatziert', { timeout: 20_000 });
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
  // Abstimmungen über das Menü: im Aufwärmen lehnt der Server Auszeit und Aufgeben mit Begründung ab
  const a = players[0].page;
  await a.waitForSelector('[data-testid=loading]', { state: 'detached', timeout: 90_000 });
  await expect(a.getByTestId('vote-timeout')).toContainText('2 übrig');
  await a.click('[data-testid=vote-surrender]');
  await expect(a.locator('.chat')).toContainText(/noch nicht begonnen|erst nach 5/, { timeout: 20_000 });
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
  // Der Gast verarbeitet höchstens ein Update je gezeichnetem Bild. Ohne GPU sind das hier nur 4–8 je Sekunde, der Wert mäße also die
  // Renderleistung. Für die Messung der Verbindung wird das Zeichnen abgeschaltet; Soll: 64 Ticks / 3 = 21 Updates je Sekunde.
  for (const p of [A, B]) await p.evaluate(() => void ((window as unknown as { __strike: { rs: { render(): void } } }).__strike.rs.render = () => {}));
  await expect.poll(async () => (await B.evaluate(() => (window as unknown as { __strike: { hud: { get(): { net: { snapHz: number } } } } }).__strike.hud.get().net.snapHz)), { timeout: 30_000 }).toBeGreaterThan(15);
  expect((await hud(B)).status).toBe('connected');
  await ctx.close();
});

test('Prüf-Oberfläche: Meldung eines Spielers prüfen, Ranked-Sperre setzen, Kalibrierung', async ({ page, baseURL }) => {
  const { Client } = await import('@colyseus/sdk');
  const guest = async (name: string) => (await (await fetch(`${baseURL}/api/auth/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })).json()) as { token: string };
  const join = async (token: string) => {
    const c = new Client(baseURL!);
    c.auth.token = token;
    const room = await c.joinOrCreate('casual', { mapId: 'neon' });
    let you = -1;
    const msgs: string[] = [];
    room.onMessage('*', () => {});
    room.onMessage('i', (m: { you: number }) => (you = m.you));
    room.onMessage('e', (es: { e: string; text?: string }[]) => es.forEach((e) => e.text && msgs.push(e.text)));
    await expect.poll(() => you, { timeout: 10_000 }).toBeGreaterThan(0);
    return { room, you: () => you, msgs };
  };
  const a = await join((await guest('Melder')).token);
  const b = await join((await guest('Pruefling')).token);
  a.room.send('rp', { target: b.you(), reason: 'abuse' });
  await expect.poll(() => a.msgs.some((t) => t.includes('wurde gemeldet')), { timeout: 10_000 }).toBe(true);
  await a.room.leave();
  await b.room.leave();

  await lowGraphics(page);
  await page.goto('/#admin');
  await page.fill('[data-testid=admin-token]', 'falsches-token-mit-genug-zeichen-xx');
  await page.click('[data-testid=admin-login]');
  await expect(page.locator('.panel .error')).toContainText('berechtigt');
  await page.fill('[data-testid=admin-token]', 'e2e-nur-test-admin-token-000000');
  await page.click('[data-testid=admin-login]');
  const group = page.getByTestId('admin-group').filter({ hasText: 'Pruefling' });
  await expect(group).toBeVisible();
  await group.locator('.admin-head').click();
  await expect(group).toContainText('Beleidigung');
  await group.locator('.admin-review input').fill('Chat geprüft');
  await group.getByTestId('admin-confirm').click();
  // offen-Ansicht: Meldung verschwindet; bestätigt-Ansicht: mit Notiz
  await expect(page.getByTestId('admin-group').filter({ hasText: 'Pruefling' })).toHaveCount(0);
  await page.click('[data-testid=admin-tab-confirmed]');
  const conf = page.getByTestId('admin-group').filter({ hasText: 'Pruefling' });
  await conf.locator('.admin-head').click();
  await expect(conf.locator('.admin-review input')).toHaveAttribute('placeholder', 'Chat geprüft');
  await conf.getByRole('button', { name: '24 h', exact: true }).click();
  await expect(conf).toContainText('Ranked gesperrt bis');
  await conf.getByRole('button', { name: 'Aufheben' }).click();
  await expect(conf).not.toContainText('Ranked gesperrt bis');
  // Chatsperre setzen und wieder aufheben
  await conf.getByTestId('admin-chat-24').click();
  await conf.getByTestId('admin-chat-free').click();
  await expect(conf.getByTestId('admin-chat-free')).toHaveCount(0);
  // Einen anstößigen Namen ersetzen: danach heißt das Konto überall anders
  page.once('dialog', (d) => void d.accept());
  await conf.getByTestId('admin-rename').click();
  await expect(page.getByTestId('admin-group').filter({ hasText: /Spieler\d{5}/ })).toBeVisible();
  await page.click('[data-testid=admin-tab-calibration]');
  await expect(page.getByTestId('admin-calibration')).toContainText('Schwelle');
});

test('Absturz im Spiel: Hinweis statt Standbild, Meldung ohne Namen mit Stelle im Quellcode, Prüf-Oberfläche', async ({ page }) => {
  test.setTimeout(240_000);
  await lowGraphics(page, { playerName: 'Geheimname' });
  const start = async () => {
    await page.goto('/');
    await page.click('[data-testid=menu-play]');
    await page.click('[data-testid=mode-drill]');
    await page.click('[data-testid=play-training]');
    await page.waitForSelector('.game-canvas');
    await page.waitForSelector('[data-testid=loading]', { state: 'detached', timeout: 90_000 });
  };
  const sent: string[] = [];
  page.on('request', (r) => r.url().endsWith('/api/errors') && sent.push(r.postData() ?? ''));
  // Zeichnen schlägt dauerhaft fehl
  await start();
  await page.evaluate(() => void ((window as unknown as { __strike: { rs: { render(): void } } }).__strike.rs.render = () => {
    throw new TypeError('E2E Bild von Geheimname');
  }));
  await expect(page.getByTestId('crash')).toContainText('abgestürzt', { timeout: 20_000 });
  await expect(page.getByTestId('crash')).toContainText('ohne deinen Namen');
  expect(sent).toHaveLength(1);
  // Der Browser entzieht die Grafikkarte
  await start();
  await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('.game-canvas')!;
    c.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
  });
  await expect(page.getByTestId('crash')).toContainText('Grafikkarte', { timeout: 20_000 });
  await page.click('[data-testid=crash-reload]');
  await expect(page.getByTestId('main-menu')).toBeVisible();
  // Abgeschaltet: Hinweis ja, Meldung nein
  await page.click('[data-testid=menu-settings]');
  await page.click('[data-testid=settings-tab-hud]');
  await page.getByText('Abstürze melden', { exact: true }).click();
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('strike.settings.v1')!) as { errorReports: boolean }).errorReports)).toBe(false);
  await expect.poll(() => sent.length).toBe(2);
  expect(sent.join()).not.toContain('Geheimname');
  expect(sent.join()).not.toContain('127.0.0.1');

  await page.goto('/#admin');
  await page.reload();
  await page.fill('[data-testid=admin-token]', 'e2e-nur-test-admin-token-000000');
  await page.click('[data-testid=admin-login]');
  await page.click('[data-testid=admin-tab-ops]');
  await expect(page.getByTestId('admin-backup')).toContainText('keine automatische Sicherung eingerichtet');
  await expect(page.getByTestId('admin-errors')).toContainText('WebGL-Kontext verloren');
  const row = page.getByTestId('admin-errors').locator('tr').filter({ hasText: 'E2E Bild von [Name]' });
  await row.getByTestId('admin-error-open').click();
  // Der Server hat die Stelle im verkleinerten Code in den Quellcode übersetzt; die Zuordnung selbst gibt er nicht heraus
  await expect(row.getByTestId('admin-error-detail')).toContainText('apps/web/src/game/Game.ts:');
  await expect(row.getByTestId('admin-error-detail')).toContainText('Chrome');
  const js = await page.evaluate(() => [...document.scripts].map((x) => x.src).find((x) => x.includes('/assets/index-'))!);
  expect((await page.request.get(`${js}.map`)).status()).toBe(404);
  await row.getByTestId('admin-error-done').click();
  await expect(page.getByTestId('admin-errors')).not.toContainText('E2E Bild');
});

test('Ranked-Ergebnis nach Abbruch und Saisonwechsel: Sieg, Abbruch-Kennzeichnung, Platzierung, archivierter Endrang', async ({ browser, baseURL }) => {
  // Zwei Browser mit Software-WebGL auf einer Maschine: 1,8 bis 2,5 min im Gesamtlauf gemessen
  test.setTimeout(300_000);
  const players = await Promise.all(
    ['WinA', 'QuitB'].map(async (base) => {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await lowGraphics(page);
      await page.goto('/');
      const name = `${base}${Date.now() % 100000}`;
      await register(page, name);
      await page.click('[data-testid=menu-ranked]');
      return { ctx, page, name };
    }),
  );
  const [win, quit] = players;
  for (const p of players) await p.page.click('[data-testid=ranked-queue]');
  for (const p of players) await expect(p.page.getByTestId('ready-check')).toBeVisible({ timeout: 20_000 });
  for (const p of players) await p.page.click('[data-testid=ready-accept]');
  for (const p of players) {
    // Während beide Browser Shader übersetzen, antwortet die Seite mitunter über eine Minute nicht
    await p.page.waitForSelector('.game-canvas', { timeout: 120_000 });
    await expect.poll(async () => (await hud(p.page)).mode, { timeout: 90_000 }).toBe('competitive');
  }

  // B verlässt das Match bewusst über das Pausenmenü (mit Bestätigung) → sofortiger Abbruch, A gewinnt kampflos
  await quit.page.waitForSelector('[data-testid=loading]', { state: 'detached', timeout: 90_000 });
  // ohne Zeiger-Fang ist das Pausenmenü offen
  await quit.page.click('[data-testid=leave]');
  await quit.page.getByRole('button', { name: 'Trotzdem verlassen' }).click();
  // zurück im Ranked-Bereich: Abbruch gezählt, Sperre sichtbar
  await expect(quit.page.locator('.panel')).toContainText('Abbrüche: 1', { timeout: 20_000 });
  await expect(quit.page.locator('.panel')).toContainText('Ranked-Match verlassen – gesperrt bis');

  const result = win.page.getByTestId('result');
  await expect(result).toBeVisible({ timeout: 30_000 });
  await expect(result.locator('h1')).toHaveText('Sieg');
  await expect(result.locator('tr', { hasText: quit.name })).toContainText('Abbruch');
  await expect(win.page.getByTestId('rank-change')).toContainText('Platzierungsspiel 1/5');
  await expect(result).toContainText('Ergebnis gespeichert.');
  await win.page.click('[data-testid=result-leave]');

  // Saisonwechsel über die Prüf-Oberfläche (Testwert von ADMIN_TOKEN, siehe playwright.config)
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await lowGraphics(admin);
  await admin.goto('/#admin');
  await admin.fill('[data-testid=admin-token]', 'e2e-nur-test-admin-token-000000');
  await admin.click('[data-testid=admin-login]');
  await admin.click('[data-testid=admin-tab-season]');
  const cur = Number((await (await fetch(`${baseURL}/api/leaderboard`)).json()).season);
  await expect(admin.getByTestId('admin-season-name')).toHaveText(`Saison ${cur}`);
  await admin.fill('[data-testid=admin-season-input]', 'E2E-Saison');
  await admin.click('[data-testid=admin-season-rollover]');
  await admin.click('[data-testid=admin-season-confirm]');
  await expect(admin.getByTestId('admin-season-msg')).toContainText(`Saison ${cur} beendet`);
  await expect(admin.getByTestId('admin-season-name')).toHaveText('E2E-Saison');

  // Profil von A: Endrang der alten Saison archiviert, neue Saison aktiv
  await win.page.goto('/');
  await win.page.click('[data-testid=menu-profile]');
  const past = win.page.getByTestId('past-seasons');
  await expect(past).toContainText(`Saison ${cur}`);
  await expect(past).toContainText('Unplatziert');
  await expect(past).toContainText('1 Ranked-Matches');
  await win.page.click('[data-testid=back]');
  await win.page.click('[data-testid=menu-leaderboard]');
  await expect(win.page.locator('.panel-head h2')).toHaveText('Rangliste – E2E-Saison');
  for (const p of [...players.map((x) => x.ctx), ctx]) await p.close();
});
