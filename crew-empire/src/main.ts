// Einstieg: Startbildschirm → Spiel bauen → (beim ersten Mal) Charakter-Editor → Spielschleife.
import './style.css';
import { detectQuality, type QualityLevel } from './config';
import { Game } from './core/Game';
import { loadState } from './game/State';
import { loadModels, Models } from './world/Models';
import { prewarmGarments } from './entities/Garments';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const state = loadState();
const qualitySelect = $<HTMLSelectElement>('quality-select');
qualitySelect.value = state.quality ?? detectQuality();

let game: Game | null = null;

// 3D-Modelle schon im Startbildschirm laden (≈5 MB), damit „Spielen“ sofort losgeht
let modelProgress = 0;
const modelsReady = loadModels((f) => {
  modelProgress = f;
  const el = document.getElementById('loading');
  if (el && !el.classList.contains('hidden')) el.textContent = `3D-Modelle werden geladen … ${Math.round(f * 100)} %`;
});
// Kleidung im Hintergrund vornähen, sobald die Figuren da sind
void modelsReady.then((ok) => { if (ok) prewarmGarments(Models.bodies); });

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

$('btn-play').addEventListener('click', async () => {
  const chosen = qualitySelect.value as QualityLevel;
  if (chosen !== (state.quality ?? detectQuality())) state.quality = chosen;
  const isTouch = navigator.maxTouchPoints > 0;
  if (isTouch) await goFullscreen();
  $('loading').classList.remove('hidden');
  $('btn-play').setAttribute('disabled', 'true');
  if (modelProgress < 1) $('loading').textContent = `3D-Modelle werden geladen … ${Math.round(modelProgress * 100)} %`;
  await modelsReady;
  $('loading').textContent = 'Solara Bay wird gebaut …';
  // Einen Frame warten, damit "Solara Bay wird gebaut …" sichtbar wird
  await new Promise((r) => setTimeout(r, 30));
  try {
    game = new Game($<HTMLCanvasElement>('game'), state, chosen);
    $('start-screen').classList.add('hidden');
    game.start();
    // Zum Ausprobieren in der Browser-Konsole: window.game
    (window as unknown as { game: Game }).game = game;
  } catch (err) {
    console.error(err);
    $('loading').textContent = `Fehler beim Start: ${(err as Error).message}`;
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) game?.save();
});
