# Playgama submission notes (Rail Runner 3D)
- Upload `playgama-build.zip` (index.html at the archive root, Latin file names, single self-contained file ~14 MB, limit is 300 MB).
- Bridge SDK **v2**: `https://bridge.playgama.com/v2/stable/playgama-bridge.js` with a v1 CDN fallback; skipped on file:// and localhost.
  `initialize()` -> language read / save load -> `game_ready` (see https://wiki.playgama.com/playgama/bridge-sdk).
- Lifecycle messages follow the v2 set: `level_started` on run start/resume-from-pause (`level_resumed`), `level_paused` on pause, `level_failed` on game over.
- Saves go through `bridge.storage` (localStorage is only a local mirror). Config: `playgama-bridge-config.json` next to index.html.
- `platform.language` is read after init (`platformLanguage()` in platform.ts) — hook for a future localization pass; UI is English-only today.
- Sound: never silent (music + UI + gameplay SFX); mute toggle in menu (speaker icon, top right) and in the pause panel.
- Audio is silenced (and gameplay paused) for: tab hidden / minimised, interstitial or rewarded ad open, platform `PAUSE_STATE_CHANGED`,
  platform `AUDIO_STATE_CHANGED` (initial value `isAudioEnabled` is applied at start). All reasons are tracked in `audio.hold()`.
- Interstitials: requested at natural pauses (every replay from the game-over screen); the Bridge enforces spacing. Rewarded ad is opt-in.
- No external resources, no analytics, no sign-in.
