import { colorFor } from "../../colors.js";

// Plain SVG donut -- no charting library pulled in for one shape. `data` is
// [{category, count}, ...], already sorted largest-first by groupings.js's countBy.
export default function PieChart({ data, size = 160 }) {
  const total = data.reduce((sum, d) => sum + d.count, 0);
  const r = size / 2 - 4;
  const cx = size / 2;
  const cy = size / 2;
  let angle = -90; // start at 12 o'clock

  const slices = data.map((d) => {
    const fraction = total > 0 ? d.count / total : 0;
    const sweep = fraction * 360;
    const startAngle = angle;
    const endAngle = angle + sweep;
    angle = endAngle;
    const large = sweep > 180 ? 1 : 0;
    const toXY = (deg) => {
      const rad = (deg * Math.PI) / 180;
      return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
    };
    const [x1, y1] = toXY(startAngle);
    const [x2, y2] = toXY(endAngle);
    // A single-category pie (sweep == 360) draws as a degenerate 0-length arc with the
    // path syntax below -- render it as a full circle instead of trying to arc all the way
    // around to the same point.
    const path =
      sweep >= 359.999
        ? `M ${cx - r} ${cy} A ${r} ${r} 0 1 1 ${cx + r} ${cy} A ${r} ${r} 0 1 1 ${cx - r} ${cy} Z`
        : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
    return { ...d, path, fraction };
  });

  if (total === 0) {
    return <div style={{ color: "#9ca3af", fontSize: 12, padding: 12 }}>No data for this breakdown yet.</div>;
  }

  return (
    <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {slices.map((s) => (
          <path key={s.category} d={s.path} fill={colorFor(s.category)} stroke="white" strokeWidth="1">
            <title>{`${s.category}: ${s.count} (${(s.fraction * 100).toFixed(1)}%)`}</title>
          </path>
        ))}
      </svg>
      <div style={{ fontSize: 12, lineHeight: 1.6, maxHeight: size, overflowY: "auto" }}>
        {slices.map((s) => (
          <div key={s.category} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: colorFor(s.category), flexShrink: 0 }} />
            <span>{String(s.category)}</span>
            <span style={{ color: "#6b7280" }}>({s.count})</span>
          </div>
        ))}
      </div>
    </div>
  );
}
