import { AddFriend } from '../Friends';
import { useState } from 'react';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { isFragMode } from '@strike/shared';
import { Button } from '../common';
import { SettingsScreen } from '../screens/SettingsScreen';
import { VoteMenu } from './Vote';
import { ReportButton } from './Report';
import { mutes } from '../../net/mutes';
import { FriendsHost } from '../../net/friends';

export function PauseMenu({ game }: { game: Game }) {
  const locked = useHud(game.hud, (s) => s.pointerLocked);
  const buy = useHud(game.hud, (s) => s.buyOpen || s.nadeMenu);
  const chat = useHud(game.hud, (s) => s.chatOpen);
  const result = useHud(game.hud, (s) => s.result);
  const loading = useHud(game.hud, (s) => s.loading);
  const mode = useHud(game.hud, (s) => s.mode);
  const ranked = useHud(game.hud, (s) => s.ranked);
  const offline = useHud(game.hud, (s) => s.offline);
  const team = useHud(game.hud, (s) => s.team);
  const server = useHud(game.hud, (s) => s.serverName || s.connLabel);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  // Eine Aufzeichnung hat ihre eigene Leiste
  if (locked || buy || chat || result || loading || game.conn.replay) return null;
  if (settingsOpen)
    return (
      <div className="pause settings-overlay">
        <SettingsScreen onBack={() => setSettingsOpen(false)} inGame />
      </div>
    );
  const isHost = game.conn instanceof FriendsHost;
  const roomId = (game.conn as { room?: { roomId: string } }).room?.roomId;
  const frag = isFragMode(mode);
  const canSwitch = mode === 'casual' || frag || (offline && mode !== 'zombie' && mode !== 'curfew' && mode !== 'shift' && mode !== 'practice');
  return (
    <div className="pause" data-testid="pause">
      <div className="pause-box">
        <h2>{server}</h2>
        {roomId && <div className="muted small">Server-ID: {roomId}</div>}
        <Button kind="primary" onClick={() => game.resume()} testId="resume">
          Weiterspielen (klicken)
        </Button>
        {canSwitch && (
          <div className="row-actions">
            <Button onClick={() => (game.chooseTeam(1), game.resume())} disabled={team === 1}>
              {frag ? 'Zu RAVEN' : 'Zu den Angreifern'}
            </Button>
            <Button onClick={() => (game.chooseTeam(2), game.resume())} disabled={team === 2}>
              {frag ? 'Zu AEGIS' : 'Zu den Verteidigern'}
            </Button>
          </div>
        )}
        <VoteMenu game={game} />
        <Players game={game} />
        <Button onClick={() => setSettingsOpen(true)}>Einstellungen</Button>
        {!confirmLeave ? (
          <Button kind="danger" onClick={() => (ranked || isHost ? setConfirmLeave(true) : void game.leave())} testId="leave">
            Match verlassen
          </Button>
        ) : (
          <div className="confirm">
            <p className="warn">
              {isHost
                ? 'Du bist Host: Wenn du gehst, endet das Spiel für alle Mitspieler.'
                : 'Ranked verlassen? Wenn du nicht innerhalb von 2 Minuten zurückkehrst, zählt das als Abbruch (Niederlage + Sperre).'}
            </p>
            <Button kind="danger" onClick={() => void game.leave()}>
              Trotzdem verlassen
            </Button>
            <Button onClick={() => setConfirmLeave(false)}>Abbrechen</Button>
          </div>
        )}
      </div>
    </div>
  );
}

const STATE_LABEL: Record<string, string> = {
  new: 'verbinde …',
  connecting: 'verbinde …',
  connected: 'verbunden',
  disconnected: 'unterbrochen',
  failed: 'keine Verbindung (Firewall/NAT)',
  closed: 'getrennt',
};

/** Andere Menschen im Match: stummschalten (Text und Sprache, gemerkt auf diesem Gerät), melden, Stand der Sprachverbindung */
export function Players({ game }: { game: Game }) {
  const v = useHud(game.hud, (s) => s.voice);
  const roster = useHud(game.hud, (s) => s.roster);
  const team = useHud(game.hud, (s) => s.team);
  const said = useHud(game.hud, (s) => s.chat);
  const [sent, setSent] = useState<ReadonlySet<number>>(new Set());
  const { names } = mutes.use();
  const others = roster.filter((r) => !r.bot && r.id !== game.youId).sort((a, b) => Number(b.team === team) - Number(a.team === team) || a.name.localeCompare(b.name));
  if (!others.length) return null;
  // Antwort des Servers auf eine Meldung („wurde gemeldet“)
  const answer = sent.size > 0 && [...said].reverse().find((c) => !c.from && /gemeldet|Meldung/.test(c.text));
  return (
    <div className="mates" data-testid="players">
      <div className="muted small">Mitspieler{v?.mode === 'off' && ' – Team-Voice ist ausgeschaltet (Einstellungen → Audio)'}</div>
      <div className="mates-list">
        {others.map((r) => {
          const peer = v?.mode !== 'off' ? v?.peers.find((p) => p.pid === r.id) : undefined;
          const muted = names.has(r.name.toLowerCase());
          return (
            <div key={r.id} className={`mate t${r.team}`}>
              <span className="who">
                {r.name}
                {peer && <span className={`state ${peer.state === 'failed' ? 'warn' : 'muted'}`}> Voice {STATE_LABEL[peer.state] ?? peer.state}</span>}
              </span>
              {game.conn.kind === 'online' && <AddFriend name={r.name} />}
              <button className="btn ghost small" onClick={() => mutes.toggle(r.name, !muted)} data-testid={`mute-${r.id}`} title="Text- und Sprachchat dieses Spielers">
                {muted ? 'Stumm aufheben' : 'Stummschalten'}
              </button>
              {game.canReport && <ReportButton game={game} pid={r.id} sent={sent.has(r.id)} onSent={() => setSent(new Set(sent).add(r.id))} />}
            </div>
          );
        })}
      </div>
      {answer && <div className={`small ${answer.kind === 'warn' ? 'warn' : ''}`} data-testid="report-info">{answer.text}</div>}
    </div>
  );
}
