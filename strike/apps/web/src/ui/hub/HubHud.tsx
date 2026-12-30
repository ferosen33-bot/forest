import type { ReactNode } from 'react';
import { EMOTES, EMOTE_NAMES } from '@strike/shared';
import type { Game } from '../../game/Game';
import type { HubRun, HubView } from '../../game/hubPlay';
import { useHud } from '../../game/hudStore';
import { keyLabel } from '../../settings';
import { useSettings } from '../../settings';
import { Wordmark } from '../brand';
import { useFriendCount } from '../Friends';
import { Chat, ConnBanner, LoadBar, PerfNet, useTicker } from '../hud/Hud';
import { Minimap } from '../hud/Minimap';
import { IdleWarning } from '../hud/Vote';

export const cssColor = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const fmtRun = (t: number) => `${t.toFixed(2).replace('.', ',')} s`;

/** Anzeigen beim Herumlaufen auf der Basis: Station vor einem, Gesten, Sprungstrecke, Chat */
export function HubHud({ game, children }: { game: Game; children?: ReactNode }) {
  const hub = useHud(game.hud, (s) => s.hub);
  const mates = useFriendCount();
  const loading = useHud(game.hud, (s) => s.loading);
  const menu = useHud(game.hud, (s) => s.menuOpen);
  const chat = useHud(game.hud, (s) => s.chatOpen);
  const locked = useHud(game.hud, (s) => s.pointerLocked);
  const free = hub && !loading && !hub.open && !menu;
  return (
    <div className="hud hub-hud" data-testid="hub">
      {loading && (
        <div className="loading hub-loading" data-testid="loading">
          <Wordmark big />
          <LoadBar game={game} />
          <div>SIGNAL BAY wird geladen …</div>
        </div>
      )}
      {free && (
        <>
          <div className="tl">
            <Minimap game={game} />
            <div className="hub-people" data-testid="hub-people">
              {hub.people === 1 ? 'Du bist gerade allein auf der Insel' : `${hub.people} Spieler auf der Insel`}
              {(mates.online > 0 || mates.asks > 0) && <b>{mates.asks > 0 ? `${mates.asks} neue ${mates.asks === 1 ? 'Freundschaftsanfrage' : 'Freundschaftsanfragen'}` : `${mates.online} ${mates.online === 1 ? 'Freund' : 'Freunde'} online`}</b>}
            </div>
          </div>
          {hub.emotes ? <Emotes /> : <Prompt hub={hub} />}
          {hub.run && <Run run={hub.run} best={hub.best} />}
          {!locked && !chat && (
            <div className="hub-click" data-testid="hub-click">
              Klicke, um weiterzulaufen
            </div>
          )}
          <Keys />
        </>
      )}
      <Chat game={game} />
      <IdleWarning game={game} />
      <PerfNet game={game} />
      <ConnBanner game={game} />
      {children}
    </div>
  );
}

/** Station, vor der man steht */
function Prompt({ hub }: { hub: HubView }) {
  const keys = useSettings().keys;
  const s = hub.at;
  if (!s) return null;
  return (
    <div className="hub-prompt" key={s.id} style={{ ['--c' as string]: cssColor(s.color) }} data-testid="hub-prompt">
      <kbd>{keyLabel(keys.use)}</kbd>
      <div>
        <b>{s.name}</b>
        <span>{s.hint}</span>
        {s.gate && <small>oder einfach durch das Tor gehen</small>}
      </div>
    </div>
  );
}

function Emotes() {
  const keys = useSettings().keys;
  return (
    <div className="hub-emotes" data-testid="hub-emotes">
      <h3>Gesten</h3>
      <ol>
        {EMOTES.map((id, i) => (
          <li key={id}>
            <kbd>{i + 1}</kbd> {EMOTE_NAMES[id]}
          </li>
        ))}
      </ol>
      <p>{keyLabel(keys.radio)} schließt</p>
    </div>
  );
}

function Run({ run, best }: { run: HubRun; best: number | null }) {
  const now = useTicker(60);
  const t = run.done ?? Math.max(0, now - run.t0);
  return (
    <div className={`hub-run ${run.done !== null ? 'done' : ''}`} data-testid="hub-run">
      <small>Sprungstrecke {run.done !== null ? 'geschafft' : `· Tor ${run.k + 1} von ${run.of}`}</small>
      <b>{fmtRun(t)}</b>
      {best !== null && <small>{run.done !== null && run.done <= best ? 'Neue Bestzeit!' : `Bestzeit ${fmtRun(best)}`}</small>}
    </div>
  );
}

function Keys() {
  const k = useSettings().keys;
  return (
    <div className="keyhint">
      {[
        [keyLabel(k.map), 'Karte und Schnellwahl'],
        [keyLabel(k.radio), 'Gesten'],
        [keyLabel(k.chat), 'Chat'],
        ['Mausrad', 'Kamera'],
      ].map(([a, b]) => (
        <span key={b}>
          <kbd>{a}</kbd> {b}
        </span>
      ))}
    </div>
  );
}
