# Playgama submission notes (Rail Runner 3D)
- Upload `playgama-build.zip` (index.html at the archive root, Latin file names, single self-contained file ~14 MB, limit is 300 MB).
- Bridge SDK **v2**: `https://bridge.playgama.com/v2/stable/playgama-bridge.js` with a v1 CDN fallback; skipped on file:// and localhost.
  `initialize()` -> language read / save load -> `game_ready` (see https://wiki.playgama.com/playgama/bridge-sdk).
- Lifecycle messages follow the v2 set: `level_started` on run start/resume-from-pause (`level_resumed`), `level_paused` on pause, `level_failed` on game over.
- Saves go through `bridge.storage` on the portal (Bridge storage is the primary store; localStorage is the offline fallback). Config: `playgama-bridge-config.json` next to index.html.
- `platform.language` is read after init (`platformLanguage()` in platform.ts) and written to `document.documentElement.lang`; UI text is English-only today (hook for a future localization pass).
- Sound: never silent (music + UI + gameplay SFX); mute toggle in menu (speaker icon, top right) and in the pause panel.
- Audio is silenced (and gameplay paused) for: tab hidden / minimised, interstitial or rewarded ad open, platform `PAUSE_STATE_CHANGED`,
  platform `AUDIO_STATE_CHANGED` (initial value `isAudioEnabled` is applied at start). All reasons are tracked in `audio.hold()`.
- Interstitials: requested at natural pauses (every replay from the game-over screen); the Bridge enforces spacing. Rewarded ad is opt-in.
- No external resources, no analytics, no sign-in.
- Esc is never bound (Playgama 1.5.2): pause is P or the HUD button.
- Loading progress is reported via `bridge.setGameLoadingProgress` (8/35/75/100 during boot).
- Pop-ups carry a close ✕: game-over panel and reward modal (1.6.5).
- On-screen fly/board buttons and tutorial key hints render only on touch-first devices (`pointer: coarse`) (1.4.7 / 1.5.4).
- Identity pass: boards are "Riftboard", the pursuer is the purple Rift Warden, game over says "DERAILED!", collectibles are gold shards. Canonical title "Rail Runner 3D" in the menu, loading screen and page title.
- Debug globals (`__rr`, `__rrDrive`) exist for the headless test harness but are only attached when the page is loaded with `?debug`; the shipped build exposes no cheat console on a normal visit. Headless probes must therefore use `?debug=1`.
- Model licensing (Mixamo / Ready Player Me characters) is documented in `MODEL_CREDITS.md`; audio in `AUDIO_CREDITS.md`.
