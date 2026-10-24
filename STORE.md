# Publishing Voicepad Reader to the Chrome Web Store

Once it's in the store, anyone can install it in one click with no Developer mode, and updates arrive automatically.

## Steps

1. Run `npm run build`. Upload `voicepad-extension.zip`. (The store accepts it as is; the extra `HOW TO INSTALL.txt` inside is harmless.)
2. Sign up at https://chrome.google.com/webstore/devconsole. There's a one-time $5 registration fee.
3. Click **New item**, upload the zip, and fill in the listing with the text below.
4. Screenshots: at least one 1280×800 or 640×400 image of the player on an article.
5. Privacy tab: paste the answers below. Privacy policy URL: `https://dporter555.github.io/voicepad/privacy.html`
6. Submit for review. Reviews usually take a few days.

Microsoft Edge has its own free store (https://partner.microsoft.com/dashboard/microsoftedge). The same zip works there.

## Listing

**Name:** Voicepad Reader

**Summary (132 characters max):**
Listen to any web page. Voicepad reads articles out loud and highlights each word, with speed and voice controls.

**Description:**

Voicepad Reader turns any article into audio, right on the page.

• Click the Voicepad button (or press Alt+Shift+R) and it finds the article, skips the menus, ads and comments, and starts reading from where you are.
• Each word lights up as it's spoken, and the page scrolls along with it.
• Click any word to jump there.
• Change speed from 0.75× to 3× and pick any voice on your computer.
• Highlight part of a page and right-click to hear just that part.
• Skips citation markers like [12] so articles sound natural.
• Save pages to your Voicepad library to listen later, on the free Voicepad web app.
• On a PDF, one click opens it in Voicepad, ready to read.

No account, no tracking, no ads. Everything stays on your computer.

Tip: Microsoft Edge has very natural free voices. Look for ones marked "Natural".

**Category:** Accessibility (or Productivity)

## Privacy answers

**Single purpose:** Reads the current web page out loud with word highlighting.

**Permission justifications:**
- `activeTab`: to read the text of the page you're on, only after you click the button, use the shortcut or use the right-click menu.
- `scripting`: to add the reader and player to that page.
- `contextMenus`: adds "Read selection aloud" and "Read this page aloud" to the right-click menu.
- `storage`: remembers your chosen speed and voice.
- Host permission for `dporter555.github.io`: to hand a PDF you're viewing to the Voicepad app so it can be read out loud.

**Remote code:** No. All code ships in the package.

**Data usage:** The extension does not collect or transmit user data. Tick none of the data types, and certify the three statements (no selling, no unrelated use, no creditworthiness).
