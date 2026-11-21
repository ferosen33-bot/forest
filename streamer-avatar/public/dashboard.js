// Steuerpult: zeigt Chat, Warteschlange und Protokoll und schickt Befehle an den Server.
(() => {
  const $ = (id) => document.getElementById(id);
  let ws = null, retry = 500, editing = false;

  // Vorschau: TikTok-Hochformat oder Standard
  function setLayout(layout) {
    const tiktok = layout === "tiktok";
    const iframe = $("preview");
    iframe.src = `overlay.html?mute=1${tiktok ? "&layout=tiktok" : "&bg=dark"}`;
    iframe.style.aspectRatio = tiktok ? "9 / 16" : "4 / 5";
    iframe.style.maxHeight = "78vh";
    iframe.style.width = tiktok ? "auto" : "100%";
    iframe.style.height = tiktok ? "78vh" : "auto";
    $("ov-url").textContent = `${location.origin}/overlay${tiktok ? "?layout=tiktok" : ""}`;
    $("ov-size").textContent = tiktok ? "1080 × 1920" : "800 × 1000";
    try { localStorage.setItem("layout", layout); } catch {}
  }
  let savedLayout = "tiktok";
  try { savedLayout = localStorage.getItem("layout") || "tiktok"; } catch {}
  $("layout").value = savedLayout;
  setLayout(savedLayout);
  $("layout").onchange = (e) => setLayout(e.target.value);

  function send(msg) { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); }

  function row(item, actions) {
    const div = document.createElement("div");
    div.className = `msg ${item.platform || ""} ${item.kind === "event" ? "event" : ""} ${item.filtered ? "filtered" : ""}`;
    const who = document.createElement("span");
    who.className = "who";
    who.textContent = item.kind === "event" ? "★" : item.user;
    const txt = document.createElement("span");
    txt.className = "txt";
    txt.textContent = item.text;
    div.append(who, txt);
    if (item.filtered) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = `gefiltert: ${item.filtered}`;
      div.append(tag);
    }
    for (const [label, fn] of actions || []) {
      const b = document.createElement("button");
      b.className = "small";
      b.textContent = label;
      b.onclick = fn;
      div.append(b);
    }
    return div;
  }

  function render(s) {
    $("name").textContent = s.streamerName;
    $("st-ai").textContent = s.status.ai;
    $("st-tts").textContent = s.status.tts;
    $("st-twitch").textContent = s.status.twitch;
    $("st-yt").textContent = s.status.youtube;
    $("st-tt").textContent = s.status.tiktok;
    if (s.stats && (s.stats.viewers || s.stats.likes)) {
      $("stats-pill").hidden = false;
      $("st-viewers").textContent = (s.stats.viewers || 0).toLocaleString("de-DE");
      $("st-likes").textContent = (s.stats.likes || 0).toLocaleString("de-DE");
    }
    $("st-ov").textContent = s.overlays;
    $("autoReply").checked = s.autoReply;
    $("idleTalk").checked = s.idleTalk;
    if (!editing) {
      $("persona").value = s.persona;
      $("topic").value = s.topic;
    }

    const now = $("now");
    now.className = s.speaking ? "speaking" : s.thinking ? "thinking" : "";
    now.textContent = s.speaking
      ? `🗣️ ${s.speaking.replyTo ? `(an ${s.speaking.replyTo.user}) ` : ""}${s.speaking.text}`
      : s.thinking ? "🤔 denkt nach …" : s.autoReply ? "wartet auf den Chat …" : "pausiert";

    const q = $("queue");
    q.replaceChildren(...(s.queue.length ? s.queue.map((i) =>
      row(i, [["Beantworten", () => send({ type: "answer", id: i.id })], ["✕", () => send({ type: "drop", id: i.id })]])
    ) : [Object.assign(document.createElement("div"), { className: "hint", textContent: "leer" })]));

    const chat = $("chat");
    const atBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 30;
    chat.replaceChildren(...s.chat.map((i) => row(i)));
    if (atBottom) chat.scrollTop = chat.scrollHeight;

    const log = $("log");
    log.replaceChildren(...s.log.slice().reverse().map((l) => {
      const d = document.createElement("div");
      d.className = `msg k-${l.kind}`;
      const k = document.createElement("span"); k.className = "kind"; k.textContent = l.kind;
      const t = document.createElement("span"); t.className = "txt"; t.textContent = l.text;
      d.append(k, t);
      return d;
    }));
  }

  function connect() {
    ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`);
    ws.onopen = () => { retry = 500; $("conn").innerHTML = "Server: <b>verbunden</b>"; send({ type: "hello", role: "dashboard" }); };
    ws.onclose = () => { $("conn").innerHTML = "Server: <b>getrennt</b>"; setTimeout(connect, retry); retry = Math.min(retry * 2, 8000); };
    ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.type === "state") render(m); };
  }
  connect();

  // ---------- Bedienelemente ----------
  const onEnter = (id, fn) => $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") fn(); });

  $("autoReply").onchange = (e) => send({ type: "set", autoReply: e.target.checked });
  $("idleTalk").onchange = (e) => send({ type: "set", idleTalk: e.target.checked });
  $("stop").onclick = () => send({ type: "stop" });
  $("clear").onclick = () => send({ type: "clear_queue" });

  const say = () => { send({ type: "say", text: $("sayText").value, emotion: $("sayEmotion").value }); $("sayText").value = ""; };
  $("say").onclick = say; onEnter("sayText", say);

  const talk = () => { send({ type: "topic_talk", topic: $("topicTalk").value }); $("topicTalk").value = ""; };
  $("talk").onclick = talk; onEnter("topicTalk", talk);

  const testSend = () => { send({ type: "test_chat", user: $("testUser").value, text: $("testText").value }); $("testText").value = ""; };
  $("testSend").onclick = testSend; onEnter("testText", testSend);
  $("testGift").onclick = () => send({ type: "test_gift", user: $("testUser").value });
  $("testEvent").onclick = () => send({ type: "test_event", user: $("testUser").value, text: `${$("testUser").value} hat gerade abonniert!` });

  for (const id of ["persona", "topic"]) {
    $(id).addEventListener("focus", () => (editing = true));
    $(id).addEventListener("blur", () => setTimeout(() => (editing = false), 300));
  }
  $("saveSettings").onclick = () => { send({ type: "set", persona: $("persona").value, topic: $("topic").value }); editing = false; };
})();
