// RP-Chat: Verlauf links am Rand (verblasst nach ein paar Sekunden), Eingabefeld mit Befehlen
// (/me, /do, /ooc, /funk, /notruf …), dazu Spieler-Zähler, Rückfragen (Strafzettel) und das
// Interaktionsmenü für andere Spieler. Fremder Text landet ausschließlich über textContent im DOM.
import { HELP_LINES, parseChat, type ChatCommand } from '../net/Protocol';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export type LineStyle = 'say' | 'me' | 'do' | 'ooc' | 'shout' | 'radio' | 'roll' | 'call' | 'whisper' | 'sys' | 'self';

export interface MenuItem {
  label: string;
  run: () => void;
  danger?: boolean;
  disabled?: boolean;
}

const KEEP = 60;
const FADE = 14000;

export class Chat {
  private log = $('chat-log');
  private input = $<HTMLInputElement>('chat-input');
  private row = $('chat-row');
  private openState = false;
  private history: string[] = [];
  private histPos = -1;
  private promptBusy = false;

  constructor(private onCommand: (c: ChatCommand) => void, private click: () => void) {
    $('btn-chat').addEventListener('click', () => (this.openState ? this.close() : this.open()));
    $('chat-send').addEventListener('click', () => this.submit());
    const stop = (e: Event) => e.stopPropagation();
    for (const ev of ['keydown', 'keyup', 'keypress'] as const) this.input.addEventListener(ev, stop);
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.key === 'ArrowUp' && this.history.length) {
        this.histPos = Math.min(this.history.length - 1, this.histPos + 1);
        this.input.value = this.history[this.history.length - 1 - this.histPos];
        e.preventDefault();
      } else if (e.key === 'ArrowDown') {
        this.histPos = Math.max(-1, this.histPos - 1);
        this.input.value = this.histPos < 0 ? '' : this.history[this.history.length - 1 - this.histPos];
        e.preventDefault();
      }
    });
    // Touch im Chat nicht als Kamera-Wischen an das Spiel geben
    for (const ev of ['touchstart', 'touchmove'] as const) {
      $('chat').addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
      $('rp-menu').addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    }
    window.addEventListener('keydown', (e) => {
      if (this.openState || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (e.code === 'KeyT' || e.code === 'Enter') { e.preventDefault(); this.open(); }
      else if (e.code === 'Slash') { e.preventDefault(); this.open('/'); }
    });
    $('rp-menu').addEventListener('click', (e) => { if (e.target === $('rp-menu')) this.closeMenu(); });
  }

  get isOpen(): boolean {
    return this.openState;
  }

  /** Chat ist nur im Mehrspieler sichtbar */
  setAvailable(on: boolean): void {
    $('btn-chat').classList.toggle('hidden', !on);
    $('chat').classList.toggle('hidden', !on);
    if (!on) this.close();
  }

  open(prefill = ''): void {
    this.openState = true;
    $('chat').classList.add('open');
    this.row.classList.remove('hidden');
    this.input.value = prefill;
    this.histPos = -1;
    this.click();
    setTimeout(() => this.input.focus(), 0);
  }

  close(): void {
    this.openState = false;
    $('chat').classList.remove('open');
    this.row.classList.add('hidden');
    this.input.blur();
  }

  private submit(): void {
    const text = this.input.value;
    this.input.value = '';
    const cmd = parseChat(text);
    if (cmd) {
      this.history.push(text);
      if (this.history.length > 30) this.history.shift();
      if (cmd.kind === 'help') HELP_LINES.forEach((l) => this.add('sys', l));
      else if (cmd.kind === 'error') this.add('sys', cmd.text);
      else this.onCommand(cmd);
    }
    this.histPos = -1;
    // auf dem Handy nach dem Senden schließen (Tastatur weg), am PC offen lassen
    if (navigator.maxTouchPoints > 0) this.close();
  }

  /** Zeile in den Verlauf: `parts` werden als reiner Text eingesetzt, `strong` hervorgehoben */
  add(style: LineStyle, text: string, strong?: string): void {
    const el = document.createElement('div');
    el.className = `cl ${style}`;
    if (strong) {
      const b = document.createElement('b');
      b.textContent = strong;
      el.append(b, document.createTextNode(text));
    } else el.textContent = text;
    el.dataset.t = String(performance.now());
    this.log.appendChild(el);
    while (this.log.children.length > KEEP) this.log.firstElementChild?.remove();
    this.log.scrollTop = this.log.scrollHeight;
  }

  /** jede Frame: alte Zeilen ausblenden (offen = alles sichtbar) */
  update(): void {
    const now = performance.now();
    for (const el of this.log.children as HTMLCollectionOf<HTMLElement>) {
      const old = now - Number(el.dataset.t) > FADE;
      if (el.classList.contains('old') !== old) el.classList.toggle('old', old);
    }
  }

  setOnline(n: number, label: string, status: string): void {
    const b = $('mp-badge');
    b.classList.toggle('hidden', status === 'offline');
    b.classList.toggle('off', status !== 'online');
    b.textContent = status === 'online' ? `● ${n} online` : status === 'failed' ? '● getrennt' : '● verbinde …';
    b.title = label;
  }

  /** Ja/Nein-Rückfrage (z. B. Strafzettel). Nur eine zur Zeit; läuft nach `timeout` s als Nein ab. */
  ask(title: string, text: string, yes: string, no: string, done: (ok: boolean) => void, timeout = 30): void {
    if (this.promptBusy) { done(false); return; }
    this.promptBusy = true;
    const box = $('rp-prompt');
    $('rp-prompt-title').textContent = title;
    $('rp-prompt-text').textContent = text;
    const y = $<HTMLButtonElement>('rp-prompt-yes'), n = $<HTMLButtonElement>('rp-prompt-no');
    y.textContent = yes;
    n.textContent = no;
    box.classList.remove('hidden');
    let finished = false;
    const finish = (ok: boolean) => {
      if (finished) return;
      finished = true;
      this.promptBusy = false;
      box.classList.add('hidden');
      y.onclick = n.onclick = null;
      clearTimeout(timer);
      done(ok);
    };
    const timer = setTimeout(() => finish(false), timeout * 1000);
    y.onclick = () => { this.click(); finish(true); };
    n.onclick = () => { this.click(); finish(false); };
  }

  /** Interaktionsmenü für einen Spieler */
  menu(title: string, sub: string, items: MenuItem[]): void {
    $('rp-menu-title').textContent = title;
    $('rp-menu-sub').textContent = sub;
    const list = $('rp-menu-list');
    list.replaceChildren();
    for (const it of items) {
      const b = document.createElement('button');
      b.className = `pbtn${it.danger ? ' danger' : ''}`;
      b.textContent = it.label;
      b.disabled = !!it.disabled;
      b.addEventListener('click', () => { this.click(); this.closeMenu(); it.run(); });
      list.appendChild(b);
    }
    const close = document.createElement('button');
    close.className = 'pbtn alt';
    close.textContent = 'Schließen';
    close.addEventListener('click', () => { this.click(); this.closeMenu(); });
    list.appendChild(close);
    $('rp-menu').classList.remove('hidden');
  }

  closeMenu(): void {
    $('rp-menu').classList.add('hidden');
  }

  get menuOpen(): boolean {
    return !$('rp-menu').classList.contains('hidden');
  }
}
