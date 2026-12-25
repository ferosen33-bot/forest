import { useEffect, useRef, useState } from 'react';
import { prefetchMap } from '../game/prefetch';

/**
 * Gewählte Map eines Menüs; ihre Dateien werden schon geladen, während die Auswahl noch offen ist. `now` = auch die
 * Vorgabe sofort laden, sonst erst nach einer Wahl. Kurz warten: Wer durchblättert, lädt nicht jede Map.
 */
export function usePrefetchedMap(initial: string, now = true) {
  const [map, setMap] = useState(initial), first = useRef(true);
  useEffect(() => {
    if (first.current && !now) return void (first.current = false);
    first.current = false;
    const t = setTimeout(() => void prefetchMap(map), 350);
    return () => clearTimeout(t);
  }, [map, now]);
  return [map, setMap] as const;
}
