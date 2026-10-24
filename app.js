(() => {
  const $ = id => document.getElementById(id);
  const synth = window.speechSynthesis;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const LIB = "voicepad-lib-v1", PREF = "voicepad-prefs-v1";
  const CDN = "https://cdnjs.cloudflare.com/ajax/libs/";
  const ICON = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
  };

  /* ---------- storage ---------- */
  const read = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const LANGS = ["en-US", "en-GB", "es-ES", "fr-FR", "de-DE", "pt-BR", "it-IT", "hi-IN"];
  const navLang = LANGS.find(l => l.toLowerCase() === (navigator.language || "").toLowerCase()) || LANGS.find(l => l.slice(0, 2) === (navigator.language || "en").slice(0, 2)) || "en-US";
  const prefs = Object.assign({ rate: 1, voice: "", size: 1.3, lang: navLang, skipCites: true, prons: [] }, read(PREF, {}));
  const savePrefs = () => write(PREF, prefs);

  const SAMPLE = {
    id: "sample", title: "Welcome to Voicepad (sample)", pos: 0, updated: Date.now(), url: "",
    text: "Welcome to Voicepad. Press the big play button at the bottom and this page will be read out loud to you.\n\nAs it reads, the sentence you're on is shaded and the word being spoken lights up in yellow. Tap any word to jump there. Use the arrows on either side of the play button to go back or skip ahead one sentence at a time.\n\nTap the speed button to listen faster or slower. Most people start at one and a half times and work their way up. The moon button sets a sleep timer, and Voice lets you pick a different reader.\n\nTo add your own things, go back to your library. You can paste text or a link, open a PDF or Word document, take a photo of a page, or just talk and let Voicepad type it for you. Voicepad remembers where you stopped in every document."
  };
  let docs = read(LIB, null);
  if (!Array.isArray(docs)) docs = [SAMPLE];
  function saveLib() { if (!write(LIB, docs)) toast("Your library is full. Delete a document to keep saving."); }
  function newDoc(text, title, url) {
    return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: title || titleFrom(text), text, pos: 0, updated: Date.now(), url: url || "" };
  }
  function titleFrom(text) {
    const line = (text.trim().split("\n")[0] || "").trim();
    return line ? (line.length > 60 ? line.slice(0, 57).replace(/\s+\S*$/, "") + "…" : line) : "Untitled";
  }

  /* ---------- small UI helpers ---------- */
  let toastTimer;
  function toast(msg) { const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3000); }
  const wordCount = t => (t.trim().match(/\S+/g) || []).length;
  const WPM = 170;
  function fmtTime(sec) { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0"); }
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  function show(view) {
    ["vLib", "vRead", "vEdit"].forEach(v => { $(v).hidden = v !== view; });
    $("player").hidden = view !== "vRead";
    closePops();
    window.scrollTo(0, 0);
  }
  function libNotice(html) { const n = $("libNotice"); n.innerHTML = html; n.hidden = !html; }
  function busy(text) { $("busy").hidden = !text; if (text) $("busyText").textContent = text; }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  /* ---------- library ---------- */
  const armed = {};
  function renderLib() {
    const box = $("docs"); box.textContent = "";
    if (!docs.length) { const e = document.createElement("div"); e.className = "empty"; e.textContent = "Nothing here yet. Paste some text, open a file, take a photo or start talking to add your first document."; box.appendChild(e); return; }
    docs.slice().sort((a, b) => b.updated - a.updated).forEach(d => {
      const n = wordCount(d.text), pct = n ? Math.min(100, Math.round(d.pos / Math.max(1, n - 1) * 100)) : 0;
      const row = document.createElement("div"); row.className = "doc";
      const open = document.createElement("button"); open.className = "open"; open.type = "button";
      const t = document.createElement("span"); t.className = "t"; t.textContent = d.title;
      const m = document.createElement("span"); m.className = "m";
      m.textContent = (d.url ? hostOf(d.url) + " · " : "") + n.toLocaleString() + " words · " + Math.max(1, Math.round(n / WPM)) + " min" + (pct ? " · " + (pct >= 100 ? "finished" : pct + "% listened") : "");
      const bar = document.createElement("span"); bar.className = "bar"; const fill = document.createElement("i"); fill.style.width = pct + "%"; bar.appendChild(fill);
      open.append(t, m, bar); open.addEventListener("click", () => openDoc(d.id));
      const del = document.createElement("button"); del.type = "button"; del.className = "del"; del.textContent = "Delete";
      del.setAttribute("aria-label", "Delete " + d.title);
      del.addEventListener("click", () => {
        if (!armed[d.id]) { armed[d.id] = setTimeout(() => { delete armed[d.id]; del.textContent = "Delete"; del.classList.remove("armed"); }, 2500); del.textContent = "Tap to confirm"; del.classList.add("armed"); return; }
        clearTimeout(armed[d.id]); delete armed[d.id];
        docs = docs.filter(x => x.id !== d.id); saveLib(); renderLib(); toast("Deleted");
      });
      const play = document.createElement("button"); play.type = "button"; play.className = "play"; play.innerHTML = ICON.play;
      play.setAttribute("aria-label", "Listen to " + d.title);
      play.addEventListener("click", () => openDoc(d.id, true));
      row.append(open, del, play); box.appendChild(row);
    });
  }
  function addDoc(d) { docs.push(d); saveLib(); renderLib(); return d; }

  $("addPaste").addEventListener("click", () => openEditor(null));
  $("addTalk").addEventListener("click", () => openEditor(null, true));
  ["addFile", "addPhoto"].forEach(id => $(id).addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $(id === "addFile" ? "fileIn" : "photoIn").click(); }
  }));
  const isUrl = t => /^https?:\/\/\S+$/i.test(t.trim());
  document.addEventListener("paste", e => {
    if ($("vLib").hidden || (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) return;
    const t = e.clipboardData && e.clipboardData.getData("text");
    if (!t || !t.trim()) return;
    e.preventDefault();
    if (isUrl(t)) importUrl(t.trim());
    else { const d = addDoc(newDoc(t)); toast("Added from clipboard"); openDoc(d.id); }
  });

  /* ---------- loading helpers ---------- */
  const loaded = {};
  function loadScript(src) {
    return loaded[src] || (loaded[src] = new Promise((res, rej) => {
      const s = document.createElement("script"); s.src = src; s.onload = res;
      s.onerror = () => { delete loaded[src]; rej(new Error("load")); };
      document.head.appendChild(s);
    }));
  }
  async function getPdfjs() {
    await loadScript(CDN + "pdf.js/3.11.174/pdf.min.js");
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = CDN + "pdf.js/3.11.174/pdf.worker.min.js";
    return window.pdfjsLib;
  }
  const OCR_LANG = { en: "eng", es: "spa", fr: "fra", de: "deu", pt: "por", it: "ita", hi: "hin" };
  let ocrWorker = null, ocrWorkerLang = "", ocrProgress = null;
  async function getOcr() {
    const lang = OCR_LANG[prefs.lang.slice(0, 2)] || "eng";
    if (ocrWorker && ocrWorkerLang === lang) return ocrWorker;
    await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js");
    if (ocrWorker) { try { await ocrWorker.terminate(); } catch (e) {} }
    busy("Getting text recognition ready (first time takes a moment)…");
    ocrWorker = await window.Tesseract.createWorker(lang, 1, { logger: m => { if (ocrProgress && m.status === "recognizing text") ocrProgress(m.progress); } });
    ocrWorkerLang = lang;
    return ocrWorker;
  }
  async function ocr(image, label) {
    const w = await getOcr();
    ocrProgress = p => busy(label + " " + Math.round(p * 100) + "%");
    busy(label + " 0%");
    const { data } = await w.recognize(image);
    ocrProgress = null;
    return cleanOcr(data.text || "");
  }
  function cleanOcr(t) {
    return t.replace(/\r/g, "").replace(/-\n(?=\p{Ll})/gu, "").replace(/([^\n])\n(?!\n)/g, "$1 ").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  }

  /* ---------- reading files ---------- */
  async function pdfToText(buf) {
    const pdfjs = await getPdfjs();
    const doc = await pdfjs.getDocument({ data: buf }).promise;
    const pages = []; let emptyPages = 0;
    for (let p = 1; p <= doc.numPages; p++) {
      busy("Reading page " + p + " of " + doc.numPages + "…");
      const tc = await (await doc.getPage(p)).getTextContent();
      let line = "", out = "", lastY = null;
      for (const it of tc.items) {
        // A jump in height means a new line even when the PDF doesn't mark one.
        const y = it.transform ? it.transform[5] : null;
        if (line && lastY !== null && y !== null && Math.abs(y - lastY) > 2) { out += line.trimEnd() + "\n"; line = ""; }
        if (y !== null && it.str) lastY = y;
        line += it.str;
        if (it.hasEOL) { out += line.trimEnd() + "\n"; line = ""; }
      }
      out += line;
      const clean = out.replace(/[ \t]+\n/g, "\n").replace(/-\n(?=[a-z])/g, "").replace(/([^\n.!?:])\n(?=[a-z(])/g, "$1 ").trim();
      if (clean.replace(/\s/g, "").length < 25) emptyPages++;
      pages.push(clean);
    }
    // Mostly-empty pages mean a scanned PDF: render each page and recognize the text instead.
    if (emptyPages > doc.numPages / 2) {
      const out = [];
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p), vp = page.getViewport({ scale: 2 });
        const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
        await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
        out.push(await ocr(c, "Recognizing text on page " + p + " of " + doc.numPages + "…"));
        c.width = c.height = 0;
      }
      return out.filter(Boolean).join("\n\n");
    }
    return pages.filter(Boolean).join("\n\n");
  }
  async function docxToText(buf) {
    await loadScript(CDN + "mammoth/1.6.0/mammoth.browser.min.js");
    const r = await window.mammoth.extractRawText({ arrayBuffer: buf });
    return r.value.replace(/\n{3,}/g, "\n\n").trim();
  }
  const BLOCKS = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,figcaption,dt,dd,td,th";
  function blocksToText(root) {
    const list = [...root.querySelectorAll(BLOCKS)].filter(el => !el.parentElement.closest(BLOCKS));
    if (!list.length) return (root.textContent || "").replace(/[ \t]+/g, " ").trim();
    return list.map(el => el.textContent.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n\n");
  }
  async function htmlToArticle(html, url) {
    const d = new DOMParser().parseFromString(html, "text/html");
    if (url) { const b = d.createElement("base"); b.href = url; d.head.prepend(b); }
    let title = (d.querySelector('meta[property="og:title"]') || {}).content || d.title || "", text = "";
    try {
      await loadScript("vendor/Readability.js");
      const art = new window.Readability(d.cloneNode(true)).parse();
      if (art && art.content) {
        title = art.title || title;
        text = blocksToText(new DOMParser().parseFromString(art.content, "text/html").body);
      }
    } catch (e) {}
    if (!text.trim() && d.body) { d.querySelectorAll("script,style,noscript,nav,footer,header,aside,form").forEach(x => x.remove()); text = blocksToText(d.body); }
    return { title: title.trim(), text };
  }
  async function ocrImages(files) {
    const parts = [];
    for (let i = 0; i < files.length; i++) {
      parts.push(await ocr(files[i], files.length > 1 ? "Reading photo " + (i + 1) + " of " + files.length + "…" : "Reading your photo…"));
    }
    return parts.filter(Boolean).join("\n\n");
  }

  async function openFile(f) {
    const name = (f.name || "").toLowerCase(), base = (f.name || "Document").replace(/\.[^.]+$/, "");
    libNotice(""); busy("Opening " + (f.name || "file") + "…");
    try {
      let t, title = base;
      if (name.endsWith(".pdf") || f.type === "application/pdf") t = await pdfToText(await f.arrayBuffer());
      else if (name.endsWith(".docx") || f.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") t = await docxToText(await f.arrayBuffer());
      else if (name.endsWith(".doc")) { libNotice("Old .doc Word files can't be opened. In Word, use <b>Save As</b> and pick <b>.docx</b>, then open that."); return; }
      else if ((f.type || "").startsWith("image/")) { t = await ocrImages([f]); title = "Photo, " + new Date().toLocaleDateString(); }
      else if (/\.html?$/.test(name) || f.type === "text/html") { const a = await htmlToArticle(await f.text()); t = a.text; title = a.title || base; }
      else t = await f.text();
      if (!t || !t.trim()) { libNotice("That file has no text Voicepad could find. If it's a photo or scan, make sure the text is sharp and well lit, and try again."); return; }
      const d = addDoc(newDoc(t, title)); openDoc(d.id);
    } catch (err) {
      console.error(err);
      libNotice("Couldn't open that file. PDFs, Word files and photos need an internet connection the first time. Check you're online and try again.");
    } finally { busy(""); }
  }
  $("fileIn").addEventListener("change", e => { const f = e.target.files[0]; e.target.value = ""; if (f) openFile(f); });
  $("photoIn").addEventListener("change", async e => {
    const files = [...e.target.files]; e.target.value = "";
    if (!files.length) return;
    libNotice("");
    try {
      const t = await ocrImages(files);
      if (!t.trim()) { libNotice("Couldn't find any text in that photo. Try again closer up, with the page flat and well lit."); return; }
      const d = addDoc(newDoc(t, "Photo, " + new Date().toLocaleDateString())); openDoc(d.id);
    } catch (err) { console.error(err); libNotice("Couldn't read that photo. Text recognition needs an internet connection the first time."); }
    finally { busy(""); }
  });
  let dragDepth = 0;
  document.addEventListener("dragenter", e => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { dragDepth++; $("drop").hidden = false; } });
  document.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("drop").hidden = true; } });
  document.addEventListener("dragover", e => e.preventDefault());
  document.addEventListener("drop", e => {
    e.preventDefault(); dragDepth = 0; $("drop").hidden = true;
    const f = e.dataTransfer && e.dataTransfer.files[0];
    if (f) { stop(); show("vLib"); renderLib(); openFile(f); }
  });

  /* ---------- links, sharing and Save to Voicepad ---------- */
  async function importUrl(url) {
    show("vLib"); libNotice(""); busy("Getting " + hostOf(url) + "…");
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error("http " + r.status);
      const ct = r.headers.get("content-type") || "";
      let title, text;
      if (/pdf/i.test(ct) || /\.pdf($|\?)/i.test(url)) { text = await pdfToText(await r.arrayBuffer()); title = decodeURIComponent(url.split("/").pop().split("?")[0].replace(/\.pdf$/i, "")) || hostOf(url); }
      else ({ title, text } = await htmlToArticle(await r.text(), url));
      if (!text.trim()) throw new Error("empty");
      const d = addDoc(newDoc(text, title || hostOf(url), url)); openDoc(d.id);
    } catch (e) {
      libNotice("Voicepad couldn't download <b>" + esc(hostOf(url) || "that page") + "</b>. Most websites don't let other sites fetch their pages. Instead, <a href=\"" + esc(url) + "\" target=\"_blank\" rel=\"noopener\">open the page</a>, start the Voicepad extension or phone bookmark there, and tap <b>Save to Voicepad</b>.");
    } finally { busy(""); }
  }

  const handled = new Set();
  async function handleImport(d) {
    const url = typeof d.url === "string" && /^https?:/i.test(d.url) ? d.url : "";
    const title = typeof d.title === "string" ? d.title.slice(0, 200).trim() : "";
    if (typeof d.pdfBase64 === "string") {
      show("vLib"); busy("Opening PDF…");
      try {
        const bin = atob(d.pdfBase64), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const text = await pdfToText(bytes.buffer);
        if (!text.trim()) { libNotice("That PDF has no text Voicepad could find."); return; }
        const doc = addDoc(newDoc(text, title || "PDF", url)); openDoc(doc.id, true);
      } catch (e) { libNotice("Couldn't open that PDF."); } finally { busy(""); }
      return;
    }
    if (typeof d.text !== "string" || !d.text.trim()) return;
    const existing = url && docs.find(x => x.url === url && x.text === d.text);
    const doc = existing || addDoc(newDoc(d.text.slice(0, 3e6), title, url));
    if (typeof d.pos === "number" && d.pos > 0) { doc.pos = Math.floor(d.pos); saveLib(); }
    toast(existing ? "Already in your library" : "Saved" + (url ? " from " + hostOf(url) : ""));
    openDoc(doc.id);
  }
  // The extension and phone bookmark open this page and send the article with postMessage.
  window.addEventListener("message", e => {
    const d = e.data;
    if (!d || typeof d !== "object" || d.type !== "voicepad-import") return;
    const reply = () => { try { e.source && e.source.postMessage({ type: "voicepad-imported", id: d.id }, e.origin && e.origin !== "null" ? e.origin : "*"); } catch (err) {} };
    if (d.id && handled.has(d.id)) return reply();
    if (d.id) handled.add(d.id);
    reply();
    handleImport(d);
  });
  function announceReady() {
    if (!window.opener) return;
    let n = 0;
    const t = setInterval(() => {
      try { window.opener.postMessage({ type: "voicepad-ready" }, "*"); } catch (e) { clearInterval(t); }
      if (++n > 40 || handled.size) clearInterval(t);
    }, 250);
  }

  async function handleLaunchParams() {
    const q = new URLSearchParams(location.search);
    const clean = () => history.replaceState(null, "", location.pathname);
    if (q.has("share")) {
      clean();
      try {
        const cache = await caches.open("voicepad-share");
        const keys = await cache.keys();
        let fields = {}; const files = [];
        for (const k of keys) {
          const r = await cache.match(k);
          if (k.url.endsWith("/fields")) fields = await r.json();
          else files.push(new File([await r.blob()], decodeURIComponent(r.headers.get("x-name") || "shared"), { type: r.headers.get("content-type") || "" }));
          await cache.delete(k);
        }
        if (files.length) { for (const f of files) await openFile(f); return; }
        return handleSharedText(fields);
      } catch (e) { libNotice("Couldn't open what you shared. Try again."); }
      return;
    }
    if (q.has("text") || q.has("url") || q.has("title")) {
      const f = { title: q.get("title") || "", text: q.get("text") || "", url: q.get("url") || "" };
      clean();
      return handleSharedText(f);
    }
    if (q.has("pdf")) {
      const u = q.get("pdf"); clean();
      if (/^https?:/i.test(u)) return importUrl(u);
      return libNotice("To listen to a PDF saved on your device, tap <b>Open a file</b> and choose it.");
    }
    if (location.hash === "#import") { clean(); announceReady(); }
  }
  function handleSharedText({ title, text, url }) {
    text = (text || "").trim(); url = (url || "").trim();
    const found = !url && text.match(/https?:\/\/\S+/);
    // Apps often share just a link, sometimes with the title in front of it.
    if (!url && found && text.replace(found[0], "").trim().length < 200) url = found[0];
    if (url && (!text || text === url || text.length < 200)) return importUrl(url);
    if (text) { const d = addDoc(newDoc(text, title, url)); openDoc(d.id); }
  }

  /* ---------- parsing text into paragraphs / sentences / words ---------- */
  let doc = null, words = [], sents = [], wordEls = [], sentEls = [];
  const CITE = /\[(?:\d+[a-z]?|[a-z]|note \d+)(?:\s*[,–-]\s*\d+[a-z]?)*\]/gi;
  let pronMap = new Map();
  function buildPronMap() { pronMap = new Map(prefs.prons.map(p => [p.w.toLowerCase(), p.say])); }
  function sayFor(t) {
    let s = prefs.skipCites ? t.replace(CITE, "") : t;
    if (pronMap.size && s) {
      const m = s.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}][\p{L}\p{N}'’.\-]*?)(['’]s)?([^\p{L}\p{N}]*)$/u);
      if (m && pronMap.has(m[2].toLowerCase())) s = m[1] + pronMap.get(m[2].toLowerCase()) + (m[3] || "") + m[4];
    }
    return s;
  }
  // Citations that contain spaces, like "[3, 4]" or "[citation needed]", span several words.
  // Returns word index -> what to say (just any punctuation after the closing bracket).
  function spacedCitations(ws) {
    const out = new Map();
    for (let k = 0; k < ws.length; k++) {
      if (!/^\[(\d+[a-z]?[,–-]?|citation)$/i.test(ws[k])) continue;
      let j = k + 1;
      while (j < ws.length && j - k < 12 && !ws[j].includes("]")) { if (!/^\d+[a-z]?[,–-]?$/.test(ws[j])) break; j++; }
      if (j < ws.length && /^(\d+[a-z]?|needed)\]/i.test(ws[j])) {
        for (let m = k; m < j; m++) out.set(m, "");
        out.set(j, ws[j].replace(/^[^\]]*\]/, ""));
        k = j;
      }
    }
    return out;
  }
  function splitLong(s) {
    if (s.length <= 220) return [s];
    const parts = s.split(/(?<=[,;:—–])\s+/); const out = []; let buf = "";
    for (const p of parts) { if (buf && (buf + " " + p).length > 220) { out.push(buf); buf = p; } else buf = buf ? buf + " " + p : p; }
    if (buf) out.push(buf);
    return out.flatMap(x => { if (x.length <= 260) return [x]; const w = x.split(/\s+/), r = []; for (let i = 0; i < w.length; i += 35) r.push(w.slice(i, i + 35).join(" ")); return r; });
  }
  function parse(text) {
    words = []; sents = [];
    buildPronMap();
    const paras = text.replace(/\r/g, "").split(/\n+/).map(p => p.trim()).filter(Boolean);
    paras.forEach((p, pi) => {
      const raw = p.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)\s*/g) || [p];
      const list = [];
      raw.map(s => s.trim()).filter(Boolean).forEach(s => splitLong(s).forEach(x => list.push(x)));
      list.forEach(s => {
        const ws = s.split(/\s+/).filter(Boolean);
        const si = sents.length, w0 = words.length; let str = "";
        const silent = prefs.skipCites ? spacedCitations(ws) : new Map();
        ws.forEach((w, k) => {
          const say = silent.has(k) ? silent.get(k) : sayFor(w);
          if (say && str) str += " ";
          words.push({ t: w, s: si, off: str.length });
          str += say;
        });
        sents.push({ p: pi, w0, w1: words.length, str });
      });
    });
  }
  function renderText() {
    const box = $("rText"); box.textContent = ""; wordEls = []; sentEls = [];
    let p = null, lastP = -1;
    sents.forEach((S, si) => {
      if (S.p !== lastP) { p = document.createElement("p"); box.appendChild(p); lastP = S.p; } else p.appendChild(document.createTextNode(" "));
      const span = document.createElement("span"); span.className = "s";
      for (let i = S.w0; i < S.w1; i++) {
        if (i > S.w0) span.appendChild(document.createTextNode(" "));
        const w = document.createElement("span"); w.className = "w"; w.textContent = words[i].t; w.dataset.i = i;
        span.appendChild(w); wordEls[i] = w;
      }
      p.appendChild(span); sentEls[si] = span;
    });
    if (!words.length) { const e = document.createElement("p"); e.style.color = "var(--muted)"; e.textContent = "This document is empty. Tap the pencil to add text."; box.appendChild(e); }
  }

  /* ---------- reader ---------- */
  let cur = 0, curS = -1, following = true, posTimer;
  function applySize() { document.documentElement.style.setProperty("--read-size", prefs.size + "rem"); }
  applySize();
  function openDoc(id, autoplay) {
    stop();
    doc = docs.find(d => d.id === id); if (!doc) return;
    parse(doc.text); renderText();
    $("rTitle").textContent = doc.title;
    const src = $("rSource");
    if (doc.url) { src.href = doc.url; src.textContent = "From " + hostOf(doc.url); src.hidden = false; } else src.hidden = true;
    $("scrub").max = Math.max(0, words.length - 1);
    show("vRead");
    curS = -1; cur = 0;
    const start = doc.pos >= words.length - 1 ? 0 : doc.pos || 0;
    setWord(start, true);
    following = true; $("followBtn").hidden = true;
    if (autoplay) play();
  }
  function setWord(i, scroll) {
    if (!words.length) { updateTimes(); return; }
    i = Math.max(0, Math.min(i, words.length - 1));
    if (wordEls[cur]) wordEls[cur].classList.remove("now");
    cur = i; wordEls[cur].classList.add("now");
    const s = words[cur].s;
    if (s !== curS) { if (sentEls[curS]) sentEls[curS].classList.remove("cur"); curS = s; sentEls[s].classList.add("cur"); }
    $("scrub").value = cur; updateTimes();
    if (following || scroll) keepInView(wordEls[cur], scroll);
    if (doc) { doc.pos = cur; clearTimeout(posTimer); posTimer = setTimeout(() => { doc.updated = Date.now(); saveLib(); }, 1500); }
  }
  function keepInView(el, force) {
    const r = el.getBoundingClientRect(), top = 90, bottom = innerHeight - 190;
    if (force || r.top < top || r.bottom > bottom) {
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches && !force;
      window.scrollBy({ top: r.top - innerHeight * 0.36, behavior: smooth ? "smooth" : "auto" });
    }
  }
  function updateTimes() {
    const rate = prefs.rate, n = words.length;
    $("tNow").textContent = fmtTime(cur / (WPM * rate) * 60);
    $("tLeft").textContent = "-" + fmtTime((n - cur) / (WPM * rate) * 60);
  }
  ["wheel", "touchmove"].forEach(ev => window.addEventListener(ev, () => {
    if (!$("vRead").hidden && playing && following) { following = false; $("followBtn").hidden = false; }
  }, { passive: true }));
  $("followBtn").addEventListener("click", () => { following = true; $("followBtn").hidden = true; if (wordEls[cur]) keepInView(wordEls[cur], true); });
  $("rText").addEventListener("click", e => {
    const w = e.target.closest(".w"); if (!w) return;
    if (String(window.getSelection()).trim()) return;
    following = true; $("followBtn").hidden = true;
    seek(+w.dataset.i, true);
  });
  $("backBtn").addEventListener("click", () => { stop(); show("vLib"); renderLib(); });
  $("smallerBtn").addEventListener("click", () => { prefs.size = Math.max(0.95, +(prefs.size - 0.1).toFixed(2)); applySize(); savePrefs(); });
  $("biggerBtn").addEventListener("click", () => { prefs.size = Math.min(2.4, +(prefs.size + 0.1).toFixed(2)); applySize(); savePrefs(); });
  $("editBtn").addEventListener("click", () => { stop(); openEditor(doc); });
  $("scrub").addEventListener("input", e => { following = true; $("followBtn").hidden = true; setWord(+e.target.value, true); });
  $("scrub").addEventListener("change", e => { if (playing) seek(+e.target.value, true); });

  /* ---------- speech engine ---------- */
  // One utterance per sentence keeps highlighting accurate and avoids browsers cutting off long speech.
  let playing = false, token = 0, fallback = null, voices = [];
  function pickVoice() { return voices.find(v => v.voiceURI === prefs.voice) || null; }
  function setPlayUI() { $("playBtn").innerHTML = playing ? ICON.pause : ICON.play; $("playBtn").setAttribute("aria-label", playing ? "Pause" : "Play"); }
  function finish() { playing = false; setPlayUI(); setWord(words.length - 1); toast("Finished"); }
  function speakFrom(wi) {
    const my = ++token; clearInterval(fallback);
    const S = sents[words[wi].s], base = words[wi].off, str = S.str.slice(base);
    setWord(wi);
    if (!str.trim()) { setTimeout(() => { if (my !== token || !playing) return; if (S.w1 >= words.length) finish(); else speakFrom(S.w1); }, 0); return; }
    const u = new SpeechSynthesisUtterance(str);
    const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = prefs.rate;
    let gotBoundary = false, t0 = 0;
    const toWord = off => { let k = wi; while (k + 1 < S.w1 && words[k + 1].off <= off) k++; if (k !== cur) setWord(k); };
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
      if (S.w1 >= words.length) return finish();
      speakFrom(S.w1);
    };
    u.onerror = e => {
      if (my !== token || e.error === "interrupted" || e.error === "canceled") return;
      clearInterval(fallback); playing = false; setPlayUI();
      toast(e.error === "not-allowed" ? "Tap play to start listening." : "Reading stopped (" + e.error + "). Try another voice.");
    };
    synth.speak(u);
  }
  function play() {
    if (!synth) { toast("This browser can't read out loud. Try Chrome, Edge or Safari."); return; }
    if (!words.length) return;
    if (cur >= words.length - 1) setWord(0, true);
    playing = true; setPlayUI();
    synth.cancel();
    const from = cur;
    setTimeout(() => { if (playing) speakFrom(from); }, 40);
  }
  function stop() { playing = false; token++; clearInterval(fallback); if (synth) synth.cancel(); setPlayUI(); }
  function seek(i, startPlaying) {
    token++; clearInterval(fallback); if (synth) synth.cancel();
    setWord(i, true);
    if (playing || startPlaying) { playing = true; setPlayUI(); setTimeout(() => { if (playing) speakFrom(cur); }, 40); }
  }
  function prevSentence() {
    if (!words.length) return;
    const S = sents[words[cur].s];
    seek(cur - S.w0 > 1 || words[cur].s === 0 ? S.w0 : sents[words[cur].s - 1].w0);
  }
  function nextSentence() {
    if (!words.length) return;
    const s = words[cur].s; if (s + 1 < sents.length) seek(sents[s + 1].w0);
  }
  $("playBtn").addEventListener("click", () => playing ? stop() : play());
  $("prevBtn").addEventListener("click", prevSentence);
  $("nextBtn").addEventListener("click", nextSentence);
  setPlayUI();

  /* ---------- speed, sleep timer, voice ---------- */
  const PRESETS = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const fmtRate = r => (Math.round(r * 100) / 100).toString() + "×";
  function setRate(r, restart) {
    prefs.rate = Math.round(r * 100) / 100; savePrefs();
    $("speedBtn").textContent = fmtRate(prefs.rate); $("speedVal").textContent = fmtRate(prefs.rate);
    $("speed").value = prefs.rate; $("wpm").textContent = Math.round(WPM * prefs.rate);
    $("presets").querySelectorAll(".pill").forEach(b => b.setAttribute("aria-pressed", +b.dataset.r === prefs.rate));
    updateTimes();
    if (restart && playing) seek(cur);
  }
  PRESETS.forEach(r => { const b = document.createElement("button"); b.type = "button"; b.className = "pill"; b.dataset.r = r; b.textContent = fmtRate(r); b.addEventListener("click", () => setRate(r, true)); $("presets").appendChild(b); });
  $("speed").addEventListener("input", e => setRate(+e.target.value, false));
  $("speed").addEventListener("change", e => setRate(+e.target.value, true));
  setRate(prefs.rate, false);

  let sleepEnd = 0, sleepTick = null;
  function setSleep(min) {
    clearInterval(sleepTick);
    sleepEnd = min ? Date.now() + min * 60000 : 0;
    const tick = () => {
      const left = sleepEnd - Date.now();
      if (sleepEnd && left <= 0) { sleepEnd = 0; clearInterval(sleepTick); if (playing) stop(); toast("Sleep timer: reading paused"); }
      $("sleepLeft").textContent = sleepEnd ? Math.ceil(left / 60000) + "m" : "";
      $("sleepBtn").classList.toggle("on", !!sleepEnd);
      $("sleepOpts").querySelectorAll(".pill").forEach(b => b.setAttribute("aria-pressed", (+b.dataset.m === min && !!sleepEnd) || (!sleepEnd && b.dataset.m === "0")));
    };
    if (sleepEnd) sleepTick = setInterval(tick, 5000);
    tick();
  }
  [0, 5, 10, 15, 30, 45, 60].forEach(m => {
    const b = document.createElement("button"); b.type = "button"; b.className = "pill"; b.dataset.m = m;
    b.textContent = m ? m + " min" : "Off";
    b.addEventListener("click", () => { setSleep(m); closePops(); toast(m ? "Reading will pause in " + m + " minutes" : "Sleep timer off"); });
    $("sleepOpts").appendChild(b);
  });
  setSleep(0);

  const GOOD = /natural|neural|online|enhanced|premium|google/i;
  function loadVoices() {
    if (!synth) return;
    voices = synth.getVoices();
    const lang = (prefs.lang || navigator.language || "en").slice(0, 2).toLowerCase();
    const mine = voices.filter(v => v.lang.toLowerCase().startsWith(lang));
    const rec = mine.filter(v => GOOD.test(v.name)).concat(mine.filter(v => !GOOD.test(v.name)));
    const others = voices.filter(v => !v.lang.toLowerCase().startsWith(lang)).sort((a, b) => a.lang.localeCompare(b.lang));
    if (!prefs.voice && rec[0]) { prefs.voice = rec[0].voiceURI; savePrefs(); }
    const list = $("vlist"); list.textContent = "";
    const group = (label, vs) => {
      if (!vs.length) return;
      const h = document.createElement("div"); h.className = "grp-h"; h.textContent = label; list.appendChild(h);
      vs.forEach(v => {
        const b = document.createElement("button"); b.type = "button"; b.className = "vopt"; b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", v.voiceURI === prefs.voice);
        const n = document.createElement("span"); n.textContent = v.name.replace(/^(Microsoft|Google)\s+/, "");
        const l = document.createElement("small"); l.textContent = v.lang;
        b.append(n, l);
        b.addEventListener("click", () => {
          prefs.voice = v.voiceURI; savePrefs(); loadVoices();
          if (playing) seek(cur);
          else { synth.cancel(); const u = new SpeechSynthesisUtterance("Hi, this is how I sound."); u.voice = v; u.lang = v.lang; u.rate = prefs.rate; synth.speak(u); }
        });
        list.appendChild(b);
      });
    };
    group("Your language", rec); group("Other languages", others);
    if (!voices.length) { const e = document.createElement("p"); e.className = "sub"; e.textContent = "Your device's default voice will be used."; list.appendChild(e); }
    const v = pickVoice(); $("vName").textContent = v ? " · " + v.name.replace(/^(Microsoft|Google)\s+/, "").split(/\s[-(]/)[0].slice(0, 18) : "";
  }
  if (synth) { loadVoices(); try { synth.addEventListener("voiceschanged", loadVoices); } catch (e) { synth.onvoiceschanged = loadVoices; } }

  function closePops() { ["speedPop", "voicePop", "sleepPop", "settings"].forEach(id => { $(id).hidden = true; }); }
  function togglePop(id) { const p = $(id), was = p.hidden; closePops(); p.hidden = !was; }
  $("speedBtn").addEventListener("click", e => { e.stopPropagation(); togglePop("speedPop"); });
  $("sleepBtn").addEventListener("click", e => { e.stopPropagation(); togglePop("sleepPop"); });
  $("voiceBtn").addEventListener("click", e => { e.stopPropagation(); togglePop("voicePop"); });
  document.addEventListener("click", e => { if (!e.target.closest(".pop, .sheetpop")) closePops(); });

  /* ---------- settings ---------- */
  function renderPron() {
    const box = $("pronList"); box.textContent = "";
    prefs.prons.forEach((p, i) => {
      const row = document.createElement("div");
      const s = document.createElement("span"); s.textContent = p.w + "  →  " + p.say;
      const b = document.createElement("button"); b.type = "button"; b.textContent = "Remove"; b.setAttribute("aria-label", "Remove " + p.w);
      b.addEventListener("click", () => { prefs.prons.splice(i, 1); savePrefs(); renderPron(); });
      row.append(s, b); box.appendChild(row);
    });
  }
  $("settingsBtn").addEventListener("click", e => {
    e.stopPropagation(); closePops();
    $("lang").value = prefs.lang; $("skipCites").checked = !!prefs.skipCites; renderPron();
    $("settings").hidden = false;
  });
  $("settingsClose").addEventListener("click", closePops);
  $("lang").addEventListener("change", e => { prefs.lang = e.target.value; savePrefs(); loadVoices(); });
  $("skipCites").addEventListener("change", e => { prefs.skipCites = e.target.checked; savePrefs(); });
  $("pronForm").addEventListener("submit", e => {
    e.preventDefault();
    const w = $("pronWord").value.trim().replace(/\s+/g, " "), say = $("pronSay").value.trim();
    if (!w || !say) return;
    if (/\s/.test(w)) { toast("Add one word at a time"); return; }
    prefs.prons = prefs.prons.filter(p => p.w.toLowerCase() !== w.toLowerCase()).concat([{ w, say }]);
    savePrefs(); renderPron(); $("pronWord").value = ""; $("pronSay").value = ""; $("pronWord").focus();
    if (synth) { synth.cancel(); synth.speak(new SpeechSynthesisUtterance(say)); }
  });

  /* ---------- save as file ---------- */
  $("saveBtn").addEventListener("click", () => {
    if (!doc || !doc.text.trim()) { toast("Nothing to save yet"); return; }
    const filename = (doc.title.replace(/[^\w\- ]+/g, "").trim().slice(0, 50) || "voicepad") + ".txt";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([doc.text], { type: "text/plain;charset=utf-8" }));
    a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast("Saved " + filename);
  });

  /* ---------- editor + dictation ---------- */
  const ta = $("edText");
  let editing = null;
  function edCount() { const n = wordCount(ta.value); $("edCount").textContent = n.toLocaleString() + (n === 1 ? " word" : " words"); }
  function edNotice(html) { const n = $("edNotice"); n.innerHTML = html; n.hidden = !html; }
  function openEditor(d, talk) {
    editing = d;
    $("edTitle").value = d ? d.title : ""; ta.value = d ? d.text : "";
    edNotice(""); edCount(); show("vEdit");
    ta.focus();
    if (talk) startListening();
  }
  function commitEditor() {
    stopListening();
    const text = ta.value, title = $("edTitle").value.trim();
    if (!editing) {
      if (!text.trim()) { show("vLib"); renderLib(); return null; }
      if (isUrl(text)) { importUrl(text.trim()); return "url"; }
      editing = addDoc(newDoc(text, title));
    } else {
      if (editing.text !== text) editing.pos = 0;
      editing.text = text; editing.title = title || titleFrom(text); editing.updated = Date.now();
      if (!docs.includes(editing)) docs.push(editing);
      saveLib();
    }
    return editing;
  }
  ta.addEventListener("input", edCount);
  $("edDone").addEventListener("click", () => { const d = commitEditor(); if (d && d !== "url") openDoc(d.id); });
  $("edBack").addEventListener("click", () => { if (commitEditor() !== "url") { show("vLib"); renderLib(); } });

  let rec = null, listening = false, wantListening = false;
  const COMMANDS = [
    [/\s*\bnew paragraph\b\s*/gi, "\n\n"], [/\s*\bnew line\b\s*/gi, "\n"],
    [/\s*\bfull stop\b/gi, "."], [/\s*\bperiod\b/gi, "."], [/\s*\bcomma\b/gi, ","],
    [/\s*\bquestion mark\b/gi, "?"], [/\s*\bexclamation (mark|point)\b/gi, "!"],
    [/\s*\bsemicolon\b/gi, ";"], [/\s*\bcolon\b/gi, ":"]
  ];
  function insertAtCursor(raw) {
    let t = raw.trim(); COMMANDS.forEach(([re, rep]) => { t = t.replace(re, rep); });
    if (!t) return;
    const s = ta.selectionStart, e = ta.selectionEnd, before = ta.value.slice(0, s), after = ta.value.slice(e);
    const prev = before.slice(-1);
    if ((!before.trim() || /[.!?\n]\s*$/.test(before)) && /^[a-z]/.test(t)) t = t[0].toUpperCase() + t.slice(1);
    if (prev && !/\s/.test(prev) && !/^[.,!?:;\n]/.test(t)) t = " " + t;
    ta.value = before + t + after;
    const pos = before.length + t.length; ta.setSelectionRange(pos, pos);
    edCount();
  }
  function micHelp(kind) {
    if (kind === "unsupported") edNotice("<b>This browser can't type what you say.</b> Use <b>Chrome</b> or <b>Edge</b> on a computer or Android, or <b>Safari</b> on iPhone or Mac. You can still type or paste here.");
    else if (kind === "denied") edNotice("<b>The microphone is blocked.</b> Allow it for this site: tap the icon next to the web address, turn on <b>Microphone</b>, then try again.");
    else if (kind === "no-speech") $("edState").textContent = "Didn't hear anything. Still listening…";
    else edNotice("Talking stopped (" + esc(kind) + "). Press Start talking to try again.");
  }
  function updateMic() {
    $("micBtn").classList.toggle("on", listening); $("micBtn").setAttribute("aria-pressed", listening);
    $("micLabel").textContent = listening ? "Stop talking" : "Start talking";
  }
  function startListening() {
    if (!SR) { micHelp("unsupported"); return; }
    stop();
    rec = new SR(); rec.lang = prefs.lang; rec.continuous = true; rec.interimResults = true;
    rec.onstart = () => { listening = true; updateMic(); edNotice(""); $("edState").textContent = "Listening… speak now"; };
    rec.onresult = e => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) insertAtCursor(r[0].transcript); else interim += r[0].transcript; }
      $("interim").textContent = interim;
    };
    rec.onerror = e => {
      if (["not-allowed", "service-not-allowed", "audio-capture"].includes(e.error)) { wantListening = false; micHelp("denied"); }
      else if (e.error !== "aborted") micHelp(e.error);
    };
    rec.onend = () => {
      $("interim").textContent = "";
      if (wantListening) { try { rec.start(); return; } catch (err) {} }
      listening = false; updateMic(); $("edState").textContent = "Say \"new line\", \"period\" or \"comma\" while talking.";
    };
    wantListening = true;
    try { rec.start(); } catch (err) { wantListening = false; micHelp("denied"); }
  }
  function stopListening() { wantListening = false; if (rec) { try { rec.stop(); } catch (e) {} } listening = false; updateMic(); }
  $("micBtn").addEventListener("click", () => listening ? stopListening() : startListening());

  /* ---------- keyboard ---------- */
  document.addEventListener("keydown", e => {
    const a = document.activeElement;
    const typing = a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== "range" && a.type !== "checkbox";
    if (!$("vRead").hidden && !typing) {
      if (e.key === " " && !e.target.closest("button")) { e.preventDefault(); playing ? stop() : play(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); prevSentence(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); nextSentence(); }
      else if (e.key === "Escape") { if ([...document.querySelectorAll(".pop")].some(p => !p.hidden)) closePops(); else { stop(); show("vLib"); renderLib(); } }
    } else if (e.key === "Escape") closePops();
    if (!$("vEdit").hidden && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "m") { e.preventDefault(); $("micBtn").click(); }
  });
  window.addEventListener("pagehide", () => { if (doc) saveLib(); stop(); });

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) navigator.serviceWorker.register("sw.js").catch(() => {});

  // Files opened with Voicepad from the computer's file manager (installed app only).
  if ("launchQueue" in window) window.launchQueue.setConsumer(async p => { for (const h of p.files || []) await openFile(await h.getFile()); });

  saveLib(); renderLib();
  handleLaunchParams();
  window.voicepadImport = d => handleImport(d);
})();
