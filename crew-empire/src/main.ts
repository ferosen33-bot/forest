// Einstieg: Startbildschirm → Spiel bauen → (beim ersten Mal) Charakter-Editor → Spielschleife.
import './style.css';
import { hasWebGL2, isDesktop, NO_WEBGL_TEXT } from './ui/Desktop';
import { detectQuality, type QualityLevel } from './config';
import { Game } from './core/Game';
import { loadState, cleanState } from './game/State';
import { loadModels, loadNature, loadProps, Models } from './world/Models';
import { prewarmGarments } from './entities/Garments';
import { Cloud } from './net/Cloud';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const state = loadState();
const qualitySelect = $<HTMLSelectElement>('quality-select');
qualitySelect.value = state.quality ?? detectQuality();

let game: Game | null = null;

// Cloud-Spielstand (nur in Claude mit Anmeldung): schon im Startbildschirm holen.
// Der neuere Stand gewinnt – Handy oder Konto.
let cloud: Cloud | null = null;
const cloudReady = (async () => {
  cloud = await Cloud.open();
  if (!cloud) return;
  const remote = await cloud.load();
  const note = $('cloud-note');
  note.classList.remove('hidden');
  if (remote && (remote.savedAt ?? 0) > (state.savedAt ?? 0) + 1000 && !game) {
    // Grafikstufe gehört zum Gerät, nicht zum Spielstand
    const quality = state.quality;
    Object.assign(state, remote);
    cleanState(state);
    state.quality = quality;
    note.textContent = `☁️ Spielstand aus deinem Konto geladen · ${state.playerName} · Level ${state.level}`;
  } else {
    note.textContent = '☁️ Spielstand wird auch in deinem Claude-Konto gesichert';
  }
})().catch(() => { cloud = null; });

// Offline-Cache (nur im fertigen Build im Browser; in der Handy-App liegen die Dateien schon lokal)
const native = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() ?? false;
if (import.meta.env.PROD && !native && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* z. B. in eingebetteten Seiten nicht erlaubt */ });
  });
}

// 3D-Modelle schon im Startbildschirm laden (≈2,2 MB), damit „Spielen“ sofort losgeht
let modelProgress = 0;
const modelsReady = loadModels((f) => {
  modelProgress = f;
  const el = document.getElementById('loading');
  if (el && !el.classList.contains('hidden')) el.textContent = `3D-Modelle werden geladen … ${Math.round(f * 100)} %`;
});
// Kleidung im Hintergrund vornähen, sobald die Figuren da sind
void modelsReady.then((ok) => { if (ok) prewarmGarments(Models.bodies); });
// Requisiten (Bänke, Mülltonnen, Möbel) danach im Hintergrund – das Spiel wartet nicht darauf
const propsReady = modelsReady.then(() => loadProps());
// Bäume, Büsche, Felsen fürs Land (nach den Requisiten)
const natureReady = propsReady.then(() => loadNature());

async function goFullscreen(): Promise<void> {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    }
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await orientation.lock?.('landscape');
  } catch {
    /* nicht überall erlaubt (z. B. iOS Safari) – kein Problem */
  }
}

if (isDesktop()) $('controls-hint').textContent = 'Am PC: WASD laufen · Maus ziehen = Kamera · E Aktion · F1 zeigt alle Tasten';
if (!hasWebGL2()) {
  $('loading').classList.remove('hidden');
  $('loading').textContent = NO_WEBGL_TEXT;
}

$('btn-play').addEventListener('click', async () => {
  if (!hasWebGL2()) return;
  const chosen = qualitySelect.value as QualityLevel;
  if (chosen !== (state.quality ?? detectQuality())) state.quality = chosen;
  const isTouch = navigator.maxTouchPoints > 0;
  if (isTouch) await goFullscreen();
  $('loading').classList.remove('hidden');
  $('btn-play').setAttribute('disabled', 'true');
  if (modelProgress < 1) $('loading').textContent = `3D-Modelle werden geladen … ${Math.round(modelProgress * 100)} %`;
  await modelsReady;
  // höchstens 3 s extra auf den Cloud-Spielstand warten
  await Promise.race([cloudReady, new Promise((r) => setTimeout(r, 3000))]);
  $('loading').textContent = 'Solara Bay wird gebaut …';
  // Einen Frame warten, damit "Solara Bay wird gebaut …" sichtbar wird
  await new Promise((r) => setTimeout(r, 30));
  try {
    game = new Game($<HTMLCanvasElement>('game'), state, chosen);
    $('start-screen').classList.add('hidden');
    game.start();
    if (cloud) game.attachCloud(cloud);
    else void cloudReady.then(() => { if (cloud && game) game.attachCloud(cloud); });
    void propsReady.then((ok) => { if (ok) game?.city.addPropModels(); });
    void natureReady.then((ok) => { if (ok && game && game.city.towns.addNature()) game.city.towns.buildImpostors(game.graphics.renderer); });
    // ?benchmark=1 → Leistungstest automatisch starten (z. B. zum Vergleichen von Handys)
    if (new URLSearchParams(location.search).has('benchmark')) setTimeout(() => game?.startBenchmark(), 4000);
    // Zum Ausprobieren in der Browser-Konsole: window.game
    (window as unknown as { game: Game }).game = game;
  } catch (err) {
    console.error(err);
    $('loading').textContent = `Fehler beim Start: ${(err as Error).message}`;
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    game?.save();
    if (game) cloud?.push(game.state, true);
  }
});
