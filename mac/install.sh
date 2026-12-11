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

# 6. On-device AI that takes out "um"s, fixes mistakes and edits text when you ask.
#    If anything here fails, dictation still works with basic clean-up.
AI_MODEL=""
AI_NAME="gemma3:4b"
MEM_GB=$(( $(sysctl -n hw.memsize 2>/dev/null || echo 0) / 1073741824 ))
if [ "$MEM_GB" -lt 16 ]; then
  step "Skipping the writing helper AI: it needs 16 GB of memory and this Mac has ${MEM_GB} GB."
  echo "Dictation still works, with basic clean-up (takes out um/uh, \"scratch that\", \"new paragraph\")."
elif step "Installing the writing helper AI (about 3.5 GB, takes a while)…" && brew install ollama; then
  brew services restart ollama >/dev/null 2>&1 || brew services start ollama >/dev/null 2>&1 || true
  for _ in $(seq 1 30); do
    curl -fs http://127.0.0.1:11434/api/version >/dev/null 2>&1 && break
    sleep 1
  done
  if "$BREW_BIN/ollama" pull "$AI_NAME"; then
    if curl -fs http://127.0.0.1:11434/api/chat -d '{"model":"'"$AI_NAME"'","stream":false,"keep_alive":"0","messages":[{"role":"user","content":"Say OK"}]}' | grep -q '"content"'; then
      AI_MODEL="$AI_NAME"
      echo "Writing helper: on"
    fi
  fi
fi
[ -n "$AI_MODEL" ] || echo "Writing helper: not available (dictation still works, with basic clean-up)"

# 7. The dictation script
step "Setting up the hold-to-talk key…"
mkdir -p "$HOME/.hammerspoon"
curl -fsSL "$SITE/voicepad.lua" -o "$HOME/.hammerspoon/voicepad.lua.part"
sed -e "s|__REC__|$REC|" -e "s|__WHISPER__|$WHISPER|" -e "s|__MODEL__|$MODEL|" -e "s|__MULTI__|$MULTI|" -e "s|__VAD__|$VAD|" -e "s|__AI_MODEL__|$AI_MODEL|" \
  "$HOME/.hammerspoon/voicepad.lua.part" > "$HOME/.hammerspoon/voicepad.lua"
rm -f "$HOME/.hammerspoon/voicepad.lua.part"
INIT="$HOME/.hammerspoon/init.lua"
touch "$INIT"
grep -q 'require("voicepad")' "$INIT" || printf '\nvoicepad = require("voicepad")\n' >> "$INIT"

# 8. Start it
killall Hammerspoon >/dev/null 2>&1 || true
sleep 1
open -a Hammerspoon

cat <<'DONE'

==========================================================
  Voicepad Dictate is installed!

  Last step: macOS will ask you to allow Hammerspoon.
   • Accessibility: click "Open System Settings", turn ON
     Hammerspoon, then click the hammer icon at the top of
     the screen and choose "Reload Config".
   • Microphone: click "Allow".

  TALK: click into any text box, HOLD Right Option, talk,
  and let go. Your words appear where the cursor is.

  EDIT: highlight some text, HOLD Right Command, say what
  to change ("make this more professional"), and let go.

  The 🎙 icon in the menu bar lets you pick the writing
  style (Exact, Clean or Professional) and change keys.
==========================================================
DONE
