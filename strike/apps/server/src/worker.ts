import { IncomingMessage, type Server as HttpServer } from 'node:http';
import type { Socket } from 'node:net';
import { matchMaker } from '@colyseus/core';
import { initContext } from './ctx';
import { Caller, ReportedMatches, remoteDriver, remotePresence, remoteStore, type ToMain, type ToWorker } from './ipc';
import { watchProcess } from './errors';
import { ProcessUsage } from './metrics';
import { roomServer } from './rooms';
import { voiceLimiter } from './voice';
import { warmUp } from './warmup';

/** Arbeitsprozess: führt nur Matches aus. Gestartet von pool.ts; Anmeldung, Datenbank und Raumliste liegen im Hauptprozess. */
const send = (m: ToMain) => void (process.connected && process.send!(m));
const caller = new Caller(send);
const presence = remotePresence(caller, send);
const usage = new ProcessUsage();
let http: HttpServer | null = null;
let ctx: ReturnType<typeof initContext>;

async function start(m: Extract<ToWorker, { t: 'init' }>) {
  ctx = initContext(remoteStore(m.storeKind, caller), { ...m.context, activeMatches: new ReportedMatches(send) });
  const { server, transport } = roomServer({ presence, driver: remoteDriver(caller) });
  watchProcess(() => ctx.errors, 'arbeitsprozess');
  setInterval(() => (voiceLimiter.prune(), ctx.chatLimiter.prune()), 60_000).unref();
  warmUp();
  // Spieler kommen über den Hauptprozess herein; der eigene Port ist nur von dieser Maschine aus erreichbar und wird nicht benutzt
  await server.listen(0, '127.0.0.1');
  http = transport.server as HttpServer;
  let last = performance.eventLoopUtilization();
  setInterval(() => {
    const now = performance.eventLoopUtilization();
    send({ t: 'load', load: performance.eventLoopUtilization(now, last).utilization });
    last = now;
  }, 1000).unref();
  send({ t: 'ready', processId: matchMaker.processId });
}

process.on('message', (m: ToWorker, socket?: Socket) => {
  switch (m.t) {
    case 'init':
      start(m).catch((e) => {
        console.error('[worker] Start fehlgeschlagen:', e);
        process.exit(1);
      });
      return;
    case 'context':
      Object.assign(ctx, m.patch);
      return;
    case 'reply':
      return caller.reply(m);
    case 'event':
      return presence.deliver(m.topic, m.data);
    case 'metrics':
      send({ t: 'metrics', id: m.id, data: { rooms: ctx.metrics.snapshot(), ...usage.read(m.reset) } });
      if (m.reset) ctx.metrics.reset();
      return;
    case 'socket': {
      if (!socket) return; // schon wieder getrennt
      const req = new IncomingMessage(socket);
      Object.assign(req, { method: m.req.method, url: m.req.url, headers: m.req.headers });
      http!.emit('upgrade', req, socket, Buffer.from(m.head));
    }
  }
});

// Ohne Hauptprozess gibt es weder Datenbank noch neue Spieler
process.on('disconnect', () => process.exit(1));
