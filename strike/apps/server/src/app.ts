import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import express, { type NextFunction, type Request, type Response } from 'express';
import { BOMB_MAPS, GAME, MAPS, RATING, ZOMBIE_MAPS, rankFor, rankInfo } from '@strike/shared';
import { HttpError, RateLimiter, publicUser } from './auth';
import { initContext, type ServerContext } from './ctx';
import { CasualRoom, RankedRoom, ZombieRoom, type ServerMeta } from './rooms/MatchRoom';
import { QueueRoom } from './rooms/QueueRoom';
import type { Store, User } from './store';

export interface GameServerOptions {
  store: Store;
  context?: Partial<ServerContext>;
  /** Pfad zum gebauten Web-Client (wird statisch ausgeliefert, optional). */
  webDist?: string;
  corsOrigins?: string[];
  trustProxy?: boolean;
  logRequests?: boolean;
  /** Anmeldeversuche pro IP (Burst) – Standard 10, danach 1 alle 6 s. */
  authBurst?: number;
  /** GET /api/metrics (Tick-Zeiten je Raum, Prozess-CPU/Speicher) freischalten – nur für Lasttests/Betrieb intern. */
  metrics?: boolean;
}

const mapName = (id: string) => MAPS.find((m) => m.id === id)?.name ?? id;

type Handler = (req: Request, res: Response) => Promise<unknown>;

export function createGameServer(o: GameServerOptions) {
  const ctx = initContext(o.store, o.context);
  const authLimit = new RateLimiter(o.authBurst ?? 10, 10 / 60); // 10 Versuche, dann 1 / 6 s
  const apiLimit = new RateLimiter(60, 10);

  const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
  const ip = (req: Request) => req.ip ?? req.socket.remoteAddress ?? 'unknown';
  const bearer = (req: Request) => {
    const h = req.headers.authorization;
    return h && h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  };
  async function requireUser(req: Request): Promise<User> {
    const u = await ctx.auth.userFromToken(bearer(req));
    if (!u) throw new HttpError(401, 'Nicht angemeldet');
    return u;
  }

  const server = new Server({
    transport: new WebSocketTransport({ pingInterval: 5000, pingMaxRetries: 3 }),
    greet: false,
    express: (app) => {
      if (o.trustProxy) app.set('trust proxy', 1);
      app.disable('x-powered-by');
      app.use((req, res, next) => {
        const origin = req.headers.origin;
        const allowed = o.corsOrigins?.length ? o.corsOrigins : null;
        if (origin && (!allowed || allowed.includes(origin))) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Vary', 'Origin');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        }
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        if (req.method === 'OPTIONS') {
          res.status(204).end();
          return;
        }
        next();
      });
      app.use('/api', express.json({ limit: '8kb' }));
      app.use('/api', (req, res, next) => {
        if (!apiLimit.take(ip(req))) {
          res.status(429).json({ error: 'Zu viele Anfragen' });
          return;
        }
        if (o.logRequests) console.log(req.method, req.path);
        next();
      });
      app.use('/api/auth', (req, res, next) => {
        if (req.method === 'POST' && req.path !== '/logout' && !authLimit.take(ip(req))) {
          res.status(429).json({ error: 'Zu viele Anmeldeversuche – bitte kurz warten' });
          return;
        }
        next();
      });

      app.get('/api/health', (_req, res) => {
        res.json({ ok: true, store: ctx.store.kind, version: GAME.version });
      });
      if (o.metrics) {
        let cpu0 = process.cpuUsage();
        let t0 = performance.now();
        app.get('/api/metrics', (req, res) => {
          res.setHeader('Cache-Control', 'no-store');
          const now = performance.now();
          const cpu = process.cpuUsage(cpu0);
          const wall = Math.max(1, now - t0);
          const body = {
            rooms: ctx.metrics.snapshot(),
            budgetMs: ctx.metrics.budgetMs,
            /** CPU-Anteil des Prozesses seit Start bzw. letztem Reset (1 = ein Kern voll) */
            cpu: +((cpu.user + cpu.system) / 1000 / wall).toFixed(3),
            rssMb: Math.round(process.memoryUsage().rss / 2 ** 20),
            heapMb: Math.round(process.memoryUsage().heapUsed / 2 ** 20),
          };
          if (req.query.reset === '1') {
            ctx.metrics.reset();
            cpu0 = process.cpuUsage();
            t0 = now;
          }
          res.json(body);
        });
      }
      app.get('/api/ping', (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.json({ t: Date.now() });
      });
      app.get('/api/config', (_req, res) => {
        res.json({
          name: GAME.name,
          version: GAME.version,
          tickRate: GAME.tickRate,
          rankedTeamSize: ctx.rankedTeamSize,
          bombMaps: BOMB_MAPS.map((id) => ({ id, name: mapName(id) })),
          zombieMaps: ZOMBIE_MAPS.map((id) => ({ id, name: mapName(id) })),
          store: ctx.store.kind,
        });
      });

      app.post(
        '/api/auth/guest',
        wrap(async (req, res) => res.json(await ctx.auth.guest(req.body?.name))),
      );
      app.post(
        '/api/auth/register',
        wrap(async (req, res) => res.json(await ctx.auth.register(req.body?.name, req.body?.password))),
      );
      app.post(
        '/api/auth/login',
        wrap(async (req, res) => res.json(await ctx.auth.login(req.body?.name, req.body?.password))),
      );
      app.post(
        '/api/auth/logout',
        wrap(async (req, res) => {
          const t = bearer(req);
          if (t) await ctx.auth.logout(t);
          res.json({ ok: true });
        }),
      );
      app.get(
        '/api/me',
        wrap(async (req, res) => {
          const u = await requireUser(req);
          const pen = await ctx.store.getPenalty(u.id);
          const active = ctx.activeMatches.get(u.id) ?? null;
          res.json({
            user: publicUser(u),
            rank: u.guest ? null : rankFor(u.mmr, u.rankedMatches),
            // Fortschritt innerhalb der Unterstufe (0..1) und nächster Rang – kein exakter MMR-Wert
            rankProgress: u.guest || u.rankedMatches < RATING.placementMatches ? null : rankInfo(u.mmr, u.rankedMatches).progress,
            rankNext: u.guest || u.rankedMatches < RATING.placementMatches ? null : rankInfo(u.mmr, u.rankedMatches).next,
            placement: u.rankedMatches < RATING.placementMatches ? { played: u.rankedMatches, of: RATING.placementMatches } : null,
            rankedMatches: u.rankedMatches,
            abandons: u.abandons,
            penalty: pen && pen.until > Date.now() ? { until: pen.until, reason: pen.reason } : null,
            activeMatch: active,
          });
        }),
      );
      app.get(
        '/api/stats',
        wrap(async (req, res) => {
          const u = await requireUser(req);
          const mode = req.query.mode === 'casual' || req.query.mode === 'zombie' ? req.query.mode : 'ranked';
          res.json({ mode, stats: await ctx.store.stats(u.id, mode) });
        }),
      );
      app.get(
        '/api/history',
        wrap(async (req, res) => {
          const u = await requireUser(req);
          res.json({ history: await ctx.store.history(u.id, 20) });
        }),
      );
      app.get(
        '/api/leaderboard',
        wrap(async (_req, res) => {
          const rows = await ctx.store.leaderboard(100);
          // Verstecktes MMR: nur Platz, Name, Rang, Spiele, Siege
          res.json({ season: 1, entries: rows.map((r, i) => ({ pos: i + 1, name: r.name, rank: rankFor(r.mmr, r.matches), matches: r.matches, wins: r.wins })) });
        }),
      );
      // Meldungen prüfen (nur Betreiber): aktiv nur mit ADMIN_TOKEN (mind. 24 Zeichen) in der Server-Umgebung
      const adminToken = process.env.ADMIN_TOKEN ?? '';
      if (adminToken.length >= 24) {
        app.get(
          '/api/admin/reports',
          wrap(async (req, res) => {
            const given = Buffer.from(bearer(req) ?? '');
            const want = Buffer.from(adminToken);
            if (given.length !== want.length || !timingSafeEqual(given, want)) throw new HttpError(401, 'Nicht berechtigt');
            const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100));
            res.json({ reports: await ctx.store.reports(limit) });
          }),
        );
      }
      app.get(
        '/api/servers',
        wrap(async (req, res) => {
          const mode = req.query.mode === 'casual' ? 'casual' : 'zombie';
          const rooms = await matchMaker.query({ name: mode });
          res.setHeader('Cache-Control', 'no-store');
          res.json({
            servers: rooms
              .filter((r) => !r.private && r.metadata)
              .map((r) => {
                const m = r.metadata as ServerMeta;
                return { roomId: r.roomId, name: m.name, mapId: m.mapId, mapName: mapName(m.mapId), humans: m.humans, bots: m.bots, max: m.max, phase: m.phase, score: m.score, locked: !!r.locked };
              }),
          });
        }),
      );

      if (o.webDist && existsSync(o.webDist)) {
        const dist = resolve(o.webDist);
        app.use(express.static(dist, { index: 'index.html', maxAge: '1h' }));
        app.get(/^\/(?!api|matchmake).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
      }

      app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
        if (err instanceof HttpError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        if ((err as { type?: string }).type === 'entity.parse.failed') {
          res.status(400).json({ error: 'Ungültiges JSON' });
          return;
        }
        console.error('[http]', err);
        res.status(500).json({ error: 'Interner Serverfehler' });
      });
    },
  });

  server.define('casual', CasualRoom).filterBy(['mapId']);
  server.define('zombie', ZombieRoom);
  server.define('ranked', RankedRoom);
  server.define('ranked_queue', QueueRoom);
  return { server, ctx };
}
