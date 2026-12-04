// Draws the Media cards' pictures (Home › Your library and the Media menu) in
// one flat style: a navy wall, a warm lamp glow behind the subject, a dark
// floor, flat cream and tan objects with soft shadows.
//
// Each picture is an SVG drawn here and rendered to a 1000x563 webp in
// apps/web/src/assets/library/, which OrbitLibraries.tsx imports. The card crops
// it to 19:10 (object-position: center 30%) and lays its name over the lower
// left, so keep the subject right of centre and above the floor line.
//
// Usage:  node scripts/draw-media-cards.mjs [name…] [--svg]
//   name   photos, ebooks, audiobooks, video, documents or games
//          (default: all six)
//   --svg  also write each picture's .svg beside it, to look at or edit

import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "apps/web/src/assets/library");
// sharp ships with the server workspace.
const sharp = createRequire(path.join(ROOT, "apps/server/package.json"))("sharp");

const args = process.argv.slice(2);
const keepSvg = args.includes("--svg");
const only = args.filter((arg) => !arg.startsWith("--"));

const W = 1000, H = 563, FLOOR = 420;

// The shared stage: navy wall, a warm lamp glow behind the subject, a dark floor.
function stage(glowX, glowY, body, glow = "#c9935a") {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="wall" x1="0" y1="0" x2="1" y2="0.6">
      <stop offset="0" stop-color="#16294a"/>
      <stop offset="0.55" stop-color="#1f2a40"/>
      <stop offset="1" stop-color="#2b2d36"/>
    </linearGradient>
    <radialGradient id="glow" cx="${glowX}" cy="${glowY}" r="300" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${glow}" stop-opacity="0.55"/>
      <stop offset="0.45" stop-color="${glow}" stop-opacity="0.18"/>
      <stop offset="1" stop-color="${glow}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#14161e"/>
      <stop offset="1" stop-color="#0c0e15"/>
    </linearGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.28"/>
    </linearGradient>
    <filter id="drop" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="6" dy="10" stdDeviation="9" flood-color="#05070c" flood-opacity="0.55"/>
    </filter>
    <filter id="soft" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="3" dy="5" stdDeviation="5" flood-color="#05070c" flood-opacity="0.45"/>
    </filter>
    <filter id="blur"><feGaussianBlur stdDeviation="14"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#wall)"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  <rect y="${FLOOR}" width="${W}" height="${H - FLOOR}" fill="url(#floor)"/>
  ${body}
</svg>`;
}

// A floor shadow under an object resting on the floor line.
const floorShadow = (cx, w, y = FLOOR + 6) =>
  `<ellipse cx="${cx}" cy="${y}" rx="${w / 2}" ry="12" fill="#000" opacity="0.5" filter="url(#blur)"/>`;

const CREAM = "#ede4d2", CREAM2 = "#ddd3bf", CREAM3 = "#cfc4ae", INK = "#8a8478";
const TAN = "#c9995e", TAN_LIGHT = "#d9ab6d", TAN_DARK = "#a77b45";

// ── Photos: three instant prints fanned out, a little landscape on each ───────
function print(x, y, rot, scene) {
  return `<g transform="translate(${x} ${y}) rotate(${rot})" filter="url(#drop)">
    <rect x="-120" y="-140" width="240" height="280" rx="6" fill="${CREAM}"/>
    <rect x="-120" y="-140" width="240" height="280" rx="6" fill="url(#shade)" opacity="0.5"/>
    <clipPath id="c${x}"><rect x="-102" y="-122" width="204" height="196" rx="2"/></clipPath>
    <g clip-path="url(#c${x})">${scene}</g>
  </g>`;
}
const mountains = `
  <rect x="-102" y="-122" width="204" height="196" fill="#7fa3c2"/>
  <rect x="-102" y="-122" width="204" height="90" fill="#a9c3d6"/>
  <circle cx="50" cy="-70" r="20" fill="#e9b872"/>
  <path d="M-102 10 L-40 -60 L-12 -30 L20 -78 L102 6 L102 74 L-102 74Z" fill="#4c6a88"/>
  <path d="M-40 -60 L-28 -46 L-36 -40 L-48 -50Z M20 -78 L36 -60 L24 -54 L10 -64Z" fill="#eef1f2"/>
  <path d="M-102 18 L102 14 L102 74 L-102 74Z" fill="#2f4d67"/>
  <path d="M-102 30 L102 26 L102 74 L-102 74Z" fill="#3d6383" opacity="0.8"/>
  <path d="M-80 18 l10 -30 l10 30Z M-62 20 l8 -24 l8 24Z M70 16 l9 -28 l9 28Z" fill="#203a2e"/>`;
const sunset = `
  <rect x="-102" y="-122" width="204" height="196" fill="#d9a06a"/>
  <rect x="-102" y="-122" width="204" height="80" fill="#c98a5c"/>
  <circle cx="-20" cy="-10" r="34" fill="#f2cf8f"/>
  <path d="M-102 20 Q-40 -10 20 14 T102 4 L102 74 L-102 74Z" fill="#7b5a48"/>
  <path d="M-102 44 Q0 24 102 40 L102 74 L-102 74Z" fill="#4e3b34"/>`;
const forest = `
  <rect x="-102" y="-122" width="204" height="196" fill="#9cb7a3"/>
  <path d="M-102 74 L-102 -10 L-70 -70 L-40 -10 L-20 -60 L10 -4 L40 -80 L72 -6 L102 -50 L102 74Z" fill="#46705a"/>
  <path d="M-102 74 L-102 20 L-60 -30 L-24 24 L20 -24 L60 24 L102 -6 L102 74Z" fill="#2f5243"/>
  <rect x="-102" y="40" width="204" height="34" fill="#25392f"/>`;

const photos = stage(560, 150, `
  ${floorShadow(560, 520)}
  ${print(430, 270, -12, sunset)}
  ${print(700, 262, 10, forest)}
  ${print(565, 255, -1, mountains)}
`);

// ── Ebooks: an e-reader leaning on a stack of books ──────────────────────────
function book(x, y, w, h, color, band) {
  return `<g filter="url(#soft)">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${color}"/>
    <rect x="${x + 8}" y="${y + 4}" width="${w - 16}" height="${h - 8}" fill="${CREAM2}"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="none" stroke="#000" stroke-opacity="0.15"/>
    <rect x="${x}" y="${y}" width="${w - 6}" height="${h}" rx="4" fill="${color}"/>
    <rect x="${x + 20}" y="${y + h / 2 - 3}" width="${Math.min(90, w / 3)}" height="6" rx="3" fill="${band}"/>
  </g>`;
}
const lines = (x, y, n, w, gap, jitter = []) =>
  Array.from({ length: n }, (_, i) =>
    `<rect x="${x}" y="${y + i * gap}" width="${w - (jitter[i % jitter.length] ?? 0)}" height="7" rx="3.5" fill="${INK}" opacity="0.75"/>`).join("");

const ebooks = stage(640, 140, `
  ${floorShadow(600, 560)}
  ${book(560, 372, 300, 48, "#7c3f35", TAN_LIGHT)}
  ${book(585, 330, 260, 42, "#35506e", TAN_LIGHT)}
  ${book(570, 292, 280, 38, TAN_DARK, CREAM)}
  <g transform="translate(470 250) rotate(-8)" filter="url(#drop)">
    <rect x="-125" y="-170" width="250" height="340" rx="22" fill="#23262e"/>
    <rect x="-125" y="-170" width="250" height="340" rx="22" fill="none" stroke="#3a3e48" stroke-width="3"/>
    <rect x="-103" y="-146" width="206" height="270" rx="4" fill="${CREAM}"/>
    <rect x="-80" y="-124" width="110" height="10" rx="5" fill="${INK}"/>
    ${lines(-80, -96, 11, 160, 19, [0, 10, 4, 22, 0, 14, 6, 0, 30, 8, 60])}
    <circle cx="0" cy="148" r="8" fill="#3a3e48"/>
  </g>
`);

// ── Audiobooks: headphones over a pair of standing books ─────────────────────
function spine(x, y, w, h, color) {
  return `<g filter="url(#soft)">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${color}"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="url(#shade)"/>
    <rect x="${x + 10}" y="${y + 30}" width="${w - 20}" height="7" rx="3" fill="${TAN_LIGHT}" opacity="0.9"/>
    <rect x="${x + 10}" y="${y + h - 42}" width="${w - 20}" height="7" rx="3" fill="${TAN_LIGHT}" opacity="0.9"/>
    <rect x="${x + w / 2 - 14}" y="${y + h / 2 - 30}" width="28" height="60" rx="4" fill="#000" opacity="0.18"/>
  </g>`;
}
const audiobooks = stage(600, 150, `
  ${floorShadow(600, 520)}
  ${book(380, 372, 210, 48, "#35506e", TAN_LIGHT)}
  ${spine(480, 150, 78, 270, "#7c3f35")}
  ${spine(560, 170, 70, 250, "#35506e")}
  ${spine(632, 140, 82, 280, TAN_DARK)}
  <g filter="url(#drop)">
    <path d="M478 300 C478 140 734 140 734 300" fill="none" stroke="#23262e" stroke-width="26" stroke-linecap="round"/>
    <path d="M478 300 C478 140 734 140 734 300" fill="none" stroke="#3a3e48" stroke-width="8" stroke-linecap="round" transform="translate(0 -8)"/>
    <rect x="446" y="268" width="66" height="128" rx="30" fill="#2b2f38"/>
    <rect x="462" y="282" width="40" height="100" rx="20" fill="#191b21"/>
    <rect x="700" y="268" width="66" height="128" rx="30" fill="#2b2f38"/>
    <rect x="710" y="282" width="40" height="100" rx="20" fill="#191b21"/>
  </g>
  <g fill="none" stroke="${TAN_LIGHT}" stroke-width="7" stroke-linecap="round" opacity="0.85">
    <path d="M800 300 q18 32 0 64"/>
    <path d="M828 284 q30 48 0 96" opacity="0.7"/>
    <path d="M856 268 q42 64 0 128" opacity="0.45"/>
  </g>
`);

// ── Video: a clapperboard beside a striped popcorn box and a film reel ───────
const stripes = (x, y, w, h, n, a, b) =>
  Array.from({ length: n }, (_, i) =>
    `<path d="M${x + i * (w / n)} ${y} h${w / n / 2} l${-h * 0.6} ${h} h${-w / n / 2}Z" fill="${i % 2 ? a : b}"/>`).join("");
const video = stage(600, 140, `
  ${floorShadow(610, 600)}
  <g filter="url(#drop)">
    <circle cx="380" cy="330" r="92" fill="#2b2f38"/>
    <circle cx="380" cy="330" r="82" fill="#3a3e48"/>
    ${[0, 72, 144, 216, 288].map((a) => {
      const r = (a * Math.PI) / 180;
      return `<circle cx="${380 + Math.cos(r) * 46}" cy="${330 + Math.sin(r) * 46}" r="22" fill="#191b21"/>`;
    }).join("")}
    <circle cx="380" cy="330" r="12" fill="${TAN}"/>
  </g>
  <g filter="url(#drop)">
    <path d="M770 230 L870 230 L852 420 L788 420Z" fill="${CREAM}"/>
    <clipPath id="pop"><path d="M770 230 L870 230 L852 420 L788 420Z"/></clipPath>
    <g clip-path="url(#pop)">
      <rect x="790" y="230" width="18" height="190" fill="#a94b3e"/>
      <rect x="826" y="230" width="18" height="190" fill="#a94b3e"/>
    </g>
    ${[[780, 222], [800, 210], [822, 216], [846, 208], [862, 222], [812, 196], [836, 194]].map(([x, y]) =>
      `<circle cx="${x}" cy="${y}" r="16" fill="#f4e7c6"/>`).join("")}
  </g>
  <g filter="url(#drop)">
    <rect x="470" y="236" width="300" height="184" rx="8" fill="#23262e"/>
    <rect x="486" y="292" width="268" height="3" fill="${CREAM3}" opacity="0.6"/>
    <rect x="486" y="344" width="268" height="3" fill="${CREAM3}" opacity="0.6"/>
    <rect x="600" y="292" width="3" height="52" fill="${CREAM3}" opacity="0.6"/>
    <rect x="470" y="200" width="300" height="36" rx="4" fill="#23262e"/>
    <clipPath id="base"><rect x="470" y="200" width="300" height="36" rx="4"/></clipPath>
    <g clip-path="url(#base)">${stripes(470, 200, 360, 36, 6, "#23262e", CREAM)}</g>
    <g transform="rotate(-16 474 196)">
      <rect x="470" y="160" width="300" height="36" rx="4" fill="#23262e"/>
      <clipPath id="arm"><rect x="470" y="160" width="300" height="36" rx="4"/></clipPath>
      <g clip-path="url(#arm)">${stripes(470, 160, 360, 36, 6, "#23262e", CREAM)}</g>
    </g>
    <circle cx="482" cy="200" r="7" fill="${TAN}"/>
  </g>
`);

// ── Documents: three sheets fanned out beside a folder ───────────────────────
function sheet(cx, cy, rot, color, body = "") {
  return `<g transform="translate(${cx} ${cy}) rotate(${rot})" filter="url(#drop)">
    <rect x="-122" y="-165" width="244" height="330" rx="4" fill="${color}"/>
    <rect x="-122" y="-165" width="244" height="330" rx="4" fill="url(#shade)" opacity="0.6"/>
    ${body}
  </g>`;
}
const documents = stage(730, 110, `
  ${floorShadow(600, 520)}
  ${sheet(615, 315, 6, CREAM3, lines(10, -110, 13, 90, 19, [0, 14, 4, 30, 8]))}
  ${sheet(560, 262, -4, CREAM2, lines(20, -120, 14, 90, 19, [0, 20, 6, 12, 34, 0, 10]))}
  ${sheet(490, 262, -12, CREAM, `
    <rect x="-92" y="-132" width="108" height="12" rx="6" fill="${INK}"/>
    ${lines(-92, -100, 13, 184, 19, [0, 18, 6, 80, 0, 24, 10, 0, 40, 12, 0, 70, 30])}`)}
  <g filter="url(#drop)">
    <path d="M700 232 Q700 220 712 220 L770 220 L786 238 L888 238 Q900 238 900 250 L900 300 L700 300Z" fill="${TAN_DARK}"/>
    <rect x="700" y="248" width="200" height="112" rx="10" fill="${TAN}"/>
    <rect x="700" y="248" width="200" height="34" rx="10" fill="${TAN_LIGHT}"/>
    <rect x="700" y="270" width="200" height="90" rx="10" fill="${TAN}"/>
    <rect x="700" y="248" width="200" height="112" rx="10" fill="url(#shade)" opacity="0.6"/>
  </g>
`);

// ── Games: a gamepad with a chess pawn, a die and a domino ───────────────────
const games = stage(600, 150, `
  ${floorShadow(600, 600)}
  <g filter="url(#drop)">
    <path id="pawn" d="M358 238 C362 292 346 352 330 392 L432 392 C416 352 400 292 404 238Z" fill="${CREAM}"/>
    <path d="M358 238 C362 292 346 352 330 392 L432 392 C416 352 400 292 404 238Z" fill="url(#shade)"/>
    <ellipse cx="381" cy="236" rx="40" ry="11" fill="${CREAM2}"/>
    <circle cx="381" cy="194" r="34" fill="${CREAM}"/>
    <rect x="318" y="388" width="126" height="18" rx="6" fill="${CREAM2}"/>
    <rect x="308" y="402" width="146" height="18" rx="6" fill="${CREAM3}"/>
  </g>
  <g transform="rotate(-10 820 360)" filter="url(#drop)">
    <rect x="770" y="300" width="110" height="110" rx="18" fill="${CREAM}"/>
    ${[[795, 325], [855, 325], [825, 355], [795, 385], [855, 385]].map(([x, y]) =>
      `<circle cx="${x}" cy="${y}" r="9" fill="#7c3f35"/>`).join("")}
  </g>
  <g transform="rotate(14 470 405)" filter="url(#soft)">
    <rect x="410" y="380" width="120" height="58" rx="8" fill="#23262e"/>
    <rect x="468" y="386" width="3" height="46" fill="${CREAM3}" opacity="0.6"/>
    <circle cx="440" cy="409" r="6" fill="${CREAM}"/>
    <circle cx="488" cy="396" r="6" fill="${CREAM}"/><circle cx="512" cy="422" r="6" fill="${CREAM}"/>
  </g>
  <g filter="url(#drop)">
    <path d="M500 250 C500 200 560 196 600 214 L660 214 C700 196 760 200 760 250 L780 360 C786 400 744 414 722 384 L694 340 L566 340 L538 384 C516 414 474 400 480 360Z" fill="#2b2f38"/>
    <path d="M500 250 C500 200 560 196 600 214 L660 214 C700 196 760 200 760 250 L780 360 C786 400 744 414 722 384 L694 340 L566 340 L538 384 C516 414 474 400 480 360Z" fill="none" stroke="#3a3e48" stroke-width="3"/>
    <rect x="534" y="254" width="56" height="18" rx="4" fill="#191b21"/>
    <rect x="553" y="235" width="18" height="56" rx="4" fill="#191b21"/>
    <circle cx="704" cy="242" r="11" fill="${TAN}"/>
    <circle cx="728" cy="266" r="11" fill="#a94b3e"/>
    <circle cx="680" cy="266" r="11" fill="#5f8a74"/>
    <circle cx="704" cy="290" r="11" fill="#5c7fa6"/>
    <circle cx="596" cy="316" r="20" fill="#191b21"/><circle cx="596" cy="316" r="12" fill="#3a3e48"/>
    <circle cx="664" cy="316" r="20" fill="#191b21"/><circle cx="664" cy="316" r="12" fill="#3a3e48"/>
    <rect x="612" y="250" width="14" height="7" rx="3" fill="#3a3e48"/><rect x="634" y="250" width="14" height="7" rx="3" fill="#3a3e48"/>
  </g>
`);

const ART = { photos, ebooks, audiobooks, video, documents, games };
const unknown = only.filter((name) => !(name in ART));
if (unknown.length) {
  console.error(`Unknown picture: ${unknown.join(", ")}. Choose from ${Object.keys(ART).join(", ")}.`);
  process.exit(1);
}
for (const [name, svg] of Object.entries(ART)) {
  if (only.length && !only.includes(name)) continue;
  if (keepSvg) writeFileSync(path.join(OUT, `${name}.svg`), svg);
  // One at a time: never two sharp pipelines at once (CLAUDE.md).
  await sharp(Buffer.from(svg)).webp({ quality: 88 }).toFile(path.join(OUT, `${name}.webp`));
  console.log(`wrote ${path.relative(ROOT, path.join(OUT, name + ".webp"))}`);
}
