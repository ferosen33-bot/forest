import { Room, type AuthContext, type Client } from '@colyseus/core';
import { getContext } from '../ctx';
import { roomError } from '../errors';

/** Leitung für Freundesliste und Einladungen: ein Raum für alle, im Hauptprozess (Logik: social.ts) */
export class SocialRoom extends Room {
  override onUncaughtException(e: Error, method: string) {
    roomError(getContext().errors, 'freunde', e, method);
  }
  override onCreate() {
    this.setPatchRate(null);
    this.clock.setInterval(() => getContext().social.tick(), 1000);
    this.onMessage('busy', (client, m: { b?: unknown }) => {
      if (getContext().chatLimiter.take(`soc:${client.sessionId}`, 0.5)) getContext().social.setBusy(client, m?.b === true);
    });
  }
  override async onAuth(_client: Client, options: { token?: string }, context: AuthContext) {
    const u = await getContext().auth.userFromToken(context.token ?? options?.token);
    if (!u) throw new Error('Nicht angemeldet');
    if (u.guest) throw new Error('Für die Freundesliste brauchst du ein Konto mit Passwort');
    return { userId: u.id };
  }
  override onJoin(client: Client, _o: unknown, auth: { userId: string }) {
    return getContext().social.enter(auth.userId, client);
  }
  override onLeave(client: Client) {
    getContext().social.leave((client.auth as { userId: string }).userId, client);
  }
}
