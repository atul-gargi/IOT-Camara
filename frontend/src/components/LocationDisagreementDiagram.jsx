// Visualizes the `derived` field attached to a Location Retrieval / Get Session Details
// trace entry (scenario_player.py's location_points_derived): up to three independently-
// sourced points for the same device -- Telstra's network-estimated point, Cisco's session
// point, and the device's own self-reported GPS -- plotted on a small lat/lon grid with
// pairwise distances labeled. This is the actual evidence behind D/Dc (the location-spoofed
// score's main inputs), which otherwise only ever showed up as two bare km numbers.
const POINTS = [
  { key: "telstra_point", label: "Telstra (network)", color: "#2563eb" },
  { key: "cisco_point", label: "Cisco (session)", color: "#0d9488" },
  { key: "device_reported_point", label: "Device-reported GPS", color: "#b91c1c" },
];

export default function LocationDisagreementDiagram({ derived }) {
  if (!derived) return null;
  const present = POINTS.map((p) => ({ ...p, coord: derived[p.key] })).filter((p) => p.coord);
  if (present.length < 2) return null;

  const lats = present.map((p) => p.coord[0]);
  const lons = present.map((p) => p.coord[1]);
  const latSpan = Math.max(0.0005, Math.max(...lats) - Math.min(...lats));
  const lonSpan = Math.max(0.0005, Math.max(...lons) - Math.min(...lons));
  const pad = 18;
  const size = 90;

  const toXY = ([lat, lon]) => {
    const x = pad + ((lon - Math.min(...lons)) / lonSpan) * (size - 2 * pad);
    const y = pad + (1 - (lat - Math.min(...lats)) / latSpan) * (size - 2 * pad);
    return [x, y];
  };

  const { three_way_disagreement_km, cisco_vs_device_km_scaled } = derived;
  const flagged = three_way_disagreement_km != null && three_way_disagreement_km > 2;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {present.length === 3 && (
          <polygon
            points={present.map((p) => toXY(p.coord).join(",")).join(" ")}
            fill="rgba(185,28,28,0.06)"
            stroke="#b91c1c"
            strokeDasharray="3 2"
            strokeWidth="1"
          />
        )}
        {present.map((p) => {
          const [x, y] = toXY(p.coord);
          return <circle key={p.key} cx={x} cy={y} r={5} fill={p.color} stroke="white" strokeWidth="1.5" />;
        })}
      </svg>
      <div style={{ fontSize: 11, color: "#6b7280", lineHeight: 1.5 }}>
        {present.map((p) => (
          <div key={p.key}>
            <span style={{ color: p.color }}>●</span> {p.label}: {p.coord[0].toFixed(4)}, {p.coord[1].toFixed(4)}
          </div>
        ))}
        <div style={{ fontWeight: 700, color: flagged ? "var(--red)" : "var(--teal)", marginTop: 2 }}>
          {three_way_disagreement_km != null && `3-way disagreement: ${three_way_disagreement_km.toFixed(2)} km`}
        </div>
        {cisco_vs_device_km_scaled != null && (
          <div>Cisco-vs-device corroboration score (Dc): {cisco_vs_device_km_scaled.toFixed(1)}</div>
        )}
      </div>
    </div>
  );
}
