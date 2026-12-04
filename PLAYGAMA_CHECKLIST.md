# Playgama submission notes (Rail Runner 3D)
- Upload `playgama-build.zip` (index.html at the archive root, Latin file names, single self-contained file ~14 MB, limit is 300 MB).
- Bridge: loaded from the Playgama CDN only (skipped on file:// and localhost). `initialize()` -> language/save load -> `game_ready`.
- Saves go through `bridge.storage` (localStorage is only a local mirror). Config: `playgama-bridge-config.json`.
- Sound: never silent (music + UI + gameplay SFX); mute toggle in menu (speaker icon, top right) and in the pause panel.
- Audio is silenced (and gameplay paused) for: tab hidden / minimised, interstitial or rewarded ad open, platform `PAUSE_STATE_CHANGED`,
  platform `AUDIO_STATE_CHANGED` (initial value `isAudioEnabled` is applied at start). All reasons are tracked in `audio.hold()`.
- Interstitials: requested at natural pauses (every replay from the game-over screen); the Bridge enforces spacing. Rewarded ad is opt-in.
- No external resources, no analytics, no sign-in.
