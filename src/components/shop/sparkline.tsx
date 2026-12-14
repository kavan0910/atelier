/**
 * Inline SVG price sparkline (no chart lib), oldest to newest. Ink line, ink-3 when the price has not
 * fallen; the latest point is marked; an optional target price is a dashed ink-3 line. Decorative: callers
 * always state the numbers in text.
 */
export function Sparkline({
  points,
  target,
  width = 120,
  height = 32,
  className,
}: {
  points: { price: number; checkedAt: number }[];
  target?: number | null;
  width?: number;
  height?: number;
  className?: string;
}) {
  if (points.length < 2) {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} aria-hidden>
        <line x1={0} x2={width} y1={height / 2} y2={height / 2} stroke="var(--line-strong)" strokeDasharray="2 4" />
      </svg>
    );
  }
  const pad = 3;
  const vals = points.map((p) => p.price);
  if (target != null && target > 0) vals.push(target);
  const lo = Math.min(...vals),
    hi = Math.max(...vals);
  const span = hi - lo || 1;
  const t0 = points[0].checkedAt,
    t1 = points[points.length - 1].checkedAt;
  const tSpan = t1 - t0 || 1;
  const x = (t: number) => pad + ((t - t0) / tSpan) * (width - pad * 2);
  const y = (v: number) => pad + (1 - (v - lo) / span) * (height - pad * 2);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.checkedAt).toFixed(1)},${y(p.price).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  const down = last.price < points[0].price;
  const ink = down ? "var(--ink)" : "var(--ink-3)";
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} aria-hidden>
      {target != null && target > 0 && (
        <line x1={0} x2={width} y1={y(target)} y2={y(target)} stroke="var(--ink-3)" strokeOpacity={0.7} strokeDasharray="3 3" strokeWidth={1} />
      )}
      <path d={d} fill="none" stroke={ink} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last.checkedAt)} cy={y(last.price)} r={2.75} fill={ink} />
    </svg>
  );
}
