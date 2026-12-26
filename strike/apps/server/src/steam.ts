import { HttpError } from './auth';

/**
 * Anmeldung aus der Steam-Fassung: Das Spiel holt sich bei Steam einen einmaligen Schein, der Server lässt ihn von Steam
 * prüfen und bekommt die Steam-ID zurück. Der Schlüssel dafür (STEAM_WEB_KEY) bleibt auf dem Server.
 */
export type SteamVerify = (ticket: unknown) => Promise<string>;

/** Steht im Schein und in der Prüfung: Scheine für andere Dienste gelten hier nicht (desktop/main.cjs) */
export const STEAM_IDENTITY = 'project-strike';
const URL_CHECK = 'https://partner.steam-api.com/ISteamUserAuth/AuthenticateUserTicket/v1/';
const TIMEOUT = 8000;

export function steamVerifier(env: { STEAM_APP_ID?: string; STEAM_WEB_KEY?: string } = process.env, get: typeof fetch = fetch): SteamVerify | null {
  const appid = env.STEAM_APP_ID?.trim(),
    key = env.STEAM_WEB_KEY?.trim();
  if (!appid || !key) return null;
  return async (ticket) => {
    if (typeof ticket !== 'string' || !/^[0-9a-f]{64,5120}$/i.test(ticket)) throw new HttpError(400, 'Steam-Schein fehlt oder ist beschädigt');
    let data: { response?: { params?: { result?: string; steamid?: string; publisherbanned?: boolean } } };
    try {
      const r = await get(`${URL_CHECK}?${new URLSearchParams({ key, appid, ticket, identity: STEAM_IDENTITY })}`, { signal: AbortSignal.timeout(TIMEOUT) });
      if (!r.ok && r.status !== 400 && r.status !== 403) throw new Error(`HTTP ${r.status}`);
      if (r.status === 403) throw new Error('STEAM_WEB_KEY oder STEAM_APP_ID wird von Steam abgelehnt');
      data = (await r.json()) as typeof data;
    } catch (e) {
      // ohne Adresse melden: Sie enthält den Schlüssel
      console.error('[steam] Prüfung nicht möglich:', (e as Error).message.replaceAll(key, '…'));
      throw new HttpError(503, 'Steam antwortet gerade nicht – bitte gleich noch einmal versuchen');
    }
    const p = data?.response?.params;
    if (p?.result !== 'OK' || !/^\d{17}$/.test(p.steamid ?? '')) throw new HttpError(401, 'Steam hat die Anmeldung nicht bestätigt');
    if (p.publisherbanned) throw new HttpError(403, 'Dieses Steam-Konto ist für PROJECT STRIKE gesperrt');
    return p.steamid!;
  };
}
