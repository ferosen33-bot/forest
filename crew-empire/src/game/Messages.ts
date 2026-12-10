// Handy-Nachrichten zwischen Spielern: Gesprächsverläufe pro Kontakt (nur für diese Sitzung).
// Kontakte sind Spieler-IDs; der Name wird bei jeder Nachricht aktualisiert.

export interface Sms {
  me: boolean;
  tx: string;
  /** Spieluhr beim Senden/Empfangen, z. B. „17:42“ */
  at: string;
}

export interface Thread {
  id: string;
  name: string;
  msgs: Sms[];
  unread: number;
  /** fortlaufende Nummer der letzten Nachricht – zum Sortieren */
  last: number;
}

const MAX_MSGS = 60;
const MAX_THREADS = 30;

export class Inbox {
  private threads = new Map<string, Thread>();
  private seq = 0;

  private thread(id: string, name: string): Thread {
    let t = this.threads.get(id);
    if (!t) {
      t = { id, name, msgs: [], unread: 0, last: 0 };
      this.threads.set(id, t);
      // älteste Gespräche fallen raus
      if (this.threads.size > MAX_THREADS) {
        const oldest = [...this.threads.values()].sort((a, b) => a.last - b.last)[0];
        this.threads.delete(oldest.id);
      }
    }
    if (name) t.name = name;
    return t;
  }

  private add(id: string, name: string, m: Sms, unread: boolean): Thread {
    const t = this.thread(id, name);
    t.msgs.push(m);
    if (t.msgs.length > MAX_MSGS) t.msgs.splice(0, t.msgs.length - MAX_MSGS);
    t.last = ++this.seq;
    if (unread) t.unread++;
    return t;
  }

  received(id: string, name: string, tx: string, at: string, open: boolean): Thread {
    return this.add(id, name, { me: false, tx, at }, !open);
  }

  sent(id: string, name: string, tx: string, at: string): Thread {
    return this.add(id, name, { me: true, tx, at }, false);
  }

  get(id: string): Thread | null {
    return this.threads.get(id) ?? null;
  }

  read(id: string): void {
    const t = this.threads.get(id);
    if (t) t.unread = 0;
  }

  get unread(): number {
    let n = 0;
    for (const t of this.threads.values()) n += t.unread;
    return n;
  }

  /** neueste Gespräche zuerst */
  list(): Thread[] {
    return [...this.threads.values()].sort((a, b) => b.last - a.last);
  }
}
