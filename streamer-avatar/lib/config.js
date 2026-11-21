// Liest die Einstellungen aus der Datei .env (neben server.js) und aus Umgebungsvariablen.
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "..");

try {
  process.loadEnvFile(path.join(ROOT, ".env"));
} catch {
  // keine .env-Datei: dann gelten Umgebungsvariablen und Standardwerte
}

const env = (name, fallback = "") => (process.env[name] ?? "").trim() || fallback;
const num = (name, fallback) => {
  const n = Number(env(name));
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const flag = (name, fallback = false) => {
  const v = env(name).toLowerCase();
  if (!v) return fallback;
  return ["1", "true", "ja", "yes", "on"].includes(v);
};

const DEFAULT_PERSONA =
  "Du bist gut gelaunt, schlagfertig und ein bisschen chaotisch. Du liebst Videospiele, " +
  "Memes und deine Community, die du liebevoll 'Chat' nennst. Du ziehst Leute gerne auf, " +
  "aber nie gemein.";

export const config = {
  port: num("PORT", 3000),
  host: env("HOST", "127.0.0.1"),

  streamerName: env("STREAMER_NAME", "Nova"),
  persona: env("PERSONA", DEFAULT_PERSONA),
  topic: env("STREAM_TOPIC", "Just Chatting"),
  language: env("LANGUAGE", "Deutsch"),

  // Claude
  model: env("MODEL", "claude-opus-5-5"),
  effort: env("EFFORT", "low"),
  demo: process.argv.includes("--demo") || flag("DEMO_MODE"),

  // Twitch
  twitch: {
    channel: env("TWITCH_CHANNEL").replace(/^#/, "").toLowerCase(),
    botUsername: env("TWITCH_BOT_USERNAME").toLowerCase(),
    oauthToken: env("TWITCH_OAUTH_TOKEN"),
  },

  // TikTok
  tiktok: {
    username: env("TIKTOK_USERNAME"),
    signApiKey: env("TIKTOK_SIGN_API_KEY"),
    bigGiftDiamonds: num("TIKTOK_BIG_GIFT_DIAMONDS", 100),
    thankEverySec: num("TIKTOK_THANK_EVERY_SEC", 25),
    likeMilestone: env("TIKTOK_LIKE_MILESTONE") === "0" ? 0 : num("TIKTOK_LIKE_MILESTONE", 1000),
    welcome: flag("TIKTOK_WELCOME", true),
  },

  // YouTube
  youtube: {
    apiKey: env("YOUTUBE_API_KEY"),
    videoId: env("YOUTUBE_VIDEO_ID"),
  },

  // ElevenLabs (optional, sonst Browser-Stimme)
  elevenlabs: {
    apiKey: env("ELEVENLABS_API_KEY"),
    voiceId: env("ELEVENLABS_VOICE_ID"),
    model: env("ELEVENLABS_MODEL", "eleven_multilingual_v2"),
  },

  // Verhalten
  replyInChat: flag("REPLY_IN_CHAT"),
  idleTalk: flag("IDLE_TALK", true),
  idleAfterSec: num("IDLE_AFTER_SEC", 60),
  pauseBetweenMs: num("PAUSE_BETWEEN_MS", 1200),
  maxMessageAgeSec: num("MAX_MESSAGE_AGE_SEC", 120),
  ignoreUsers: env("IGNORE_USERS", "nightbot,streamelements,streamlabs,moobot,fossabot,wizebot")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  blockedWords: env("BLOCKED_WORDS")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
};
