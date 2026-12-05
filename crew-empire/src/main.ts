// Einstieg: Startbildschirm → Spiel bauen → (beim ersten Mal) Charakter-Editor → Spielschleife.
import './style.css';
import { detectQuality, type QualityLevel } from './config';
import { Game } from './core/Game';
import { loadState } from './game/State';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const state = loadState();
const qualitySelect = $<HTMLSelectElement>('quality-select');
qualitySelect.value = state.quality ?? detectQuality();

let game: Game | null = null;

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
