// YouTube-Live-Chat über die YouTube Data API v3 abfragen (API-Schlüssel + Video-ID des Livestreams).
import { config } from "./config.js";

const API = "https://www.googleapis.com/youtube/v3";

export function connectYouTube({ onMessage, onEvent, onStatus }) {
  const { apiKey, videoId } = config.youtube;
  if (!apiKey || !videoId) return null;

  let stopped = false;

  async function getJson(url) {
    const res = await fetch(url);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.error?.message || `HTTP ${res.status}`);
    return body;
  }

  async function run() {
    let liveChatId = null;
    while (!stopped && !liveChatId) {
      try {
        const v = await getJson(`${API}/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}&key=${apiKey}`);
        liveChatId = v.items?.[0]?.liveStreamingDetails?.activeLiveChatId || null;
        if (!liveChatId) onStatus("kein aktiver Live-Chat gefunden (läuft der Stream schon?) – neuer Versuch in 30 s");
      } catch (err) {
        onStatus(`Fehler: ${err.message}`);
      }
      if (!liveChatId) await sleep(30000);
    }
    onStatus("verbunden mit dem Live-Chat");

    let pageToken = "";
    let first = true; // alte Nachrichten beim Start überspringen
    while (!stopped) {
      let wait = 8000;
      try {
        const data = await getJson(
          `${API}/liveChat/messages?liveChatId=${liveChatId}&part=snippet,authorDetails&maxResults=200&key=${apiKey}` +
            (pageToken ? `&pageToken=${pageToken}` : "")
        );
        pageToken = data.nextPageToken || pageToken;
        // Kontingent schonen: nicht öfter als alle 6 Sekunden abfragen
        wait = Math.max(6000, data.pollingIntervalMillis || 0);
        if (!first) {
          for (const item of data.items || []) {
            const s = item.snippet || {};
            const a = item.authorDetails || {};
            const user = a.displayName || "jemand";
            if (s.type === "superChatEvent") {
              const d = s.superChatDetails || {};
              onEvent({ platform: "youtube", user, text: `${user} schickt einen Super Chat über ${d.amountDisplayString}: ${d.userComment || ""}` });
            } else if (s.type === "newSponsorEvent" || s.type === "memberMilestoneChatEvent") {
              onEvent({ platform: "youtube", user, text: `${user} ist jetzt Kanalmitglied!` });
            } else if (s.type === "textMessageEvent") {
              onMessage({
                platform: "youtube",
                user,
                text: s.displayMessage || "",
                isMod: !!a.isChatModerator || !!a.isChatOwner,
                isSub: !!a.isChatSponsor,
              });
            }
          }
        }
        first = false;
      } catch (err) {
        onStatus(`Fehler: ${err.message}`);
        wait = 20000;
      }
      await sleep(wait);
    }
  }

  run();
  return { stop: () => (stopped = true) };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
