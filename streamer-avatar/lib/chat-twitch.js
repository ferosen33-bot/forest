// Twitch-Chat lesen (ohne Login möglich) und optional in den Chat schreiben (mit OAuth-Token).
import tmi from "tmi.js";
import { config } from "./config.js";

export function connectTwitch({ onMessage, onEvent, onStatus }) {
  const { channel, botUsername, oauthToken } = config.twitch;
  if (!channel) return null;

  const canWrite = !!(botUsername && oauthToken);
  const client = new tmi.Client({
    options: { skipUpdatingEmotesets: true },
    connection: { reconnect: true, secure: true },
    identity: canWrite
      ? { username: botUsername, password: oauthToken.startsWith("oauth:") ? oauthToken : `oauth:${oauthToken}` }
      : undefined,
    channels: [channel],
  });

  const name = (tags, fallback) => tags?.["display-name"] || tags?.username || fallback || "jemand";

  client.on("message", (_ch, tags, message, self) => {
    if (self) return;
    onMessage({
      platform: "twitch",
      user: name(tags),
      text: message,
      isMod: !!tags.mod || tags.badges?.broadcaster === "1",
      isSub: !!tags.subscriber,
      firstMessage: tags["first-msg"] === true || tags["first-msg"] === "1",
    });
  });

  client.on("subscription", (_ch, user) => onEvent({ platform: "twitch", user, text: `${user} hat gerade abonniert!` }));
  client.on("resub", (_ch, user, months, msg) =>
    onEvent({ platform: "twitch", user, text: `${user} abonniert seit ${months} Monaten weiter. ${msg || ""}`.trim() })
  );
  client.on("subgift", (_ch, user, _streak, recipient) =>
    onEvent({ platform: "twitch", user, text: `${user} hat ${recipient} ein Abo geschenkt!` })
  );
  client.on("submysterygift", (_ch, user, count) =>
    onEvent({ platform: "twitch", user, text: `${user} verschenkt ${count} Abos an den Chat!` })
  );
  client.on("cheer", (_ch, tags, msg) =>
    onEvent({ platform: "twitch", user: name(tags), text: `${name(tags)} hat ${tags.bits} Bits geschickt: ${msg}` })
  );
  client.on("raided", (_ch, user, viewers) =>
    onEvent({ platform: "twitch", user, text: `${user} raidet den Stream mit ${viewers} Zuschauern!` })
  );

  client.on("connected", () => onStatus(`verbunden mit #${channel}${canWrite ? " (kann schreiben)" : " (nur lesen)"}`));
  client.on("disconnected", (reason) => onStatus(`getrennt: ${reason}`));

  client.connect().catch((err) => onStatus(`Fehler: ${err?.message || err}`));

  return {
    canWrite,
    say(text) {
      if (!canWrite) return;
      client.say(channel, text.slice(0, 480)).catch(() => {});
    },
  };
}
