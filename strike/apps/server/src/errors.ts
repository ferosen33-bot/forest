import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { GAME } from '@strike/shared';
import { HttpError } from './auth';
import type { ErrorEntry, Store } from './store';

/**
 * Fehlermeldungen: Abstürze im Browser der Spieler (`POST /api/errors`) und Fehler des Servers selbst. Gleiche Fehler werden
 * zusammengefasst und gezählt. Gespeichert wird nichts, was auf eine Person zeigt: kein Konto, keine IP-Adresse, vom Browser nur
 * Name, Hauptversion und Betriebssystem; aus dem Fehlertext fallen Adressen, E-Mails, Kennungen und Ordnernamen heraus.
 */
export const CLIENT_KINDS = ['fehler', 'promise', 'anzeige', 'bild', 'webgl'] as const;
const MAX_MESSAGE = 300;
const MAX_FRAMES = 20;

export interface Frame {
  fn: string;
  file: string;
  line: number;
  col: number;
}

/** Entfernt alles, was zu einer Person führen könnte */
export function scrub(text: string, max = MAX_MESSAGE): string {
  return text
    .slice(0, 4000)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    // Von Adressen bleibt nur, welche Datei oder welcher Aufruf es war
    .replace(/\b(?:https?|wss?|blob|file|data|app):[^\s)'"<>]*/gi, (u) => /\/(assets\/[\w.-]+|api\/[a-z/]+)/.exec(u)?.[1] ?? '[Adresse]')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[E-Mail]')
    .replace(/(?:[a-z]:\\|\/(?:home|Users)\/)[^\s'":,;)]*/gi, '[Ordner]')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[IP]')
    .replace(/(?<![\w:])(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{0,4}(?![\w:])/gi, '[IP]')
    // Sitzungstoken, Konto- und Match-Kennungen
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '[Kennung]')
    .replace(/(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{20,}/gi, '[Kennung]')
    .trim()
    .slice(0, max);
}

/** Zeilen eines Aufrufverlaufs (Chrome: „at f (…/x.js:1:2)“, Firefox/Safari: „f@…/x.js:1:2“); alles andere fällt weg */
export function parseStack(stack: string): Frame[] {
  const out: Frame[] = [];
  for (const line of stack.slice(0, 8000).split('\n')) {
    const m = /([\w./@:\\-]*?)([\w.-]+\.(?:m?[jt]sx?)):(\d{1,7}):(\d{1,7})/.exec(line);
    if (!m) continue;
    const fn = /^\s*at (?:async )?([\w$.<> ]{1,60}?) \(/.exec(line)?.[1] ?? /^\s*([\w$./<>]{1,60})@/.exec(line)?.[1] ?? '';
    // Eigene Dateien mit Pfad ab dem Projektordner, sonst nur der Dateiname
    const path = /(?:^|\/)((?:apps|packages|node_modules)\/[\w./@-]*)$/.exec(m[1])?.[1] ?? '';
    out.push({ fn, file: path + m[2], line: +m[3], col: +m[4] });
    if (out.length === MAX_FRAMES) break;
  }
  return out;
}

const showFrame = (f: Frame) => `${f.fn ? `${f.fn} · ` : ''}${f.file}:${f.line}:${f.col}`;

/** „Chrome 143 · Windows“ – gröber geht es nicht, ohne dass die Angabe beim Suchen eines Fehlers wertlos wird */
export function browserOf(ua: string | undefined): string {
  const s = (ua ?? '').slice(0, 400);
  const pick = (list: [string, RegExp][]) => {
    for (const [n, re] of list) {
      const m = re.exec(s);
      if (m) return m[1] ? `${n} ${m[1]}` : n;
    }
    return 'unbekannt';
  };
  const b = pick([['Edge', /\bEdg\/(\d{1,4})/], ['Opera', /\bOPR\/(\d{1,4})/], ['Firefox', /\bFirefox\/(\d{1,4})/], ['Chrome', /(?:\b|Headless)Chrome\/(\d{1,4})/], ['Safari', /\bVersion\/(\d{1,4}).*Safari/]]);
  const os = pick([['Android', /Android/], ['iOS', /iPhone|iPad/], ['Windows', /Windows/], ['macOS', /Mac OS X/], ['ChromeOS', /CrOS/], ['Linux', /Linux/]]);
  return `${b} · ${os}`;
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

export class ErrorLog {
  /** schon übersetzte Verläufe: Derselbe Fehler kommt meist von vielen Spielern */
  private known = new Map<string, Frame[]>();
  private queue: Promise<unknown> = Promise.resolve();
  private waiting = 0;

  constructor(
    private store: Store,
    /** Ordner mit den gebauten Dateien und ihren .map-Dateien */
    private assets?: string,
  ) {}

  /** Meldung aus einem Browser. Nichts daran ist vertrauenswürdig: Jeder kann sie schicken. */
  async client(body: unknown, userAgent: string | undefined): Promise<boolean> {
    const b = (body ?? {}) as Record<string, unknown>;
    const kind = CLIENT_KINDS.find((k) => k === b.kind);
    const message = scrub(str(b.message, 4000));
    if (!kind || !message) return false;
    const place = /^[a-z0-9_ -]{1,40}$/.exec(str(b.place, 60))?.[0] ?? '';
    const gpu = ['NVIDIA', 'AMD', 'Intel', 'Apple', 'Qualcomm', 'ARM'].find((g) => g === b.gpu);
    const frames = await this.resolve(parseStack(str(b.stack, 8000)));
    await this.save({ side: 'client', kind, message, place, version: /^[\w.-]{1,20}$/.exec(str(b.version, 20))?.[0] ?? '', browser: browserOf(userAgent) + (gpu ? ` · ${gpu}` : '') }, frames);
    return true;
  }

  /** Fehler des Servers; steht zusätzlich vollständig im Protokoll */
  async server(kind: string, e: unknown, place = ''): Promise<void> {
    console.error(`[${kind}]`, place, e);
    const err = e instanceof Error ? e : new Error(String(e));
    try {
      await this.save({ side: 'server', kind, message: scrub(`${err.name}: ${err.message}`), place, version: GAME.version, browser: null }, parseStack(err.stack ?? ''));
    } catch (x) {
      console.error('[fehler] nicht gespeichert:', x); // z. B. weil gerade die Datenbank fehlt
    }
  }

  private save(e: Omit<ErrorEntry, 'fp' | 'stack'>, frames: Frame[]) {
    // Gleich ist, was an derselben Stelle mit demselben Text passiert. Zahlen im Text und Zeilennummern zählen nicht mit,
    // sonst wäre jeder Fehler nach einer Aktualisierung ein neuer.
    const where = frames.slice(0, 3).map((f) => f.file);
    const fp = createHash('sha256').update(JSON.stringify([e.side, e.kind, e.message.replace(/\d+/g, '#'), where])).digest('hex').slice(0, 24);
    return this.store.saveError({ ...e, fp, stack: frames.map(showFrame).join('\n') });
  }

  private async resolve(frames: Frame[]): Promise<Frame[]> {
    if (!this.assets || !frames.length) return frames;
    const key = JSON.stringify(frames);
    const hit = this.known.get(key);
    if (hit) return hit;
    // Immer nur ein Thread; bei Andrang lieber unübersetzt speichern als den Rechner beschäftigen
    if (this.waiting >= 5) return frames;
    this.waiting++;
    const job = this.queue.then(() => this.translate(frames));
    this.queue = job.catch(() => {});
    try {
      const out = await job;
      if (this.known.size >= 200) this.known.delete(this.known.keys().next().value!);
      this.known.set(key, out);
      return out;
    } catch {
      return frames;
    } finally {
      this.waiting--;
    }
  }

  private translate(frames: Frame[]): Promise<Frame[]> {
    return new Promise((ok, fail) => {
      const w = new Worker(new URL('./mapstack.mjs', import.meta.url), { workerData: { dir: this.assets, frames }, execArgv: [] });
      const t = setTimeout(() => (fail(new Error('dauert zu lange')), void w.terminate()), 20_000);
      w.once('message', (r: (Frame | null)[]) => {
        clearTimeout(t);
        void w.terminate();
        ok(
          frames.map((f, i) => {
            const m = r[i];
            if (!m) return f;
            const file = m.file.replace(/^(?:\.\.?\/)+/, '');
            return { ...m, file: file.startsWith('src/') ? `apps/web/${file}` : file };
          }),
        );
      });
      w.once('error', (e) => (clearTimeout(t), fail(e)));
    });
  }
}

/** Eine Absage („Server voll“, „Nicht angemeldet“) ist kein Fehler */
export const isRefusal = (e: unknown) => e instanceof HttpError || (e instanceof Error && (e.constructor === Error || e.name === 'ServerError'));

/** Fehler in einem Raum (Colyseus: onUncaughtException), ohne die gewollten Absagen beim Beitreten */
export function roomError(log: ErrorLog, place: string, e: Error, method: string) {
  const cause = e.cause ?? e;
  if (['onCreate', 'onAuth', 'onJoin'].includes(method) && isRefusal(cause)) return;
  void log.server('raum', cause, `${place} ${method}`);
}

/**
 * Fehler außerhalb jeder Behandlung. Eine vergessene Promise beendet den Server nicht mehr; nach einer Ausnahme mitten in der
 * Ausführung ist sein Zustand unklar, dann schließt Colyseus die Räume und der Prozess startet neu (Docker bzw. pool.ts).
 */
export function watchProcess(log: () => ErrorLog, place: string) {
  process.on('unhandledRejection', (e) => void log().server('promise', e, place));
  process.prependListener('uncaughtException', (e) => void log().server('absturz', e, place));
}
