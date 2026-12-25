import { useState } from 'react';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { isFragMode } from '@strike/shared';
import { Button } from '../common';
import { SettingsScreen } from '../screens/SettingsScreen';
import { VoteMenu } from './Vote';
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
  const canSwitch = mode === 'casual' || frag || (offline && mode !== 'zombie' && mode !== 'practice');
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
        <VoiceMates game={game} />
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

/** Teamkameraden im Sprachchat: Verbindungsstatus und Stummschalten. */
function VoiceMates({ game }: { game: Game }) {
  const v = useHud(game.hud, (s) => s.voice);
  const roster = useHud(game.hud, (s) => s.roster);
  if (!game.voice || !v) return null;
  if (v.mode === 'off') return <div className="muted small">Team-Voice ist ausgeschaltet (Einstellungen → Audio).</div>;
  const name = (pid: number) => roster.find((r) => r.id === pid)?.name ?? `#${pid}`;
  return (
    <div className="voice-mates" data-testid="voice-mates">
      <div className="muted small">Team-Voice{v.peers.length ? '' : ': keine menschlichen Teamkameraden verbunden'}</div>
      {v.peers.map((p) => (
        <div key={p.pid} className="voice-mate">
          <span>
            {name(p.pid)} <span className={`state ${p.state === 'failed' ? 'warn' : 'muted'}`}>{STATE_LABEL[p.state] ?? p.state}</span>
          </span>
          <Button onClick={() => game.voice?.mute(p.pid, !p.muted)} testId={`voice-mute-${p.pid}`}>
            {p.muted ? 'Stumm aufheben' : 'Stummschalten'}
          </Button>
        </div>
      ))}
    </div>
  );
}
