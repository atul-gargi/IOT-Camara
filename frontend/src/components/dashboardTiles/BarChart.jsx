import { colorFor } from "../../colors.js";

// Plain horizontal-bar SVG-free chart (just divs) -- easier to make it scroll/wrap nicely
// inside a resizable tile than an SVG with a fixed viewBox would be.
export default function BarChart({ data }) {
  const max = Math.max(1, ...data.map((d) => d.count));

  if (data.length === 0) {
    return <div style={{ color: "#9ca3af", fontSize: 12, padding: 12 }}>No data for this breakdown yet.</div>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, overflowY: "auto", height: "100%" }}>
      {data.map((d) => (
        <div key={d.category} style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ width: 110, flexShrink: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={String(d.category)}>
            {String(d.category)}
          </div>
          <div style={{ flex: 1, background: "#f3f4f6", borderRadius: 4, height: 14, position: "relative" }}>
            <div
              style={{
                width: `${(d.count / max) * 100}%`, height: "100%", borderRadius: 4,
                background: colorFor(d.category), minWidth: 2,
              }}
            />
          </div>
          <div style={{ width: 28, textAlign: "right", color: "#6b7280", flexShrink: 0 }}>{d.count}</div>
        </div>
      ))}
    </div>
  );
}
