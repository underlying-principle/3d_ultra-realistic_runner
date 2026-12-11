import type { CSSProperties, ReactNode } from "react";

/**
 * Vector icon set for the UI. Emoji render differently on every OS (or as tofu on some Android builds)
 * and Playgama moderation flags "interface uses emoji and a default generated look" (rule 4.3), so every
 * emoji the game used is mapped to a drawn icon here. Data files keep their emoji keys as stable ids;
 * <Glyph e="..." /> draws them. Unknown keys fall back to plain text.
 */
const G = "#ffd23b"; // gold
const O = "#ff9a1f"; // orange
const C = "#35e0ff"; // cyan
const P = "#b06aff"; // purple
const W = "#ffffff";
const D = "#1a1d2b"; // dark ink
const R = "#ff4d5e";
const N = "#7dff6a"; // green

const sw = { stroke: D, strokeWidth: 1.6, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

const ICONS: Record<string, ReactNode> = {
  coin: (
    <>
      <circle cx="12" cy="12" r="9.5" fill={G} {...sw} />
      <circle cx="12" cy="12" r="6" fill="none" stroke={O} strokeWidth="1.6" />
      <path d="M12 8.2v7.6M10 10h3.2M10.6 14h3" stroke={O} strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="9" r="5" fill={G} {...sw} />
      <circle cx="8" cy="9" r="1.8" fill={D} />
      <path d="M11.5 12.5l8 8M16.5 17.5l2-2M14.5 15.5l2-2" fill="none" stroke={D} strokeWidth="3.4" strokeLinecap="round" />
      <path d="M11.5 12.5l8 8M16.5 17.5l2-2M14.5 15.5l2-2" fill="none" stroke={G} strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  board: (
    <>
      <path d="M3 9.5c0-1.4 1.1-2.5 2.5-2.5h13c1.4 0 2.5 1.1 2.5 2.5S19.9 12 18.5 12h-13C4.1 12 3 10.9 3 9.5z" fill={C} {...sw} />
      <path d="M6 9.5h12" stroke={W} strokeWidth="1.2" strokeLinecap="round" opacity=".8" />
      <circle cx="7" cy="16" r="2.2" fill={P} {...sw} />
      <circle cx="17" cy="16" r="2.2" fill={P} {...sw} />
      <path d="M7 12v1.8M17 12v1.8" stroke={D} strokeWidth="1.6" />
    </>
  ),
  rocket: (
    <>
      <path d="M12 2.5c3.5 2.2 5 5.6 5 9.5v4H7v-4c0-3.9 1.5-7.3 5-9.5z" fill={W} {...sw} />
      <circle cx="12" cy="9.5" r="2" fill={C} {...sw} />
      <path d="M7 12l-3 4v2h3M17 12l3 4v2h-3" fill={R} {...sw} />
      <path d="M9.5 18.5c.5 1.6 1.4 2.8 2.5 3.5 1.1-.7 2-1.9 2.5-3.5z" fill={O} {...sw} />
    </>
  ),
  trophy: (
    <>
      <path d="M7 3.5h10v5a5 5 0 01-10 0z" fill={G} {...sw} />
      <path d="M7 5H4v1.5A3.5 3.5 0 007.5 10M17 5h3v1.5A3.5 3.5 0 0116.5 10" fill="none" {...sw} />
      <path d="M10.5 13.5h3v3h-3z" fill={O} {...sw} />
      <path d="M7.5 20.5v-2.2c0-.9.7-1.8 1.6-1.8h5.8c.9 0 1.6.9 1.6 1.8v2.2z" fill={O} {...sw} />
    </>
  ),
  ruler: (
    <>
      <path d="M3 15.5L15.5 3 21 8.5 8.5 21z" fill={G} {...sw} />
      <path d="M7 11.5l1.8 1.8M9.5 9l2.6 2.6M12 6.5l1.8 1.8" stroke={D} strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  wave: (
    <>
      <path d="M2.5 14c2.2-6.5 8-8.5 12-6-2.6.2-4 2.2-3 4.4 1.2 2.5 5.2 2.1 6.8-.6.8 1.5 1.6 2.4 3.2 2.2V20h-19z" fill={C} {...sw} />
      <path d="M2.5 17c3 0 3-1.5 6-1.5s3 1.5 6 1.5 3-1.5 6-1.5" fill="none" stroke={W} strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21.5s-6.5-6.4-6.5-11.2a6.5 6.5 0 0113 0c0 4.8-6.5 11.2-6.5 11.2z" fill={R} {...sw} />
      <circle cx="12" cy="10.2" r="2.4" fill={W} />
    </>
  ),
  check: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="5" fill={N} {...sw} />
      <path d="M7.5 12.5l3 3 6-7" fill="none" stroke={D} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill={W} {...sw} />
      <circle cx="12" cy="12" r="3.6" fill={C} {...sw} />
      <circle cx="12" cy="12" r="1.4" fill={D} />
    </>
  ),
  camera: (
    <>
      <rect x="2.5" y="7" width="13" height="10" rx="2" fill={C} {...sw} />
      <path d="M15.5 10.5l6-3v9l-6-3z" fill={W} {...sw} />
      <circle cx="6.5" cy="10.5" r="1.3" fill={R} />
    </>
  ),
  clapper: (
    <>
      <rect x="3" y="9" width="18" height="11" rx="1.5" fill={W} {...sw} />
      <path d="M3 9l1-4.5 16.5-1.5L21 7.5z" fill={D} stroke={D} strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M7 4.2l2.6 3.8M12 3.8l2.6 3.8M17 3.3l2.4 3.6" stroke={G} strokeWidth="1.6" />
    </>
  ),
  cycle: (
    <>
      <path d="M19 9.5A7.5 7.5 0 005.5 7.6M5 14.5a7.5 7.5 0 0013.5 1.9" fill="none" stroke={C} strokeWidth="3" strokeLinecap="round" />
      <path d="M4.2 3.8l1.3 4.1 4.1-1.2M19.8 20.2l-1.3-4.1-4.1 1.2" fill="none" stroke={C} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4.8" fill={G} {...sw} />
      <path d="M12 1.8v3M12 19.2v3M1.8 12h3M19.2 12h3M4.8 4.8l2.1 2.1M17.1 17.1l2.1 2.1M4.8 19.2l2.1-2.1M17.1 6.9l2.1-2.1" stroke={O} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  sunset: (
    <>
      <path d="M5 16a7 7 0 0114 0z" fill={O} {...sw} />
      <path d="M2 16h20M5 19.5h14" stroke={P} strokeWidth="2" strokeLinecap="round" />
      <path d="M12 3.5v3M5.6 6.6l1.8 1.8M18.4 6.6l-1.8 1.8" stroke={G} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  moon: <path d="M15.5 3a8.8 8.8 0 100 18 8 8 0 01-3.8-7.8A8 8 0 0115.5 3z" fill="#cfd8ff" {...sw} />,
  star: <path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill={G} {...sw} />,
  lock: (
    <>
      <path d="M7.5 10.5V8a4.5 4.5 0 019 0v2.5" fill="none" stroke={D} strokeWidth="3.2" />
      <path d="M7.5 10.5V8a4.5 4.5 0 019 0v2.5" fill="none" stroke="#c7cbe0" strokeWidth="1.6" />
      <rect x="5" y="10.5" width="14" height="10.5" rx="2.5" fill={G} {...sw} />
      <circle cx="12" cy="15.2" r="1.6" fill={D} />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="9.5" fill={R} {...sw} />
      <circle cx="12" cy="12" r="6.2" fill={W} />
      <circle cx="12" cy="12" r="3" fill={R} />
      <path d="M12 12l8-8M17 3.5l3.5.5.5 3.5" fill="none" stroke={D} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  cart: (
    <>
      <path d="M2.5 4h3l2.2 10.5h10.8L21 7H6.4" fill="none" stroke={D} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2.5 4h3l2.2 10.5h10.8L21 7H6.4" fill="none" stroke={C} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7 8.5h13l-1.7 5H8z" fill={C} opacity=".55" />
      <circle cx="9" cy="19" r="1.9" fill={G} {...sw} />
      <circle cx="17" cy="19" r="1.9" fill={G} {...sw} />
    </>
  ),
  runner: (
    <>
      <circle cx="14.5" cy="4.2" r="2.4" fill={O} {...sw} />
      <path d="M9 21l3-5.5-2.6-2.6 2.4-5 3.4 3.4 3.3.6M12.4 15.5l3.4 1.4 1 4.1M11.8 7.9L7.8 8.6 5.6 12" fill="none" stroke={D} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 21l3-5.5-2.6-2.6 2.4-5 3.4 3.4 3.3.6M12.4 15.5l3.4 1.4 1 4.1M11.8 7.9L7.8 8.6 5.6 12" fill="none" stroke={O} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  warn: (
    <>
      <path d="M12 2.8L22 20.5H2z" fill={G} {...sw} />
      <path d="M12 9v5.2" stroke={D} strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="12" cy="17.4" r="1.3" fill={D} />
    </>
  ),
  shield: (
    <>
      <path d="M12 2.5l8 3v5.8c0 5-3.4 8.6-8 10.2-4.6-1.6-8-5.2-8-10.2V5.5z" fill={C} {...sw} />
      <path d="M12 5.5v13.2c3-1.3 5-3.9 5-7.3V7.6z" fill={W} opacity=".45" />
    </>
  ),
  plane: <path d="M21.5 4.5c-1-1-2.6-.9-3.6.1l-3.5 3.5-9-2.6-2 2 7.3 4.2-3 3.1-2.9-.4-1.5 1.5 3.6 1.9 1.9 3.6 1.5-1.5-.4-2.9 3.1-3 4.2 7.3 2-2-2.6-9 3.5-3.5c1-1 1.1-2.6.1-3.6z" fill={C} {...sw} />,
  tap: (
    <>
      <path d="M9 11.5V5a1.7 1.7 0 013.4 0v5.2l4.9.9c1.4.3 2.3 1.6 2 3l-.9 4.6a3 3 0 01-3 2.4h-4.3a3 3 0 01-2.4-1.2L5.5 15.4a1.7 1.7 0 012.6-2.1z" fill={W} {...sw} />
      <path d="M6.2 4.8a5 5 0 019.2-.2" fill="none" stroke={C} strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  question: (
    <>
      <circle cx="12" cy="12" r="9.5" fill={P} {...sw} />
      <path d="M9.3 9.3a2.8 2.8 0 015.4 1c0 2-2.7 2.3-2.7 4.2" fill="none" stroke={W} strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="12" cy="17.6" r="1.3" fill={W} />
    </>
  ),
  magnet: (
    <>
      <path d="M5 3.5h4.5v8a2.5 2.5 0 005 0v-8H19v8a7 7 0 01-14 0z" fill={R} {...sw} />
      <path d="M5 3.5h4.5v3.5H5zM14.5 3.5H19v3.5h-4.5z" fill="#d7dbe8" {...sw} />
    </>
  ),
  chart: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" fill={W} {...sw} />
      <path d="M6.5 16l4-4.5 3 2.5 4.5-6" fill="none" stroke={N} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14.8 8h3.2v3.2" fill="none" stroke={N} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  shoe: (
    <>
      <path d="M2.5 17.5V8.5l4 .5 2 3 5 1.5 5.5 1c1.7.3 2.5 1.4 2.5 3z" fill={O} {...sw} />
      <path d="M2.5 17.5h19v1.8a1.2 1.2 0 01-1.2 1.2H3.7a1.2 1.2 0 01-1.2-1.2z" fill={W} {...sw} />
      <path d="M9 13l1.5-1.6M11.5 13.8l1.4-1.6" stroke={W} strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  clover: (
    <>
      <path d="M12 12c-4.8 1.2-8 .2-8-2.6S7.2 5 12 12zm0 0c-1.2-4.8-.2-8 2.6-8S19 7.2 12 12zm0 0c4.8-1.2 8-.2 8 2.6S16.8 19 12 12zm0 0c1.2 4.8.2 8-2.6 8S5 16.8 12 12z" fill={N} {...sw} />
      <path d="M12 12c1 3 3 6.5 5.5 8.5" fill="none" stroke={D} strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  chute: (
    <>
      <path d="M2.5 10a9.5 7 0 0119 0c-1.6-1.3-3.2-1.3-4.8 0-1.6-1.3-3.2-1.3-4.7 0-1.6-1.3-3.2-1.3-4.7 0-1.6-1.3-3.2-1.3-4.8 0z" fill={R} {...sw} />
      <path d="M2.5 10l8 8.5M21.5 10l-8 8.5M12 10v8.5" stroke={D} strokeWidth="1.2" />
      <rect x="10" y="17.5" width="4" height="4" rx="1" fill={O} {...sw} />
    </>
  ),
  flag: (
    <>
      <path d="M5 21.5V3" stroke={D} strokeWidth="2.2" strokeLinecap="round" />
      <path d="M5 3.5h14l-2.5 4.5L19 12.5H5z" fill={W} {...sw} />
      <path d="M8.5 3.5h3.5v4.5H8.5zM12 8h3.5v4.5H12zM5 8h3.5v4.5H5z" fill={D} />
    </>
  ),
  owl: (
    <>
      <path d="M4.5 5l3 2.2a7 7 0 019 0l3-2.2v8.5a7.5 7.5 0 01-15 0z" fill={P} {...sw} />
      <circle cx="9" cy="11.5" r="2.6" fill={W} {...sw} />
      <circle cx="15" cy="11.5" r="2.6" fill={W} {...sw} />
      <circle cx="9" cy="11.5" r="1" fill={D} />
      <circle cx="15" cy="11.5" r="1" fill={D} />
      <path d="M11 14.5l1 1.6 1-1.6z" fill={G} {...sw} />
    </>
  ),
  halo: (
    <>
      <ellipse cx="12" cy="4.5" rx="6" ry="2" fill="none" stroke={G} strokeWidth="2" />
      <circle cx="12" cy="14" r="7.5" fill={W} {...sw} />
      <path d="M8.8 13.5q1.2-1.3 2.4 0M12.8 13.5q1.2-1.3 2.4 0M9.5 16.5q2.5 2 5 0" fill="none" stroke={D} strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  pick: (
    <>
      <path d="M3.5 8.5C7 4 13.5 2.8 20.5 5.5 15 5.5 10.5 7 7 11z" fill="#c7cbe0" {...sw} />
      <path d="M10.2 9.8l9.8 10.2" stroke={D} strokeWidth="3.6" strokeLinecap="round" />
      <path d="M10.2 9.8l9.8 10.2" stroke={O} strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  train: (
    <>
      <rect x="5" y="2.5" width="14" height="15" rx="4" fill={C} {...sw} />
      <rect x="7.5" y="5" width="9" height="5" rx="1.2" fill={D} />
      <circle cx="8.8" cy="13.6" r="1.3" fill={G} />
      <circle cx="15.2" cy="13.6" r="1.3" fill={G} />
      <path d="M8 17.5l-3 4M16 17.5l3 4M6.5 20h11" stroke={D} strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  spiral: (
    <path d="M12 12.5a1.5 1.5 0 101.5-2A3.5 3.5 0 108.5 14a5.5 5.5 0 109-6.5A7.5 7.5 0 104.5 15" fill="none" stroke={P} strokeWidth="2.6" strokeLinecap="round" />
  ),
  sparkle: (
    <>
      <path d="M10 2.5l1.8 5.7 5.7 1.8-5.7 1.8L10 17.5l-1.8-5.7L2.5 10l5.7-1.8z" fill={G} {...sw} />
      <path d="M18 13.5l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z" fill={C} {...sw} />
    </>
  ),
  crown: (
    <>
      <path d="M3 8l4.5 3.5L12 4.5l4.5 7L21 8l-2 10.5H5z" fill={G} {...sw} />
      <path d="M5 18.5h14V21H5z" fill={O} {...sw} />
      <circle cx="12" cy="14" r="1.5" fill={R} />
    </>
  ),
  gift: (
    <>
      <rect x="3" y="8.5" width="18" height="4" rx="1" fill={R} {...sw} />
      <rect x="4.5" y="12.5" width="15" height="9" rx="1" fill={R} {...sw} />
      <path d="M12 8.5v13" stroke={G} strokeWidth="3" />
      <path d="M12 8.5C9 3 5.5 5 7.5 8.5M12 8.5c3-5.5 6.5-3.5 4.5 0" fill="none" stroke={G} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  whoosh: (
    <>
      <path d="M3 8h9M2 12h12M4 16h8" stroke={C} strokeWidth="2.2" strokeLinecap="round" />
      <path d="M13 4.5l8 7.5-8 7.5z" fill={G} {...sw} />
    </>
  ),
  bolt: <path d="M13.5 2L4.5 13.5h6L9 22l10-12.5h-6.2z" fill={G} {...sw} />,
};

/** emoji (with or without the U+FE0F variation selector) -> icon name */
const ALIAS: Record<string, string> = {
  "🪙": "coin",
  "🔑": "key",
  "🛹": "board",
  "🚀": "rocket",
  "🏆": "trophy",
  "📏": "ruler",
  "🌊": "wave",
  "📍": "pin",
  "✅": "check",
  "👁": "eye",
  "🎥": "camera",
  "🎬": "clapper",
  "🔄": "cycle",
  "☀": "sun",
  "🌇": "sunset",
  "🌙": "moon",
  "⭐": "star",
  "🔒": "lock",
  "🎯": "target",
  "🛒": "cart",
  "🏃": "runner",
  "⚠": "warn",
  "🛡": "shield",
  "✈": "plane",
  "👆": "tap",
  "❓": "question",
  "🧲": "magnet",
  "📈": "chart",
  "👟": "shoe",
  "🍀": "clover",
  "🪂": "chute",
  "🏁": "flag",
  "🦉": "owl",
  "😇": "halo",
  "⛏": "pick",
  "🚆": "train",
  "🌀": "spiral",
  "💫": "sparkle",
  "👑": "crown",
  "🎁": "gift",
  "😮": "whoosh",
  "⚡": "bolt",
};

export function Glyph({ e, className, style, size = "1.15em" }: { e: string; className?: string; style?: CSSProperties; size?: string }) {
  const key = ALIAS[e.replace(/\uFE0F/g, "")] ?? e;
  const icon = ICONS[key];
  if (!icon) return <span className={className}>{e}</span>;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      style={{ display: "inline-block", verticalAlign: "-0.2em", flex: "none", overflow: "visible", ...style }}
      aria-hidden="true"
      focusable="false"
    >
      {icon}
    </svg>
  );
}
