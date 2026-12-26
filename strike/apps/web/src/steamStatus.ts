import { useEffect } from 'react';
import { achieved } from '@strike/shared';
import { useCareers } from './career';
import { desktop } from './desktop';
import { group } from './net/group';
import { place } from './net/place';

/** Steam-Fassung: Erfolge melden und Freunden zeigen, was man gerade tut */
export function useSteam(menu: string) {
  const doing = place.use().match || menu || 'Im Match';
  const { local, server } = useCareers();
  const party = group.use().state;
  const code = party && party.members.length < 5 ? party.code : '';
  useEffect(() => {
    if (desktop?.steam) desktop.achieve([...new Set([...achieved(local), ...(server ? achieved(server) : [])])]);
  }, [local, server]);
  useEffect(() => {
    if (desktop?.steam) desktop.presence(doing, code);
  }, [doing, code]);
}
