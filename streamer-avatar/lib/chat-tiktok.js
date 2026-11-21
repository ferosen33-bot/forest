// TikTok-LIVE-Chat lesen: Kommentare, Geschenke, Follows, Shares, Likes, Zuschauer.
// Nutzt die inoffizielle Bibliothek "tiktok-live-connector" (kein Login nötig, nur der Nutzername).
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from "tiktok-live-connector";
import { config } from "./config.js";

const name = (user) => user?.nickname?.trim() || user?.uniqueId || "jemand";
const list = (names) => {
  const n = [...new Set(names)];
  if (n.length <= 1) return n[0] || "";
  if (n.length <= 4) return `${n.slice(0, -1).join(", ")} und ${n.at(-1)}`;
  return `${n.slice(0, 3).join(", ")} und ${n.length - 3} weitere`;
};

export function connectTikTok({ onMessage, onEvent, onAlert, onStatus, onStats }) {
  const username = config.tiktok.username.replace(/^@/, "").trim();
  if (!username) return null;

  // ---- Sammeln statt jede Kleinigkeit einzeln zu verdanken ----
  const pending = { gifts: [], follows: [], shares: [], joins: [] };
  let totalLikes = 0;
  let nextLikeMilestone = 0; // wird beim ersten Like-Ereignis gesetzt (der Stream kann schon Likes haben)
  let lastLikeCheer = 0;

  function flush() {
    const parts = [];
    if (pending.gifts.length) {
      const byUser = new Map();
      for (const g of pending.gifts) byUser.set(g.user, [...(byUser.get(g.user) || []), `${g.count}× ${g.gift}`]);
      parts.push(`Kleine Geschenke: ${[...byUser].map(([u, gs]) => `${u} (${gs.join(", ")})`).join("; ")}`);
    }
    if (pending.follows.length) parts.push(`Neue Follower: ${list(pending.follows)}`);
    if (pending.shares.length) parts.push(`Haben den Stream geteilt: ${list(pending.shares)}`);
    const firstUser = pending.gifts[0]?.user || pending.follows[0] || pending.shares[0];
    pending.gifts = [];
    pending.follows = [];
    pending.shares = [];
    if (parts.length) {
      onEvent({ platform: "tiktok", user: firstUser, text: `${parts.join(". ")}. Bedank dich kurz bei allen zusammen.` });
    }
  }
  setInterval(flush, config.tiktok.thankEverySec * 1000);

  // Neue Zuschauer begrüßen (nur ab und zu, sonst redet der Avatar nur noch Hallo)
  if (config.tiktok.welcome) {
    setInterval(() => {
      if (pending.joins.length) {
        const names = pending.joins.slice(-3);
        pending.joins = [];
        onEvent({ platform: "tiktok", user: names[0], text: `Gerade neu im Stream: ${list(names)}. Begrüß sie kurz und locker.`, soft: true });
      }
    }, 75 * 1000);
  }

  let connection = null;
  let stopped = false;
  let retryTimer = null;

  function scheduleReconnect(sec) {
    clearTimeout(retryTimer);
    if (!stopped) retryTimer = setTimeout(connect, sec * 1000);
  }

  function attach(c) {
    c.on(WebcastEvent.CHAT, (d) => {
      const id = d.userIdentity || {};
      onMessage({
        platform: "tiktok",
        user: name(d.user),
        text: d.content ?? d.comment ?? "", // die Bibliothek liefert den Text in "content"
        isMod: !!(id.isModeratorOfAnchor || id.isAnchor),
        isSub: !!(id.isSubscriberOfAnchor || id.isGiftGiverOfAnchor),
      });
    });

    c.on(WebcastEvent.QUESTION_NEW, (d) => {
      const q = d.data || d.details || {};
      const text = q.content || q.text;
      if (typeof text === "string" && text) {
        onMessage({ platform: "tiktok", user: name(q.user || d.user), text: `(Frage im Q&A) ${text}` });
      }
    });

    c.on(WebcastEvent.GIFT, (d) => {
      // aktuelle Bibliothek: Angaben in "gift", ältere Versionen: "giftDetails"
      const g = d.gift || d.giftDetails || {};
      const streakable = (g.type ?? g.giftType) === 1 || g.combo === true;
      if (streakable && !d.repeatEnd) return; // Serie läuft noch, erst am Ende zählen
      const user = name(d.user);
      const gift = g.name || g.giftName || d.extendedGiftInfo?.name || "Geschenk";
      const count = d.repeatCount || 1;
      const diamonds = (g.diamondCount || d.extendedGiftInfo?.diamond_count || 1) * count;
      onAlert({ icon: "🎁", user, text: `${count}× ${gift}` });
      if (diamonds >= config.tiktok.bigGiftDiamonds) {
        onEvent({ platform: "tiktok", user, text: `${user} schickt ${count}× ${gift} (${diamonds} Diamanten)! Bedank dich richtig begeistert.` });
      } else {
        pending.gifts.push({ user, gift, count });
      }
    });

    c.on(WebcastEvent.FOLLOW, (d) => {
      const user = name(d.user);
      onAlert({ icon: "➕", user, text: "folgt jetzt" });
      pending.follows.push(user);
    });

    c.on(WebcastEvent.SHARE, (d) => {
      const user = name(d.user);
      onAlert({ icon: "🔁", user, text: "hat geteilt" });
      pending.shares.push(user);
    });

    c.on(WebcastEvent.LIKE, (d) => {
      // aktuelle Bibliothek: "total" (Text) und "count"; ältere: "totalLikeCount" und "likeCount"
      const total = Number(d.total ?? d.totalLikeCount) || 0;
      const added = Number(d.count ?? d.likeCount) || 0;
      totalLikes = Math.max(totalLikes, total || totalLikes + added);
      onStats({ likes: totalLikes });
      const step = config.tiktok.likeMilestone;
      if (!step) return;
      const reached = Math.floor(totalLikes / step) * step;
      if (!nextLikeMilestone) {
        nextLikeMilestone = reached + step; // Startwert: bisherige Likes nicht feiern
        return;
      }
      // höchstens einmal pro Minute feiern, sonst redet der Avatar bei großen Streams nur noch über Likes
      if (totalLikes >= nextLikeMilestone && Date.now() - lastLikeCheer > 60000) {
        lastLikeCheer = Date.now();
        nextLikeMilestone = reached + step;
        onAlert({ icon: "❤️", user: "", text: `${reached.toLocaleString("de-DE")} Likes!` });
        onEvent({ platform: "tiktok", user: name(d.user), text: `Der Stream hat gerade ${reached} Likes erreicht. Feier das kurz und motivier zum Weitertippen.`, soft: true });
      }
    });

    c.on(WebcastEvent.MEMBER, (d) => {
      if (config.tiktok.welcome) pending.joins.push(name(d.user));
      if (d.memberCount) onStats({ viewers: d.memberCount });
    });

    c.on(WebcastEvent.ROOM_USER, (d) => {
      const viewers = Number(d.total ?? d.viewerCount) || 0;
      if (viewers) onStats({ viewers });
    });

    c.on(WebcastEvent.STREAM_END, () => {
      onStatus("Live beendet – warte auf den nächsten Live");
      scheduleReconnect(30);
    });

    c.on(ControlEvent.DISCONNECTED, () => {
      onStatus("getrennt – verbinde neu …");
      scheduleReconnect(15);
    });

    c.on(ControlEvent.ERROR, ({ info, exception } = {}) => {
      console.error("[tiktok]", info || "", exception?.message || "");
    });
  }

  async function connect() {
    if (stopped) return;
    try {
      connection?.removeAllListeners?.();
      await connection?.disconnect?.().catch(() => {});
    } catch {}
    connection = new TikTokLiveConnection(username, {
      ...(config.tiktok.signApiKey ? { signApiKey: config.tiktok.signApiKey } : {}),
      processInitialData: false, // alte Kommentare beim Verbinden nicht beantworten
    });
    attach(connection);
    nextLikeMilestone = 0;
    onStatus(`verbinde mit @${username} …`);
    try {
      await connection.connect();
      onStatus(`verbunden mit @${username} (nur lesen)`);
    } catch (err) {
      const offline = err?.constructor?.name === "UserOfflineError" || /offline|not.*live/i.test(err?.message || "");
      onStatus(offline ? `@${username} ist gerade nicht live – neuer Versuch in 30 s` : `Fehler: ${err?.message || err} – neuer Versuch in 30 s`);
      scheduleReconnect(30);
    }
  }

  connect();
  return {
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      connection?.disconnect?.().catch(() => {});
    },
  };
}
