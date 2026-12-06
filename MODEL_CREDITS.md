# Model credits & licences

Character models bundled into the game (embedded as base64 glTF under `src/assets/models/`):

- **Michelle** (`michelle.ts`) — Mixamo character, as shipped in the three.js example assets.
  Adobe Mixamo licence: royalty-free to use inside your own projects (including commercial
  games); the character itself may not be redistributed as a standalone asset. Bundling it in
  the game is permitted.
- **Soldier / Vanguard** (`soldier.ts`) — Mixamo character, as shipped in the three.js example
  assets. Same Mixamo licence as above.
- **Ready Player Me avatars** (`rpm.ts`) — Ready Player Me. The RPM licence permits the use of
  its avatars inside apps and games.

All trackside props, trains, terrain, weather and pickups are generated procedurally in code
(`src/game/props.ts`, `src/game/obstacles2.ts`, `src/game/obstacles3.ts`, `src/game/biomes.ts`,
`src/game/environment.ts`) — no third-party model assets beyond the characters above.

See `AUDIO_CREDITS.md` for audio licensing.
