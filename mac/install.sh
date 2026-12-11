#!/bin/bash
# Voicepad Dictate for Mac: installer
# Hold a key, talk, let go, and your words are typed wherever your cursor is.
# Run it with:
#   /bin/bash -c "$(curl -fsSL https://dporter555.github.io/voicepad/mac/install.sh)"
set -euo pipefail

SITE="https://dporter555.github.io/voicepad/mac"
DATA="$HOME/.voicepad"

step() { printf '\n\033[1;34m==> %s\033[0m\n' "$1"; }
fail() { printf '\n\033[1;31mSomething went wrong: %s\033[0m\n' "$1"; exit 1; }

[ "$(uname)" = "Darwin" ] || fail "this installer is for Macs only."

load_brew() {
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    if [ -x "$b" ]; then eval "$("$b" shellenv)"; return 0; fi
  done
  return 1
}

# 1. Homebrew (free tool that installs the helpers below)
if ! command -v brew >/dev/null 2>&1 && ! load_brew; then
  step "Installing Homebrew. If it asks for your Mac password, type it (you won't see it) and press Return."
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  load_brew || fail "Homebrew didn't install. Run this installer again."
fi

# 2. Recorder + speech engine
step "Installing the recorder and speech engine (a few minutes)…"
brew install sox whisper-cpp

# 3. Hammerspoon (lets a key work in every app)
if [ ! -d "/Applications/Hammerspoon.app" ]; then
  step "Installing Hammerspoon…"
  brew install --cask hammerspoon
fi

BREW_BIN="$(brew --prefix)/bin"
REC="$BREW_BIN/rec"
WHISPER=""
for w in "$BREW_BIN/whisper-cli" "$BREW_BIN/whisper-cpp" "$(command -v whisper-cli || true)"; do
  if [ -n "$w" ] && [ -x "$w" ]; then WHISPER="$w"; break; fi
done
[ -x "$REC" ] || fail "the recorder (sox) is missing."
[ -n "$WHISPER" ] || fail "the speech engine (whisper-cpp) is missing."

# 4. Speech model (runs on this Mac; nothing is sent online)
if [ "$(uname -m)" = "arm64" ]; then NAME="small.en"; else NAME="base.en"; fi
MODEL="$DATA/ggml-$NAME.bin"
mkdir -p "$DATA"
if [ ! -s "$MODEL" ]; then
  step "Downloading the speech model ($NAME)…"
  curl -fL --progress-bar -o "$MODEL.part" \
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-$NAME.bin"
  mv "$MODEL.part" "$MODEL"
fi
# The multilingual "base" model is used when you pick "Any language" (small download).
MULTI="$DATA/ggml-base.bin"
if [ ! -s "$MULTI" ]; then
  if curl -fsL -o "$MULTI.part" "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin"; then
    mv "$MULTI.part" "$MULTI"
  else
    rm -f "$MULTI.part"
  fi
fi

# Speech detector: stops silence or background noise being typed as words.
VAD="$DATA/ggml-silero-v5.1.2.bin"
if [ ! -s "$VAD" ]; then
  if curl -fsL -o "$VAD.part" "https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin"; then
    mv "$VAD.part" "$VAD"
  else
    rm -f "$VAD.part"
  fi
fi

# 5. Check the speech engine (this also makes the first real try faster).
step "Checking the speech engine…"
TEST="$DATA/test.wav"
"$BREW_BIN/sox" -n -r 16000 -c 1 -b 16 "$TEST" trim 0 1
"$WHISPER" -m "$MODEL" -f "$TEST" -l en -nt -np -sns >/dev/null 2>&1 || fail "the speech engine didn't run."
if [ -s "$VAD" ] && "$WHISPER" -m "$MODEL" -f "$TEST" -l en -nt -np -sns --vad -vm "$VAD" >/dev/null 2>&1; then
  echo "Speech detector: on"
else
  VAD=""
  echo "Speech detector: not available (that's OK)"
fi
rm -f "$TEST"

# 6. The dictation script
step "Setting up the hold-to-talk key…"
mkdir -p "$HOME/.hammerspoon"
curl -fsSL "$SITE/voicepad.lua" -o "$HOME/.hammerspoon/voicepad.lua.part"
sed -e "s|__REC__|$REC|" -e "s|__WHISPER__|$WHISPER|" -e "s|__MODEL__|$MODEL|" -e "s|__MULTI__|$MULTI|" -e "s|__VAD__|$VAD|" \
  "$HOME/.hammerspoon/voicepad.lua.part" > "$HOME/.hammerspoon/voicepad.lua"
rm -f "$HOME/.hammerspoon/voicepad.lua.part"
INIT="$HOME/.hammerspoon/init.lua"
touch "$INIT"
grep -q 'require("voicepad")' "$INIT" || printf '\nvoicepad = require("voicepad")\n' >> "$INIT"

# 7. Start it
killall Hammerspoon >/dev/null 2>&1 || true
sleep 1
open -a Hammerspoon

cat <<'DONE'

==========================================================
  Voicepad Dictate is installed!

  Last step: macOS will ask you to allow Hammerspoon.
   • Accessibility: click "Open System Settings", turn ON
     Hammerspoon, then quit and reopen Hammerspoon.
   • Microphone: click "Allow".

  Then: click into any text box, HOLD the Right Option key,
  talk, and let go. Your words appear where the cursor is.

  The 🎙 icon in the menu bar lets you change the key.
==========================================================
DONE
