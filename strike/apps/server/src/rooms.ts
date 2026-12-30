import { Server, type ServerOptions } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { GroupRoom } from './rooms/GroupRoom';
import { ArmsRaceRoom, CasualRoom, CurfewRoom, DeathmatchRoom, HubRoom, RankedRoom, ShiftRoom, ZombieRoom } from './rooms/MatchRoom';
import { QueueRoom } from './rooms/QueueRoom';
import { SocialRoom } from './rooms/SocialRoom';

/** Colyseus-Server mit allen Raumarten – gleich im Hauptprozess und in den Arbeitsprozessen */
export function roomServer(o: ServerOptions) {
  const transport = new WebSocketTransport({ pingInterval: 5000, pingMaxRetries: 3 });
  const server = new Server({ transport, greet: false, ...o });
  server.define('hub', HubRoom);
  server.define('casual', CasualRoom).filterBy(['mapId']);
  server.define('deathmatch', DeathmatchRoom).filterBy(['mapId']);
  server.define('armsrace', ArmsRaceRoom).filterBy(['mapId']);
  server.define('zombie', ZombieRoom);
  server.define('curfew', CurfewRoom);
  server.define('shift', ShiftRoom);
  server.define('ranked', RankedRoom);
  server.define('ranked_queue', QueueRoom);
  server.define('group', GroupRoom);
  server.define('social', SocialRoom);
  return { server, transport };
}
