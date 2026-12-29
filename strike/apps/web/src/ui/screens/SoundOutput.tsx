import { useEffect, useRef, useState } from 'react';
import { audio } from '../../game/audio/audio';
import type { OutputMode } from '../../game/audio/spatial';
import type { Settings } from '../../settings';
import { Button, Select, Toggle } from '../common';

const MODE: Record<OutputMode, string> = {
  headphones: 'Kopfhörer, 3D rundherum',
  stereo: 'zwei Boxen',
  '5.1': '5.1 Surround (6 Kanäle)',
  '7.1': '7.1 Surround (8 Kanäle)',
};

/** Einstellungen → Audio: Ausgabeart, Klangbild und ein Klangtest, der zeigt, ob jeder Lautsprecher stimmt */
export function SoundOutput({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  const [spot, setSpot] = useState<string | null>(null);
  const [out, setOut] = useState(audio.output);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    audio.ensure();
    setOut(audio.output);
    // Kopfhörer eingesteckt, Gerät gewechselt
    const t = setInterval(() => setOut(audio.output), 1000);
    return () => {
      clearInterval(t);
      stop.current?.();
    };
  }, [s.audioOutput]);
  const run = () => {
    if (stop.current) {
      stop.current();
      stop.current = null;
      return;
    }
    stop.current = audio.test((n) => {
      setSpot(n);
      if (n === null) stop.current = null;
    });
  };
  const few = s.audioOutput === 'surround' && out && out.channels < 6;
  return (
    <>
      <Select
        label="Ausgabe"
        value={s.audioOutput}
        options={[
          { value: 'auto', label: 'Automatisch (Surround, wenn vorhanden)' },
          { value: 'headphones', label: 'Kopfhörer (3D)' },
          { value: 'stereo', label: 'Zwei Boxen (Stereo)' },
          { value: 'surround', label: 'Surround (5.1 / 7.1)' },
        ]}
        onChange={(v) => set({ audioOutput: v })}
      />
      <Select
        label="Klangbild"
        value={s.audioStyle}
        options={[
          { value: 'natural', label: 'Ausgewogen' },
          { value: 'tactical', label: 'Taktisch (Schritte deutlicher)' },
          { value: 'cinema', label: 'Kino (mehr Bass und Echo)' },
          { value: 'night', label: 'Nacht (leise Knalle, hörbare Schritte)' },
        ]}
        onChange={(v) => set({ audioStyle: v })}
      />
      {out?.mode === '7.1' && <Toggle label="Seiten- und Rücklautsprecher tauschen" value={s.audioSwapRear} onChange={(v) => set({ audioSwapRear: v })} />}
      <div className="row">
        <span>Klangtest</span>
        <span className="sound-test">
          {spot && <b data-testid="sound-spot">{spot}</b>}
          <Button kind="ghost" onClick={run}>
            {spot ? 'Stopp' : 'Einmal rundherum'}
          </Button>
        </span>
      </div>
      {out && (
        <p className="hint" data-testid="sound-output">
          Gerade aktiv: {MODE[out.mode]}, {Math.round(out.rate / 100) / 10} kHz. {few ? `Dein Ausgabegerät meldet nur ${out.channels} Kanäle. Stelle es in Windows unter „Sound“ auf 5.1 oder 7.1.` : out.mode === 'headphones' ? 'Mit Kopfhörern hörst du auch hinten und oben.' : ''}
        </p>
      )}
    </>
  );
}
