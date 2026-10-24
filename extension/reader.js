// Voicepad Reader: finds the main text on a page, wraps each word so it can be highlighted,
// and reads it out loud one sentence at a time with a floating player.
(() => {
  if (window.__voicepad) return;

  const synth = window.speechSynthesis;
  const WPM = 170;
  const PRESETS = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const APP = "https://dporter555.github.io/voicepad/";
  const APP_ORIGIN = new URL(APP).origin;
  const CITE = /\[(?:\d+[a-z]?|[a-z]|note \d+|citation needed)(?:\s*[,–-]\s*\d+[a-z]?)*\]/gi;
  const prefs = { rate: 1, voice: "" };
  // The extension keeps settings in its own storage; the phone bookmark falls back to the site's storage.
  const hasStorage = typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
  if (hasStorage) chrome.storage.local.get("vp", r => { if (r && r.vp) Object.assign(prefs, r.vp); if (ui) refreshUI(); });
  else { try { Object.assign(prefs, JSON.parse(localStorage.getItem("voicepad-prefs") || "{}")); } catch (e) {} }
  const savePrefs = () => {
    if (hasStorage) chrome.storage.local.set({ vp: prefs });
    else { try { localStorage.setItem("voicepad-prefs", JSON.stringify(prefs)); } catch (e) {} }
  };

  let active = false, W = [], S = [], wraps = [], touchedParents = new Set();
  let cur = 0, curS = -1, playing = false, token = 0, fallback = null, following = true;
  let host = null, ui = null, styleEl = null;

  /* ---------- finding the text ---------- */
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "CANVAS", "IFRAME", "TEXTAREA", "INPUT", "SELECT", "BUTTON", "MATH", "OBJECT", "TEMPLATE", "VP-W", "VP-PLAYER"]);
  const SKIP_AREA = new Set(["NAV", "ASIDE", "FOOTER", "FORM", "DIALOG"]);
  const SKIP_ROLE = /^(navigation|complementary|contentinfo|banner|dialog|menu|menubar|toolbar|search)$/;
  const JUNK = /(^|[\s_-])(nav|navbar|menu|breadcrumbs?|share|sharing|social|related|recommended|promo|advert|ads?|sponsored|newsletter|subscribe|signup|cookie|consent|comments?|sidebar|footer|toolbar|popup|modal|paywall)([\s_-]|$)/i;

  const visible = el => el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : el.getClientRects().length > 0;
  const textLen = el => (el.innerText || "").replace(/\s+/g, " ").length;

  function findRoot() {
    const scores = new Map();
    document.querySelectorAll("p").forEach(p => {
      const n = p.textContent.trim().length;
      if (n < 40 || !visible(p)) return;
      let a = p.parentElement, w = 1;
      for (let k = 0; k < 3 && a; k++, a = a.parentElement, w /= 2) scores.set(a, (scores.get(a) || 0) + n * w);
    });
    let best = null, bestScore = 0;
    for (const [el, s] of scores) if (s > bestScore) { best = el; bestScore = s; }
    const SEM = 'article, [itemprop="articleBody"], main, [role="main"]';
    if (best) {
      const c = best.closest(SEM);
      if (c && textLen(c) < textLen(best) * 3) best = c;
    } else {
      best = [...document.querySelectorAll(SEM)].filter(visible).sort((a, b) => textLen(b) - textLen(a))[0] || document.body;
    }
    if (textLen(best) < 200) best = document.body;
    const roots = [best];
    const h1 = document.querySelector("h1");
    if (h1 && best !== document.body && !best.contains(h1) && visible(h1) &&
        (h1.compareDocumentPosition(best) & Node.DOCUMENT_POSITION_FOLLOWING)) roots.unshift(h1);
    return roots;
  }

  function makeFilter(root, range) {
    const bad = new Map();
    function isBad(el) {
      if (bad.has(el)) return bad.get(el);
      let r = false;
      if (SKIP_TAGS.has(el.tagName) || el.isContentEditable && el !== root) r = true;
      else if (el !== root && !range) {
        const role = el.getAttribute("role") || "", id = el.id || "", cls = el.getAttribute("class") || "";
        if (SKIP_AREA.has(el.tagName) || SKIP_ROLE.test(role) || el.getAttribute("aria-hidden") === "true" ||
            (el.tagName === "HEADER" && !el.querySelector("h1")) || JUNK.test(cls) || JUNK.test(id)) r = true;
      }
      if (!r && el !== root && el.parentElement) r = isBad(el.parentElement);
      bad.set(el, r);
      return r;
    }
    return node => {
      if (!node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const p = node.parentElement;
      if (!p || isBad(p) || !visible(p)) return NodeFilter.FILTER_REJECT;
      if (range && !range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    };
  }

  const blockCache = new Map();
  function blockOf(el) {
    const start = el;
    while (el && el !== document.body) {
      if (blockCache.has(el)) { blockCache.set(start, blockCache.get(el)); return blockCache.get(el); }
      const d = getComputedStyle(el).display;
      if (!/^inline|^contents$/.test(d)) { blockCache.set(el, el); blockCache.set(start, el); return el; }
      el = el.parentElement;
    }
    return document.body;
  }

  // Split partly-selected text nodes so a selection can be wrapped exactly.
  function prepareRange(range) {
    let sc = range.startContainer, so = range.startOffset, ec = range.endContainer, eo = range.endOffset;
    if (ec.nodeType === 3 && eo < ec.length) { ec.splitText(eo); touchedParents.add(ec.parentNode); }
    if (sc.nodeType === 3 && so > 0) {
      const n = sc.splitText(so); touchedParents.add(sc.parentNode);
      if (ec === sc) ec = n;
      sc = n; so = 0;
    }
    const r = document.createRange();
    r.setStart(sc, so);
    if (ec.nodeType === 3) r.setEnd(ec, ec.length); else r.setEnd(ec, eo);
    return r;
  }

  function collect(mode) {
    let roots, range = null;
    const sel = window.getSelection();
    if (mode === "selection" && sel && sel.rangeCount && String(sel).trim()) {
      range = prepareRange(sel.getRangeAt(0));
      const c = range.commonAncestorContainer;
      roots = [c.nodeType === 1 ? c : c.parentElement];
      sel.removeAllRanges();
    } else roots = findRoot();

    const nodes = [];
    for (const root of roots) {
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: makeFilter(root, range) });
      while (tw.nextNode()) nodes.push(tw.currentNode);
    }

    W = []; let prevEndsInWord = false, prevBlock = null;
    for (const n of nodes) {
      const text = n.nodeValue, blk = blockOf(n.parentElement);
      const frag = document.createDocumentFragment(), re = /\S+/g;
      let last = 0, m, first = true;
      while ((m = re.exec(text))) {
        if (m.index > last) frag.append(text.slice(last, m.index));
        const w = document.createElement("vp-w");
        w.textContent = m[0];
        frag.append(w);
        // A word split across tags (like "Hel<b>lo</b>") is read as one word.
        const glue = first && m.index === 0 && prevEndsInWord && blk === prevBlock;
        W.push({ el: w, t: m[0], blk, glue });
        last = re.lastIndex; first = false;
      }
      if (last < text.length) frag.append(text.slice(last));
      prevEndsInWord = /\S$/.test(text); prevBlock = blk;
      const made = [...frag.childNodes];
      touchedParents.add(n.parentNode);
      n.replaceWith(frag);
      wraps.push({ orig: n, made });
    }
    buildSentences();
  }

  function buildSentences() {
    S = [];
    let s0 = 0;
    const endSentence = /[.!?…]["'”’)\]]*$/;
    for (let i = 0; i <= W.length; i++) {
      const len = i - s0;
      const split = i === W.length || (i > s0 && !W[i].glue && (
        W[i].blk !== W[i - 1].blk || endSentence.test(W[i - 1].t) || len >= 40 || (len >= 25 && /[,;:—]$/.test(W[i - 1].t))));
      if (split && i > s0) {
        let str = "";
        // Citation markers like [12] stay highlighted on the page but aren't read out loud.
        for (let k = s0; k < i; k++) {
          const say = W[k].t.replace(CITE, "");
          if (str && say && !W[k].glue) str += " ";
          W[k].off = str.length; W[k].s = S.length; str += say;
        }
        S.push({ w0: s0, w1: i, str });
        s0 = i;
      }
    }
  }

  function unwrap() {
    for (const { orig, made } of wraps) {
      const anchor = made.find(x => x.parentNode);
      if (anchor) anchor.parentNode.insertBefore(orig, anchor);
      made.forEach(x => x.remove());
    }
    touchedParents.forEach(p => { if (p && p.isConnected) p.normalize(); });
    wraps = []; touchedParents = new Set(); W = []; S = []; blockCache.clear();
  }

  /* ---------- highlighting ---------- */
  function setWord(i, forceScroll) {
    if (!W.length) return;
    i = Math.max(0, Math.min(i, W.length - 1));
    if (W[cur]) W[cur].el.classList.remove("vp-now");
    cur = i; W[cur].el.classList.add("vp-now");
    const s = W[cur].s;
    if (s !== curS) {
      if (S[curS]) for (let k = S[curS].w0; k < S[curS].w1; k++) W[k].el.classList.remove("vp-sent");
      curS = s;
      for (let k = S[s].w0; k < S[s].w1; k++) W[k].el.classList.add("vp-sent");
    }
    if (following || forceScroll) {
      const r = W[cur].el.getBoundingClientRect();
      if (forceScroll || r.top < 70 || r.bottom > innerHeight - 140) W[cur].el.scrollIntoView({ block: "center", behavior: forceScroll ? "auto" : "smooth" });
    }
    updateProgress();
  }

  /* ---------- speech ---------- */
  // One utterance per sentence keeps highlighting accurate and avoids browsers cutting off long speech.
  const pickVoice = () => synth.getVoices().find(v => v.voiceURI === prefs.voice) || null;
  function speakFrom(wi) {
    const my = ++token; clearInterval(fallback);
    const Sn = S[W[wi].s], base = W[wi].off, str = Sn.str.slice(base);
    const u = new SpeechSynthesisUtterance(str);
    const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = document.documentElement.lang || navigator.language;
    u.rate = prefs.rate;
    let gotBoundary = false, t0 = 0;
    setWord(wi);
    const toWord = off => { let k = wi; while (k + 1 < Sn.w1 && W[k + 1].off <= off) k++; if (k !== cur) setWord(k); };
    u.onstart = () => {
      if (my !== token) return; t0 = performance.now();
      // Some voices never report word positions; estimate them from elapsed time instead.
      setTimeout(() => {
        if (my !== token || gotBoundary) return;
        const cps = 14.5 * prefs.rate;
        fallback = setInterval(() => { if (my !== token) return clearInterval(fallback); toWord(base + (performance.now() - t0) / 1000 * cps); }, 90);
      }, 600);
    };
    u.onboundary = e => {
      if (my !== token || (e.name && e.name !== "word")) return;
      gotBoundary = true; clearInterval(fallback); toWord(base + e.charIndex);
    };
    u.onend = () => {
      if (my !== token) return; clearInterval(fallback);
      if (!playing) return;
      if (Sn.w1 >= W.length) { playing = false; setWord(W.length - 1); refreshUI(); say("Finished"); return; }
      speakFrom(Sn.w1);
    };
    u.onerror = e => {
      if (my !== token || e.error === "interrupted" || e.error === "canceled") return;
      clearInterval(fallback); playing = false; refreshUI();
      say(e.error === "not-allowed" ? "Tap the play button to start." : "Reading stopped. Try another voice.");
    };
    synth.speak(u);
  }
  function play() {
    if (!W.length) return;
    if (cur >= W.length - 1) { cur = 0; curS = -1; }
    playing = true; following = true; refreshUI();
    synth.cancel();
    const from = cur;
    setTimeout(() => { if (playing) speakFrom(from); }, 40);
  }
  function pause() { playing = false; token++; clearInterval(fallback); synth.cancel(); refreshUI(); }
  function seek(i, startPlaying) {
    token++; clearInterval(fallback); synth.cancel();
    following = true; setWord(i, true);
    if (playing || startPlaying) { playing = true; refreshUI(); setTimeout(() => { if (playing) speakFrom(cur); }, 40); }
  }
  function prev() { if (!W.length) return; const s = W[cur].s, Sn = S[s]; seek(cur - Sn.w0 > 1 || s === 0 ? Sn.w0 : S[s - 1].w0); }
  function next() { if (!W.length) return; const s = W[cur].s; if (s + 1 < S.length) seek(S[s + 1].w0); }

  /* ---------- player ---------- */
  const PAGE_CSS = `
    vp-w { display: inline !important; }
    vp-w.vp-sent { background: rgba(43, 75, 219, 0.14) !important; padding-right: 0.28em !important; margin-right: -0.28em !important; }
    vp-w.vp-now { background: #ffd84d !important; color: #1a1f2e !important; border-radius: 3px !important; box-shadow: 0 0 0 2px #ffd84d !important; }
    html.vp-active vp-w { cursor: pointer; }`;
  const ICON = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/><path d="M12 7v6M9 10h6"/></svg>'
  };
  const PLAYER_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Atkinson Hyperlegible", "Segoe UI", system-ui, -apple-system, sans-serif; }
    .wrap { position: fixed; left: 50%; transform: translateX(-50%); bottom: max(16px, env(safe-area-inset-bottom, 0px)); z-index: 2147483647;
      width: min(560px, calc(100vw - 24px)); display: flex; flex-direction: column; gap: 8px; }
    .bar { background: #1a1f2e; color: #e8ebf3; border-radius: 18px; box-shadow: 0 12px 34px rgba(0,0,0,.35); padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
    .prog { height: 4px; border-radius: 4px; background: #2e3445; overflow: hidden; }
    .prog i { display: block; height: 100%; width: 0; background: #7d95ff; }
    .row { display: flex; align-items: center; gap: 6px; }
    button, select { font-size: 13px; color: inherit; background: none; border: 0; cursor: pointer; }
    button:focus-visible, select:focus-visible { outline: 2px solid #7d95ff; outline-offset: 2px; }
    .ib { width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; flex: none; }
    .ib:hover { background: #2e3445; }
    .ib svg { width: 20px; height: 20px; display: block; }
    .big { width: 46px; height: 46px; border-radius: 50%; background: #7d95ff; color: #0f1430; display: grid; place-items: center; flex: none; }
    .big svg { width: 22px; height: 22px; display: block; }
    .big:hover { filter: brightness(1.1); }
    .pill { padding: 7px 11px; border-radius: 999px; border: 1px solid #3a4258; white-space: nowrap; font-weight: 700; }
    .pill:hover { border-color: #7d95ff; }
    select { border: 1px solid #3a4258; border-radius: 999px; padding: 7px 8px; min-width: 0; flex: 1; max-width: 190px; background: #1a1f2e; }
    .info { flex: 1; min-width: 0; text-align: right; font-size: 12px; color: #9aa1b5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
    .pop { background: #1a1f2e; color: #e8ebf3; border-radius: 14px; padding: 10px; display: flex; flex-wrap: wrap; gap: 6px; box-shadow: 0 12px 34px rgba(0,0,0,.35); align-self: flex-start; }
    .pop button[aria-pressed="true"] { background: #7d95ff; color: #0f1430; border-color: #7d95ff; }
    .follow { align-self: center; background: #7d95ff; color: #0f1430; font-weight: 700; padding: 8px 14px; border-radius: 999px; box-shadow: 0 8px 20px rgba(0,0,0,.3); }
    .msg { align-self: center; background: #1a1f2e; color: #e8ebf3; padding: 8px 14px; border-radius: 10px; font-size: 13px; box-shadow: 0 8px 20px rgba(0,0,0,.3); max-width: 100%; text-align: center; }
    [hidden] { display: none !important; }
    @media (max-width: 460px) { select { max-width: 92px; } .info { display: none; } .row { gap: 3px; } .ib { width: 34px; } }`;

  function buildPlayer() {
    styleEl = document.createElement("style"); styleEl.textContent = PAGE_CSS; document.documentElement.appendChild(styleEl);
    host = document.createElement("vp-player");
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${PLAYER_CSS}</style>
      <div class="wrap">
        <div class="msg" id="msg" hidden></div>
        <button class="follow" id="follow" type="button" hidden>Jump back to where I'm reading</button>
        <div class="pop" id="speedPop" hidden></div>
        <div class="bar" role="region" aria-label="Voicepad player">
          <div class="prog"><i id="prog"></i></div>
          <div class="row">
            <button class="pill" id="speed" type="button" title="Reading speed">1×</button>
            <button class="ib" id="prev" type="button" title="Previous sentence">${ICON.prev}</button>
            <button class="big" id="play" type="button" title="Play">${ICON.play}</button>
            <button class="ib" id="next" type="button" title="Next sentence">${ICON.next}</button>
            <select id="voice" title="Voice" aria-label="Voice"></select>
            <span class="info" id="info"></span>
            <button class="ib" id="save" type="button" title="Save to your Voicepad library">${ICON.save}</button>
            <button class="ib" id="close" type="button" title="Stop and close (Esc)">${ICON.close}</button>
          </div>
        </div>
      </div>`;
    const $ = id => root.getElementById(id);
    ui = { $, root };
    $("play").addEventListener("click", () => playing ? pause() : play());
    $("prev").addEventListener("click", prev);
    $("next").addEventListener("click", next);
    $("close").addEventListener("click", close);
    $("save").addEventListener("click", saveToLibrary);
    $("follow").addEventListener("click", () => { following = true; $("follow").hidden = true; if (W[cur]) setWord(cur, true); });
    $("speed").addEventListener("click", () => { $("speedPop").hidden = !$("speedPop").hidden; });
    PRESETS.forEach(r => {
      const b = document.createElement("button"); b.type = "button"; b.className = "pill"; b.textContent = r + "×"; b.dataset.r = r;
      b.addEventListener("click", () => { prefs.rate = r; savePrefs(); $("speedPop").hidden = true; refreshUI(); if (playing) seek(cur); });
      $("speedPop").appendChild(b);
    });
    $("voice").addEventListener("change", e => { prefs.voice = e.target.value; savePrefs(); if (playing) seek(cur); });
    document.documentElement.appendChild(host);
    loadVoices();
    try { synth.addEventListener("voiceschanged", loadVoices); } catch (e) {}
  }

  const GOOD = /natural|neural|online|enhanced|premium|google/i;
  function loadVoices() {
    if (!ui) return;
    const voices = synth.getVoices(), sel = ui.$("voice");
    const lang = (document.documentElement.lang || navigator.language || "en").slice(0, 2).toLowerCase();
    const mine = voices.filter(v => v.lang.toLowerCase().startsWith(lang));
    const ordered = mine.filter(v => GOOD.test(v.name)).concat(mine.filter(v => !GOOD.test(v.name)), voices.filter(v => !mine.includes(v)));
    if (!prefs.voice && ordered[0]) { prefs.voice = ordered[0].voiceURI; savePrefs(); }
    sel.textContent = "";
    if (!ordered.length) { const o = document.createElement("option"); o.textContent = "Default voice"; o.value = ""; sel.appendChild(o); }
    ordered.forEach(v => {
      const o = document.createElement("option"); o.value = v.voiceURI;
      o.textContent = v.name.replace(/^(Microsoft|Google)\s+/, "").replace(/\s+Online \(Natural\)/, " (Natural)") + (mine.includes(v) ? "" : " · " + v.lang);
      sel.appendChild(o);
    });
    sel.value = prefs.voice;
  }

  function refreshUI() {
    if (!ui) return;
    const $ = ui.$;
    $("play").innerHTML = playing ? ICON.pause : ICON.play;
    $("play").title = playing ? "Pause" : "Play";
    $("speed").textContent = prefs.rate + "×";
    $("speedPop").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", +b.dataset.r === prefs.rate));
    if ($("voice").value !== prefs.voice && prefs.voice) $("voice").value = prefs.voice;
    updateProgress();
  }
  function updateProgress() {
    if (!ui) return;
    const n = W.length, pct = n > 1 ? cur / (n - 1) * 100 : 0;
    ui.$("prog").style.width = pct + "%";
    const mins = Math.ceil((n - cur) / (WPM * prefs.rate));
    ui.$("info").textContent = n ? (mins <= 1 ? "Under a minute left" : mins + " min left") : "";
  }
  let msgTimer;
  function say(text, ms) {
    if (!ui) return;
    const m = ui.$("msg"); m.textContent = text; m.hidden = false;
    clearTimeout(msgTimer); msgTimer = setTimeout(() => { m.hidden = true; }, ms || 3000);
  }

  /* ---------- Save to Voicepad ---------- */
  // Opens the Voicepad app in a new tab and hands it the article once it says it's ready.
  function articleText() {
    let out = "", prevBlk = null;
    for (const w of W) {
      if (prevBlk && w.blk !== prevBlk) out += "\n\n";
      else if (out && !w.glue) out += " ";
      out += w.t; prevBlk = w.blk;
    }
    return out.trim();
  }
  function pageTitle() {
    const og = document.querySelector('meta[property="og:title"]');
    const h1 = document.querySelector("h1");
    return ((og && og.content) || (h1 && h1.textContent) || document.title || location.hostname).replace(/\s+/g, " ").trim().slice(0, 200);
  }
  function saveToLibrary() {
    const text = articleText();
    if (!text) { say("There's nothing to save on this page."); return; }
    pause();
    const id = Math.random().toString(36).slice(2);
    const msg = { type: "voicepad-import", id, title: pageTitle(), text, url: location.href };
    const win = window.open(APP + "#import", "_blank");
    if (!win) { say("Your browser blocked the Voicepad tab. Allow pop-ups for this site, then try again.", 6000); return; }
    let tries = 0;
    const send = () => { try { win.postMessage(msg, APP_ORIGIN); } catch (e) {} };
    const onMsg = e => {
      if (e.origin !== APP_ORIGIN || !e.data) return;
      if (e.data.type === "voicepad-ready") send();
      if (e.data.type === "voicepad-imported" && e.data.id === id) done();
    };
    const timer = setInterval(() => { if (++tries > 60) done(); else send(); }, 500);
    function done() { clearInterval(timer); window.removeEventListener("message", onMsg); }
    window.addEventListener("message", onMsg);
    say("Saving to your Voicepad library…");
  }

  /* ---------- page events ---------- */
  function onClick(e) {
    const w = e.target.closest && e.target.closest("vp-w");
    if (!w || e.target.closest("a") || String(window.getSelection()).trim()) return;
    const i = W.findIndex(x => x.el === w);
    if (i < 0) return;
    e.preventDefault(); e.stopPropagation();
    seek(i, true);
  }
  function onUserScroll() {
    if (playing && following) { following = false; if (ui) ui.$("follow").hidden = false; }
  }
  function onKey(e) {
    if (e.key !== "Escape") return;
    const t = document.activeElement;
    if (t && (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable)) return;
    close();
  }

  /* ---------- open / close ---------- */
  function open(mode) {
    if (!synth) return;
    active = true; cur = 0; curS = -1; following = true;
    buildPlayer();
    collect(mode);
    document.documentElement.classList.add("vp-active");
    document.addEventListener("click", onClick, true);
    window.addEventListener("wheel", onUserScroll, { passive: true });
    window.addEventListener("touchmove", onUserScroll, { passive: true });
    document.addEventListener("keydown", onKey, true);
    refreshUI();
    if (!W.length) { say("Couldn't find text to read here. Select some text, right-click it and choose Read selection aloud.", 6000); return; }
    // Start from the first word on screen, like picking up where your eyes are.
    let start = 0;
    if (mode !== "selection") { const k = W.findIndex(w => w.el.getBoundingClientRect().bottom > 60); if (k > 0) start = S[W[k].s].w0; }
    cur = start;
    play();
  }
  function close() {
    pause();
    if (S[curS]) for (let k = S[curS].w0; k < S[curS].w1; k++) W[k].el.classList.remove("vp-sent");
    unwrap();
    document.removeEventListener("click", onClick, true);
    window.removeEventListener("wheel", onUserScroll);
    window.removeEventListener("touchmove", onUserScroll);
    document.removeEventListener("keydown", onKey, true);
    document.documentElement.classList.remove("vp-active");
    if (host) host.remove();
    if (styleEl) styleEl.remove();
    try { synth.removeEventListener("voiceschanged", loadVoices); } catch (e) {}
    host = ui = styleEl = null; active = false;
  }

  window.__voicepad = {
    toggle(mode) {
      const hasSel = String(window.getSelection() || "").trim().length > 0;
      if (!active) return open(mode === "selection" || (mode === "auto" && hasSel) ? "selection" : "page");
      if (mode === "selection" || (mode === "auto" && hasSel)) { close(); return open("selection"); }
      playing ? pause() : play();
    },
    get state() { return { active, playing, words: W.length, sentences: S.length, cur }; }
  };
})();
