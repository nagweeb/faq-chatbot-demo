/*
 * FAQ chat widget
 * ---------------
 * A floating chat button that answers visitor questions from a business's FAQ.
 * Plain JavaScript, no framework, no build step. A business adds ONE line to
 * its site:
 *
 *   <script src="https://YOUR-HOST/widget/chat-widget.js" defer></script>
 *
 * Two ways it can answer:
 *   1. Backend mode: CONFIG.backendUrl is set. Questions go to your Cloudflare
 *      Worker, which asks Claude using only the FAQ.
 *   2. Demo mode: CONFIG.backendUrl is empty. The widget loads faq.json and
 *      picks the closest entry with simple keyword scoring, right in the
 *      browser. No API key, no cost.
 */
(function () {
  "use strict";

  // ===========================================================================
  // CONFIG: edit these values for each client.
  // You can also override any of them on the script tag itself, for example:
  //   <script src=".../chat-widget.js" data-brand-color="#7a2e1f" defer></script>
  // ===========================================================================
  const CONFIG = {
    businessName: "Harbor Grill",
    brandColor: "#1d5566", // used for the chat button and the visitor's messages
    phone: "(555) 014-2290", // shown whenever the bot can't answer
    backendUrl: "", // e.g. "https://faq-chatbot.yourname.workers.dev". Empty = demo mode
    faqUrl: "../data/faq.json", // demo mode only. Relative paths are relative to this script file
    greeting: "Hi, I can answer questions about our hours, ordering, delivery and allergens.",
    suggestions: ["Opening hours", "Do you deliver?", "Allergen info", "Parking"],
  };

  // Fixed rules. Keep these in sync with backend/src/index.js.
  const MAX_LENGTH = 500;
  const ALLERGY_NOTE = "Please tell your server about any allergy, since recipes can change.";

  // ---------------------------------------------------------------------------
  // 1. Read overrides from the <script> tag's data-* attributes
  // ---------------------------------------------------------------------------
  const scriptTag = document.currentScript;
  if (scriptTag) {
    const d = scriptTag.dataset;
    if (d.businessName) CONFIG.businessName = d.businessName;
    if (d.brandColor) CONFIG.brandColor = d.brandColor;
    if (d.phone) CONFIG.phone = d.phone;
    if (d.backendUrl !== undefined) CONFIG.backendUrl = d.backendUrl;
    if (d.faqUrl) CONFIG.faqUrl = d.faqUrl;
  }
  // Resolve the FAQ path relative to this script, so it works on any page
  const scriptBase = scriptTag && scriptTag.src ? scriptTag.src : window.location.href;
  const FAQ_URL = new URL(CONFIG.faqUrl, scriptBase).href;
  const DEMO_MODE = !CONFIG.backendUrl;

  const notSureMessage = () => `I'm not sure about that one. Please call us at ${CONFIG.phone}.`;

  // ---------------------------------------------------------------------------
  // 2. Pick a readable text color (white or near-black) for the brand color
  // ---------------------------------------------------------------------------
  function luminance(hex) {
    const n = hex.replace("#", "");
    const full = n.length === 3 ? n.split("").map((c) => c + c).join("") : n;
    const rgb = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
    const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }
  // White text needs a contrast ratio of at least 4.5:1 to be readable
  const onBrand = 1.05 / (luminance(CONFIG.brandColor) + 0.05) >= 4.5 ? "#ffffff" : "#1f1b16";

  // ---------------------------------------------------------------------------
  // 3. Styles. They live inside a Shadow DOM, so the host site's CSS can't
  //    break the widget, and the widget's CSS can't break the host site.
  // ---------------------------------------------------------------------------
  const STYLES = `
    :host {
      --brand: ${CONFIG.brandColor};
      --on-brand: ${onBrand};
      --surface: #ffffff;
      --raised: #f3f1ec;
      --text: #1f1b16;
      --text-2: #5e554a;
      --muted: #6f675c;
      --line: rgba(31, 27, 22, 0.1);
      --ease: cubic-bezier(0.22, 1, 0.36, 1);
      all: initial;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    * { box-sizing: border-box; }

    /* The round button in the corner */
    .launcher {
      position: fixed; right: 20px; bottom: 20px; z-index: 2147483000;
      width: 56px; height: 56px; border-radius: 28px; border: 0;
      display: grid; place-items: center; cursor: pointer;
      background: var(--brand); color: var(--on-brand);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16), 0 1px 2px rgba(0, 0, 0, 0.08);
      transition: transform 140ms var(--ease);
    }
    .launcher:active { transform: scale(0.96); }
    .launcher svg { width: 24px; height: 24px; }
    .launcher .icon-close { display: none; }
    .launcher[aria-expanded="true"] .icon-open { display: none; }
    .launcher[aria-expanded="true"] .icon-close { display: block; }

    :focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
    .launcher:focus-visible { outline-offset: 3px; }

    /* The chat panel */
    .panel {
      position: fixed; right: 20px; bottom: 88px; z-index: 2147483000;
      width: 368px; height: min(560px, calc(100vh - 112px));
      display: flex; flex-direction: column;
      background: var(--surface); color: var(--text);
      border: 1px solid var(--line); border-radius: 16px; overflow: hidden;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.14), 0 2px 6px rgba(0, 0, 0, 0.06);
      opacity: 0; transform: translateY(8px); visibility: hidden;
      transition: opacity 200ms var(--ease), transform 200ms var(--ease), visibility 0s linear 200ms;
    }
    .panel.open {
      opacity: 1; transform: none; visibility: visible;
      transition: opacity 200ms var(--ease), transform 200ms var(--ease);
    }

    .header {
      display: flex; align-items: flex-start; gap: 12px;
      padding: 16px 12px 14px 20px; border-bottom: 1px solid var(--line);
    }
    .header-text { flex: 1; min-width: 0; }
    .title { margin: 0; font-size: 16px; line-height: 22px; font-weight: 600; }
    .subtitle { margin: 2px 0 0; font-size: 13px; line-height: 18px; color: var(--text-2); }
    .subtitle a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
    .close {
      width: 32px; height: 32px; border-radius: 8px; border: 0; flex: none;
      display: grid; place-items: center; cursor: pointer;
      background: transparent; color: var(--text-2);
      transition: background-color 140ms var(--ease), color 140ms var(--ease);
    }
    .close:hover { background: var(--raised); color: var(--text); }
    .close svg { width: 18px; height: 18px; }

    /* Message list */
    .log {
      flex: 1; overflow-y: auto; padding: 20px 16px 8px;
      display: flex; flex-direction: column; gap: 12px;
      overscroll-behavior: contain;
    }
    .msg { max-width: 86%; display: flex; flex-direction: column; gap: 4px; }
    .msg.bot { align-self: flex-start; }
    .msg.user { align-self: flex-end; }
    .bubble {
      padding: 10px 14px; border-radius: 14px;
      font-size: 15px; line-height: 22px; white-space: pre-wrap; overflow-wrap: anywhere;
    }
    .bot .bubble { background: var(--raised); border-bottom-left-radius: 4px; }
    .user .bubble { background: var(--brand); color: var(--on-brand); border-bottom-right-radius: 4px; }
    .bubble a { color: inherit; font-weight: 600; text-underline-offset: 2px; }
    .note { margin-top: 6px; display: block; color: var(--text-2); font-size: 14px; line-height: 20px; }

    /* Signature detail: every FAQ answer says which entry it came from */
    .source {
      display: flex; align-items: center; gap: 6px; padding-left: 4px;
      font-size: 12px; line-height: 16px; color: var(--muted);
    }
    .source svg { width: 12px; height: 12px; flex: none; }

    /* Suggested questions */
    .chips { display: flex; flex-wrap: wrap; gap: 8px; padding: 4px 0 0; }
    .chip {
      font: inherit; font-size: 14px; line-height: 20px; cursor: pointer;
      padding: 6px 12px; border-radius: 16px;
      background: var(--surface); color: var(--text);
      border: 1px solid rgba(31, 27, 22, 0.18);
      transition: background-color 140ms var(--ease), border-color 140ms var(--ease);
    }
    .chip:hover { background: var(--raised); border-color: rgba(31, 27, 22, 0.28); }

    /* Typing indicator: three dots that fade in turn while we wait */
    .typing { display: inline-flex; gap: 4px; padding: 14px 16px; }
    .typing span {
      width: 6px; height: 6px; border-radius: 3px; background: var(--muted);
      animation: dot 1.1s var(--ease) infinite;
    }
    .typing span:nth-child(2) { animation-delay: 0.15s; }
    .typing span:nth-child(3) { animation-delay: 0.3s; }
    @keyframes dot { 0%, 60%, 100% { opacity: 0.3; } 30% { opacity: 1; } }

    /* Input row */
    .composer { padding: 12px 16px 16px; border-top: 1px solid var(--line); }
    .field {
      display: flex; align-items: flex-end; gap: 8px;
      padding: 6px 6px 6px 14px; border-radius: 12px;
      background: var(--raised); border: 1px solid transparent;
      transition: border-color 140ms var(--ease);
    }
    .field:focus-within { border-color: var(--brand); }
    textarea {
      flex: 1; resize: none; border: 0; outline: 0; background: transparent;
      font: inherit; font-size: 15px; line-height: 22px; color: var(--text);
      padding: 5px 0; max-height: 110px;
    }
    textarea::placeholder { color: var(--muted); }
    textarea:focus-visible { outline: none; } /* the whole field shows focus instead */
    .send {
      width: 34px; height: 34px; border-radius: 8px; border: 0; flex: none;
      display: grid; place-items: center; cursor: pointer;
      background: var(--brand); color: var(--on-brand);
      transition: opacity 140ms var(--ease), transform 140ms var(--ease);
    }
    .send:active { transform: scale(0.96); }
    .send:disabled { opacity: 0.4; cursor: default; }
    .send svg { width: 18px; height: 18px; }
    .meta {
      display: flex; justify-content: space-between; gap: 12px; margin-top: 8px;
      font-size: 12px; line-height: 16px; color: var(--muted);
    }
    .count { font-variant-numeric: tabular-nums; }
    .count.limit { color: #b42318; }

    .sr-only {
      position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0;
      overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
    }

    /* Phones: the panel fills the screen */
    @media (max-width: 480px) {
      .panel {
        inset: 0; width: 100%; height: 100%; height: 100dvh;
        border-radius: 0; border: 0;
      }
      .launcher[aria-expanded="true"] { display: none; }
    }

    @media (prefers-reduced-motion: reduce) {
      .panel, .panel.open { transition: none; transform: none; }
      .typing span { animation-duration: 2.4s; }
    }
  `;

  // Small inline icons (from the Lucide set, 1.75 stroke) so there is nothing extra to load
  const icon = (paths) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const ICONS = {
    chat: icon('<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>'),
    chevron: icon('<path d="m6 9 6 6 6-6"/>'),
    close: icon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
    send: icon('<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>'),
    book: icon('<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>'),
  };

  // ---------------------------------------------------------------------------
  // 4. Build the HTML
  // ---------------------------------------------------------------------------
  const host = document.createElement("div");
  host.id = "faq-chat-widget";
  const root = host.attachShadow({ mode: "open" });
  const phoneHref = "tel:" + CONFIG.phone.replace(/[^\d+]/g, "");

  root.innerHTML = `
    <style>${STYLES}</style>
    <button class="launcher" type="button" aria-expanded="false" aria-controls="panel"
            aria-label="Chat with ${escapeHtml(CONFIG.businessName)}">
      <span class="icon-open">${ICONS.chat}</span>
      <span class="icon-close">${ICONS.chevron}</span>
    </button>

    <section class="panel" id="panel" role="dialog" aria-modal="false" aria-labelledby="title" hidden>
      <div class="header">
        <div class="header-text">
          <h2 class="title" id="title">${escapeHtml(CONFIG.businessName)}</h2>
          <p class="subtitle">Answers from our FAQ. Or call <a href="${phoneHref}">${escapeHtml(CONFIG.phone)}</a></p>
        </div>
        <button class="close" type="button" aria-label="Close chat">${ICONS.close}</button>
      </div>

      <div class="log" role="log" aria-live="polite" aria-relevant="additions"></div>

      <form class="composer">
        <label class="sr-only" for="question">Your question</label>
        <div class="field">
          <textarea id="question" rows="1" maxlength="${MAX_LENGTH}" placeholder="Ask a question" autocomplete="off"></textarea>
          <button class="send" type="submit" aria-label="Send" disabled>${ICONS.send}</button>
        </div>
        <div class="meta">
          <span>${DEMO_MODE ? "Demo mode: matched from the FAQ in your browser" : "Answers come only from our FAQ"}</span>
          <span class="count" aria-live="off">0/${MAX_LENGTH}</span>
        </div>
      </form>
    </section>
  `;

  // Wait for <body> to exist, then add the widget to the page
  if (document.body) document.body.appendChild(host);
  else document.addEventListener("DOMContentLoaded", () => document.body.appendChild(host));

  const $ = (sel) => root.querySelector(sel);
  const launcher = $(".launcher");
  const panel = $(".panel");
  const log = $(".log");
  const form = $(".composer");
  const input = $("textarea");
  const sendBtn = $(".send");
  const counter = $(".count");

  // ---------------------------------------------------------------------------
  // 5. Open and close
  // ---------------------------------------------------------------------------
  let started = false;

  function openPanel() {
    panel.hidden = false;
    // Wait one frame so the opening transition runs
    requestAnimationFrame(() => panel.classList.add("open"));
    launcher.setAttribute("aria-expanded", "true");
    launcher.setAttribute("aria-label", "Close chat");
    if (!started) {
      started = true;
      addBotMessage(CONFIG.greeting);
      addSuggestions();
    }
    setTimeout(() => input.focus(), 50);
  }

  function closePanel() {
    panel.classList.remove("open");
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-label", "Chat with " + CONFIG.businessName);
    setTimeout(() => { if (!panel.classList.contains("open")) panel.hidden = true; }, 220);
    launcher.focus(); // give keyboard users their place back
  }

  launcher.addEventListener("click", () => (panel.classList.contains("open") ? closePanel() : openPanel()));
  $(".close").addEventListener("click", closePanel);

  // Escape closes the panel from anywhere inside the widget
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && panel.classList.contains("open")) {
      e.preventDefault();
      closePanel();
    }
  });

  // ---------------------------------------------------------------------------
  // 6. Showing messages
  // ---------------------------------------------------------------------------
  function scrollToEnd() {
    log.scrollTop = log.scrollHeight;
  }

  function addUserMessage(text) {
    const msg = document.createElement("div");
    msg.className = "msg user";
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = text; // textContent, never innerHTML: visitor text is never run as HTML
    msg.appendChild(bubble);
    log.appendChild(msg);
    scrollToEnd();
  }

  // answer: the text. options.note: extra line under it. options.source: FAQ question it came from
  function addBotMessage(answer, options = {}) {
    const msg = document.createElement("div");
    msg.className = "msg bot";
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    appendWithPhoneLink(bubble, answer);
    if (options.note) {
      const note = document.createElement("span");
      note.className = "note";
      note.textContent = options.note;
      bubble.appendChild(note);
    }
    msg.appendChild(bubble);
    if (options.source) {
      const src = document.createElement("div");
      src.className = "source";
      src.innerHTML = ICONS.book;
      src.appendChild(document.createTextNode("From our FAQ: " + options.source));
      msg.appendChild(src);
    }
    log.appendChild(msg);
    scrollToEnd();
  }

  // Turns the business phone number inside a message into a tap-to-call link
  function appendWithPhoneLink(el, text) {
    const parts = String(text).split(CONFIG.phone);
    parts.forEach((part, i) => {
      el.appendChild(document.createTextNode(part));
      if (i < parts.length - 1) {
        const a = document.createElement("a");
        a.href = phoneHref;
        a.textContent = CONFIG.phone;
        el.appendChild(a);
      }
    });
  }

  function addSuggestions() {
    const wrap = document.createElement("div");
    wrap.className = "chips";
    CONFIG.suggestions.forEach((label) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      chip.textContent = label;
      chip.addEventListener("click", () => ask(label));
      wrap.appendChild(chip);
    });
    log.appendChild(wrap);
  }

  function showTyping() {
    const msg = document.createElement("div");
    msg.className = "msg bot";
    msg.innerHTML = `<div class="bubble typing"><span></span><span></span><span></span></div>
                     <span class="sr-only">${escapeHtml(CONFIG.businessName)} is typing</span>`;
    log.appendChild(msg);
    scrollToEnd();
    return () => msg.remove();
  }

  // ---------------------------------------------------------------------------
  // 7. Asking a question
  // ---------------------------------------------------------------------------
  let busy = false;

  async function ask(rawText) {
    const text = rawText.trim().slice(0, MAX_LENGTH);
    if (!text || busy) return;
    busy = true;
    const chips = log.querySelector(".chips");
    if (chips) chips.remove(); // suggestions disappear after the first question

    addUserMessage(text);
    input.value = "";
    updateInputState();
    const hideTyping = showTyping();

    let reply;
    try {
      reply = DEMO_MODE ? await answerInDemoMode(text) : await answerFromBackend(text);
    } catch (err) {
      console.warn("[faq-chat-widget]", err);
      reply = { answer: `Sorry, I can't answer right now. Please call us at ${CONFIG.phone}.` };
    }

    hideTyping();
    addBotMessage(reply.answer, { note: reply.note, source: reply.source });
    busy = false;
    updateInputState();
    input.focus();
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    ask(input.value);
  });

  // Enter sends, Shift+Enter adds a new line
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      ask(input.value);
    }
  });

  function updateInputState() {
    const len = input.value.length;
    counter.textContent = `${len}/${MAX_LENGTH}`;
    counter.classList.toggle("limit", len >= MAX_LENGTH);
    sendBtn.disabled = busy || input.value.trim().length === 0;
    // Grow the box with its content, up to the max height set in CSS
    input.style.height = "auto";
    input.style.height = input.scrollHeight + "px";
  }
  input.addEventListener("input", updateInputState);

  // ---------------------------------------------------------------------------
  // 8a. Backend mode: ask the Cloudflare Worker (which asks Claude)
  // ---------------------------------------------------------------------------
  async function answerFromBackend(question) {
    const res = await fetch(CONFIG.backendUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 429) {
      return { answer: data.answer || `You're sending questions quickly. Please wait a minute, or call us at ${CONFIG.phone}.` };
    }
    if (!res.ok || !data.answer) throw new Error("Backend error " + res.status);
    // The Worker returns { answer, note?, source? }
    return data;
  }

  // ---------------------------------------------------------------------------
  // 8b. Demo mode: find the closest FAQ entry with keyword scoring
  // ---------------------------------------------------------------------------
  let faqPromise = null;
  function loadFaq() {
    if (!faqPromise) {
      faqPromise = fetch(FAQ_URL)
        .then((r) => {
          if (!r.ok) throw new Error("Could not load FAQ from " + FAQ_URL);
          return r.json();
        })
        .then((data) => data.faqs || []);
    }
    return faqPromise;
  }

  // Common words that say nothing about the topic
  const STOP_WORDS = new Set(
    "a an the is are am was do does did you your yours we our us i me my it its to of in on at for and or can could will would should have has with what when where which who how there any this that be please hi hello hey about tell".split(" ")
  );

  // Lowercase, strip punctuation, and trim a plural "s" so "nuts" matches "nut"
  function normalize(text) {
    return text.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
  }
  function stem(word) {
    return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
  }
  function words(text) {
    return normalize(text).split(" ").filter((w) => w && !STOP_WORDS.has(w)).map(stem);
  }

  // Words that mean "allergy" without saying which one
  const GENERIC_ALLERGY = new Set(["allergy", "allergic", "allergen", "allergie"]);

  function scoreEntry(entry, question) {
    const qNorm = " " + normalize(question) + " ";
    const qWords = new Set(words(question));
    let score = 0;
    let specific = 0; // points from words other than "allergy"

    // Keywords listed in faq.json are the strongest signal
    for (const kw of entry.keywords || []) {
      const k = normalize(kw);
      const hit = k.includes(" ") ? qNorm.includes(" " + k + " ") : qWords.has(stem(k));
      if (hit) {
        const points = k.includes(" ") ? 3 : 2; // multi-word phrases count a little more
        score += points;
        if (!GENERIC_ALLERGY.has(stem(k))) specific += points;
      }
    }
    // Words shared with the FAQ question add a little
    for (const w of words(entry.question)) {
      if (qWords.has(w)) {
        score += 1;
        if (!GENERIC_ALLERGY.has(w)) specific += 1;
      }
    }
    return { entry, score, specific };
  }

  async function answerInDemoMode(question) {
    const faqs = await loadFaq();
    await new Promise((r) => setTimeout(r, 500 + Math.random() * 400)); // feel like a reply

    const ranked = faqs.map((e) => scoreEntry(e, question)).sort((a, b) => b.score - a.score);
    const best = ranked[0];

    // Too weak a match: say so rather than guess
    if (!best || best.score < 2) return { answer: notSureMessage() };

    // "Do you have allergy info?" with no allergen named: ask which one
    if (best.entry.category === "allergens" && best.specific === 0) {
      const names = faqs
        .filter((e) => e.category === "allergens")
        .map((e) => e.id.replace("allergen-", ""))
        .join(", ")
        .replace(/, ([^,]*)$/, " and $1");
      return { answer: `I have allergen details for ${names}. Which one would you like to know about?` };
    }

    // Allergens: the exact FAQ text, never reworded, plus the safety note
    if (best.entry.category === "allergens") {
      return { answer: best.entry.answer, note: ALLERGY_NOTE, source: best.entry.question };
    }
    return { answer: best.entry.answer, source: best.entry.question };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }
})();
