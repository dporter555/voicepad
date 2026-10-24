// Injects the reader into the current tab when the toolbar button, shortcut or right-click menu is used.
const APP = "https://dporter555.github.io/voicepad/";
const looksLikePdf = url => /^https?:.*\.pdf($|[?#])/i.test(url || "");

async function run(tab, mode) {
  if (!tab || tab.id == null) return;
  if (looksLikePdf(tab.url)) return openPdf(tab);
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["reader.js"] });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: m => window.__voicepad && window.__voicepad.toggle(m),
      args: [mode]
    });
  } catch (e) {
    // Browser pages, the extension store and the built-in PDF viewer don't allow extensions.
    chrome.action.setBadgeBackgroundColor({ color: "#d32f3f", tabId: tab.id });
    chrome.action.setBadgeText({ text: "!", tabId: tab.id });
    chrome.action.setTitle({ tabId: tab.id, title: "Voicepad can't read this kind of page. For PDFs, open them in the Voicepad app instead." });
  }
}

// The browser's PDF viewer blocks extensions, so download the PDF and open it in the Voicepad app.
async function openPdf(tab) {
  let data = null;
  try {
    const r = await fetch(tab.url);
    if (!r.ok) throw new Error("http " + r.status);
    const bytes = new Uint8Array(await r.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    data = { type: "voicepad-import", pdfBase64: btoa(bin), title: decodeURIComponent(tab.url.split("/").pop().split(/[?#]/)[0].replace(/\.pdf$/i, "")), url: tab.url };
  } catch (e) {}
  if (!data) { chrome.tabs.create({ url: APP + "?pdf=" + encodeURIComponent(tab.url) }); return; }
  const app = await chrome.tabs.create({ url: APP });
  const deliver = async () => {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: app.id }, world: "MAIN", args: [data],
        func: d => { const go = (n) => window.voicepadImport ? window.voicepadImport(d) : n < 50 && setTimeout(() => go(n + 1), 200); go(0); }
      });
    } catch (e) {}
  };
  const listener = (id, info) => { if (id === app.id && info.status === "complete") { chrome.tabs.onUpdated.removeListener(listener); deliver(); } };
  chrome.tabs.onUpdated.addListener(listener);
}

chrome.action.onClicked.addListener(tab => run(tab, "auto"));

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "vp-selection", title: "Read selection aloud", contexts: ["selection"] });
  chrome.contextMenus.create({ id: "vp-page", title: "Read this page aloud", contexts: ["page"] });
});

chrome.contextMenus.onClicked.addListener((info, tab) => run(tab, info.menuItemId === "vp-selection" ? "selection" : "page"));
