# Voicepad

Listen to anything. Voicepad reads text, web pages, PDFs (even scanned ones), Word files and photos of pages out loud, highlighting each word as it's spoken. It also types what you say.

**Live app:** https://dporter555.github.io/voicepad/

It comes in three parts that share one reader:

| | What it is | Where |
|---|---|---|
| **App** | Installable web app with your library, reader, player and talk-to-type. Works offline and appears in the phone's Share menu once installed. | `index.html`, `app.js`, `app.css`, `sw.js` |
| **Browser extension** | Reads the page you're on, right on the page. Chrome, Edge, Brave. | `extension/` (download: `voicepad-extension.zip`) |
| **Phone bookmark** | The same reader as a bookmark for iPhone Safari and Android Chrome. | `phone.html` (built from `phone.src.html`) |
| **Mac dictation** | Hold a key, talk, let go: text is typed in any app, with fillers and spoken corrections cleaned up; highlight text and hold a second key to edit it by voice. Runs on-device (whisper.cpp, Ollama + Gemma 3, Hammerspoon). | `mac.html`, `mac/install.sh`, `mac/voicepad.lua` |

## Features

- **Reader:** sentence shading and word-by-word highlighting, tap any word to jump there, auto-scroll with "jump back", speed from 0.75× to 3×, voice picker, sleep timer, text size.
- **Library:** remembers where you stopped in every document. Everything is stored on the device, with no account.
- **Getting things in:** paste text or a link; open PDF, Word (.docx), text or HTML files; take photos of pages; share from other apps (Android, installed app); or **Save to Voicepad** from the extension or phone bookmark.
- **Text recognition:** photos and scanned PDFs are read with Tesseract.js, on the device.
- **Cleaner listening:** skips citation markers like `[12]` and `[3, 4]`. A pronunciation list fixes names the voice gets wrong.
- **Talk to type:** dictation with spoken punctuation ("period", "comma", "new paragraph").

Voices come from the device or browser. Edge's "Natural" voices and iPhone's "Enhanced" and "Premium" voices sound best.

## Project layout

```
index.html, app.css, app.js   the app
sw.js                         offline cache + Share-menu receiver (version stamped by the build)
manifest.webmanifest          install info, share target
reader.js                     the on-page reader shared by the extension and phone bookmark
extension/                    extension manifest, background script and icons (reader.js is copied in by the build)
phone.src.html                phone setup page template (the build inserts the bookmark code)
extension.html, privacy.html  setup and privacy pages
vendor/                       Mozilla Readability (Apache-2.0), copied in by the build
tools/build.mjs               build script
```

## Making changes

```
npm install
npm run build     # after editing reader.js, extension/ or any app file
npm run serve     # http://localhost:8080
```

The build copies `reader.js` into the extension, regenerates the phone bookmark in `phone.html`, zips the extension into `voicepad-extension.zip`, copies Readability into `vendor/`, and gives the service worker a new version so installed apps update. Commit the built files: GitHub Pages serves the repo as it is.

The app's address is set in two places, the `APP` constant in `reader.js` and in `extension/background.js`, plus `host_permissions` in `extension/manifest.json`. Change all three if the site moves.

## Hosting

GitHub Pages: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**.

## Chrome Web Store

See [STORE.md](STORE.md) for the listing text and steps.
