import { islandDay, islandHour } from '@strike/shared';

/** Uhr der Insel im Browser: Weltzeit plus Verschiebung (Prüfbilder stellen damit eine Uhrzeit ein) */
export const islandClock = {
  offset: 0,
  now: () => Date.now() + islandClock.offset,
  hour: () => islandHour(islandClock.now()),
  day: () => islandDay(islandClock.now()),
};
