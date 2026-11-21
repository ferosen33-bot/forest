// Overlay: zeichnet den Avatar, spricht die Antworten und bewegt den Mund passend zur Lautstärke.
(() => {
  const params = new URLSearchParams(location.search);
  const MUTED = params.get("mute") === "1";
  const IN_OBS = typeof window.obsstudio !== "undefined";
  const $ = (id) => document.getElementById(id);

  // ---------- Aussehen über URL-Parameter ----------
  for (const key of ["skin", "hair", "eye", "shirt", "accent"]) {
    const v = params.get(key);
    if (v && /^[0-9a-f]{3,8}$/i.test(v)) {
      document.documentElement.style.setProperty(`--${key}`, `#${v}`);
      if (key === "hair") document.documentElement.style.setProperty("--hair-dark", `color-mix(in srgb, #${v} 75%, black)`);
      if (key === "skin") document.documentElement.style.setProperty("--skin-shade", `color-mix(in srgb, #${v} 88%, #c06040)`);
    }
  }
  if (params.get("bg") === "green") document.body.classList.add("green");
  if (params.get("bg") === "dark") document.body.classList.add("dark");
  if (params.get("bg") === "none") document.body.classList.add("clear");
  if (params.get("layout") === "tiktok") document.body.classList.add("tiktok");
  if (params.get("label") === "0") document.body.classList.add("nolabel");
  const PNG_MODE = params.get("mode") === "png";
  if (PNG_MODE) document.body.classList.add("png-mode");

  // ---------- Mimik ----------
  const EMOTIONS = {
    neutral:   { smile: 5,  brow: [0, 0],     browY: 0,   cheeks: 0.45, eyes: 1,    fx: "" },
    happy:     { smile: 12, brow: [-4, 4],    browY: -3,  cheeks: 0.8,  eyes: 1,    fx: "" },
    laugh:     { smile: 15, brow: [-6, 6],    browY: -4,  cheeks: 0.95, eyes: 1, happyEyes: true, open: 0.3, fx: "" },
    surprised: { smile: 0,  brow: [0, 0],     browY: -13, cheeks: 0.4,  eyes: 1.15, round: true, fx: "!" },
    sad:       { smile: -12, brow: [-20, 20], browY: -2,  cheeks: 0.25, eyes: 0.85, fx: "" },
    angry:     { smile: -7, brow: [18, -18],  browY: 4,   cheeks: 0.6,  eyes: 0.8,  fx: "💢" },
    thinking:  { smile: 1,  brow: [0, -10],   browY: -5,  cheeks: 0.4,  eyes: 0.95, fx: "?" },
    love:      { smile: 13, brow: [-5, 5],    browY: -3,  cheeks: 1,    eyes: 1, happyEyes: true, fx: "♥" },
  };

  const anim = {
    emotion: "neutral",
    amp: 0,          // aktuelle Mundöffnung 0..1
    targetAmp: 0,
    look: { x: 0, y: 0 }, lookTarget: { x: 0, y: 0 },
    blink: 0, nextBlink: performance.now() + 2500,
    smile: 5, browY: 0, brow: [0, 0], cheeks: 0.45, eyeScale: 1,
    talking: false,
  };
  let emotionTimer = null;
  function setEmotion(name, holdMs = 0) {
    anim.emotion = EMOTIONS[name] ? name : "neutral";
    const fx = EMOTIONS[anim.emotion].fx;
    $("fx").textContent = fx;
    $("fx").style.opacity = fx ? 1 : 0;
    clearTimeout(emotionTimer);
    if (holdMs) emotionTimer = setTimeout(() => setEmotion("neutral"), holdMs);
  }

  // ---------- Sprechblase ----------
  const bubble = $("bubble"), textEl = $("text"), replyEl = $("reply-to");
  let words = [], shownWords = -1, hideTimer = null;
  function showBubble(text, replyTo) {
    clearTimeout(hideTimer);
    replyEl.innerHTML = "";
    if (replyTo) {
      const u = document.createElement("span");
      u.className = `user ${replyTo.platform || "test"}`;
      u.textContent = replyTo.user;
      replyEl.append(u, document.createTextNode(`: ${replyTo.text}`));
    }
    words = text.split(/\s+/);
    shownWords = -1;
    setProgress(0);
    bubble.classList.add("show");
  }
  function setProgress(p) {
    const n = Math.min(words.length, Math.ceil(p * words.length + 0.5));
    if (n === shownWords) return;
    shownWords = n;
    textEl.innerHTML = "";
    const now = document.createElement("span");
    now.textContent = words.slice(0, n).join(" ");
    const later = document.createElement("span");
    later.className = "later";
    later.textContent = (n ? " " : "") + words.slice(n).join(" ");
    textEl.append(now, later);
  }
  function showThinking() {
    clearTimeout(hideTimer);
    replyEl.textContent = "";
    textEl.innerHTML = '<span class="dots"><span>•</span><span>•</span><span>•</span></span>';
    words = [];
    bubble.classList.add("show");
  }
  function hideBubble(delay = 3500) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => bubble.classList.remove("show"), delay);
  }

  // ---------- Einblendungen ----------
  function showAlert({ icon, user, text }) {
    const box = $("alerts");
    const el = document.createElement("div");
    el.className = "alert";
    el.append(document.createTextNode(`${icon || "⭐"} `));
    if (user) {
      const who = document.createElement("span");
      who.className = "who";
      who.textContent = user;
      el.append(who, document.createTextNode(" "));
    }
    el.append(document.createTextNode(text || ""));
    box.append(el);
    while (box.children.length > 4) box.firstElementChild.remove();
    setTimeout(() => el.remove(), 4400);
    if (!anim.talking && /🎁|❤️|⭐/.test(icon || "")) setEmotion("surprised", 1200);
  }

  // ---------- Ton ----------
  let audioCtx = null, analyser = null, buf = null;
  function ensureAudio() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.connect(audioCtx.destination);
      buf = new Uint8Array(analyser.fftSize);
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
  }
  function level() {
    if (!analyser) return 0;
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
    return Math.min(1, Math.sqrt(sum / buf.length) * 5.5);
  }

  const unlock = $("unlock");
  if (!MUTED && !IN_OBS) unlock.classList.add("show");
  unlock.addEventListener("click", () => {
    ensureAudio();
    try { speechSynthesis.speak(new SpeechSynthesisUtterance(" ")); } catch {}
    unlock.classList.remove("show");
  });

  let voices = [];
  const loadVoices = () => { try { voices = speechSynthesis.getVoices(); } catch {} };
  if ("speechSynthesis" in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
  function pickVoice() {
    const wanted = (params.get("voice") || "").toLowerCase();
    const lang = (params.get("lang") || "de").toLowerCase();
    if (wanted) { const v = voices.find((v) => v.name.toLowerCase().includes(wanted)); if (v) return v; }
    const local = voices.filter((v) => v.lang.toLowerCase().startsWith(lang));
    return local.find((v) => /natural|online|neural/i.test(v.name)) || local[0] || null;
  }

  // aktueller Sprechvorgang
  let current = null; // { id, stop(), progress() }

  function finish(id, notify) {
    if (!current || current.id !== id) return;
    current = null;
    anim.talking = false;
    anim.targetAmp = 0;
    setProgress(1);
    hideBubble();
    setEmotion(anim.emotion, 2500);
    if (notify && !MUTED) send({ type: "speech_done", id });
  }

  function speak(u) {
    if (current) current.stop();
    setEmotion(u.emotion || "neutral");
    showBubble(u.text, u.replyTo);
    anim.lookTarget = { x: 0, y: 0 };
    anim.talking = true;
    const started = performance.now();
    const simulated = () => ({
      id: u.id,
      sim: true,
      progress: () => (performance.now() - started) / u.estimateMs,
      stop: () => finish(u.id, false),
    });

    if (MUTED) {
      current = simulated();
      return;
    }

    if (u.audioUrl) {
      try {
        ensureAudio();
        const audio = new Audio(u.audioUrl);
        const src = audioCtx.createMediaElementSource(audio);
        src.connect(analyser);
        audio.onended = () => finish(u.id, true);
        audio.onerror = () => fallbackSim();
        current = {
          id: u.id,
          progress: () => (audio.duration ? audio.currentTime / audio.duration : 0),
          stop: () => { audio.pause(); finish(u.id, false); },
        };
        audio.play().catch(fallbackSim);
        return;
      } catch { /* weiter mit Browser-Stimme */ }
    }

    if ("speechSynthesis" in window) {
      try {
        speechSynthesis.cancel();
        const spoken = u.speech || u.text;
        const utt = new SpeechSynthesisUtterance(spoken);
        const voice = pickVoice();
        if (voice) { utt.voice = voice; utt.lang = voice.lang; } else utt.lang = "de-DE";
        utt.rate = Number(params.get("rate")) || 1.05;
        utt.pitch = Number(params.get("pitch")) || 1.15;
        let charPos = 0, lastBoundary = 0;
        utt.onboundary = (e) => { charPos = e.charIndex; lastBoundary = performance.now(); anim.targetAmp = 0.9; };
        utt.onend = () => finish(u.id, true);
        utt.onerror = () => fallbackSim();
        current = {
          id: u.id, tts: true,
          progress: () => (charPos ? charPos / spoken.length : (performance.now() - started) / u.estimateMs),
          stop: () => { speechSynthesis.cancel(); finish(u.id, false); },
          sinceBoundary: () => performance.now() - lastBoundary,
        };
        speechSynthesis.speak(utt);
        // Manche Browser (z. B. OBS ohne Stimmen) sprechen nie los: dann nur animieren
        setTimeout(() => { if (current?.id === u.id && !speechSynthesis.speaking) fallbackSim(); }, 1500);
        return;
      } catch { /* weiter mit Simulation */ }
    }
    fallbackSim();

    function fallbackSim() {
      if (current && current.id !== u.id) return;
      current = simulated();
      current.notify = true;
    }
  }

  // ---------- Animation ----------
  const el = {
    whole: $("whole"), head: $("head"), mouth: $("mouth"), tongue: $("tongue"),
    eyeL: $("eyeL"), eyeR: $("eyeR"), eyesHappy: $("eyesHappy"),
    irisL: document.querySelector("#eyeL .iris"), irisR: document.querySelector("#eyeR .iris"),
    browL: $("browL"), browR: $("browR"), cheekL: $("cheekL"), cheekR: $("cheekR"), mic: $("mic"),
    png: $("png"), mouthClip: $("mouthClipPath"),
  };
  const lerp = (a, b, t) => a + (b - a) * t;

  // PNG-Modus: eigene Bilder (idle.png, talk.png, optional blink.png)
  const pngs = { idle: "avatar/idle.png", talk: "avatar/talk.png", blink: "avatar/blink.png" };
  let hasBlink = false;
  if (PNG_MODE) {
    el.png.src = pngs.idle;
    const test = new Image();
    test.onload = () => (hasBlink = true);
    test.src = pngs.blink;
  }

  function frame(now) {
    const t = now / 1000;

    // Mundbewegung
    if (current) {
      const p = Math.max(0, Math.min(1, current.progress()));
      if (words.length) setProgress(p);
      if (current.sim) {
        anim.targetAmp = p < 1 ? 0.25 + 0.75 * Math.abs(Math.sin(t * 13) * Math.sin(t * 5.3 + 1)) : 0;
        if (p >= 1) finish(current.id, !!current.notify);
      } else if (current.tts) {
        // Browser-Stimme liefert keinen Pegel: Mund im Silbentakt bewegen
        const active = current.sinceBoundary() < 450 || current.progress() < 0.05;
        anim.targetAmp = active ? 0.2 + 0.8 * Math.abs(Math.sin(t * 14)) : 0.05;
      } else {
        anim.targetAmp = level();
      }
    }
    anim.amp = lerp(anim.amp, anim.targetAmp, anim.targetAmp > anim.amp ? 0.55 : 0.3);

    // Blinzeln
    if (now > anim.nextBlink) {
      anim.blink = 1;
      anim.nextBlink = now + 2200 + Math.random() * 4000;
      if (Math.random() < 0.15) anim.nextBlink = now + 250; // Doppelblinzeln
    }
    anim.blink = Math.max(0, anim.blink - 0.12);
    const lid = anim.blink > 0 ? Math.abs(Math.cos(anim.blink * Math.PI)) : 1;

    // Blickrichtung: ab und zu umherschauen
    if (Math.random() < 0.006 && !anim.talking) {
      anim.lookTarget = { x: (Math.random() - 0.5) * 12, y: (Math.random() - 0.5) * 6 };
    }
    if (anim.emotion === "thinking") anim.lookTarget = { x: 6, y: -7 };
    anim.look.x = lerp(anim.look.x, anim.lookTarget.x, 0.12);
    anim.look.y = lerp(anim.look.y, anim.lookTarget.y, 0.12);

    // Mimik weich überblenden
    const e = EMOTIONS[anim.emotion];
    anim.smile = lerp(anim.smile, e.smile, 0.12);
    anim.browY = lerp(anim.browY, e.browY, 0.15);
    anim.brow[0] = lerp(anim.brow[0], e.brow[0], 0.15);
    anim.brow[1] = lerp(anim.brow[1], e.brow[1], 0.15);
    anim.cheeks = lerp(anim.cheeks, e.cheeks, 0.1);
    anim.eyeScale = lerp(anim.eyeScale, e.eyes, 0.15);

    const bob = Math.sin(t * 1.6) * 3;
    const talkBounce = anim.amp * 5;

    if (PNG_MODE) {
      const talking = anim.amp > 0.18;
      el.png.src = talking ? pngs.talk : lid < 0.5 && hasBlink ? pngs.blink : pngs.idle;
      el.png.style.transform = `translateY(${bob - talkBounce * 2}px) rotate(${Math.sin(t * 0.9) * 1.2}deg)`;
      requestAnimationFrame(frame);
      return;
    }

    el.whole.setAttribute("transform", `translate(0 ${bob - talkBounce})`);
    const tilt = Math.sin(t * 0.8) * 2 + (anim.emotion === "thinking" ? 5 : 0) + anim.amp * Math.sin(t * 7) * 1.5;
    el.head.setAttribute("transform", `rotate(${tilt} 200 330)`);

    // Augen
    const happyEyes = e.happyEyes || (anim.emotion === "happy" && anim.amp > 0.75);
    const eyeY = happyEyes ? 0.05 : lid * anim.eyeScale;
    for (const eye of [el.eyeL, el.eyeR]) {
      const cx = eye === el.eyeL ? 160 : 240;
      eye.setAttribute("transform", `translate(${cx} 258) scale(${anim.eyeScale} ${Math.max(0.05, eyeY)}) translate(${-cx} -258)`);
      eye.setAttribute("opacity", happyEyes ? 0 : 1);
    }
    el.eyesHappy.setAttribute("opacity", happyEyes ? 1 : 0);
    const iris = `translate(${anim.look.x} ${anim.look.y})`;
    el.irisL.setAttribute("transform", iris);
    el.irisR.setAttribute("transform", iris);

    // Augenbrauen
    el.browL.setAttribute("transform", `translate(0 ${anim.browY}) rotate(${anim.brow[0]} 159 210)`);
    el.browR.setAttribute("transform", `translate(0 ${anim.browY}) rotate(${anim.brow[1]} 241 210)`);
    el.cheekL.setAttribute("opacity", anim.cheeks);
    el.cheekR.setAttribute("opacity", anim.cheeks);

    // Mund
    const open = Math.min(1, anim.amp + (anim.talking ? (e.open || 0) : 0) * 0.5);
    const y = 308;
    let w, h, s = anim.smile;
    if (e.round) { w = 16 + open * 8; h = 14 + open * 16; s = 0; }
    else { w = 44 + s * 0.8 - open * 6; h = 2 + open * 30; }
    const x1 = 200 - w / 2, x2 = 200 + w / 2;
    const topY = y - s * 0.35 - h * 0.15;
    const botY = y + h + s * 0.9;
    const mouthPath = e.round
        ? `M ${x1} ${y + h / 2} Q ${x1} ${y - 2} 200 ${y - 2} Q ${x2} ${y - 2} ${x2} ${y + h / 2} Q ${x2} ${y + h + 2} 200 ${y + h + 2} Q ${x1} ${y + h + 2} ${x1} ${y + h / 2} Z`
        : `M ${x1} ${y - s * 0.4} Q 200 ${topY} ${x2} ${y - s * 0.4} Q 200 ${botY} ${x1} ${y - s * 0.4} Z`;
    el.mouth.setAttribute("d", mouthPath);
    el.mouthClip.setAttribute("d", mouthPath);
    el.tongue.setAttribute("opacity", open > 0.35 && !e.round ? 1 : 0);
    el.tongue.setAttribute("cy", (y + botY) / 2 + h * 0.3);
    el.mic.setAttribute("stroke-width", 3 + anim.amp * 3);

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ---------- Verbindung zum Server ----------
  let ws = null, retry = 500;
  function send(msg) { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); }
  function connect() {
    ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`);
    ws.onopen = () => { retry = 500; send({ type: "hello", role: "overlay", audio: !MUTED }); };
    ws.onclose = () => { setTimeout(connect, retry); retry = Math.min(retry * 2, 8000); };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "speak") speak(msg);
      else if (msg.type === "stop") current?.stop();
      else if (msg.type === "alert") showAlert(msg);
      else if (msg.type === "thinking") {
        if (msg.on) { setEmotion("thinking"); showThinking(); }
        else if (!current) { setEmotion("neutral"); hideBubble(1500); }
      } else if (msg.type === "chat" && !anim.talking && !msg.item.filtered) {
        // kurz "in den Chat schauen"
        anim.lookTarget = { x: -9, y: 5 };
        setTimeout(() => (anim.lookTarget = { x: 0, y: 0 }), 1200);
      }
    };
  }
  connect();
})();
