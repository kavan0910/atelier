/**
 * Draws the six demo portrait frames in public/demo/portrait/ (a stylised mannequin in a navy blazer, beige
 * trousers, on the warm-charcoal studio backdrop the real renders use). Procedural, so no real person appears in
 * the repo. Used by /dev/stage to exercise the portrait viewer without a Gemini key.
 *
 *   node scripts/demo-portrait-frames.mjs
 */
import fs from "node:fs";
import path from "node:path";

const OUT = path.resolve("public/demo/portrait");
fs.mkdirSync(OUT, { recursive: true });

// yaw: where the figure faces on screen (negative = towards the frame's left). Matches the prompt's angle words.
const ANGLES = {
  front: 0,
  "three-quarter-left": -45,
  "side-left": -90,
  back: 180,
  "side-right": 90,
  "three-quarter-right": 45,
};

const W = 600;
const H = 800;
const cx = W / 2;
const f = (n) => n.toFixed(1);

function frame(yawDeg) {
  const a = (yawDeg * Math.PI) / 180;
  const s = Math.sin(a);
  const c = Math.cos(a);
  const ac = Math.abs(c);
  const as = Math.abs(s);
  const skin = "#b8a28b";
  const skinShade = "#8f7a65";
  const blazer = "#1f2a44";
  const blazerHi = "#2e3d60";
  const trousers = "#c4ad88";
  const trousersShade = "#a48f6c";
  const shoe = "#2a1d14";
  // light comes from above and slightly in front: the side turned towards the camera-left is a touch brighter
  const hiX = 50 - s * 30;

  const torsoHalf = 74 * ac + 44 * as;
  const hipHalf = 60 * ac + 40 * as;
  const parts = [];
  const push = (z, svg) => parts.push({ z, svg });

  // arms (local x = ±86); depth decides drawing order around the torso
  for (const side of [-1, 1]) {
    const x = cx + side * 86 * c;
    const z = -side * 86 * s;
    const w = 30;
    push(
      z > 1 ? 5 : -5,
      `<path d="M${f(x - w / 2)} 236 Q${f(x - w / 2 - 4 * side * c)} 330 ${f(x - w / 2 + 2)} 432 L${f(x + w / 2 - 2)} 432 Q${f(x + w / 2 - 4 * side * c)} 330 ${f(x + w / 2)} 236 Z" fill="url(#blz)"/>` +
        `<ellipse cx="${f(x)}" cy="446" rx="11" ry="16" fill="${skinShade}"/>`,
    );
  }
  // legs (local x = ±27)
  for (const side of [-1, 1]) {
    const x = cx + side * 27 * c;
    const z = -side * 27 * s;
    push(
      z > 1 ? 1 : -1,
      `<path d="M${f(x - 25)} 440 L${f(x - 21)} 712 L${f(x + 21)} 712 L${f(x + 25)} 440 Z" fill="url(#trs)"/>` +
        `<ellipse cx="${f(x + s * 16)}" cy="722" rx="${f(20 + 14 * as)}" ry="10" fill="${shoe}"/>`,
    );
  }
  // torso: blazer
  push(
    0,
    `<path d="M${f(cx - torsoHalf)} 236 Q${f(cx)} 214 ${f(cx + torsoHalf)} 236 L${f(cx + hipHalf + 4)} 452 Q${f(cx)} 462 ${f(cx - hipHalf - 4)} 452 Z" fill="url(#blz)"/>`,
  );
  if (c > 0.15) {
    // shirt V and lapels, sliding towards the facing side
    const vx = cx + s * torsoHalf * 0.55;
    const vw = 26 * c;
    push(
      0.5,
      `<path d="M${f(vx - vw)} 232 L${f(vx)} 318 L${f(vx + vw)} 232 Z" fill="#ece6da" opacity="${f(Math.min(1, c * 1.4))}"/>` +
        `<path d="M${f(vx - vw - 8 * c)} 232 L${f(vx)} 336 L${f(vx - vw * 0.2)} 250 Z" fill="${blazerHi}" opacity="${f(c)}"/>` +
        `<path d="M${f(vx + vw + 8 * c)} 232 L${f(vx)} 336 L${f(vx + vw * 0.2)} 250 Z" fill="${blazerHi}" opacity="${f(c)}"/>` +
        `<circle cx="${f(vx)}" cy="368" r="4" fill="#0f1526" opacity="${f(c)}"/><circle cx="${f(vx)}" cy="404" r="4" fill="#0f1526" opacity="${f(c)}"/>`,
    );
  } else if (c < -0.5) {
    push(0.5, `<path d="M${cx} 230 L${cx} 452" stroke="#141c30" stroke-width="2"/>`);
  }
  // neck and head
  push(2, `<rect x="${cx - 15}" y="186" width="30" height="40" rx="10" fill="${skinShade}"/>`);
  push(
    3,
    `<ellipse cx="${cx}" cy="148" rx="${f(33 + 3 * as)}" ry="44" fill="url(#skn)"/>` +
      // hair cap: covers the top always, the whole back of the head when turned away
      `<path d="M${f(cx - 35 - 3 * as)} ${f(c < 0 ? 168 : 140)} Q${f(cx - s * 10)} ${f(84)} ${f(cx + 35 + 3 * as)} ${f(c < 0 ? 168 : 140)} Q${f(cx + s * 30)} ${f(c < 0 ? 196 : 118 + 14 * as)} ${f(cx - 35 - 3 * as)} ${f(c < 0 ? 168 : 140)} Z" fill="#2b2119"/>`,
  );
  // seen from behind, the hair covers the head (a soft nape line low down)
  if (c < -0.5) push(3.5, `<ellipse cx="${cx}" cy="146" rx="${f(34 + 3 * as)}" ry="45" fill="#2b2119"/><path d="M${cx - 18} 184 Q${cx} 192 ${cx + 18} 184" stroke="#1d160f" stroke-width="2" fill="none"/>`);
  // face: eyes and nose where they would be seen from this angle
  const face = [];
  for (const side of [-1, 1]) {
    const ex = cx + side * 12 * c + s * 24;
    const ez = 24 * c - side * 12 * s;
    if (ez > 4) face.push(`<ellipse cx="${f(ex)}" cy="146" rx="${f(4 * Math.max(0.35, ez / 26))}" ry="2.6" fill="#3a2c22"/>`);
  }
  if (c > -0.1) face.push(`<path d="M${f(cx + s * 34)} 150 q${f(s * 6)} 10 ${f(-s * 4)} 14" stroke="${skinShade}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`);
  if (c > 0.3) face.push(`<path d="M${f(cx + s * 26 - 9 * c)} 176 q${f(9 * c)} 3 ${f(18 * c)} 0" stroke="#6f5847" stroke-width="2" fill="none" stroke-linecap="round"/>`);
  push(4, face.join(""));

  parts.sort((p, q) => p.z - q.z);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs>
  <radialGradient id="room" cx="50%" cy="0%" r="95%"><stop offset="0" stop-color="#3a2f26"/><stop offset="0.45" stop-color="#1d1814"/><stop offset="1" stop-color="#110e0c"/></radialGradient>
  <radialGradient id="pool" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#f6e7c8" stop-opacity="0.16"/><stop offset="1" stop-color="#f6e7c8" stop-opacity="0"/></radialGradient>
  <linearGradient id="blz" x1="0" x2="1"><stop offset="0" stop-color="${blazer}"/><stop offset="${f(hiX / 100)}" stop-color="${blazerHi}"/><stop offset="1" stop-color="#151d31"/></linearGradient>
  <linearGradient id="trs" x1="0" x2="1"><stop offset="0" stop-color="${trousersShade}"/><stop offset="${f(hiX / 100)}" stop-color="${trousers}"/><stop offset="1" stop-color="${trousersShade}"/></linearGradient>
  <radialGradient id="skn" cx="${f(hiX)}%" cy="35%" r="70%"><stop offset="0" stop-color="#cdb79f"/><stop offset="1" stop-color="${skin}"/></radialGradient>
</defs>
<rect width="${W}" height="${H}" fill="url(#room)"/>
<ellipse cx="${cx}" cy="728" rx="170" ry="30" fill="url(#pool)"/>
<ellipse cx="${cx}" cy="730" rx="${f(70 + 20 * as)}" ry="9" fill="#060403" opacity="0.55"/>
${parts.map((p) => p.svg).join("\n")}
</svg>
`;
}

for (const [name, yaw] of Object.entries(ANGLES)) fs.writeFileSync(path.join(OUT, `${name}.svg`), frame(yaw));
console.log(`Wrote ${Object.keys(ANGLES).length} frames to ${path.relative(process.cwd(), OUT)}`);
