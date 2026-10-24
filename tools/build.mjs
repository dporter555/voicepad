// Builds everything that's generated from reader.js and the vendored libraries.
// Run `npm run build` after changing reader.js, extension/, or the app files.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { minify } from "terser";
import { zipSync } from "fflate";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const p = (...a) => join(root, ...a);

// 1. Readability (Mozilla, Apache-2.0) for importing web pages in the app.
mkdirSync(p("vendor"), { recursive: true });
copyFileSync(p("node_modules/@mozilla/readability/Readability.js"), p("vendor/Readability.js"));
copyFileSync(p("node_modules/@mozilla/readability/LICENSE.md"), p("vendor/Readability-LICENSE.md"));

// 2. The extension uses the same reader as the phone bookmark.
copyFileSync(p("reader.js"), p("extension/reader.js"));

// 3. Phone bookmark: the whole reader, minified into a javascript: link.
const src = "(function(){" + readFileSync(p("reader.js"), "utf8") + ';window.__voicepad&&window.__voicepad.toggle("auto")})()';
const { code } = await minify(src, { compress: true, mangle: true, format: { comments: false } });
const bookmarklet = "javascript:" + encodeURIComponent(code);
const escaped = bookmarklet.replace(/&/g, "&amp;").replace(/</g, "&lt;");
writeFileSync(p("phone.html"), readFileSync(p("phone.src.html"), "utf8").replace("__BOOKMARKLET__", () => escaped));

// 4. Extension download.
const files = {};
const add = (dir, prefix) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) add(full, prefix + name + "/");
    else files["voicepad-extension/" + prefix + name] = new Uint8Array(readFileSync(full));
  }
};
add(p("extension"), "");
files["voicepad-extension/HOW TO INSTALL.txt"] = new TextEncoder().encode(readFileSync(p("tools/install.txt"), "utf8"));
writeFileSync(p("voicepad-extension.zip"), zipSync(files, { level: 9, mtime: new Date("2026-01-01") }));

// 5. New service worker version whenever any cached app file changes, so phones pick up updates.
const hash = createHash("sha256");
for (const f of ["index.html", "app.css", "app.js", "manifest.webmanifest", "vendor/Readability.js"]) hash.update(readFileSync(p(f)));
const version = hash.digest("hex").slice(0, 10);
const sw = readFileSync(p("sw.js"), "utf8").replace(/const VERSION = "[^"]*";/, `const VERSION = "${version}";`);
writeFileSync(p("sw.js"), sw);

console.log(`Built: phone.html (bookmark ${bookmarklet.length.toLocaleString()} chars), voicepad-extension.zip, sw.js version ${version}`);
