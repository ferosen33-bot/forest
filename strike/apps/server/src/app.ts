import { randomInt, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Server as HttpServer } from 'node:http';
import { matchMaker } from '@colyseus/core';
import express, { type NextFunction, type Request, type Response } from 'express';
import { BOMB_MAPS, GAME, MAPS, RATING, SEASON_RESET, ZOMBIE_MAPS, isCaseId, itemOf, rankFor, rankInfo } from '@strike/shared';
import { HttpError, RateLimiter, publicUser } from './auth';
import { initContext, type ServerContext } from './ctx';
import { backupState } from './backup';
import { ErrorLog } from './errors';
import { bookEdit } from './books';
import { legalInfo } from './legal';
import { ProcessUsage } from './metrics';
import { findMatch, openMode, reserve } from './play';
import { WorkerPool } from './pool';
import { roomServer } from './rooms';
import type { ServerMeta } from './rooms/MatchRoom';
import type { ReportStatus, Store, User } from './store';
import { AIM, calibrationTable, scoreOf } from './anticheat';
import { voiceLimiter } from './voice';

/** So meldet sich das Windows-Programm (desktop/). Es ist immer erlaubt: Anmeldungen laufen über Token, nicht über Cookies. */
const PROGRAM = 'app://strike';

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
  /** So viele Arbeitsprozesse führen die Matches aus; 0 oder weggelassen: alles in diesem Prozess */
  workers?: number;
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const mapName = (id: string) => MAPS.find((m) => m.id === id)?.name ?? id;

type Handler = (req: Request, res: Response) => Promise<unknown>;

export function createGameServer(o: GameServerOptions) {
  const dist = o.webDist && existsSync(o.webDist) ? resolve(o.webDist) : null;
  const ctx = initContext(o.store, { errors: new ErrorLog(o.store, dist ? join(dist, 'assets') : undefined), ...o.context });
  const pool = o.workers ? new WorkerPool(ctx, o.workers) : null;
  const authLimit = new RateLimiter(o.authBurst ?? 10, 10 / 60); // 10 Versuche, dann 1 / 6 s
  const apiLimit = new RateLimiter(60, 10);
  // Fehlermeldungen: je Anschluss 6, danach eine pro Minute; zusammen höchstens eine pro Sekunde
  const errorLimit = new RateLimiter(6, 1 / 60);
  const errorTotal = new RateLimiter(60, 1);
  // IP-Adressen nur so lange im Arbeitsspeicher halten, wie die Begrenzung sie braucht
  const limits = [authLimit, apiLimit, errorLimit, voiceLimiter, ctx.chatLimiter];
  setInterval(() => (limits.forEach((l) => l.prune()), ctx.social.prune()), 60_000).unref();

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

  // Colyseus erlaubt sonst von sich aus jede fremde Seite, auch für die Raumsuche. Wer nicht auf der Liste steht, bekommt einen
  // anderen Namen genannt, und der Browser verwirft die Antwort.
  const origins = o.corsOrigins?.length ? new Set([...o.corsOrigins, PROGRAM]) : null;
  if (origins) {
    matchMaker.controller.getCorsHeaders = (h) => {
      const from = h.get('origin') ?? '';
      return { 'Access-Control-Allow-Origin': origins.has(from) ? from : o.corsOrigins![0], Vary: 'Origin' };
    };
  }

  const { server, transport } = roomServer({
    ...(pool && { presence: pool.presence, driver: pool.driver, selectProcessIdToCreateRoom: async (name: string) => pool.pick(name), beforeListen: () => pool.start() }),
    express: (app) => {
      if (o.trustProxy) app.set('trust proxy', 1);
      app.disable('x-powered-by');
      app.use((req, res, next) => {
        const origin = req.headers.origin;
        if (origin && (!origins || origins.has(origin))) {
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
      // Auch die Konto-Aufrufe prüfen Passwörter: gleiche Grenze wie beim Anmelden
      app.use(['/api/auth', '/api/account'], (req, res, next) => {
        if (req.method === 'POST' && req.path !== '/logout' && !authLimit.take(ip(req))) {
          res.status(429).json({ error: 'Zu viele Anmeldeversuche – bitte kurz warten' });
          return;
        }
        next();
      });

      app.get('/api/health', (_req, res) => {
        res.json({ ok: true, store: ctx.store.kind, version: GAME.version, workers: pool?.alive ?? 0 });
      });
      if (o.metrics) {
        const usage = new ProcessUsage();
        app.get(
          '/api/metrics',
          wrap(async (req, res) => {
            const reset = req.query.reset === '1';
            const main = { rooms: ctx.metrics.snapshot(), ...usage.read(reset) };
            const all = [main, ...((await pool?.metrics(reset)) ?? [])];
            if (reset) ctx.metrics.reset();
            const sum = (k: 'cpu' | 'rssMb' | 'heapMb') => +all.reduce((a, p) => a + p[k], 0).toFixed(3);
            res.setHeader('Cache-Control', 'no-store');
            res.json({
              rooms: all.flatMap((p) => p.rooms),
              budgetMs: ctx.metrics.budgetMs,
              cpu: sum('cpu'),
              rssMb: sum('rssMb'),
              heapMb: sum('heapMb'),
              /** zuerst der Hauptprozess, danach die Arbeitsprozesse */
              processes: all.map((p) => ({ rooms: p.rooms.length, cpu: p.cpu, rssMb: p.rssMb })),
            });
          }),
        );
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
          steam: !!ctx.steam,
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
        '/api/auth/steam',
        wrap(async (req, res) => {
          if (!ctx.steam) throw new HttpError(503, 'Die Anmeldung über Steam ist auf diesem Server nicht eingerichtet');
          res.json(await ctx.auth.steam(await ctx.steam(req.body?.ticket), req.body?.name));
        }),
      );
      app.post(
        '/api/auth/recover',
        wrap(async (req, res) => res.json(await ctx.auth.recover(req.body?.name, req.body?.code, req.body?.password))),
      );
      app.post(
        '/api/account/password',
        wrap(async (req, res) => {
          const u = await requireUser(req);
          await ctx.auth.changePassword(u, bearer(req), req.body?.old, req.body?.password);
          ctx.social.kick(u.id);
          res.json({ ok: true });
        }),
      );
      app.post(
        '/api/account/recovery',
        wrap(async (req, res) => res.json(await ctx.auth.renewRecovery(await requireUser(req), req.body?.password))),
      );
      app.post(
        '/api/account/delete',
        wrap(async (req, res) => {
          const u = await requireUser(req);
          if (ctx.activeMatches.has(u.id)) throw new HttpError(409, 'Du hast noch ein laufendes Match – bitte erst beenden oder kurz warten');
          const list = await ctx.social.around(u.id);
          await ctx.auth.deleteAccount(u, req.body?.password, u.steamId && ctx.steam && req.body?.ticket ? await ctx.steam(req.body.ticket) : undefined);
          ctx.social.kick(u.id);
          await list.done();
          res.json({ ok: true });
        }),
      );
      app.get(
        '/api/account/data',
        wrap(async (req, res) => {
          const u = await requireUser(req);
          res.setHeader('Cache-Control', 'no-store');
          res.json(await ctx.store.userData(u.id));
        }),
      );
      app.get('/api/legal', (_req, res) => {
        res.json(legalInfo());
      });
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
            recovery: !!u.recoveryHash,
            penalty: pen && pen.until > Date.now() ? { until: pen.until, reason: pen.reason } : null,
            chatBan: u.chatUntil && u.chatUntil > Date.now() ? u.chatUntil : null,
            activeMatch: active,
            season: await ctx.store.season(),
            // Endränge vergangener Saisons (nur Rangname und Spiele – kein MMR)
            pastSeasons: u.guest ? [] : await ctx.store.seasonResults(u.id),
            // Laufbahn für Freischaltungen (Skins, Emblem-Rahmen)
            career: await ctx.store.career(u.id),
            supply: (await ctx.store.inventory(u.id)).supply,
            // Fortschritt in SPERRSTUNDE und LETZTE SCHICHT
            books: await ctx.store.books(u.id),
          });
        }),
      );
      // Auftrag tauschen, Werkzeug oder Schichtstufe wählen
      app.post(
        '/api/books',
        wrap(async (req, res) => {
          const u = await requireUser(req);
          const e = bookEdit(req.body);
          if (!e) throw new HttpError(400, 'Ungültige Änderung');
          res.json({ books: await ctx.store.editBooks(u.id, e) });
        }),
      );
      // Sofort spielen: passendes Match suchen oder öffnen und den Platz darin zusagen
      app.post(
        '/api/play',
        wrap(async (req, res) => {
          const u = await requireUser(req);
          const mode = openMode(req.body?.mode);
          if (!mode && !req.body?.friend) throw new HttpError(400, 'Unbekannter Modus');
          if (ctx.activeMatches.has(u.id)) throw new HttpError(409, 'Du bist noch in einem Match');
          const room = mode ? await findMatch(mode, [u.id], req.body) : await ctx.social.matchOf(u, req.body.friend);
          if (typeof room === 'string') throw new HttpError(409, room);
          res.json({ reservation: await reserve(room, { userId: u.id, name: u.name, guest: u.guest }) });
        }),
      );
      // Freundesliste. Änderungen kommen zusätzlich über den Raum „social“ bei beiden an
      app.get(
        '/api/friends',
        wrap(async (req, res) => {
          res.setHeader('Cache-Control', 'no-store');
          res.json(await ctx.social.state((await requireUser(req)).id));
        }),
      );
      app.post(
        '/api/friends',
        wrap(async (req, res) => {
          const u = await requireUser(req),
            b = (req.body ?? {}) as Record<string, unknown>;
          const act = (['accept', 'drop', 'block', 'unblock'] as const).find((k) => k in b);
          if ('ask' in b) await ctx.social.ask(u, b.ask);
          else if ('invite' in b) await ctx.social.invite(u, b.invite);
          else if (act) await ctx.social.act(u, b[act], act);
          else throw new HttpError(400, 'Ungültige Änderung');
          res.json(await ctx.social.state(u.id));
        }),
      );
      // Kisten: gezogen wird hier, der Client zeigt nur das Ergebnis
      app.post(
        '/api/cases/open',
        wrap(async (req, res) => {
          const u = await requireUser(req);
          if (!isCaseId(req.body?.case)) throw new HttpError(400, 'Unbekannte Kiste');
          const r = await ctx.store.openCase(u.id, req.body.case, (n) => randomInt(n));
          if (!r) throw new HttpError(409, 'Keine Kistenmarke mehr – jedes Match füllt den Nachschub');
          res.json(r);
        }),
      );
      app.post(
        '/api/cases/craft',
        wrap(async (req, res) => {
          const u = await requireUser(req);
          if (!itemOf(req.body?.item)) throw new HttpError(400, 'Unbekannter Gegenstand');
          const r = await ctx.store.craft(u.id, req.body.item);
          if (!r) throw new HttpError(409, 'Dafür fehlen Splitter');
          res.json(r);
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
        '/api/replays/:id',
        wrap(async (req, res) => {
          const u = await requireUser(req);
          const f = await ctx.store.replay(String(req.params.id), u.id);
          if (!f) throw new HttpError(404, 'Keine Aufzeichnung');
          res.setHeader('Cache-Control', 'private, max-age=3600');
          res.type('application/octet-stream').send(Buffer.from(f.buffer, f.byteOffset, f.length));
        }),
      );
      app.get(
        '/api/leaderboard',
        wrap(async (_req, res) => {
          const rows = await ctx.store.leaderboard(100);
          const season = await ctx.store.season();
          // Verstecktes MMR: nur Platz, Name, Rang, Spiele, Siege
          res.json({ season: season.id, seasonName: season.name, seasonStart: season.startedAt, entries: rows.map((r, i) => ({ pos: i + 1, name: r.name, rank: rankFor(r.mmr, r.matches), matches: r.matches, wins: r.wins })) });
        }),
      );
      // Meldungen prüfen (nur Betreiber): aktiv nur mit ADMIN_TOKEN (mind. 24 Zeichen) in der Server-Umgebung
      const adminToken = process.env.ADMIN_TOKEN ?? '';
      if (adminToken.length >= 24) {
        // Prüf-Oberfläche für Meldungen (Admins). Das Token tippt der Admin selbst ein; es steht nirgends im Frontend.
        const adminLimit = new RateLimiter(20, 1);
        limits.push(adminLimit);
        const requireAdmin = (req: Request) => {
          if (!adminLimit.take(ip(req))) throw new HttpError(429, 'Zu viele Anfragen');
          const given = Buffer.from(bearer(req) ?? '');
          const want = Buffer.from(adminToken);
          if (given.length !== want.length || !timingSafeEqual(given, want)) throw new HttpError(401, 'Nicht berechtigt');
        };
        const statusOf = (v: unknown): ReportStatus | undefined => (v === 'open' || v === 'confirmed' || v === 'dismissed' ? v : undefined);
        app.get(
          '/api/admin/reports',
          wrap(async (req, res) => {
            requireAdmin(req);
            const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100));
            const rows = await ctx.store.reports(limit, statusOf(req.query.status));
            // aktuelle Sperren der gemeldeten Konten mitliefern
            const ids = [...new Set(rows.map((r) => r.targetId).filter((x): x is string => !!x))];
            const penalties: Record<string, { until: number; reason: string; count: number } | null> = {};
            for (const id of ids) penalties[id] = await ctx.store.getPenalty(id);
            const chatBans = Object.fromEntries((await ctx.store.chatBans(ids)).map((b) => [b.id, b.until]));
            res.json({ reports: rows, penalties, chatBans, flagScore: AIM.flagScore });
          }),
        );
        app.post(
          '/api/admin/reports/:id/review',
          wrap(async (req, res) => {
            requireAdmin(req);
            const id = Number(req.params.id);
            const status = statusOf(req.body?.status);
            const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 500) : null;
            if (!Number.isInteger(id) || id <= 0 || !status) throw new HttpError(400, 'Ungültige Anfrage');
            if (!(await ctx.store.reviewReport(id, status, note))) throw new HttpError(404, 'Meldung nicht gefunden');
            res.json({ ok: true });
          }),
        );
        app.post(
          '/api/admin/penalty',
          wrap(async (req, res) => {
            requireAdmin(req);
            const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';
            const hours = Number(req.body?.hours);
            const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 120).trim() : '';
            if (!userId || !Number.isFinite(hours) || hours < 0 || hours > 24 * 365 || !reason) throw new HttpError(400, 'Ungültige Anfrage');
            const u = await ctx.store.userById(userId);
            if (!u) throw new HttpError(404, 'Konto nicht gefunden');
            // hours = 0 hebt eine Sperre auf (Ablauf sofort)
            const count = await ctx.store.setPenalty(userId, Date.now() + hours * 3600_000, reason);
            res.json({ ok: true, count });
          }),
        );
        const target = async (req: Request) => {
          requireAdmin(req);
          const u = typeof req.body?.userId === 'string' && UUID.test(req.body.userId) ? await ctx.store.userById(req.body.userId) : null;
          if (!u) throw new HttpError(404, 'Konto nicht gefunden');
          return u;
        };
        app.post(
          '/api/admin/chatban',
          wrap(async (req, res) => {
            const u = await target(req);
            const hours = Number(req.body?.hours);
            if (!Number.isFinite(hours) || hours < 0 || hours > 24 * 365) throw new HttpError(400, 'Ungültige Anfrage');
            // hours = 0 hebt die Sperre auf; laufende Matches übernehmen sie innerhalb einer Minute
            await ctx.store.setChatBan(u.id, Date.now() + hours * 3600_000);
            res.json({ ok: true });
          }),
        );
        app.post(
          '/api/admin/rename',
          wrap(async (req, res) => {
            const u = await target(req);
            for (let i = 0; i < 20; i++) {
              const name = `Spieler${randomInt(10_000, 100_000)}`;
              if (!(await ctx.store.rename(u.id, name))) continue;
              await (await ctx.social.around(u.id)).done();
              console.log(`[admin] Name eines Kontos geändert: jetzt ${name}`);
              res.json({ name });
              return;
            }
            throw new HttpError(503, 'Kein freier Name gefunden');
          }),
        );
        // Spieler ohne Passwort und Code (oder mit Löschwunsch per E-Mail) können sich nur an den Betreiber wenden
        const namedAccount = async (req: Request) => {
          requireAdmin(req);
          const u = typeof req.body?.name === 'string' ? await ctx.store.userByName(req.body.name.trim()) : null;
          if (!u) throw new HttpError(404, 'Kein Konto mit diesem Namen');
          return u;
        };
        app.post(
          '/api/admin/account/recovery',
          wrap(async (req, res) => {
            const u = await namedAccount(req);
            if (u.guest) throw new HttpError(400, 'Gastkonten haben kein Passwort');
            res.json({ name: u.name, ...(await ctx.auth.issueRecovery(u)) });
          }),
        );
        app.post(
          '/api/admin/account/delete',
          wrap(async (req, res) => {
            const u = await namedAccount(req);
            if (ctx.activeMatches.has(u.id)) throw new HttpError(409, 'Dieser Spieler ist gerade in einem Match');
            const list = await ctx.social.around(u.id);
            await ctx.store.deleteUser(u.id);
            ctx.social.kick(u.id);
            await list.done();
            res.json({ name: u.name });
          }),
        );
        app.get(
          '/api/admin/season',
          wrap(async (req, res) => {
            requireAdmin(req);
            const activeRanked = [...ctx.activeMatches.values()].filter((m) => m.ranked).length;
            res.json({ season: await ctx.store.season(), activeRanked, keep: SEASON_RESET.keep });
          }),
        );
        app.post(
          '/api/admin/season/rollover',
          wrap(async (req, res) => {
            requireAdmin(req);
            const body = (req.body ?? {}) as { name?: unknown; force?: unknown };
            const name = typeof body.name === 'string' ? body.name.slice(0, 40) : undefined;
            // Laufende Ranked-Matches würden ihr Ergebnis schon in die neue Saison buchen → nur mit force
            const activeRanked = [...ctx.activeMatches.values()].filter((m) => m.ranked).length;
            if (activeRanked > 0 && body.force !== true) {
              res.status(409).json({ error: `${activeRanked} Spieler sind in laufenden Ranked-Matches – später erneut versuchen oder erzwingen` });
              return;
            }
            const r = await ctx.store.rolloverSeason(name);
            console.log(`[admin] Saisonwechsel ${r.from.id} → ${r.to.id} (${r.archived} Spieler archiviert)`);
            res.json(r);
          }),
        );
        app.get(
          '/api/admin/errors',
          wrap(async (req, res) => {
            requireAdmin(req);
            res.json({ errors: await ctx.store.errors(), backup: backupState() });
          }),
        );
        app.post(
          '/api/admin/errors/clear',
          wrap(async (req, res) => {
            requireAdmin(req);
            const { fp } = (req.body ?? {}) as { fp?: unknown };
            if (fp !== undefined && !(typeof fp === 'string' && /^[0-9a-f]{24}$/.test(fp))) throw new HttpError(400, 'Ungültige Anfrage');
            res.json({ cleared: await ctx.store.clearErrors(fp) });
          }),
        );
        app.get(
          '/api/admin/calibration',
          wrap(async (req, res) => {
            requireAdmin(req);
            const reviewed = [...(await ctx.store.reports(500, 'confirmed')), ...(await ctx.store.reports(500, 'dismissed'))];
            const cases = reviewed
              .filter((r) => r.reason === 'aim' || r.reason === 'auto_aim')
              .map((r) => ({ score: scoreOf(r.metrics), verdict: r.status as 'confirmed' | 'dismissed' }))
              .filter((c): c is { score: number; verdict: 'confirmed' | 'dismissed' } => c.score !== null);
            res.json({
              flagScore: AIM.flagScore,
              confirmed: cases.filter((c) => c.verdict === 'confirmed').length,
              dismissed: cases.filter((c) => c.verdict === 'dismissed').length,
              table: calibrationTable(cases),
            });
          }),
        );
      }
      app.get(
        '/api/servers',
        wrap(async (req, res) => {
          const mode = openMode(req.query.mode) ?? 'zombie';
          const rooms = await matchMaker.query({ name: mode });
          res.setHeader('Cache-Control', 'no-store');
          res.json({
            servers: rooms
              .filter((r) => !r.private && r.metadata)
              .map((r) => {
                const m = r.metadata as ServerMeta;
                return { roomId: r.roomId, name: m.name, mapId: m.mapId, mapName: mapName(m.mapId), humans: m.humans, bots: m.bots, max: m.max, phase: m.phase, score: m.score, locked: !!r.locked, tier: m.tier };
              }),
          });
        }),
      );

      // Abstürze im Spiel: ohne Anmeldung, ohne Konto, die Absender-Adresse dient nur der Mengenbegrenzung
      app.post(
        '/api/errors',
        wrap(async (req, res) => {
          if (!errorLimit.take(ip(req)) || !errorTotal.take('alle')) throw new HttpError(429, 'Zu viele Fehlermeldungen');
          if (!(await ctx.errors.client(req.body, req.headers['user-agent']))) throw new HttpError(400, 'Ungültige Meldung');
          res.status(204).end();
        }),
      );

      if (dist) {
        // Die Zuordnung zum Quellcode (.map) braucht nur der Server (errors.ts)
        app.get(/\.map$/, (_req, res) => void res.status(404).end());
        app.use(express.static(dist, { index: 'index.html', maxAge: '1h' }));
        app.get(/^\/(?!api|matchmake).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
      }

      app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
        if (err instanceof HttpError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        if ((err as { type?: string }).type === 'entity.parse.failed') {
          res.status(400).json({ error: 'Ungültiges JSON' });
          return;
        }
        void ctx.errors.server('http', err, `${req.method} ${req.path.replace(/[0-9a-f-]{20,}|\d+/gi, '…')}`);
        res.status(500).json({ error: 'Interner Serverfehler' });
      });
    },
  });

  if (pool) {
    pool.attach(transport.server as HttpServer);
    server.onBeforeShutdown(() => pool.stop());
  }
  return { server, ctx, pool };
}
