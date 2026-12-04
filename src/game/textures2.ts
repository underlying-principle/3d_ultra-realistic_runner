import * as THREE from "three";
import { mk, rng, toTex } from "./textures";

// Extra procedural textures for new zones, obstacles and pickups.

export type PickupKind = "magnet" | "jetpack" | "x2" | "boots" | "hover" | "chute" | "dive" | "drill" | "shield" | "box" | "key";

/** generic tileable noise surface: base colour + blotches + speckles */
function noiseTex(S: number, base: string, blots: string[], seed: number, opts: { n?: number; sp?: number; lines?: boolean } = {}) {
  const [c, g] = mk(S, S);
  const r = rng(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  const n = opts.n ?? 260;
  for (let i = 0; i < n; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 6 + r() * 38;
    g.fillStyle = blots[Math.floor(r() * blots.length)];
    g.globalAlpha = 0.04 + r() * 0.1;
    for (const ox of [-S, 0, S])
      for (const oy of [-S, 0, S]) {
        g.beginPath();
        g.arc(x + ox, y + oy, rad, 0, Math.PI * 2);
        g.fill();
      }
  }
  g.globalAlpha = 1;
  const sp = opts.sp ?? 6000;
  for (let i = 0; i < sp; i++) {
    const v = r();
    g.fillStyle = v < 0.5 ? `rgba(0,0,0,${r() * 0.2})` : `rgba(255,255,255,${r() * 0.16})`;
    g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
  }
  if (opts.lines) {
    for (let i = 0; i < 28; i++) {
      g.strokeStyle = `rgba(0,0,0,${0.05 + r() * 0.1})`;
      g.lineWidth = 1 + r() * 3;
      const y = r() * S;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(S * 0.3, y + (r() - 0.5) * 30, S * 0.7, y + (r() - 0.5) * 30, S, y);
      g.stroke();
    }
  }
  return toTex(c, { repeat: true });
}

export const makeSand = () => noiseTex(512, "#c9a46a", ["#e0bd84", "#a8844d", "#d6b27a"], 11, { lines: true });
export const makeSnow = () => noiseTex(512, "#e9f0f8", ["#ffffff", "#c9d8ea", "#dbe7f5"], 12, { sp: 3500 });
export const makeGrass = () => noiseTex(512, "#3f5a2c", ["#52702f", "#2f4722", "#6a7f3a", "#4a3b27"], 13, { n: 340 });
export const makeRock = (seed = 14, base = "#7b6a5a") => noiseTex(512, base, ["#9c8a76", "#52463b", "#6b5a4a", "#a8978a"], seed, { lines: true, n: 320 });
export const makeSandstone = () => {
  const S = 512;
  const [c, g] = mk(S, S);
  const r = rng(77);
  const cols = ["#b5683a", "#c98150", "#9d5530", "#d89a62", "#8c4a2a"];
  let y = 0;
  while (y < S) {
    const h = 10 + r() * 38;
    g.fillStyle = cols[Math.floor(r() * cols.length)];
    g.fillRect(0, y, S, h);
    y += h;
  }
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * 0.2})` : `rgba(255,220,180,${r() * 0.14})`;
    g.fillRect(r() * S, r() * S, 1 + r() * 3, 1 + r() * 2);
  }
  return toTex(c, { repeat: true });
};

export function makeWater() {
  const S = 512;
  const [c, g] = mk(S, S);
  const r = rng(31);
  g.fillStyle = "#12435a";
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 700; i++) {
    const x = r() * S;
    const y = r() * S;
    g.strokeStyle = `rgba(190,235,255,${0.04 + r() * 0.12})`;
    g.lineWidth = 1 + r() * 2;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 14, y - 4 - r() * 6, x + 30 + r() * 20, y);
    g.stroke();
  }
  return toTex(c, { repeat: true });
}

/** corrugated shipping container side; tiles along u */
export function makeContainer(color: string, label = "") {
  const W = 512;
  const H = 256;
  const [c, g] = mk(W, H);
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 16) {
    const gr = g.createLinearGradient(x, 0, x + 16, 0);
    gr.addColorStop(0, "rgba(0,0,0,0.28)");
    gr.addColorStop(0.5, "rgba(255,255,255,0.1)");
    gr.addColorStop(1, "rgba(0,0,0,0.0)");
    g.fillStyle = gr;
    g.fillRect(x, 8, 16, H - 16);
  }
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.fillRect(0, 0, W, 10);
  g.fillRect(0, H - 10, W, 10);
  const r = rng(color.length * 97 + label.length);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(110,50,20,${r() * 0.22})`;
    g.fillRect(r() * W, r() * H, 6 + r() * 40, 2 + r() * 14);
  }
  if (label) {
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.font = "900 54px Impact, 'Arial Black', sans-serif";
    g.textAlign = "center";
    g.fillText(label, W / 2, 108);
    g.font = "700 20px monospace";
    g.fillText("MSKU 482930 7  22G1", W / 2, 150);
  }
  return toTex(c, { repeat: true });
}

export function makeTunnelTile(tint = "#cfcfc4") {
  const S = 256;
  const [c, g] = mk(S, S);
  const r = rng(55);
  g.fillStyle = tint;
  g.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y += 32)
    for (let x = 0; x < S; x += 64) {
      const ox = (y / 32) % 2 ? 32 : 0;
      const v = r() * 18;
      g.fillStyle = `rgba(${40 + v},${40 + v},${30 + v},0.14)`;
      g.fillRect(x + ox, y, 64, 32);
      g.strokeStyle = "rgba(30,30,30,0.5)";
      g.lineWidth = 2;
      g.strokeRect(x + ox, y, 64, 32);
    }
  for (let i = 0; i < 3500; i++) {
    g.fillStyle = `rgba(0,0,0,${r() * 0.12})`;
    g.fillRect(r() * S, r() * S, 2, 2 + r() * 8);
  }
  return toTex(c, { repeat: true });
}

export function makeVoidFloor() {
  const S = 256;
  const [c, g] = mk(S, S);
  g.fillStyle = "#07031a";
  g.fillRect(0, 0, S, S);
  g.strokeStyle = "rgba(160,90,255,0.9)";
  g.lineWidth = 3;
  g.strokeRect(0, 0, S, S);
  g.strokeStyle = "rgba(60,220,255,0.45)";
  g.lineWidth = 1.5;
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo((S / 4) * i, 0);
    g.lineTo((S / 4) * i, S);
    g.moveTo(0, (S / 4) * i);
    g.lineTo(S, (S / 4) * i);
    g.stroke();
  }
  return toTex(c, { repeat: true });
}

export function makePitTex() {
  const S = 256;
  const [c, g] = mk(S, S);
  const gr = g.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S * 0.72);
  gr.addColorStop(0, "#000000");
  gr.addColorStop(0.6, "#05060b");
  gr.addColorStop(1, "#2a1308");
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  const r = rng(5);
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(255,${90 + r() * 70},20,${r() * 0.3})`;
    g.fillRect(r() * S, r() * S, 2, 2 + r() * 6);
  }
  return toTex(c, {});
}

export function makeNeonSign(text: string, col: string) {
  const [c, g] = mk(512, 128);
  g.fillStyle = "#06070d";
  g.fillRect(0, 0, 512, 128);
  g.font = "900 78px Impact, 'Arial Black', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = col;
  g.shadowBlur = 26;
  g.fillStyle = col;
  g.fillText(text, 256, 68);
  g.shadowBlur = 8;
  g.fillStyle = "#ffffff";
  g.fillText(text, 256, 68);
  return toTex(c, {});
}

export function makeZoneBanner(text: string) {
  const [c, g] = mk(1024, 192);
  g.fillStyle = "#101520";
  g.fillRect(0, 0, 1024, 192);
  g.fillStyle = "#ffd23b";
  g.fillRect(0, 0, 1024, 14);
  g.fillRect(0, 178, 1024, 14);
  g.font = "900 100px Impact, 'Arial Black', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#ffffff";
  g.fillText(text, 512, 100);
  return toTex(c, {});
}

export function makeIconExt(kind: PickupKind) {
  const S = 256;
  const [c, g] = mk(S, S);
  g.translate(S / 2, S / 2);
  g.lineCap = "round";
  g.lineJoin = "round";
  if (kind === "hover") {
    g.fillStyle = "#1a1d33";
    g.beginPath();
    g.ellipse(0, 20, 108, 34, -0.12, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#35e0ff";
    g.lineWidth = 12;
    g.stroke();
    g.fillStyle = "#ff3bd4";
    g.beginPath();
    g.ellipse(0, 20, 62, 14, -0.12, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(53,224,255,0.65)";
    for (const x of [-60, 0, 60]) {
      g.beginPath();
      g.moveTo(x - 18, 62);
      g.lineTo(x + 18, 62);
      g.lineTo(x, 104);
      g.fill();
    }
  } else if (kind === "chute") {
    g.fillStyle = "#ff4d4d";
    g.beginPath();
    g.arc(0, -10, 94, Math.PI, 0);
    g.quadraticCurveTo(48, 6, 0, 0);
    g.quadraticCurveTo(-48, 6, -94, -10);
    g.fill();
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.moveTo(-30, -100);
    g.quadraticCurveTo(-34, -40, -16, -4);
    g.lineTo(16, -4);
    g.quadraticCurveTo(34, -40, 30, -100);
    g.quadraticCurveTo(0, -112, -30, -100);
    g.fill();
    g.strokeStyle = "#f4f4f4";
    g.lineWidth = 6;
    g.beginPath();
    for (const x of [-92, -46, 0, 46, 92]) {
      g.moveTo(x, -6);
      g.lineTo(0, 78);
    }
    g.stroke();
    g.fillStyle = "#35e0ff";
    g.beginPath();
    g.arc(0, 88, 16, 0, Math.PI * 2);
    g.fill();
  } else if (kind === "dive") {
    g.strokeStyle = "#7fd8ff";
    g.lineWidth = 16;
    g.beginPath();
    g.arc(0, 0, 84, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = "#ffd23b";
    g.beginPath();
    g.ellipse(0, 0, 30, 58, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#ffd23b";
    g.lineWidth = 18;
    g.beginPath();
    g.moveTo(-26, -10);
    g.lineTo(-86, -36);
    g.moveTo(26, -10);
    g.lineTo(86, -36);
    g.moveTo(-14, 46);
    g.lineTo(-40, 100);
    g.moveTo(14, 46);
    g.lineTo(40, 100);
    g.stroke();
  } else if (kind === "drill") {
    g.fillStyle = "#c9ced6";
    g.beginPath();
    g.moveTo(0, 104);
    g.lineTo(-52, -20);
    g.lineTo(52, -20);
    g.closePath();
    g.fill();
    g.strokeStyle = "#5b616b";
    g.lineWidth = 10;
    for (let y = 0; y < 90; y += 28) {
      g.beginPath();
      g.moveTo(-46 + y * 0.45, y - 20);
      g.lineTo(48 - y * 0.45, y + 2);
      g.stroke();
    }
    g.fillStyle = "#ffb52b";
    g.fillRect(-60, -66, 120, 46);
    g.fillStyle = "#1a1030";
    g.fillRect(-48, -56, 24, 26);
    g.fillRect(-12, -56, 24, 26);
    g.fillRect(24, -56, 24, 26);
  } else if (kind === "shield") {
    g.fillStyle = "#35c8ff";
    g.beginPath();
    g.moveTo(0, -104);
    g.bezierCurveTo(38, -84, 72, -80, 94, -78);
    g.lineTo(94, 8);
    g.bezierCurveTo(94, 60, 48, 92, 0, 112);
    g.bezierCurveTo(-48, 92, -94, 60, -94, 8);
    g.lineTo(-94, -78);
    g.bezierCurveTo(-72, -80, -38, -84, 0, -104);
    g.fill();
    g.strokeStyle = "#0b3a5a";
    g.lineWidth = 20;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    g.moveTo(-40, 2);
    g.lineTo(-8, 38);
    g.lineTo(50, -46);
    g.stroke();
  } else if (kind === "box") {
    g.fillStyle = "#7a3cff";
    g.fillRect(-80, -70, 160, 150);
    g.fillStyle = "#ffd23b";
    g.fillRect(-80, -20, 160, 26);
    g.fillRect(-14, -70, 28, 150);
    g.font = "900 120px Impact, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.strokeStyle = "#1a1030";
    g.lineWidth = 14;
    g.strokeText("?", 0, 20);
    g.fillStyle = "#ffffff";
    g.fillText("?", 0, 20);
  } else if (kind === "key") {
    g.strokeStyle = "#ffd23b";
    g.fillStyle = "#ffd23b";
    g.lineWidth = 26;
    g.beginPath();
    g.arc(-46, -22, 44, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(-6, 6);
    g.lineTo(88, 74);
    g.stroke();
    g.lineWidth = 20;
    g.beginPath();
    g.moveTo(52, 50);
    g.lineTo(78, 20);
    g.moveTo(74, 66);
    g.lineTo(100, 38);
    g.stroke();
  }
  return toTex(c, {});
}

export function applyRepeat(t: THREE.Texture, x: number, y: number) {
  const n = t.clone();
  n.wrapS = n.wrapT = THREE.RepeatWrapping;
  n.repeat.set(x, y);
  n.needsUpdate = true;
  return n;
}
