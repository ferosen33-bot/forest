import { useEffect } from 'react';
import { NADE_NAME_MAX, WEAPON_BY_ID, type NadeSpot, type NadeStance } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { NADE_COLOR, NADE_SHORT } from '../../game/render/nadeOverlay';
import { keyLabel } from '../../settings';
import { useSettings } from '../screens/LoadoutScreen';
import { WeaponIcon } from '../icons';

const m = (v: number) => v.toFixed(1).replace('.', ',');
const STANCE: Record<NadeStance, string> = { 0: '', 1: 'im Lauf', 2: 'im Sprung', 3: 'geduckt' };
/** „im Sprung mit Linksklick werfen“ */
const how = (o: NadeSpot) => `${o.stance ? `${STANCE[o.stance]} mit ` : ''}${o.lob ? 'Rechtsklick' : 'Linksklick'}`;

/** Granatenübung: was man in der Hand hat, wie man von hier wirft und wo der letzte Wurf landete */
export function NadePanel({ game }: { game: Game }) {
  const n = useHud(game.hud, (s) => s.nade);
  const keys = useSettings().keys;
  if (!n) return null;
  const { held, near, last, friend } = n;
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
          <b>
            Wurfstelle {near.id}
            {near.name && `: ${near.name}`}
          </b>
          <br />
          {held === near.kind ? `Fadenkreuz auf den Kreis, dann ${how(near)}.` : `Von hier wirft man die ${WEAPON_BY_ID[near.kind].name}: ${keyLabel(keys.slot4)} wechselt.`}
        </p>
      )}
      {last && (
        <p data-testid="nade-last">
          Letzter Wurf: {NADE_SHORT[last.kind]}
          {last.stance > 0 && ` ${STANCE[last.stance]}`}, {m(last.dist)} m weit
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
      {last && n.canSave && !n.note && (
        <p>
          <kbd>{keyLabel(keys.nadeSave)}</kbd> speichert diesen Wurf.
        </p>
      )}
      {n.note && (
        <p className="ok" data-testid="nade-note">
          {n.note}
        </p>
      )}
      {friend && (
        <p style={{ color: NADE_COLOR[friend.kind] }} data-testid="nade-friend">
          {friend.name} wirft {NADE_SHORT[friend.kind]}, {m(friend.dist)} m weit
        </p>
      )}
      {n.searching && <p className="muted">Wurfstellen werden gesucht …</p>}
    </div>
  );
}

/** Schaltfläche einer Wurfstelle: ein Klick stellt den Spieler dorthin */
function Spot({ o, here, game }: { o: NadeSpot; here: boolean; game: Game }) {
  return (
    <button className={here ? 'spot here' : 'spot'} style={{ borderColor: NADE_COLOR[o.kind] }} onClick={() => game.nadeGo(o.id)} data-testid={`nade-${o.id}`} title={`${o.fromName} → ${o.toName}`}>
      <WeaponIcon id={o.kind} h={22} />
      <b>{o.id}</b>
      <small>{Math.round(Math.hypot(o.land.x - o.from.x, o.land.z - o.from.z))} m</small>
    </button>
  );
}

/** Liste aller Wurfstellen: eigene, von Freunden geteilte und die der Bots */
export function NadeMenu({ game }: { game: Game }) {
  const spots = useHud(game.hud, (s) => s.nade?.spots);
  const searching = useHud(game.hud, (s) => s.nade?.searching ?? true);
  const canShare = useHud(game.hud, (s) => s.nade?.canShare ?? false);
  const note = useHud(game.hud, (s) => s.nade?.note);
  const near = useHud(game.hud, (s) => s.nade?.near?.id);
  const keys = useSettings().keys;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      // Im Namensfeld ist die Taste ein Buchstabe
      if (e.repeat || e.code !== keys.nadeMenu || e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      e.stopPropagation();
      game.closeNades();
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [game, keys.nadeMenu]);

  const own = spots?.filter((o) => o.id[0] === 'E') ?? [],
    friends = spots?.filter((o) => o.by) ?? [];
  const sites = [...new Set(spots?.flatMap((o) => o.site || []))];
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
        <div className="muted">Ein Klick stellt dich an die Stelle, die Granate schon in der Hand.</div>
        <button className="close" onClick={() => game.closeNades()}>
          Schließen ({keyLabel(keys.nadeMenu)})
        </button>
      </div>
      {note && <p className="nade-note">{note}</p>}
      <div className="nade-cols">
        <section data-testid="nade-own">
          <h3>Eigene</h3>
          {!own.length && (
            <p className="muted">
              Noch keine. Wirf eine Granate und drücke <kbd>{keyLabel(keys.nadeSave)}</kbd>: Der Wurf bleibt für diese Map auf diesem Gerät gespeichert.
            </p>
          )}
          {own.map((o) => (
            <div className="nade-own" key={o.id}>
              <Spot o={o} here={near === o.id} game={game} />
              <input
                defaultValue={o.name}
                maxLength={NADE_NAME_MAX}
                aria-label={`Name von ${o.id}`}
                data-testid={`nade-name-${o.id}`}
                onBlur={(e) => (e.target.value.trim() ? game.nadeRename(o.id, e.target.value) : (e.target.value = o.name ?? ''))}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
              />
              {canShare && (
                <button onClick={() => game.nadeShare(o.id)} data-testid={`nade-share-${o.id}`}>
                  Teilen
                </button>
              )}
              <button onClick={() => game.nadeRemove(o.id)} aria-label={`${o.id} löschen`} data-testid={`nade-del-${o.id}`}>
                Löschen
              </button>
            </div>
          ))}
        </section>
        {friends.length > 0 && (
          <section data-testid="nade-friends">
            <h3>Von Freunden</h3>
            {friends.map((o) => (
              <div className="nade-own" key={o.id}>
                <Spot o={o} here={near === o.id} game={game} />
                <span>
                  {o.name || o.toName} <small className="muted">von {o.by}</small>
                </span>
                <button onClick={() => game.nadeKeep(o.id)} data-testid={`nade-keep-${o.id}`}>
                  Übernehmen
                </button>
              </div>
            ))}
          </section>
        )}
      </div>
      <h3 className="nade-bots">Von hier werfen die Bots</h3>
      {searching && <p className="muted">Wurfstellen werden gesucht …</p>}
      <div className="nade-cols">
        {sites.map((site) => (
          <section key={site}>
            <h3>Bombenplatz {site}</h3>
            {groups(site).map(([from, list]) => (
              <div className="nade-from" key={from}>
                <span>{from}</span>
                <div>
                  {list.map((o) => (
                    <Spot key={o.id} o={o} here={near === o.id} game={game} />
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
