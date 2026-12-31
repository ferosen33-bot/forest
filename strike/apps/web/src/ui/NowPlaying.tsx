import { useEffect, useState, useSyncExternalStore } from 'react';
import { WORLD } from '@strike/shared';
import { audio } from '../game/audio/audio';
import { useSettings } from '../settings';
import { Meter } from './Speech';

/** Welches Stück gerade läuft: kurz nach jedem Wechsel, auf dem Titelbild dauerhaft */
export function NowPlaying({ stay }: { stay?: boolean }) {
  const now = useSyncExternalStore(audio.music.subscribe, audio.music.now);
  const on = useSettings().musicVolume > 0;
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    setSeen(false);
    if (stay || !now) return;
    const t = setTimeout(() => setSeen(true), 9000);
    return () => clearTimeout(t);
  }, [now, stay]);
  if (!now || !on || seen) return null;
  return (
    <div className="now-playing" key={now.id} data-testid="now-playing">
      <Meter on />
      <div>
        <small>{now.from === 'bar' ? 'Harbor Bar · Jukebox' : now.from === 'radio' ? WORLD.freq : 'Now playing'}</small>
        <b>{now.piece.title}</b>
        <span>{now.piece.artist}</span>
      </div>
    </div>
  );
}
