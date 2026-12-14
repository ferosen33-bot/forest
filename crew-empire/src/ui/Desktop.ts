// Spielen im PC-Browser: größere Oberfläche auf großen Bildschirmen, Tasten an den Knöpfen,
// Tastenübersicht (F1) und Kürzel für Menüs, Fragen, Gesten und Karte. Auf dem Handy passiert hier nichts.

/** Maus + Tastatur (kein reines Touchgerät) */
export function isDesktop(): boolean {
  return matchMedia('(hover: hover) and (pointer: fine)').matches;
}

/** WebGL 2 vorhanden? (three.js braucht es) */
export function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

export const NO_WEBGL_TEXT = 'Dein Browser kann kein WebGL 2 – ohne das läuft die 3D-Grafik nicht. Nimm einen aktuellen Chrome, Edge, Firefox oder Safari und schalte in den Browser-Einstellungen die Hardwarebeschleunigung ein.';

/** Größenfaktor der Oberfläche: für Handy-Querformat gebaut, auf großen Bildschirmen mitwachsen */
export function uiScale(w: number, h: number): number {
  return Math.round(Math.min(1.75, Math.max(1, Math.min(w / 1100, h / 620))) * 100) / 100;
}

export const KEY_HELP: readonly [string, string][] = [
  ['W A S D', 'Laufen / Fahren'],
  ['Shift', 'Rennen'],
  ['Maus ziehen · Mausrad', 'Kamera drehen · Zoom'],
  ['E', 'Aktion: Einsteigen, Aussteigen, Türen, Läden, Spieler'],
  ['F · Leertaste', 'Schlagen / Schießen (im Auto: F = aus dem Fenster schießen, Leertaste = Drift)'],
  ['Rechtsklick', 'Zielen mit Fadenkreuz (gedrückt halten, Linksklick schießt)'],
  ['Q', 'Waffe wechseln'],
  ['H · R', 'Hupe / Sirene · Radio'],
  ['P', 'Handy'],
  ['M', 'Karte im Handy'],
  ['T · Enter', 'Chat (/ für Befehle, z. B. /me, /g, /birdy)'],
  ['G', 'Gesten (Winken, Tanzen …)'],
  ['1 – 9', 'Eintrag im offenen Menü wählen'],
  ['J · N', 'Frage beantworten (Ja / Nein)'],
  ['Esc', 'Schließen'],
  ['F1', 'Diese Übersicht'],
  ['F11', 'Vollbild'],
];

const KEY_BADGES: Record<string, string> = {
  'btn-phone': 'P', 'btn-chat': 'T', 'btn-emote': 'G', 'btn-action': 'E', 'btn-attack': 'F', 'btn-weapon': 'Q',
  'btn-carshoot': 'F', 'btn-exit': 'E', 'btn-horn': 'H', 'btn-radio': 'R', 'btn-handbrake': '␣',
};

export interface DesktopHost {
  openMap(): void;
  /** Handy, Chat oder Tuning offen → Spielkürzel aus */
  busy(): boolean;
}

const $ = (id: string) => document.getElementById(id);
const shown = (id: string) => { const el = $(id); return !!el && !el.classList.contains('hidden'); };

export class Desktop {
  private help: HTMLElement;

  constructor(private host: DesktopHost) {
    document.body.classList.add('desktop');
    for (const [id, k] of Object.entries(KEY_BADGES)) $(id)?.setAttribute('data-key', k);
    const hint = $('joy-hint');
    if (hint) hint.textContent = 'WASD laufen · Maus ziehen: Kamera · F1: alle Tasten';

    this.help = document.createElement('div');
    this.help.id = 'keys-help';
    this.help.className = 'hidden';
    this.help.innerHTML = `<div class="kh-card"><h3>⌨️ Tasten</h3><table>${KEY_HELP.map(([k, t]) => `<tr><td>${k.split(' ').map((p) => (p === '·' || p === '–' ? p : `<kbd>${p}</kbd>`)).join(' ')}</td><td>${t}</td></tr>`).join('')}</table>
      <div class="kh-row"><button class="pbtn alt" id="kh-full">⛶ Vollbild</button><button class="pbtn" id="kh-close">Weiter spielen</button></div></div>`;
    document.body.appendChild(this.help);
    this.help.addEventListener('click', (e) => { if (e.target === this.help) this.toggleHelp(false); });
    $('kh-close')!.addEventListener('click', () => this.toggleHelp(false));
    $('kh-full')!.addEventListener('click', () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen?.().catch(() => undefined);
    });

    const scale = () => document.documentElement.style.setProperty('--ui', String(uiScale(innerWidth, innerHeight)));
    scale();
    addEventListener('resize', scale);
    // vor den anderen Tastatur-Handlern (Chat öffnet sonst bei Enter)
    addEventListener('keydown', (e) => this.onKey(e), { capture: true });
  }

  toggleHelp(on = this.help.classList.contains('hidden')): void {
    this.help.classList.toggle('hidden', !on);
  }

  private onKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement | null;
    const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
    if (e.code === 'F1') { e.preventDefault(); this.toggleHelp(); return; }
    if (typing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };

    if (!this.help.classList.contains('hidden')) {
      if (e.code === 'Escape') { stop(); this.toggleHelp(false); }
      return;
    }
    // Ja/Nein-Frage
    if (shown('rp-prompt')) {
      if (e.code === 'KeyJ' || e.code === 'KeyY' || e.code === 'Enter') { stop(); $('rp-prompt-yes')!.click(); return; }
      if (e.code === 'KeyN' || e.code === 'Escape') { stop(); $('rp-prompt-no')!.click(); return; }
    }
    // Menü: Ziffern wählen, Esc schließt
    const digit = /^Digit([1-9])$/.exec(e.code) ?? /^Numpad([1-9])$/.exec(e.code);
    if (shown('rp-menu')) {
      if (digit) {
        stop();
        const b = document.querySelectorAll<HTMLButtonElement>('#rp-menu-list button')[Number(digit[1]) - 1];
        if (b && !b.disabled) b.click();
        return;
      }
      if (e.code === 'Escape') { stop(); $('rp-menu')!.click(); return; }
    }
    if (shown('emote-panel')) {
      if (digit) {
        stop();
        document.querySelectorAll<HTMLButtonElement>('#emote-panel [data-pose]')[Number(digit[1]) - 1]?.click();
        return;
      }
      if (e.code === 'Escape' || e.code === 'KeyG') { stop(); $('btn-emote')!.click(); return; }
    }
    if (this.host.busy()) return;
    if (e.code === 'KeyG') { stop(); $('btn-emote')?.click(); return; }
    if (e.code === 'KeyQ' && shown('foot-buttons')) { stop(); $('btn-weapon')?.click(); return; }
    if (e.code === 'KeyM') { stop(); this.host.openMap(); return; }
    // „/“ liegt auf deutschen Tastaturen auf Shift+7
    if (e.key === '/' && e.code !== 'Slash' && shown('btn-chat')) {
      stop();
      $('btn-chat')!.click();
      const i = $('chat-input') as HTMLInputElement | null;
      if (i && !i.value) i.value = '/';
    }
  }
}
