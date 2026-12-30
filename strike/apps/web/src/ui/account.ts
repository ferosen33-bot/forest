import { useSyncExternalStore } from 'react';
import { emptyCareer, type Supply } from '@strike/shared';
import { api, session, type Books, type MeResponse } from '../net/api';
import { desktop } from '../desktop';
import { OFFLINE_ONLY } from '../offline';

/** Kontostatus (vom Server). `null` = nicht angemeldet; `undefined` = noch unbekannt. */
interface AccountState {
  me: MeResponse | null | undefined;
  server: 'unknown' | 'online' | 'offline';
  store: string;
  /** Neuer Wiederherstellungscode, der noch gezeigt werden muss (RecoveryDialog) */
  recovery: { name: string; code: string } | null;
}

/** Beim Start meldet Steam an; wer sich abmeldet, bleibt es bis zum nächsten Start (oder bis zum Knopf im Anmeldefeld) */
let steamAuto = !!desktop?.steam;
let state: AccountState = { me: undefined, server: 'unknown', store: '', recovery: null };
const listeners = new Set<() => void>();
const emit = (p: Partial<AccountState>) => {
  state = { ...state, ...p };
  for (const l of listeners) l();
};

export const account = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  async refresh() {
    if (OFFLINE_ONLY) return emit({ server: 'offline', me: null });
    try {
      const h = await api.health();
      emit({ server: 'online', store: h.store });
    } catch {
      emit({ server: 'offline', me: session.token() ? state.me ?? null : null });
      return;
    }
    if (!session.token() && steamAuto) {
      steamAuto = false;
      await api.steam().catch((e: Error) => console.warn('Steam-Anmeldung:', e.message)); // dann bleibt das Anmeldefeld
    }
    if (!session.token()) return emit({ me: null });
    try {
      emit({ me: await api.me() });
    } catch {
      session.set(null);
      emit({ me: null });
    }
  },
  async guest(name: string) {
    await api.guest(name);
    await this.refresh();
  },
  async steam() {
    await api.steam();
    await this.refresh();
  },
  async login(name: string, pw: string) {
    await api.login(name, pw);
    await this.refresh();
  },
  async register(name: string, pw: string) {
    const r = await api.register(name, pw);
    emit({ recovery: { name: r.user.name, code: r.recovery } });
    await this.refresh();
  },
  async recover(name: string, code: string, pw: string) {
    const r = await api.recover(name, code, pw);
    emit({ recovery: { name: r.user.name, code: r.recovery } });
    await this.refresh();
  },
  async renewRecovery(pw: string) {
    const r = await api.renewRecovery(pw);
    emit({ recovery: { name: state.me?.user.name ?? '', code: r.recovery } });
    await this.refresh();
  },
  /** Neuer Stand von Nachschub und Gegenständen nach einer Kiste */
  setBag(b: { supply: Supply; items: string[] }) {
    if (state.me) emit({ me: { ...state.me, supply: b.supply, career: { ...(state.me.career ?? emptyCareer()), items: b.items } } });
  },
  /** Neuer Fortschritt nach einer Runde SPERRSTUNDE oder LETZTE SCHICHT */
  setBooks(books: Books) {
    if (state.me) emit({ me: { ...state.me, books } });
  },
  /** Auftrag tauschen, Werkzeug oder Schichtstufe wählen: gleich zeigen, der Server hat das letzte Wort */
  async editBooks(e: { swap?: number; tool?: number; tier?: number }) {
    const b = state.me?.books;
    if (!b) return;
    if (e.tool !== undefined || e.tier !== undefined) account.setBooks({ night: { ...b.night, tool: e.tool ?? b.night.tool }, shift: { ...b.shift, tier: e.tier ?? b.shift.tier } });
    try {
      account.setBooks((await api.editBooks(e)).books);
    } catch {
      void account.refresh();
    }
  },
  recoverySeen: () => emit({ recovery: null }),
  async remove(pw: string | undefined) {
    await api.deleteAccount(pw, state.me?.user.steam);
    steamAuto = false;
    emit({ me: null });
  },
  async logout() {
    steamAuto = false;
    await api.logout().catch(() => undefined);
    emit({ me: null });
  },
};

export function useAccount() {
  return useSyncExternalStore(account.subscribe, account.get);
}
