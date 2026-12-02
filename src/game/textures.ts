import * as THREE from "three";

export function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ctx = CanvasRenderingContext2D;

export function mk(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

let ANISO = 8;
export const setMaxAniso = (n: number) => {
  ANISO = Math.max(4, Math.min(16, n));
};

export function toTex(c: HTMLCanvasElement, opts: { srgb?: boolean; repeat?: boolean; aniso?: number } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.max(opts.aniso ?? 8, ANISO);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** draws shape at wrapped positions so the texture tiles seamlessly */
function wrapDraw(w: number, h: number, x: number, y: number, r: number, fn: (x: number, y: number) => void) {
  fn(x, y);
  const nx = x < r ? w : x > w - r ? -w : 0;
  const ny = y < r ? h : y > h - r ? -h : 0;
  if (nx) fn(x + nx, y);
  if (ny) fn(x, y + ny);
  if (nx && ny) fn(x + nx, y + ny);
}

// ---------------------------------------------------------------- gravel
export function makeGravel() {
  const S = 512;
  const [c, g] = mk(S, S);
  const r = rng(11);
  g.fillStyle = "#5d5852";
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 14000; i++) {
    const x = r() * S,
      y = r() * S,
      rad = 0.8 + r() * 3.2;
    const v = 55 + r() * 120;
    const warm = r() * 14;
    wrapDraw(S, S, x, y, rad, (px, py) => {
      g.fillStyle = `rgb(${v + warm},${v + warm * 0.6},${v})`;
      g.beginPath();
      g.ellipse(px, py, rad, rad * (0.6 + r() * 0.4), r() * 3, 0, Math.PI * 2);
      g.fill();
    });
  }
  // dark gaps
  for (let i = 0; i < 4000; i++) {
    const x = r() * S,
      y = r() * S;
    wrapDraw(S, S, x, y, 2, (px, py) => {
      g.fillStyle = "rgba(20,18,16,0.55)";
      g.fillRect(px, py, 1.5, 1.5);
    });
  }
  return toTex(c, { repeat: true });
}

// ---------------------------------------------------------------- concrete
export function makeConcrete(seed = 5, tint = "#9c978f") {
  const S = 512;
  const [c, g] = mk(S, S);
  const r = rng(seed);
  g.fillStyle = tint;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    const x = r() * S,
      y = r() * S;
    const v = r() > 0.5 ? 255 : 0;
    wrapDraw(S, S, x, y, 2, (px, py) => {
      g.fillStyle = `rgba(${v},${v},${v},${0.03 + r() * 0.06})`;
      g.fillRect(px, py, 1 + r() * 2, 1 + r() * 2);
    });
  }
  // stains
  for (let i = 0; i < 14; i++) {
    const x = r() * S,
      y = r() * S,
      rad = 30 + r() * 90;
    wrapDraw(S, S, x, y, rad, (px, py) => {
      const gr = g.createRadialGradient(px, py, 0, px, py, rad);
      gr.addColorStop(0, `rgba(40,36,30,${0.12 + r() * 0.1})`);
      gr.addColorStop(1, "rgba(40,36,30,0)");
      g.fillStyle = gr;
      g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    });
  }
  // panel seams
  g.strokeStyle = "rgba(30,28,25,0.45)";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 1);
  g.lineTo(S, 1);
  g.moveTo(1, 0);
  g.lineTo(1, S);
  g.moveTo(0, S / 2);
  g.lineTo(S, S / 2);
  g.stroke();
  g.strokeStyle = "rgba(255,255,255,0.12)";
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, 3);
  g.lineTo(S, 3);
  g.moveTo(3, 0);
  g.lineTo(3, S);
  g.stroke();
  return toTex(c, { repeat: true });
}

// ---------------------------------------------------------------- platform (yellow safety strip)
export function makePlatformTop() {
  const W = 512,
    H = 512;
  const [c, g] = mk(W, H);
  const r = rng(77);
  g.fillStyle = "#8d8a85";
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 8000; i++) {
    g.fillStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},0.05)`;
    g.fillRect(r() * W, r() * H, 2, 2);
  }
  // tile grid
  g.strokeStyle = "rgba(30,28,25,0.4)";
  g.lineWidth = 2;
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo(0, (i * H) / 4);
    g.lineTo(W, (i * H) / 4);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(W / 2, 0);
  g.lineTo(W / 2, H);
  g.stroke();
  // tactile strip
  g.fillStyle = "#e9b824";
  g.fillRect(0, 0, 46, H);
  g.fillStyle = "rgba(0,0,0,0.25)";
  for (let y = 10; y < H; y += 24)
    for (let x = 8; x < 46; x += 14) {
      g.beginPath();
      g.arc(x + 3, y, 4, 0, Math.PI * 2);
      g.fill();
    }
  g.fillStyle = "#1c1c1c";
  g.fillRect(46, 0, 5, H);
  return toTex(c, { repeat: true });
}

// ---------------------------------------------------------------- graffiti
const TAGS = ["RUSH", "NOVA", "ZEN", "KAI", "FLUX", "VOLT", "MIRA", "ECHO", "NEON", "DASH", "HYPE", "ZED", "WILD", "SKY", "PIXEL", "BOLT", "RAIL"];
const NEON = ["#ff3b7a", "#35e0ff", "#ffd23b", "#7dff5a", "#b36bff", "#ff8a2b", "#ffffff", "#3b7bff"];

function drawTag(g: Ctx, x: number, y: number, size: number, r: () => number, rot = 0) {
  const word = TAGS[Math.floor(r() * TAGS.length)];
  const c1 = NEON[Math.floor(r() * NEON.length)];
  const c2 = NEON[Math.floor(r() * NEON.length)];
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.font = `900 italic ${size}px Impact, "Arial Black", sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  // shadow / outline
  g.fillStyle = "rgba(0,0,0,0.55)";
  g.fillText(word, size * 0.06, size * 0.07);
  g.strokeStyle = "#101018";
  g.lineWidth = size * 0.16;
  g.strokeText(word, 0, 0);
  const grad = g.createLinearGradient(0, -size / 2, 0, size / 2);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  g.fillStyle = grad;
  g.fillText(word, 0, 0);
  g.strokeStyle = "rgba(255,255,255,0.75)";
  g.lineWidth = size * 0.025;
  g.strokeText(word, -size * 0.01, -size * 0.01);
  // drips
  g.strokeStyle = c2;
  g.lineWidth = size * 0.035;
  g.lineCap = "round";
  for (let i = 0; i < 4; i++) {
    const dx = (r() - 0.5) * size * word.length * 0.55;
    const len = size * (0.12 + r() * 0.35);
    g.beginPath();
    g.moveTo(dx, size * 0.32);
    g.lineTo(dx, size * 0.32 + len);
    g.stroke();
  }
  g.restore();
}

export function makeGraffitiWall(seed: number, base = "#8a857d") {
  const W = 1024,
    H = 512;
  const [c, g] = mk(W, H);
  const r = rng(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 14000; i++) {
    g.fillStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},0.05)`;
    g.fillRect(r() * W, r() * H, 2, 2);
  }
  // brick-like panel lines
  g.strokeStyle = "rgba(20,20,20,0.35)";
  g.lineWidth = 2;
  for (let x = 0; x <= W; x += 256) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, H);
    g.stroke();
  }
  for (let y = 0; y <= H; y += 128) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  // colour blocks
  for (let i = 0; i < 3; i++) {
    g.fillStyle = NEON[Math.floor(r() * NEON.length)] + "55";
    g.beginPath();
    g.ellipse(r() * W, r() * H, 120 + r() * 160, 60 + r() * 90, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  drawTag(g, 260 + r() * 100, 170 + r() * 40, 150 + r() * 40, r, -0.08);
  drawTag(g, 720 + r() * 120, 300 + r() * 60, 130 + r() * 50, r, 0.06);
  drawTag(g, 480, 440, 70, r, -0.02);
  // bottom grime
  const gr = g.createLinearGradient(0, H * 0.65, 0, H);
  gr.addColorStop(0, "rgba(0,0,0,0)");
  gr.addColorStop(1, "rgba(0,0,0,0.5)");
  g.fillStyle = gr;
  g.fillRect(0, H * 0.65, W, H * 0.35);
  return toTex(c, { repeat: true });
}

// ---------------------------------------------------------------- building facades
export interface FacadeSet {
  map: THREE.Texture;
  emissive: THREE.Texture;
}

export function makeFacade(seed: number, wall: string, trim: string): FacadeSet {
  const W = 512,
    H = 1024; // covers 8m x 16m : 4 columns, 5 rows (floors)
  const [c, g] = mk(W, H);
  const [ce, ge] = mk(W, H);
  const r = rng(seed);
  g.fillStyle = wall;
  g.fillRect(0, 0, W, H);
  ge.fillStyle = "#000";
  ge.fillRect(0, 0, W, H);
  // brick/concrete noise
  for (let i = 0; i < 30000; i++) {
    g.fillStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},0.045)`;
    g.fillRect(r() * W, r() * H, 2, 2 + r() * 3);
  }
  const cols = 4,
    rows = 5;
  const cw = W / cols,
    rh = H / rows;
  for (let j = 0; j < rows; j++) {
    // floor slab
    g.fillStyle = trim;
    g.fillRect(0, j * rh + rh - 14, W, 14);
    g.fillStyle = "rgba(0,0,0,0.25)";
    g.fillRect(0, j * rh + rh - 3, W, 3);
    for (let i = 0; i < cols; i++) {
      const wx = i * cw + cw * 0.18,
        wy = j * rh + rh * 0.16,
        ww = cw * 0.64,
        wh = rh * 0.6;
      const lit = r() < 0.38;
      const warm = r() < 0.7;
      // frame
      g.fillStyle = "rgba(0,0,0,0.5)";
      g.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
      const gr = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
      if (lit) {
        gr.addColorStop(0, warm ? "#ffd88a" : "#a9dcff");
        gr.addColorStop(1, warm ? "#f1a64a" : "#5aa4e6");
      } else {
        gr.addColorStop(0, "#27384f");
        gr.addColorStop(0.5, "#101b2a");
        gr.addColorStop(1, "#1b2a40");
      }
      g.fillStyle = gr;
      g.fillRect(wx, wy, ww, wh);
      // mullions
      g.fillStyle = "rgba(15,15,20,0.8)";
      g.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      g.fillRect(wx, wy + wh * 0.4, ww, 3);
      if (!lit) {
        g.fillStyle = "rgba(255,255,255,0.07)";
        g.beginPath();
        g.moveTo(wx, wy + wh);
        g.lineTo(wx + ww * 0.5, wy);
        g.lineTo(wx + ww * 0.75, wy);
        g.lineTo(wx + ww * 0.25, wy + wh);
        g.fill();
      } else {
        ge.fillStyle = warm ? "#ffb25a" : "#7cc4ff";
        ge.fillRect(wx, wy, ww, wh);
        ge.fillStyle = "#000";
        ge.fillRect(wx + ww / 2 - 2, wy, 4, wh);
        ge.fillRect(wx, wy + wh * 0.4, ww, 3);
      }
      // AC unit / balcony randomly
      if (r() < 0.12) {
        g.fillStyle = "#6c7077";
        g.fillRect(wx + ww * 0.15, wy + wh + 8, ww * 0.7, 18);
      }
    }
  }
  // dirt streaks
  for (let i = 0; i < 40; i++) {
    const x = r() * W;
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, "rgba(0,0,0,0)");
    gr.addColorStop(1, "rgba(0,0,0,0.12)");
    g.fillStyle = gr;
    g.fillRect(x, r() * H * 0.5, 2 + r() * 6, H);
  }
  return { map: toTex(c, { repeat: true }), emissive: toTex(ce, { repeat: true }) };
}

// ---------------------------------------------------------------- trains
export interface TrainPalette {
  body: string;
  accent: string;
  stripe: string;
  roof: string;
}

export const TRAIN_PALETTES: TrainPalette[] = [
  { body: "#c9ced6", accent: "#d62d3a", stripe: "#d62d3a", roof: "#6b7078" }, // silver / red
  { body: "#1f5fa8", accent: "#f4c430", stripe: "#f4c430", roof: "#2b3a52" }, // blue / yellow
  { body: "#2e8f5a", accent: "#f2f2f2", stripe: "#f2f2f2", roof: "#35503f" }, // green / white
  { body: "#e8e2d2", accent: "#e8742a", stripe: "#2b3f6e", roof: "#8c8a82" }, // cream / orange
  { body: "#7b3fa6", accent: "#ff6fb1", stripe: "#ff6fb1", roof: "#3a2a4a" }, // purple / pink
  { body: "#3a3f48", accent: "#35e0ff", stripe: "#35e0ff", roof: "#24272d" }, // graphite / cyan
];

function roundRect(g: Ctx, x: number, y: number, w: number, h: number, rad: number) {
  g.beginPath();
  g.moveTo(x + rad, y);
  g.arcTo(x + w, y, x + w, y + h, rad);
  g.arcTo(x + w, y + h, x, y + h, rad);
  g.arcTo(x, y + h, x, y, rad);
  g.arcTo(x, y, x + w, y, rad);
  g.closePath();
}

/** One car side (10m x 3.4m). Tiles seamlessly along its length. */
export function makeTrainSide(p: TrainPalette, seed: number, graffiti: boolean) {
  const W = 1024,
    H = 384;
  const [c, g] = mk(W, H);
  const r = rng(seed);
  // body with vertical sheen
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, shade(p.body, 1.18));
  gr.addColorStop(0.45, p.body);
  gr.addColorStop(1, shade(p.body, 0.62));
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  // corrugation ribs
  g.fillStyle = "rgba(0,0,0,0.07)";
  for (let x = 0; x < W; x += 16) g.fillRect(x, H * 0.62, 5, H * 0.3);
  // upper roof rail
  g.fillStyle = "rgba(0,0,0,0.25)";
  g.fillRect(0, 0, W, 10);
  // accent stripes
  g.fillStyle = p.stripe;
  g.fillRect(0, H * 0.585, W, 20);
  g.fillStyle = shade(p.stripe, 0.7);
  g.fillRect(0, H * 0.585 + 20, W, 4);
  g.fillStyle = p.accent;
  g.fillRect(0, H * 0.935, W, 12);
  // skirt
  g.fillStyle = "rgba(15,15,18,0.55)";
  g.fillRect(0, H * 0.955, W, H * 0.045);

  // windows + doors (doors at 12%, 62%.. positions tile each 1024)
  const winY = H * 0.17,
    winH = H * 0.33;
  const drawWindow = (x: number, w: number, y = winY, h = winH) => {
    g.fillStyle = "rgba(0,0,0,0.65)";
    roundRect(g, x - 5, y - 5, w + 10, h + 10, 14);
    g.fill();
    const wg = g.createLinearGradient(x, y, x, y + h);
    wg.addColorStop(0, "#27425e");
    wg.addColorStop(0.55, "#0c1522");
    wg.addColorStop(1, "#16273c");
    g.fillStyle = wg;
    roundRect(g, x, y, w, h, 10);
    g.fill();
    g.save();
    roundRect(g, x, y, w, h, 10);
    g.clip();
    g.fillStyle = "rgba(255,255,255,0.13)";
    g.beginPath();
    g.moveTo(x - 10, y + h);
    g.lineTo(x + w * 0.45, y);
    g.lineTo(x + w * 0.62, y);
    g.lineTo(x + w * 0.07, y + h);
    g.fill();
    g.restore();
  };
  const doorW = 92;
  const winW = 118;
  // layout: door@100, 3 windows, door@600, 3 windows  (repeat length 1024)
  const layout: Array<[string, number]> = [
    ["d", 28],
    ["w", 160],
    ["w", 300],
    ["w", 440],
    ["d", 560],
    ["w", 690],
    ["w", 830],
    ["w", 970 - 0],
  ];
  for (const [k, x] of layout) {
    if (k === "w") {
      const xx = x > W - winW - 10 ? W - winW - 6 : x;
      drawWindow(xx, winW);
    } else {
      // door
      g.fillStyle = "rgba(0,0,0,0.35)";
      roundRect(g, x - 4, H * 0.1 - 4, doorW * 2 + 8 + 6, H * 0.8 + 8, 8);
      g.fill();
      for (let d = 0; d < 2; d++) {
        const dx = x + d * (doorW + 6);
        g.fillStyle = shade(p.body, 0.86);
        roundRect(g, dx, H * 0.1, doorW, H * 0.8, 6);
        g.fill();
        g.strokeStyle = "rgba(0,0,0,0.5)";
        g.lineWidth = 2;
        g.stroke();
        drawWindow(dx + 14, doorW - 28, H * 0.17, H * 0.33);
        // handle
        g.fillStyle = "#d9d9d9";
        g.fillRect(dx + (d ? 8 : doorW - 12), H * 0.62, 4, 40);
      }
    }
  }
  // number plate
  g.fillStyle = "#f4f4f4";
  roundRect(g, 380, H * 0.66, 90, 34, 5);
  g.fill();
  g.fillStyle = "#101010";
  g.font = "700 22px 'Arial Black', Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(String(1000 + Math.floor(r() * 8999)), 425, H * 0.66 + 18);

  if (graffiti) {
    drawTag(g, 200 + r() * 560, H * 0.78, 78, r, (r() - 0.5) * 0.12);
  }
  // rivets
  g.fillStyle = "rgba(255,255,255,0.12)";
  for (let x = 6; x < W; x += 22) g.fillRect(x, 16, 3, 3);
  // grime
  for (let i = 0; i < 60; i++) {
    const x = r() * W;
    const lg = g.createLinearGradient(0, 0, 0, H);
    lg.addColorStop(0, "rgba(20,15,10,0.0)");
    lg.addColorStop(0.5, "rgba(20,15,10,0.08)");
    lg.addColorStop(1, "rgba(20,15,10,0.2)");
    g.fillStyle = lg;
    g.fillRect(x, 0, 2 + r() * 8, H);
  }
  const gg = g.createLinearGradient(0, H * 0.78, 0, H);
  gg.addColorStop(0, "rgba(30,24,18,0)");
  gg.addColorStop(1, "rgba(30,24,18,0.45)");
  g.fillStyle = gg;
  g.fillRect(0, H * 0.78, W, H * 0.22);
  const t = toTex(c, { repeat: true });
  return t;
}

export function makeTrainFront(p: TrainPalette) {
  const W = 512,
    H = 512;
  const [c, g] = mk(W, H);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, shade(p.body, 1.15));
  gr.addColorStop(1, shade(p.body, 0.6));
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  // stripe
  g.fillStyle = p.stripe;
  g.fillRect(0, H * 0.62, W, 26);
  g.fillStyle = p.accent;
  g.fillRect(0, H * 0.9, W, 14);
  // windscreen
  g.fillStyle = "rgba(0,0,0,0.7)";
  roundRect(g, 46, 56, W - 92, 230, 28);
  g.fill();
  const wg = g.createLinearGradient(0, 62, 0, 280);
  wg.addColorStop(0, "#35567a");
  wg.addColorStop(0.5, "#0e1a2a");
  wg.addColorStop(1, "#1b3048");
  g.fillStyle = wg;
  roundRect(g, 56, 64, W - 112, 214, 22);
  g.fill();
  g.fillStyle = "rgba(255,255,255,0.12)";
  g.beginPath();
  g.moveTo(80, 270);
  g.lineTo(220, 70);
  g.lineTo(290, 70);
  g.lineTo(150, 270);
  g.fill();
  // centre divider
  g.fillStyle = "#14161a";
  g.fillRect(W / 2 - 4, 64, 8, 214);
  // destination sign
  g.fillStyle = "#07090c";
  roundRect(g, 150, 14, 212, 34, 6);
  g.fill();
  g.fillStyle = "#ffb52b";
  g.font = "700 22px 'Courier New', monospace";
  g.textAlign = "center";
  g.fillText("EXPRESS 07", 256, 38);
  // bumper
  g.fillStyle = "#1a1c20";
  roundRect(g, 30, 440, W - 60, 50, 10);
  g.fill();
  // warning chevrons
  for (let i = 0; i < 9; i++) {
    g.fillStyle = i % 2 ? "#f4c430" : "#111";
    g.beginPath();
    g.moveTo(40 + i * 48, 450);
    g.lineTo(88 + i * 48, 450);
    g.lineTo(70 + i * 48, 480);
    g.lineTo(22 + i * 48, 480);
    g.closePath();
    g.fill();
  }
  return toTex(c, {});
}

export function makeTrainRoof(p: TrainPalette) {
  const S = 256;
  const [c, g] = mk(S, S);
  g.fillStyle = p.roof;
  g.fillRect(0, 0, S, S);
  const r = rng(3);
  for (let i = 0; i < 3000; i++) {
    g.fillStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},0.07)`;
    g.fillRect(r() * S, r() * S, 2, 2);
  }
  g.fillStyle = "rgba(0,0,0,0.25)";
  g.fillRect(S / 2 - 40, 0, 4, S);
  g.fillRect(S / 2 + 36, 0, 4, S);
  return toTex(c, { repeat: true });
}

function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const R = Math.min(255, Math.round(((n >> 16) & 255) * f));
  const G = Math.min(255, Math.round(((n >> 8) & 255) * f));
  const B = Math.min(255, Math.round((n & 255) * f));
  return `rgb(${R},${G},${B})`;
}

// ---------------------------------------------------------------- hazard stripes
export function makeHazard(a = "#f4c430", b = "#16161a") {
  const S = 256;
  const [c, g] = mk(S, S);
  g.fillStyle = a;
  g.fillRect(0, 0, S, S);
  g.fillStyle = b;
  for (let i = -S; i < S * 2; i += 64) {
    g.beginPath();
    g.moveTo(i, S);
    g.lineTo(i + 32, S);
    g.lineTo(i + 32 + S, 0);
    g.lineTo(i + S, 0);
    g.closePath();
    g.fill();
  }
  const r = rng(9);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(0,0,0,${r() * 0.15})`;
    g.fillRect(r() * S, r() * S, 2, 2);
  }
  return toTex(c, { repeat: true });
}

export function makeRedWhite() {
  return makeHazard("#f2f2f2", "#d4262e");
}

// ---------------------------------------------------------------- noise bump (cloth)
export function makeCloth() {
  const S = 128;
  const [c, g] = mk(S, S);
  const r = rng(21);
  g.fillStyle = "#808080";
  g.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y += 2)
    for (let x = 0; x < S; x += 2) {
      const v = 110 + ((x / 2 + y / 2) % 2) * 40 + r() * 20;
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, y, 2, 2);
    }
  const t = toTex(c, { srgb: false, repeat: true });
  return t;
}

// ---------------------------------------------------------------- sprites
export function makeGlow() {
  const S = 128;
  const [c, g] = mk(S, S);
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.25, "rgba(255,255,255,0.55)");
  gr.addColorStop(0.6, "rgba(255,255,255,0.12)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  return toTex(c, {});
}

export function makeSoftSquare() {
  const S = 64;
  const [c, g] = mk(S, S);
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, "rgba(255,255,255,0.9)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  return toTex(c, {});
}

export type PowerKind = "magnet" | "jetpack" | "x2" | "boots";

export function makeIcon(kind: PowerKind) {
  const S = 256;
  const [c, g] = mk(S, S);
  g.translate(S / 2, S / 2);
  g.lineCap = "round";
  g.lineJoin = "round";
  if (kind === "magnet") {
    g.lineWidth = 46;
    g.strokeStyle = "#ff3b4a";
    g.beginPath();
    g.arc(0, -4, 56, Math.PI, 0);
    g.lineTo(56, 48);
    g.moveTo(-56, -4);
    g.lineTo(-56, 48);
    g.stroke();
    g.strokeStyle = "#f4f4f4";
    g.lineWidth = 46;
    g.beginPath();
    g.moveTo(56, 34);
    g.lineTo(56, 62);
    g.moveTo(-56, 34);
    g.lineTo(-56, 62);
    g.stroke();
  } else if (kind === "jetpack") {
    g.fillStyle = "#e8edf5";
    roundRect(g, -52, -66, 46, 110, 18);
    g.fill();
    roundRect(g, 6, -66, 46, 110, 18);
    g.fill();
    g.fillStyle = "#ff3b4a";
    g.fillRect(-52, -30, 46, 16);
    g.fillRect(6, -30, 46, 16);
    g.fillStyle = "#ffb52b";
    g.beginPath();
    g.moveTo(-48, 50);
    g.lineTo(-10, 50);
    g.lineTo(-29, 96);
    g.fill();
    g.beginPath();
    g.moveTo(10, 50);
    g.lineTo(48, 50);
    g.lineTo(29, 96);
    g.fill();
  } else if (kind === "x2") {
    g.font = "900 italic 150px Impact, 'Arial Black', sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.strokeStyle = "#1a1030";
    g.lineWidth = 22;
    g.strokeText("x2", 0, 6);
    const gr = g.createLinearGradient(0, -70, 0, 80);
    gr.addColorStop(0, "#fff27a");
    gr.addColorStop(1, "#ff9d1c");
    g.fillStyle = gr;
    g.fillText("x2", 0, 6);
  } else {
    // boots / sneaker
    g.fillStyle = "#35e0ff";
    g.beginPath();
    g.moveTo(-70, 10);
    g.lineTo(-70, -60);
    g.lineTo(-20, -60);
    g.lineTo(-8, -20);
    g.quadraticCurveTo(50, -10, 74, 18);
    g.lineTo(74, 40);
    g.lineTo(-70, 40);
    g.closePath();
    g.fill();
    g.fillStyle = "#ffffff";
    g.fillRect(-74, 40, 152, 22);
    g.fillStyle = "#ff3b7a";
    g.fillRect(-40, -30, 26, 10);
    g.fillRect(-36, -8, 30, 8);
    // wings
    g.fillStyle = "#ffd23b";
    g.beginPath();
    g.moveTo(-70, -30);
    g.lineTo(-104, -64);
    g.lineTo(-96, -20);
    g.fill();
  }
  return toTex(c, {});
}

export function makeSignTexture(text: string, bg = "#14161a", fg = "#ffb52b") {
  const [c, g] = mk(512, 128);
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = fg;
  g.lineWidth = 6;
  g.strokeRect(8, 8, 496, 112);
  g.fillStyle = fg;
  g.font = "900 64px 'Arial Black', Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 256, 68);
  return toTex(c, {});
}

export function makeBillboard(seed: number) {
  const [c, g] = mk(512, 256);
  const r = rng(seed);
  const a = NEON[Math.floor(r() * NEON.length)];
  const b = NEON[Math.floor(r() * NEON.length)];
  const gr = g.createLinearGradient(0, 0, 512, 256);
  gr.addColorStop(0, "#14122b");
  gr.addColorStop(1, "#2a1646");
  g.fillStyle = gr;
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = a;
  g.beginPath();
  g.arc(110 + r() * 40, 128, 74, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = b;
  g.fillRect(250, 70, 220, 22);
  g.fillRect(250, 112, 160, 16);
  g.fillRect(250, 146, 190, 16);
  g.fillStyle = "#fff";
  g.font = "900 italic 44px Impact, 'Arial Black', sans-serif";
  g.fillText(["SPEED", "RUSH", "CITY", "METRO", "NOVA"][Math.floor(r() * 5)], 250, 56);
  return toTex(c, {});
}
