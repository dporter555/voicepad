-- Voicepad Dictate for Mac
-- Hold a key, talk, let go: your words are typed wherever your cursor is.
-- Speech is turned into text on this Mac (whisper.cpp). Nothing is sent online.
-- Installed by https://dporter555.github.io/voicepad/mac.html

local M = {}

-- Filled in by the installer.
local REC = "__REC__"          -- sox "rec" (records the microphone)
local WHISPER = "__WHISPER__"  -- whisper.cpp command line
local MODEL = "__MODEL__"      -- English speech model
local MULTI = "__MULTI__"      -- any-language speech model
local VAD = "__VAD__"          -- speech detector model ("" if not supported)
local HELP = "https://dporter555.github.io/voicepad/mac.html"

local KEYS = {
  { id = "rightalt",  code = 61, flag = "alt",  name = "Right Option" },
  { id = "rightcmd",  code = 54, flag = "cmd",  name = "Right Command" },
  { id = "rightctrl", code = 62, flag = "ctrl", name = "Right Control" },
  { id = "fn",        code = 63, flag = "fn",   name = "fn / Globe" },
}
local LANGS = {
  { id = "en",   name = "English" },
  { id = "auto", name = "Any language (auto)" },
}

local MIN_SECONDS = 0.35 -- shorter taps are ignored
local WAV = hs.fs.temporaryDirectory() .. "voicepad-dictate.wav"

local state = { rec = nil, started = 0, busy = false, alert = nil, held = false }

local function setting(name, default)
  local v = hs.settings.get("voicepad." .. name)
  if v == nil then return default end
  return v
end

local function currentKey()
  local id = setting("key", "rightalt")
  for _, k in ipairs(KEYS) do if k.id == id then return k end end
  return KEYS[1]
end

local function showStatus(text)
  if state.alert then hs.alert.closeSpecific(state.alert) end
  state.alert = hs.alert.show(text, { textSize = 18, radius = 14, fadeInDuration = 0.05, fadeOutDuration = 0.1 },
    hs.screen.mainScreen(), 600)
end

local function hideStatus()
  if state.alert then hs.alert.closeSpecific(state.alert) end
  state.alert = nil
end

local function flash(text, seconds)
  hideStatus()
  hs.alert.show(text, { textSize = 16, radius = 14 }, hs.screen.mainScreen(), seconds or 3)
end

-- Turn whisper's output into clean text.
local function clean(out)
  local text = (out or ""):gsub("\r", " "):gsub("\n", " ")
  text = text:gsub("%[[^%]]*%]", " ")   -- [BLANK_AUDIO], [Music]
  text = text:gsub("%([^%)]*%)", function(s)
    -- drop sound tags like (laughs) but keep real parentheses with several words
    if not s:find(" ") or #s < 14 then return " " end
    return s
  end)
  text = text:gsub("%*[^%*]*%*", " ")   -- *coughs*
  text = text:gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
  if VAD == "" then
    local bare = text:lower():gsub("[%p%s]", "")
    local PHANTOM = { you = true, thankyou = true, thanksforwatching = true, thankyouforwatching = true, bye = true }
    if PHANTOM[bare] then return "" end
  end
  return text
end

-- Put the text where the cursor is, then put the old clipboard back.
local function typeText(text)
  local saved = hs.pasteboard.readAllData()
  hs.pasteboard.setContents(text .. " ")
  hs.timer.doAfter(0.05, function()
    hs.eventtap.keyStroke({ "cmd" }, "v", 0)
    hs.timer.doAfter(0.6, function()
      if saved and next(saved) then hs.pasteboard.writeAllData(saved) end
    end)
  end)
end

local function transcribe()
  state.busy = true
  showStatus("✍️  Writing…")
  local lang = setting("lang", "en")
  local model = MODEL
  if lang ~= "en" and hs.fs.attributes(MULTI) then model = MULTI end
  local args = { "-m", model, "-f", WAV, "-l", lang, "-nt", "-np", "-sns" }
  if VAD ~= "" and hs.fs.attributes(VAD) then
    for _, a in ipairs({ "--vad", "-vm", VAD }) do table.insert(args, a) end
  end
  local task = hs.task.new(WHISPER, function(code, out, err)
    state.busy = false
    hideStatus()
    os.remove(WAV)
    if code ~= 0 then
      flash("Voicepad couldn't turn that into text.\n" .. ((err or ""):sub(1, 160)), 5)
      return
    end
    local text = clean(out)
    if text ~= "" then typeText(text) else flash("Didn't hear anything", 1.5) end
  end, args)
  if not task or not task:start() then
    state.busy = false
    flash("Voicepad: speech engine is missing. Run the installer again.", 5)
  end
end

local function startRecording()
  if state.rec or state.busy then return end
  os.remove(WAV)
  local task = hs.task.new(REC, nil, { "-q", "-c", "1", "-r", "16000", "-b", "16", WAV })
  if not task or not task:start() then
    flash("Voicepad: recorder is missing. Run the installer again.", 5)
    return
  end
  state.rec = task
  state.started = hs.timer.secondsSinceEpoch()
  showStatus("🎙  Listening…  (let go when done)")
end

local function stopRecording(cancel)
  local task = state.rec
  if not task then return end
  state.rec = nil
  local long = (hs.timer.secondsSinceEpoch() - state.started) >= MIN_SECONDS
  if cancel or not long then
    hideStatus()
    task:setCallback(function() os.remove(WAV) end)
    if task:isRunning() then task:interrupt() end
    return
  end
  if not task:isRunning() then
    hideStatus()
    flash("Voicepad couldn't use the microphone.\nAllow Hammerspoon in System Settings → Privacy & Security → Microphone.", 6)
    return
  end
  task:setCallback(function() transcribe() end)
  task:interrupt() -- Ctrl-C makes sox finish the file properly
end

-- Watch the hold-to-talk key.
M.flagsTap = hs.eventtap.new({ hs.eventtap.event.types.flagsChanged }, function(e)
  if not setting("enabled", true) then return false end
  local key = currentKey()
  if e:getKeyCode() ~= key.code then return false end
  local down = e:getFlags()[key.flag] == true
  if down and not state.held then
    state.held = true
    startRecording()
  elseif not down and state.held then
    state.held = false
    stopRecording(false)
  end
  return false
end)

-- If another key is pressed while holding (e.g. Option+E for é), it wasn't dictation.
M.keyTap = hs.eventtap.new({ hs.eventtap.event.types.keyDown }, function()
  if state.rec then
    state.held = false
    stopRecording(true)
  end
  return false
end)

M.flagsTap:start()
M.keyTap:start()

-- macOS sometimes switches key watchers off; switch them back on.
M.watchdog = hs.timer.doEvery(5, function()
  if not M.flagsTap:isEnabled() then M.flagsTap:start() end
  if not M.keyTap:isEnabled() then M.keyTap:start() end
end)

-- Menu bar icon
M.menu = hs.menubar.new()
local function refreshMenu()
  local on = setting("enabled", true)
  M.menu:setTitle(on and "🎙" or "🎙⏸")
  M.menu:setTooltip("Voicepad Dictate: hold " .. currentKey().name .. " and talk")
end

M.menu:setMenu(function()
  local items = {
    { title = "Hold " .. currentKey().name .. " and talk", disabled = true },
    { title = "-" },
    { title = setting("enabled", true) and "Pause dictation" or "Turn dictation back on", fn = function()
      hs.settings.set("voicepad.enabled", not setting("enabled", true)); refreshMenu()
    end },
    { title = "-" },
    { title = "Key to hold", disabled = true },
  }
  for _, k in ipairs(KEYS) do
    table.insert(items, { title = "    " .. k.name, checked = (k.id == currentKey().id), fn = function()
      hs.settings.set("voicepad.key", k.id); refreshMenu()
      flash("Now hold " .. k.name .. " to talk", 2)
    end })
  end
  table.insert(items, { title = "-" })
  table.insert(items, { title = "Language", disabled = true })
  for _, l in ipairs(LANGS) do
    table.insert(items, { title = "    " .. l.name, checked = (l.id == setting("lang", "en")), fn = function()
      hs.settings.set("voicepad.lang", l.id)
    end })
  end
  table.insert(items, { title = "-" })
  table.insert(items, { title = "Help…", fn = function() hs.urlevent.openURL(HELP) end })
  return items
end)
refreshMenu()

-- Start at login, and ask for the permissions it needs.
hs.autoLaunch(true)
hs.accessibilityState(true)
if hs.microphoneState then hs.microphoneState(true) end

flash("🎙 Voicepad Dictate is on.\nHold " .. currentKey().name .. ", talk, then let go.", 4)

return M
