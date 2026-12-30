import { useSyncExternalStore } from 'react';
import { CAST, PERSON } from '@strike/shared';
import { settings } from '../../settings';
import { audio } from './audio';
import { CAST_VOICE } from './castVoice.gen';
import { RAUSCHEN, type RauschenCue } from './rauschen';

/**
 * Gesprochenes von RAUSCHEN und den Leuten auf der Insel: immer nur eine Stimme zugleich, dazu der Untertitel.
 * Ohne Ton (stumm, Browser noch gesperrt, Aufnahme fehlt) steht der Text so lange da, wie man zum Lesen braucht.
 */
export interface Speech {
  id: number;
  /** 'rauschen' oder Kennung einer Person */
  who: string;
  text: string;
  /** Der Bildschirm zeigt den Text selbst (Laden, Ergebnis) */
  own?: boolean;
}
let now: Speech | null = null,
  n = 0,
  timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const show = (s: Speech | null) => {
  now = s;
  for (const l of listeners) l();
};

function speak(key: string, who: string, text: string, own?: boolean) {
  clearTimeout(timer);
  const id = ++n;
  show({ id, who, text, own });
  const end = (ms: number) => {
    if (now?.id !== id) return;
    clearTimeout(timer);
    timer = setTimeout(() => now?.id === id && show(null), ms);
  };
  end(1200 + text.length * 62);
  const cut = CAST_VOICE[key];
  // Sobald die Aufnahme läuft, richtet sich der Untertitel nach ihr
  if (cut) void audio.voice(cut, () => now?.id === id).then((s) => s && end(s * 1000 + 700));
}
export function hush() {
  clearTimeout(timer);
  audio.voiceStop();
  if (now) show(null);
}

/** Zuletzt gesendete Fassung je Anlass: nie zweimal dieselbe hintereinander, auch nicht nach einem Neustart */
const KEY = 'strike.rauschen';
const last: Record<string, number> = (() => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number> | null) ?? {};
  } catch {
    return {};
  }
})();

/** RAUSCHEN sagt etwas; aus den Einstellungen abschaltbar. Liefert den Text. */
export function rauschen(cue: RauschenCue, own?: boolean): string | null {
  if (!settings.get().radioHost) return null;
  const l: readonly string[] = RAUSCHEN[cue];
  let i = Math.floor(Math.random() * l.length);
  if (l.length > 1 && i === last[cue]) i = (i + 1) % l.length;
  last[cue] = i;
  try {
    localStorage.setItem(KEY, JSON.stringify(last));
  } catch {
    /* kein Speicher: gilt für diese Sitzung */
  }
  speak(`r_${cue}_${i}`, 'rauschen', l[i], own);
  return l[i];
}
/** Begrüßung einer Person; der Reihe nach */
export function greet(who: string): string {
  const p = PERSON[who] ?? CAST[0],
    i = ((last[who] ?? -1) + 1) % p.hello.length;
  last[who] = i;
  speak(`${p.id}_${i}`, p.id, p.hello[i]);
  return p.hello[i];
}
export const speaking = () => now;
export const useSpeech = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), speaking);
export const speakerName = (who: string) => PERSON[who]?.name ?? 'RAUSCHEN';
