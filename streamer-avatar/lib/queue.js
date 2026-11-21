// Warteschlange für Chatnachrichten: filtert Spam und wählt die interessanteste Nachricht aus.
import { config } from "./config.js";

let nextId = 1;

export class ChatQueue {
  constructor() {
    this.items = [];
    this.perUser = new Map(); // Spamschutz: Zeitstempel der letzten Nachrichten pro Nutzer
  }

  /** Nimmt eine Nachricht an. Gibt das gespeicherte Objekt zurück oder null, wenn sie gefiltert wurde. */
  add(msg) {
    const text = (msg.text || "").trim();
    const user = (msg.user || "").trim();
    const item = {
      id: nextId++,
      kind: msg.kind || "chat",
      soft: !!msg.soft,
      platform: msg.platform || "test",
      user,
      text: text.slice(0, 300),
      isMod: !!msg.isMod,
      isSub: !!msg.isSub,
      firstMessage: !!msg.firstMessage,
      at: Date.now(),
      filtered: null,
    };

    const lowerUser = user.toLowerCase();
    if (item.kind === "chat") {
      if (!text) item.filtered = "leer";
      else if (!/[\p{L}\p{N}]/u.test(text)) item.filtered = "nur Emojis/Zeichen";
      else if (text.startsWith("!")) item.filtered = "Befehl";
      else if (config.ignoreUsers.includes(lowerUser) || lowerUser === config.twitch.botUsername)
        item.filtered = "Bot";
      else if (config.blockedWords.some((w) => text.toLowerCase().includes(w)))
        item.filtered = "gesperrtes Wort";
      else if (/https?:\/\/|www\./i.test(text)) item.filtered = "Link";
      else if (this.#isSpamming(lowerUser, text)) item.filtered = "Spam";
    }

    if (!item.filtered) {
      this.items.push(item);
      if (this.items.length > 60) this.items.shift();
    }
    return item;
  }

  #isSpamming(user, text) {
    const now = Date.now();
    const list = (this.perUser.get(user) || []).filter((e) => now - e.at < 15000);
    const repeated = list.some((e) => e.text === text);
    list.push({ at: now, text });
    this.perUser.set(user, list);
    return repeated || list.length > 4;
  }

  #score(item) {
    const ageSec = (Date.now() - item.at) / 1000;
    if (item.kind !== "chat") {
      // Geschenke, Subs, Raids haben Vorrang; Begrüßungen und Like-Meilensteine nur, wenn sonst wenig los ist
      return item.soft ? 1 - ageSec / 10 : 1000;
    }
    const t = item.text.toLowerCase();
    let s = 0;
    if (t.includes(config.streamerName.toLowerCase()) || t.includes("@")) s += 5;
    if (t.includes("?")) s += 3;
    if (item.firstMessage) s += 4;
    if (item.isSub) s += 1;
    if (item.isMod) s += 1;
    if (item.text.length < 4) s -= 3; // "lol", "xD"
    return s - ageSec / 20;
  }

  /** Holt die beste Nachricht heraus (oder null). */
  next() {
    const maxAge = config.maxMessageAgeSec * 1000;
    this.items = this.items.filter((i) => Date.now() - i.at < maxAge);
    if (!this.items.length) return null;
    let best = 0;
    for (let i = 1; i < this.items.length; i++) {
      if (this.#score(this.items[i]) > this.#score(this.items[best])) best = i;
    }
    return this.items.splice(best, 1)[0];
  }

  /** Zieht eine bestimmte Nachricht nach vorne (Button "Beantworten" im Steuerpult). */
  take(id) {
    const i = this.items.findIndex((x) => x.id === id);
    return i >= 0 ? this.items.splice(i, 1)[0] : null;
  }

  remove(id) {
    this.items = this.items.filter((x) => x.id !== id);
  }

  clear() {
    this.items = [];
  }

  list() {
    return [...this.items].sort((a, b) => this.#score(b) - this.#score(a));
  }
}
