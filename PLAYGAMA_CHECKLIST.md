# Playgama submission notes (Rail Runner 3D)
- Upload `playgama-build.zip` (index.html at the archive root, Latin file names, single self-contained file ~14 MB, limit is 300 MB).
- Bridge SDK **v2**: `https://bridge.playgama.com/v2/stable/playgama-bridge.js` is the first synchronous `<script>` in index.html `<head>`.
  `main.tsx` awaits `initPlatform()` (bridge.initialize, 6 s safety timeout) before React mounts; then language read / one `storage.get([...])` save load -> first rendered frame -> `game_ready` (see https://wiki.playgama.com/playgama/bridge-sdk).
- Lifecycle messages follow the v2 set: `level_started` on run start/resume-from-pause (`level_resumed`), `level_paused` on pause, `level_failed` on game over.
- Saves go only through `bridge.storage` on the portal (no localStorage when the Bridge is present, 3.2.1); writes are coalesced (1.5 s debounce) and mid-run checkpoints stay in memory. localStorage is used only when no Bridge exists (local dev). Config: `playgama-bridge-config.json` next to index.html.
- `platform.language` is read after init (`platformLanguage()` in platform.ts) and written to `document.documentElement.lang`; UI text is English-only today (hook for a future localization pass).
- Sound: never silent (music + UI + gameplay SFX); mute toggle in menu (speaker icon, top right) and in the pause panel.
- Audio is silenced (and gameplay paused) for: tab hidden / minimised, interstitial or rewarded ad open, platform `PAUSE_STATE_CHANGED`,
  platform `AUDIO_STATE_CHANGED` (initial value `isAudioEnabled` is applied at start). All reasons are tracked in `audio.hold()`.
- Interstitials: requested at natural pauses (replay or return-to-menu from the game-over screen); the Bridge enforces spacing. Rewarded revive is opt-in, offered at most once per attempt, and granted only on a completed view.
- No external resources, no analytics, no sign-in.
- Esc is never bound (Playgama 1.5.2): pause is P or the HUD button.
- Loading progress is reported via `bridge.setGameLoadingProgress` (8/35/75/100 during boot).
- Pop-ups carry a close button: game-over panel and reward modal (1.6.5).
- Touch vs desktop control mode follows `bridge.device.type` (fallback `pointer: coarse`). The fly/board action buttons also render on desktop with key hints (F / H) - review against 1.5.4 before submission.
- Identity pass: boards are "Riftboard", the pursuer is the purple Rift Warden, game over says "DERAILED!", collectibles are gold shards. Canonical title "Rail Runner 3D" in the menu, loading screen and page title.
- Debug globals (`__rr`, `__rrDrive`) exist for the headless test harness but are only attached when the page is loaded with `?debug`; the shipped build exposes no cheat console on a normal visit. Headless probes must therefore use `?debug=1`.
- Model licensing (Mixamo / Ready Player Me characters) is documented in `MODEL_CREDITS.md`; audio in `AUDIO_CREDITS.md`.
- UI icons are drawn SVGs (`src/ui/Glyph.tsx`); no emoji are rendered in the interface (4.3).
- Performance: static scenery is merged per chunk (`src/game/bake.ts`), the next zone is built and shader-compiled ahead of the gate, DPR caps low 1.0 / medium 1.5 / high 2.0 (phones max 1.5), adaptive quality drops bloom -> DPR -> shadows.
- An achievement-style `new_best` message is sent when a personal best is beaten.
- Still needed from the owner: developer account, cover / screenshots / gameplay video, store description, orientation choice, declare English only.
