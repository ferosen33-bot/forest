import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// E2E: baut den Web-Client und startet den Gameserver (liefert den Build aus, In-Memory-Speicher).
const PORT = Number(process.env.E2E_PORT ?? 2610);

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 960, height: 540 },
    // Ohne GPU (CI/Container): Software-WebGL über SwiftShader
    launchOptions: {
      // Sprachchat-Test: künstliches Mikrofon (Testton) ohne Berechtigungsdialog
      // Hintergrund-Drosselung aus: Der Freunde-Test braucht zwei Tabs im selben Kontext (BroadcastChannel)
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
      // Optional: vorinstalliertes Chromium verwenden (z. B. in Containern mit abweichender Playwright-Version)
      executablePath: process.env.STRIKE_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined),
    },
  },
  webServer: {
    command: `npm run build -w @strike/web && PORT=${PORT} npx tsx apps/server/src/index.ts`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    timeout: 180_000,
    reuseExistingServer: false,
    // Ranked-E2E mit 1v1, damit zwei Browser-Kontexte ein Match bilden können (Produktion: 5)
    // ADMIN_TOKEN: reiner Testwert für die Prüf-Oberfläche (kein echtes Geheimnis, nur in diesem Testserver)
    env: { RANKED_TEAM_SIZE: '1', ADMIN_TOKEN: 'e2e-nur-test-admin-token-000000' },
  },
});
