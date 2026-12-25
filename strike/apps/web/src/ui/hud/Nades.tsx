import { useEffect } from 'react';
import { WEAPON_BY_ID, type NadeSpot } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { NADE_COLOR, NADE_SHORT } from '../../game/render/nadeOverlay';
import { keyLabel } from '../../settings';
import { useSettings } from '../screens/LoadoutScreen';
import { WeaponIcon } from '../icons';

const m = (v: number) => v.toFixed(1).replace('.', ',');

/** Granatenübung: was man in der Hand hat, wie man von hier wirft und wo der letzte Wurf landete */
export function NadePanel({ game }: { game: Game }) {
  const n = useHud(game.hud, (s) => s.nade);
  const keys = useSettings().keys;
  if (!n) return null;
  const { held, near, last } = n;
  return (
    <div className="nades" data-testid="nades">
      <h3>Granatenübung</h3>
      {held ? (
        <p>
          <WeaponIcon id={held} h={20} /> <b>{WEAPON_BY_ID[held].name}</b>
          <br />
          Links gedrückt: Flugbahn weit, rechts: kurz. Loslassen wirft.
        </p>
      ) : (
        <p>
          <kbd>{keyLabel(keys.slot4)}</kbd> nimmt eine Granate in die Hand.
        </p>
      )}
      {near && (
        <p className="near" style={{ borderColor: NADE_COLOR[near.kind] }} data-testid="nade-near">
          <b>Wurfstelle {near.id}</b>
          <br />
          {held === near.kind ? `Fadenkreuz auf den Kreis, dann ${near.lob ? 'Rechtsklick' : 'Linksklick'}.` : `Von hier wirft man die ${WEAPON_BY_ID[near.kind].name}: ${keyLabel(keys.slot4)} wechselt.`}
        </p>
      )}
      {last && (
        <p data-testid="nade-last">
          Letzter Wurf: {NADE_SHORT[last.kind]}, {m(last.dist)} m weit
          {last.spot && (
            <>
              <br />
              <b className={last.miss < 1.5 ? 'ok' : last.miss < 4 ? 'near-miss' : 'off'}>
                {last.miss < 0.5 ? 'Genau' : `${m(last.miss)} m neben`} {last.miss < 0.5 ? 'im' : 'dem'} Ziel von {last.spot}
              </b>
            </>
          )}
        </p>
      )}
      {!n.spots && <p className="muted">Wurfstellen werden gesucht …</p>}
    </div>
  );
}

/** Liste aller Wurfstellen; ein Klick stellt den Spieler dorthin */
export function NadeMenu({ game }: { game: Game }) {
  const spots = useHud(game.hud, (s) => s.nade?.spots ?? null);
  const near = useHud(game.hud, (s) => s.nade?.near?.id);
  const keys = useSettings().keys;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.repeat || e.code !== keys.nadeMenu) return;
      e.preventDefault();
      e.stopPropagation();
      game.closeNades();
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [game, keys.nadeMenu]);

  const sites = [...new Set(spots?.map((o) => o.site))];
  // je Platz nach dem Ort gruppiert, von dem aus geworfen wird
  const groups = (site: string) => {
    const by = new Map<string, NadeSpot[]>();
    for (const o of spots ?? []) if (o.site === site) by.set(o.fromName, [...(by.get(o.fromName) ?? []), o]);
    return [...by];
  };
  return (
    <div className="buy-menu nade-menu" data-testid="nade-menu" onContextMenu={(e) => e.preventDefault()}>
      <div className="buy-head">
        <h2>Wurfstellen</h2>
        <div className="muted">Von hier werfen die Bots. Ein Klick stellt dich dorthin, die Granate schon in der Hand.</div>
        <button className="close" onClick={() => game.closeNades()}>
          Schließen ({keyLabel(keys.nadeMenu)})
        </button>
      </div>
      {!spots && <p className="muted">Wurfstellen werden gesucht …</p>}
      <div className="nade-cols">
        {sites.map((site) => (
          <section key={site}>
            <h3>Bombenplatz {site}</h3>
            {groups(site).map(([from, list]) => (
              <div className="nade-from" key={from}>
                <span>{from}</span>
                <div>
                  {list.map((o) => (
                    <button key={o.id} className={near === o.id ? 'here' : ''} style={{ borderColor: NADE_COLOR[o.kind] }} onClick={() => game.nadeGo(o.id)} data-testid={`nade-${o.id}`}>
                      <WeaponIcon id={o.kind} h={22} />
                      <b>{o.id}</b>
                      <small>{Math.round(Math.hypot(o.land.x - o.from.x, o.land.z - o.from.z))} m</small>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
