// Generic two-circle overlap sketch, factored out of LocationOverlapDiagram so the same
// visual language (percent overlap -> circle offset) can be reused anywhere this app
// computes an area-overlap % against a device's location, not just CAMARA Location
// Verification -- e.g. the outage-overlap % behind an outage-caused classification.
const R1 = 26;
const R2 = 20;
const CY = 45;
const CX1 = 55;

function offsetForPercent(percent) {
  const pct = percent == null ? 0 : Math.max(0, Math.min(100, percent));
  // Offset must EXCEED R1+R2 at 0% so a FALSE/no-overlap verdict draws a real gap --
  // a prior version undershot this ("minus a sliver so 0% still shows a touch"), which
  // drew the two circles touching/overlapping even for "does not overlap at all" (FALSE).
  const maxOffset = R1 + R2 + 8;
  return maxOffset * (1 - pct / 100);
}

export default function OverlapDiagram({ percent, labelA, labelB, resultText, resultColor, footer }) {
  const offset = offsetForPercent(percent);
  const cx2 = CX1 + offset;
  const width = Math.max(140, cx2 + R2 + 20);

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6 }}>
      <svg width={width} height={90} viewBox={`0 0 ${width} 90`}>
        <circle cx={CX1} cy={CY} r={R1} fill="rgba(37,99,235,0.12)" stroke="#2563eb" strokeWidth="2" />
        <circle cx={cx2} cy={CY} r={R2} fill="rgba(13,148,136,0.18)" stroke="#0d9488" strokeWidth="2" strokeDasharray="4 3" />
        <circle cx={CX1} cy={CY} r={2} fill="#2563eb" />
        <circle cx={cx2} cy={CY} r={2} fill="#0d9488" />
      </svg>
      <div style={{ fontSize: 11, color: "#6b7280", lineHeight: 1.5 }}>
        <div><span style={{ color: "#2563eb" }}>●</span> {labelA}</div>
        <div><span style={{ color: "#0d9488" }}>●</span> {labelB}</div>
        <div style={{ fontWeight: 700, color: resultColor, marginTop: 2 }}>{resultText}</div>
        {footer && <div style={{ marginTop: 2 }}>{footer}</div>}
      </div>
    </div>
  );
}
