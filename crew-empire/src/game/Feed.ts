// Birdy: öffentliche Kurzposts aller Spieler, dazu der anonyme „Dark“-Kanal.
// Posts kommen nur an, solange man online ist (kein Server-Speicher).

export interface Post {
  id: number;
  /** Peer-ID des Absenders (bei Dark nicht angezeigt) */
  from: string;
  name: string;
  tx: string;
  dark: boolean;
  /** Zeitpunkt (ms) */
  t: number;
  mine: boolean;
}

export const FEED_MAX = 60;
/** Mindestabstand zwischen zwei eigenen Posts (s) */
export const POST_COOLDOWN = 15;

export class Feed {
  private posts: Post[] = [];
  private seq = 0;
  private unreadPub = 0;
  private unreadDark = 0;
  private lastOwn = -Infinity;

  add(from: string, name: string, tx: string, dark: boolean, mine: boolean, t = Date.now()): Post | null {
    const text = tx.trim();
    if (!text) return null;
    const p: Post = { id: ++this.seq, from, name, tx: text, dark, t, mine };
    this.posts.unshift(p);
    // je Kanal höchstens FEED_MAX behalten
    let pub = 0, dk = 0;
    this.posts = this.posts.filter((x) => (x.dark ? ++dk : ++pub) <= FEED_MAX);
    if (!mine) {
      if (dark) this.unreadDark++;
      else this.unreadPub++;
    }
    return p;
  }

  list(dark: boolean): readonly Post[] {
    return this.posts.filter((p) => p.dark === dark);
  }

  unread(dark?: boolean): number {
    if (dark === undefined) return this.unreadPub + this.unreadDark;
    return dark ? this.unreadDark : this.unreadPub;
  }

  read(dark: boolean): void {
    if (dark) this.unreadDark = 0;
    else this.unreadPub = 0;
  }

  /** Sekunden bis zum nächsten eigenen Post (0 = jetzt erlaubt) */
  wait(now: number): number {
    return Math.max(0, Math.ceil(POST_COOLDOWN - (now - this.lastOwn) / 1000));
  }

  posted(now: number): void {
    this.lastOwn = now;
  }
}

/** „vor 3 min“ */
export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'gerade eben';
  const m = Math.round(s / 60);
  if (m < 60) return `vor ${m} min`;
  return `vor ${Math.round(m / 60)} h`;
}
