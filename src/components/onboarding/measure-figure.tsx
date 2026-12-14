import type { MeasureKey } from "@/components/me/measurements";

/**
 * The measuring corner's reference figure: a gender-neutral croquis, 8 heads tall, drawn as thin grey line work,
 * with an ink tape placed at the exact landmark for each measurement.
 *
 * Grid: viewBox 160 x 300, centre line x = 80, one head = 32 units, top of head y = 22, floor y = 278.5.
 * Landmarks: chin 54, neck base 60, shoulder points 67, armpits 80, chest 86, natural waist 107, navel 111,
 * widest hips 139, crotch 152.5, wrists 146, knees 208, ankles 266.
 * Only the right half is drawn; the left half is the same path mirrored across x = 80.
 */

export type MeasureView = "front" | "back";

export const MEASURE_VIEW: Record<MeasureKey, MeasureView> = {
  heightCm: "front",
  weightKg: "front",
  chestCm: "front",
  waistCm: "front",
  hipsCm: "front",
  shoulderCm: "back",
  inseamCm: "front",
  armCm: "front",
  neckCm: "front",
  thighCm: "front",
};

const LABEL: Record<MeasureKey, string> = {
  heightCm: "Front view of a standing figure. A tape runs beside the body from the floor to the top of the head.",
  weightKg: "Front view of a standing figure on a bathroom scale.",
  chestCm: "Front view. The tape goes under the arms, around the fullest part of the chest, level across the back.",
  waistCm: "Front view. The tape goes around the natural waist, the narrowest point, just above the navel.",
  hipsCm: "Front view. The tape goes around the widest part of the hips and seat.",
  shoulderCm: "Back view. The tape runs across the back from one shoulder point to the other.",
  inseamCm: "Front view. The tape runs from the crotch down the inside of the leg to the floor.",
  armCm: "Front view. The tape runs from the shoulder point, over the slightly bent elbow, to the wrist bone.",
  neckCm: "Front view. The tape goes around the base of the neck at Adam's apple level.",
  thighCm: "Front view. The tape goes around the fullest part of one upper thigh, just below the crotch.",
};

const CX = 80;
const HEAD_TOP = 22;
const FLOOR = 278.5;

/* ---------- figure (right half) ---------- */

const HEAD = "M80 22C88 22 92.5 28 92.5 36C92.5 42 91 47 88 50.5C85.5 53 83 54 80 54";

const BODY =
  // neck, trapezius, shoulder point, deltoid
  "M86.5 51.5C86.5 55 87 58 88 60.5C93 63.5 102 65 109 66.5C113 67.5 115.5 70.5 116 75" +
  // outer arm to elbow, forearm to wrist
  "C116.8 84 118.5 96 120 109C121.5 120 124 134 125.5 146" +
  // hand
  "C126.5 152 127.6 158 127.2 164C126.9 168.5 124.4 170.5 122.6 168C121.4 164 120.8 158 119.6 152.5C119.3 150.5 119.3 148.5 119.5 147" +
  // inner forearm, inner elbow, inner upper arm to the armpit
  "C117.5 136 113.5 122 111 110C108.5 100 106.5 90 105.5 84C105.2 82 104.8 80.8 104.2 80.2" +
  // torso side: ribcage, natural waist, hip
  "C104.6 86 104.2 92 102.8 97C101.4 101 99.6 104 99.4 107.5C99.3 113 101.4 122 104.2 130C105.6 134 106 138 105.9 142" +
  // outer thigh, knee, calf, ankle
  "C105.7 155 104 172 101.2 190C99.8 198 98.2 204 97.8 210C97.4 216 98.8 224 98.8 232C98.8 244 94.4 256 92.2 266" +
  // foot
  "C92 270 94 273 96.6 275.4C98.2 277.4 96.8 278.5 94 278.5L85.8 278.5C84.2 278.5 83.6 277 84 274" +
  // inner ankle, inner calf, inner knee, inner thigh to the crotch
  "C84.3 270 84 268 84.1 266C84.6 252 85.6 238 85.6 228C85.6 220 84.6 214 84.6 209C84.6 196 83.1 172 81.6 157C81.3 154 80.7 152.5 80 152.5";

const FILL = `M80 22C88 22 92.5 28 92.5 36C92.5 42 91 47 88 50.5L86.5 51.5${BODY.replace(/^M[^C]+/, "")}L80 22Z`;

/** Faint form lines, front: collarbone, chest plane, hip crease, elbow, kneecap, ankle bone. */
const FRONT_DETAIL =
  "M83.5 63.6C90 64.6 97 64.4 104 65.8" +
  "M87 90C92 91.6 97 91.2 101 89" +
  "M101.5 133C97 138.5 91.5 143.5 86.5 147" +
  "M113.5 108.5C115 110 116.5 110.5 118 110" +
  "M88 205C90 208.6 93.4 208.6 95.2 205" +
  "M86.2 262.5C87 264 87 265.5 86.4 267";

/** Faint form lines, back: shoulder blade, spine, gluteal fold, knee crease. */
const BACK_DETAIL =
  "M90 74.5C93.5 79 94.5 85 93 91.5" +
  "M80 61.5V126" +
  "M81 151.5C88 157 96 157 101.5 152" +
  "M87.5 210C90.5 212 93.5 212 96 210";

function Half({ detail }: { detail: string }) {
  return (
    <>
      <path d={HEAD} />
      <path d={BODY} />
      <path d={detail} strokeOpacity="0.45" strokeWidth="0.7" />
    </>
  );
}

const MIRROR = `translate(${CX * 2} 0) scale(-1 1)`;

function Figure({ view }: { view: MeasureView }) {
  const detail = view === "front" ? FRONT_DETAIL : BACK_DETAIL;
  return (
    <g>
      <g fill="var(--surface)" stroke="var(--surface)" strokeWidth="0.8">
        <path d={FILL} />
        <path d={FILL} transform={MIRROR} />
      </g>
      <g fill="none" stroke="var(--ink-3)" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
        <Half detail={detail} />
        <g transform={MIRROR}>
          <Half detail={detail} />
        </g>
        {view === "front" ? (
          <circle cx={CX} cy="111" r="0.9" strokeWidth="0.7" strokeOpacity="0.7" />
        ) : null}
      </g>
    </g>
  );
}

/* ---------- tape ---------- */

type Pt = [number, number];
const f = (n: number) => Math.round(n * 100) / 100;
const poly = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${f(x)} ${f(y)}`).join("");

/** A tape wrapped around the body: front half solid with ticks and the end tab, back half dashed and faint. */
function Wrap({ cx, cy, rx, ry }: { cx: number; cy: number; rx: number; ry: number }) {
  const ticks: string[] = [];
  const n = Math.max(5, Math.round(rx / 2.6));
  for (let i = 1; i < n; i++) {
    const t = (Math.PI * i) / n;
    const x = cx - rx * Math.cos(t);
    const y = cy + ry * Math.sin(t);
    ticks.push(`M${f(x)} ${f(y - 0.9)}V${f(y + (i % 2 ? 0.9 : 1.6))}`);
  }
  return (
    <>
      <path
        className="mt-fade"
        d={`M${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}`}
        strokeOpacity="0.5"
        strokeDasharray="1.6 1.6"
        strokeWidth="1"
      />
      <path className="mt-draw" pathLength={1} d={`M${cx - rx} ${cy}A${rx} ${ry} 0 0 0 ${cx + rx} ${cy}`} />
      <path className="mt-fade" d={ticks.join("")} strokeWidth="0.45" stroke="var(--on-primary)" strokeOpacity="0.75" />
      {/* the metal end tab where the tape meets itself, just off centre front */}
      <rect className="mt-fade" x={f(cx + rx * 0.18 - 1)} y={f(cy + ry - 2)} width="2" height="4" rx="0.4" fill="var(--ink)" stroke="none" />
    </>
  );
}

/** A straight or bent run of tape with end caps and ticks. */
function Run({ pts, tick = 4 }: { pts: Pt[]; tick?: number }) {
  const marks: string[] = [];
  let carry = 0;
  let k = 0;
  for (let s = 0; s < pts.length - 1; s++) {
    const [x0, y0] = pts[s];
    const [x1, y1] = pts[s + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    for (let d = tick - carry; d < len; d += tick) {
      const x = x0 + ((x1 - x0) * d) / len;
      const y = y0 + ((y1 - y0) * d) / len;
      const l = ++k % 4 === 0 ? 2.2 : 1.2;
      marks.push(`M${f(x)} ${f(y)}L${f(x + nx * l)} ${f(y + ny * l)}`);
    }
    carry = (carry + len) % tick;
  }
  const cap = (a: Pt, b: Pt) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = (-(b[1] - a[1]) / len) * 2.4;
    const ny = ((b[0] - a[0]) / len) * 2.4;
    return `M${f(a[0] - nx)} ${f(a[1] - ny)}L${f(a[0] + nx)} ${f(a[1] + ny)}`;
  };
  const last = pts.length - 1;
  return (
    <>
      <path className="mt-draw" pathLength={1} d={poly(pts)} strokeLinejoin="round" />
      <path className="mt-fade" d={marks.join("")} strokeWidth="0.5" />
      <path className="mt-fade" d={cap(pts[0], pts[1]) + cap(pts[last], pts[last - 1])} strokeWidth="1.1" />
    </>
  );
}

function quad(a: Pt, c: Pt, b: Pt, steps = 14): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const u = 1 - t;
    return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]] as Pt;
  });
}

/** Faint level guide (not the tape itself), e.g. the book on the head. */
const Guide = ({ d }: { d: string }) => <path className="mt-fade" d={d} strokeWidth="0.6" strokeOpacity="0.55" strokeDasharray="1.4 1.4" />;

const TAPE: Record<MeasureKey, React.ReactNode> = {
  heightCm: (
    <>
      <Guide d={`M22 ${HEAD_TOP}H92`} />
      <Run pts={[[18, FLOOR], [18, HEAD_TOP]]} tick={6.4} />
    </>
  ),
  weightKg: (
    <g className="mt-fade">
      <rect x="57" y="279.6" width="46" height="7.4" rx="2.2" />
      <path d="M76 283.6h8" strokeWidth="0.8" />
      <path d="M77.5 285.4a2.6 2.6 0 0 1 5 0" strokeWidth="0.6" />
    </g>
  ),
  chestCm: <Wrap cx={CX} cy={86} rx={25.4} ry={3.6} />,
  waistCm: <Wrap cx={CX} cy={107.5} rx={20.2} ry={3} />,
  hipsCm: <Wrap cx={CX} cy={140} rx={26.8} ry={3.8} />,
  shoulderCm: <Run pts={quad([49, 67.6], [80, 62.6], [111, 67.6])} tick={3.2} />,
  inseamCm: (
    // along the inside of the right leg, floor first so the ticks face into the leg
    <Run
      pts={[
        [86, FLOOR],
        [85.8, 266],
        [86.1, 250],
        [87, 228],
        [86.3, 210],
        [84.5, 192],
        [83.1, 172],
        [81.7, 155],
      ]}
      tick={5}
    />
  ),
  armCm: (
    <Run
      pts={[
        [110.5, 65.6],
        [114.2, 67.4],
        [116.6, 70.6],
        [117.8, 75],
        [119.6, 90],
        [121.4, 108.5],
        [127.2, 146.5],
      ]}
      tick={4}
    />
  ),
  neckCm: <Wrap cx={CX} cy={58} rx={8.6} ry={1.8} />,
  thighCm: <Wrap cx={93.4} cy={161} rx={13} ry={2.4} />,
};

const STYLE = `
.mt-draw{stroke-dasharray:1;stroke-dashoffset:0}
@media (prefers-reduced-motion:no-preference){
.mt-draw{animation:mt-draw .6s var(--ease,cubic-bezier(.22,1,.36,1)) both}
.mt-fade{animation:mt-fade .3s ease-out .35s both}
}
@keyframes mt-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes mt-fade{from{opacity:0}to{opacity:1}}
`;

export function MeasureFigure({ field, className }: { field: MeasureKey; className?: string }) {
  const view = MEASURE_VIEW[field];
  return (
    <svg viewBox="0 0 160 300" className={className} role="img" aria-label={LABEL[field]}>
      <style>{STYLE}</style>
      {field !== "weightKg" && <path d={`M48 ${FLOOR + 0.6}H112`} stroke="var(--line-strong)" strokeWidth="0.8" />}
      <Figure view={view} />
      {/* keyed by field so the tape draws in again whenever the field changes */}
      <g key={field} fill="none" stroke="var(--ink)" strokeWidth="1.5" strokeLinecap="round">
        {TAPE[field]}
      </g>
    </svg>
  );
}
