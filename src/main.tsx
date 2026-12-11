import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { initPlatform } from "./game/platform";

// Playgama startup order: the Bridge initialises first, before the game draws anything (no canvas,
// no menu, no loading screen). Outside the portal window.bridge is absent and this resolves at once.
void initPlatform().finally(() => {
  createRoot(document.getElementById("root")!).render(<App />);
});
