import { WORLD } from '@strike/shared';
import { speakerName, useSpeech } from '../game/audio/speech';
import { Portrait } from './PlayerCard';

/** Pegelanzeige des Senders; bewegt sich nur, solange gesprochen wird */
export function Meter({ on }: { on: boolean }) {
  return (
    <span className={`meter ${on ? 'on' : ''}`} aria-hidden>
      {Array.from({ length: 5 }, (_, i) => (
        <i key={i} style={{ animationDelay: `${i * -0.17}s` }} />
      ))}
    </span>
  );
}

/** Zeile von RAUSCHEN auf Lade- und Ergebnisbildschirm */
export function OnAir({ text }: { text: string }) {
  const s = useSpeech();
  return (
    <p className="on-air" data-testid="on-air">
      <Meter on={s?.text === text} />
      <b>{WORLD.freq}</b>
      <span>„{text}“</span>
    </p>
  );
}

/** Untertitel zu allem, was gerade gesprochen wird */
export function SpeechBar() {
  const s = useSpeech();
  if (!s || s.own) return null;
  const host = s.who === 'rauschen';
  return (
    <div className={`speech ${host ? 'host' : ''}`} key={s.id} role="status" data-testid="speech">
      {host ? (
        <span className="speech-dial">
          <Meter on />
          {WORLD.freq}
        </span>
      ) : (
        <Portrait who={s.who} />
      )}
      <div>
        <b>{speakerName(s.who)}</b>
        <span>{s.text}</span>
      </div>
    </div>
  );
}
