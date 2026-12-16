import { useSyncExternalStore } from 'react';
import { api, session, type MeResponse } from '../net/api';
import { OFFLINE_ONLY } from '../offline';

/** Kontostatus (vom Server). `null` = nicht angemeldet; `undefined` = noch unbekannt. */
interface AccountState {
  me: MeResponse | null | undefined;
  server: 'unknown' | 'online' | 'offline';
  store: string;
}

let state: AccountState = { me: undefined, server: 'unknown', store: '' };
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
  async login(name: string, pw: string) {
    await api.login(name, pw);
    await this.refresh();
  },
  async register(name: string, pw: string) {
    await api.register(name, pw);
    await this.refresh();
  },
  async logout() {
    await api.logout().catch(() => undefined);
    emit({ me: null });
  },
};

export function useAccount() {
  return useSyncExternalStore(account.subscribe, account.get);
}
