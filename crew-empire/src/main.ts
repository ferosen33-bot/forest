// Einstieg: Startbildschirm → Spiel bauen → Spielschleife.
import './style.css';
import { detectQuality, type QualityLevel } from './config';
import { Game } from './core/Game';
import { clearState, loadState } from './game/State';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const state = loadState();
const qualitySelect = $<HTMLSelectElement>('quality-select');
const menuQuality = $<HTMLSelectElement>('menu-quality');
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
  // Einen Frame warten, damit "Stadt wird gebaut …" sichtbar wird
  await new Promise((r) => setTimeout(r, 30));
  try {
    game = new Game($<HTMLCanvasElement>('game'), state, chosen);
    menuQuality.value = chosen;
    $('start-screen').classList.add('hidden');
    game.start();
    // Zum Ausprobieren in der Browser-Konsole: window.game
    (window as unknown as { game: Game }).game = game;
  } catch (err) {
    console.error(err);
    $('loading').textContent = `Fehler beim Start: ${(err as Error).message}`;
  }
});

$('btn-menu').addEventListener('click', () => {
  if (!game) return;
  game.setPaused(true);
  $('stats').innerHTML = game.stats();
  menuQuality.value = game.quality;
  $('menu').classList.remove('hidden');
});
$('btn-resume').addEventListener('click', () => {
  $('menu').classList.add('hidden');
  game?.setPaused(false);
});
menuQuality.addEventListener('change', () => game?.setQuality(menuQuality.value as QualityLevel));
// Zweimal tippen zum Bestätigen (confirm()-Dialoge sind in manchen App-Ansichten gesperrt)
let resetArmed = false;
$('btn-reset').addEventListener('click', () => {
  const btn = $('btn-reset');
  if (!resetArmed) {
    resetArmed = true;
    btn.textContent = 'Wirklich? Nochmal tippen';
    setTimeout(() => { resetArmed = false; btn.textContent = 'Spielstand löschen'; }, 3000);
    return;
  }
  clearState();
  location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) game?.save();
});
