// KI-Streamer-Avatar: liest den Chat, lässt Claude antworten und schickt Stimme + Mimik an das Overlay.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { WebSocketServer } from "ws";
import Anthropic from "@anthropic-ai/sdk";
import { config, ROOT } from "./lib/config.js";
import { ChatQueue } from "./lib/queue.js";
import { Brain } from "./lib/brain.js";
import { connectTwitch } from "./lib/chat-twitch.js";
import { connectYouTube } from "./lib/chat-youtube.js";
import { connectTikTok } from "./lib/chat-tiktok.js";
import { synthesize, ttsEnabled } from "./lib/tts.js";

const PUBLIC = path.join(ROOT, "public");
const queue = new ChatQueue();
const brain = new Brain();

const state = {
  autoReply: true,
  idleTalk: config.idleTalk,
  thinking: false,
  speaking: null, // aktuelle Äußerung
  status: {
    ai: config.demo ? `Demo-Modus (ohne KI)` : `Claude (${config.model})`,
    tts: ttsEnabled() ? "ElevenLabs" : "Browser-Stimme",
    twitch: config.twitch.channel ? "verbinde…" : "nicht eingerichtet",
    youtube: config.youtube.apiKey && config.youtube.videoId ? "verbinde…" : "nicht eingerichtet",
    tiktok: config.tiktok.username ? "verbinde…" : "nicht eingerichtet",
  },
};
const manual = []; // Aufträge aus dem Steuerpult, haben Vorrang
const recentChat = []; // für die Anzeige im Steuerpult
const log = [];
let lastActivity = Date.now();
let lastSpokeAt = Date.now();

// ---------- HTTP: statische Dateien + Audio ----------
const audioStore = new Map(); // id -> Buffer
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  let p = decodeURIComponent(url.pathname);

  const audio = p.match(/^\/tts\/(\d+)\.mp3$/);
  if (audio) {
    const buf = audioStore.get(Number(audio[1]));
    if (!buf) return void res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": buf.length, "Cache-Control": "no-store" });
    return void res.end(buf);
  }

  if (p === "/") p = "/dashboard.html";
  if (p === "/overlay") p = "/overlay.html";
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) return void res.writeHead(403).end();
  fs.readFile(file, (err, data) => {
    if (err) return void res.writeHead(404, { "Content-Type": "text/plain" }).end("Nicht gefunden");
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(data);
  });
});

// ---------- WebSocket: Overlay + Steuerpult ----------
const wss = new WebSocketServer({ server });
const clients = new Set();

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}
function broadcast(msg, role) {
  for (const c of clients) if (!role || c.role === role) send(c.ws, msg);
}
function snapshot() {
  return {
    type: "state",
    autoReply: state.autoReply,
    idleTalk: state.idleTalk,
    thinking: state.thinking,
    speaking: state.speaking,
    status: state.status,
    stats: brain.stats,
    persona: brain.persona,
    topic: brain.topic,
    streamerName: config.streamerName,
    queue: queue.list().slice(0, 25),
    chat: recentChat.slice(-50),
    log: log.slice(-40),
    overlays: [...clients].filter((c) => c.role === "overlay").length,
  };
}
let stateTimer = null;
function pushState() {
  // mehrere Änderungen kurz hintereinander zusammenfassen
  if (stateTimer) return;
  stateTimer = setTimeout(() => {
    stateTimer = null;
    broadcast(snapshot(), "dashboard");
  }, 100);
}
function addLog(kind, text) {
  log.push({ at: Date.now(), kind, text });
  if (log.length > 200) log.shift();
  console.log(`[${kind}] ${text}`);
  pushState();
}

wss.on("connection", (ws) => {
  const client = { ws, role: "unknown", audio: false };
  clients.add(client);

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    switch (msg.type) {
      case "hello":
        client.role = msg.role === "overlay" ? "overlay" : "dashboard";
        client.audio = client.role === "overlay" && !!msg.audio;
        if (client.role === "dashboard") send(ws, snapshot());
        else send(ws, { type: "config", streamerName: config.streamerName, tts: ttsEnabled() ? "file" : "browser" });
        pushState();
        break;
      case "speech_done":
        speechDone(msg.id);
        break;
      // ---- Befehle aus dem Steuerpult ----
      case "set":
        if (typeof msg.autoReply === "boolean") state.autoReply = msg.autoReply;
        if (typeof msg.idleTalk === "boolean") state.idleTalk = msg.idleTalk;
        if (typeof msg.persona === "string" && msg.persona.trim()) brain.persona = msg.persona.trim();
        if (typeof msg.topic === "string" && msg.topic.trim()) brain.topic = msg.topic.trim();
        addLog("info", "Einstellungen geändert");
        break;
      case "test_chat":
        handleIncoming({ platform: "test", user: msg.user || "Testzuschauer", text: msg.text || "" });
        break;
      case "test_event":
        withAlert({ platform: "test", user: msg.user || "Testzuschauer", text: msg.text || "hat abonniert!" });
        break;
      case "test_gift":
        sendAlert({ icon: "🎁", user: msg.user || "Testzuschauer", text: "5× Rose" });
        handleEvent({ platform: "test", user: msg.user || "Testzuschauer", text: `${msg.user || "Testzuschauer"} schickt 5× Rose. Bedank dich kurz.` });
        break;
      case "say":
        if (msg.text?.trim()) manual.push({ type: "say", text: msg.text.trim(), emotion: msg.emotion || "neutral" });
        break;
      case "topic_talk":
        if (msg.topic?.trim()) manual.push({ type: "topic", topic: msg.topic.trim() });
        break;
      case "answer": {
        const item = queue.take(msg.id);
        if (item) manual.push({ type: item.kind === "event" ? "event" : "chat", message: item });
        break;
      }
      case "drop":
        queue.remove(msg.id);
        break;
      case "clear_queue":
        queue.clear();
        break;
      case "stop":
        stopSpeaking();
        break;
    }
    pushState();
  });

  ws.on("close", () => {
    clients.delete(client);
    pushState();
  });
});

// ---------- Chat-Eingang ----------
function handleIncoming(msg) {
  const item = queue.add({ ...msg, kind: "chat" });
  recentChat.push(item);
  if (recentChat.length > 100) recentChat.shift();
  if (!item.filtered) {
    lastActivity = Date.now();
    brain.remember(`[chat] ${item.user}: ${item.text}`);
  }
  broadcast({ type: "chat", item }, "overlay");
  pushState();
}
function handleEvent(msg) {
  const item = queue.add({ ...msg, kind: "event" });
  recentChat.push(item);
  if (recentChat.length > 100) recentChat.shift();
  if (!msg.soft) lastActivity = Date.now();
  brain.remember(`[ereignis] ${item.text}`);
  addLog("event", item.text);
}
function sendAlert(alert) {
  broadcast({ type: "alert", ...alert }, "overlay");
}
// Twitch/YouTube: Ereignis vorlesen lassen und gleichzeitig als Einblendung zeigen
const withAlert = (msg) => {
  sendAlert({ icon: "⭐", user: "", text: msg.text });
  handleEvent(msg);
};

const twitch = connectTwitch({
  onMessage: handleIncoming,
  onEvent: withAlert,
  onStatus: (s) => {
    state.status.twitch = s;
    addLog("twitch", s);
  },
});
connectYouTube({
  onMessage: handleIncoming,
  onEvent: withAlert,
  onStatus: (s) => {
    state.status.youtube = s;
    addLog("youtube", s);
  },
});
connectTikTok({
  onMessage: handleIncoming,
  onEvent: handleEvent,
  onAlert: sendAlert,
  onStatus: (s) => {
    state.status.tiktok = s;
    addLog("tiktok", s);
  },
  onStats: (st) => {
    Object.assign(brain.stats, st);
    broadcast({ type: "stats", ...brain.stats }, "overlay");
    pushState();
  },
});

// ---------- Sprechen ----------
let utteranceId = 0;
let pendingDone = null;

function speechDone(id) {
  if (pendingDone && pendingDone.id === id) {
    const done = pendingDone;
    pendingDone = null;
    done.resolve();
  }
}
function stopSpeaking() {
  broadcast({ type: "stop" }, "overlay");
  if (pendingDone) speechDone(pendingDone.id);
}

// Emojis und Sonderzeichen nicht vorlesen (in der Sprechblase bleiben sie sichtbar)
const toSpeech = (text) =>
  text
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu, "")
    .replace(/[_*#~|<>]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

async function speak({ text, emotion, replyTo }) {
  const id = ++utteranceId;
  const speech = toSpeech(text) || text;
  let audioUrl = null;
  if (ttsEnabled()) {
    try {
      audioStore.set(id, await synthesize(speech));
      audioUrl = `/tts/${id}.mp3`;
      // alte Audios aufräumen
      for (const key of audioStore.keys()) if (key < id - 5) audioStore.delete(key);
    } catch (err) {
      addLog("fehler", `Sprachausgabe: ${err.message} – nutze Browser-Stimme`);
    }
  }

  // grobe Schätzung der Sprechdauer (für Overlays ohne Ton und als Sicherheitsnetz)
  const estimateMs = Math.max(2000, text.split(/\s+/).length * 380 + 600);
  const utterance = { id, text, speech, emotion, replyTo, audioUrl, estimateMs };
  state.speaking = utterance;
  pushState();

  const hasAudioOverlay = [...clients].some((c) => c.role === "overlay" && c.audio);
  const done = new Promise((resolve) => (pendingDone = { id, resolve }));
  broadcast({ type: "speak", ...utterance }, "overlay");

  const timeout = hasAudioOverlay ? estimateMs * 2 + 15000 : estimateMs;
  await Promise.race([done, sleep(timeout)]);
  if (pendingDone?.id === id) pendingDone = null;

  state.speaking = null;
  lastSpokeAt = Date.now();
  brain.remember(`[du] ${text}`);
  pushState();
}

function setThinking(on) {
  state.thinking = on;
  broadcast({ type: "thinking", on }, "overlay");
  pushState();
}

// ---------- Hauptschleife ----------
async function handleTask(task) {
  if (task.type === "say") {
    addLog("sagt", task.text);
    await speak({ text: task.text, emotion: task.emotion });
    return;
  }

  setThinking(true);
  let result;
  try {
    result = await brain.respond(task);
  } catch (err) {
    setThinking(false);
    let msg = err?.message || String(err);
    if (err instanceof Anthropic.AuthenticationError) msg = "Ungültiger oder fehlender ANTHROPIC_API_KEY";
    else if (err instanceof Anthropic.RateLimitError) msg = "Rate-Limit erreicht, kurze Pause";
    addLog("fehler", `KI: ${msg}`);
    await sleep(err instanceof Anthropic.RateLimitError ? 10000 : 3000);
    return;
  }
  setThinking(false);

  const label = task.message ? `${task.message.user}: ${task.message.text}` : task.type === "idle" ? "(Chat ist ruhig)" : `Thema: ${task.topic}`;
  if (result.skip || !result.say?.trim()) {
    addLog("übersprungen", `${label}${result.reason ? ` (${result.reason})` : ""}`);
    return;
  }
  addLog("antwort", `${label}  →  ${result.say}`);

  if (config.replyInChat && twitch?.canWrite && task.message?.platform === "twitch") {
    twitch.say(task.type === "chat" ? `@${task.message.user} ${result.say}` : result.say);
  }
  await speak({
    text: result.say.trim(),
    emotion: result.emotion,
    // Bei Ereignissen (Geschenke, Follows …) keine Zeile darüber: dafür gibt es die Einblendung
    replyTo: task.type === "chat" ? { user: task.message.user, text: task.message.text, platform: task.message.platform } : null,
  });
}

async function mainLoop() {
  for (;;) {
    let task = manual.shift();
    if (!task && state.autoReply) {
      const item = queue.next();
      if (item) task = { type: item.kind === "event" ? "event" : "chat", message: item };
    }
    if (
      !task &&
      state.autoReply &&
      state.idleTalk &&
      Date.now() - Math.max(lastActivity, lastSpokeAt) > config.idleAfterSec * 1000
    ) {
      task = { type: "idle" };
      lastActivity = Date.now();
    }

    if (task) {
      pushState();
      await handleTask(task);
      await sleep(config.pauseBetweenMs);
    } else {
      await sleep(250);
    }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

server.listen(config.port, config.host, () => {
  const base = `http://localhost:${config.port}`;
  console.log("");
  console.log(`  KI-Streamer "${config.streamerName}" läuft`);
  console.log(`  Steuerpult:  ${base}/`);
  console.log(`  OBS-Overlay: ${base}/overlay`);
  console.log(`  KI: ${state.status.ai} | Stimme: ${state.status.tts}`);
  console.log("");
  mainLoop();
});
