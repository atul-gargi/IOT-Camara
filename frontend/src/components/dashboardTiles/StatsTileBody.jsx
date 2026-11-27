import { useState } from "react";
import StatTile from "../StatTile.jsx";
import { GROUPINGS, GROUPING_KEYS, countIncidentsBy } from "./groupings.js";
import { CATEGORIES } from "./statCategories.js";
import { colorFor } from "../../colors.js";

// Compact "category: count" breakdown for one stat tile, reused instead of pulling in the
// full PieChart/BarChart components -- those are sized for a standalone chart tile, not a
// handful of rows squeezed under a stat number.
function Breakdown({ data }) {
  if (data.length === 0) return <div style={{ fontSize: 11, color: "#9ca3af" }}>None</div>;
  return (
    <div style={{ fontSize: 11, lineHeight: 1.6, maxHeight: 110, overflowY: "auto" }}>
      {data.map((d) => (
        <div key={d.category} style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: colorFor(d.category), flexShrink: 0 }} />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{String(d.category)}</span>
          <span style={{ color: "#6b7280", marginLeft: "auto" }}>{d.count}</span>
        </div>
      ))}
    </div>
  );
}

// Overview Stats is fixed, not a tile (2026-11-25 feedback: "Do not allow Overview to be
// removed. It should be fixed and does not need to be a moveable tile") -- it lives directly
// on the Dashboard, outside DashboardTileGrid, so there's no header/drag-handle/remove
// button to accidentally lose it through. `distribution` ("" = plain numbers, the original
// view, or one of GROUPING_KEYS) applies to EVERY stat at once -- one shared control (user
// feedback: "allow user to see the numbers against distribution"), not a per-number pick.
// Kept as local state rather than persisted layout config -- it's a view toggle on a fixed
// block, not something there's a "layout" to save for.
//
// `selectedStatKey`/`onSelectStat` are CONTROLLED by Dashboard.jsx (2026-11-25 feature
// request: "If user clicks on any of 7 stats, it should apply as filter for all tiles below
// including map") -- this component always counts against the full, un-narrowed `incidents`
// it's given (so all 7 numbers stay honest about what each WOULD show), while Dashboard.jsx
// separately narrows what it hands to the Map/chart tiles based on whichever key is selected.
export default function StatsTileBody({ devices, incidents, onSelectIncident, onViewActionRegister, onViewDeviceRegistry, isAdmin, selectedStatKey, onSelectStat }) {
  const distributionOptions = isAdmin ? GROUPING_KEYS : GROUPING_KEYS.filter((k) => k !== "customer_id");
  const [distribution, setDistribution] = useState("");

  return (
    <div>
      <div style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <label style={{ fontSize: 11, color: "#6b7280" }}>Distribution:</label>
        <select
          value={distribution}
          onChange={(e) => setDistribution(e.target.value)}
          style={{ fontSize: 11, padding: "2px 4px" }}
        >
          <option value="">None (plain totals)</option>
          {distributionOptions.map((k) => (
            <option key={k} value={k}>{GROUPINGS[k].label}</option>
          ))}
        </select>
        {selectedStatKey && (
          <button className="btn" style={{ fontSize: 11, padding: "2px 6px" }} onClick={() => onSelectStat(null)}>
            Clear filter ✕
          </button>
        )}
        <span style={{ fontSize: 11, color: "#9ca3af" }}>Click a number to filter the Map and tiles below by it.</span>
      </div>
      <div className="stat-grid">
        {CATEGORIES.map((cat) => {
          const matched = incidents.filter(cat.match);
          const selected = selectedStatKey === cat.key;
          const toggle = () => onSelectStat(selected ? null : cat.key);
          if (!distribution) {
            return (
              <StatTile
                key={cat.key}
                value={matched.length}
                label={cat.label}
                incidents={matched}
                onSelectIncident={onSelectIncident}
                onViewActionRegister={onViewActionRegister}
                onViewDeviceRegistry={onViewDeviceRegistry}
                selected={selected}
                onSelectStat={toggle}
              />
            );
          }
          const data = countIncidentsBy(distribution, matched, devices);
          const hasIncidents = matched.length > 0;
          // Same "only look clickable when there's something to click" treatment as the
          // plain-number StatTile view (2026-11-28 feedback) -- a 0 here has nothing to
          // filter down to either.
          return (
            <div
              key={cat.key}
              className="stat-tile"
              style={selected ? { outline: "2px solid var(--accent)" } : undefined}
            >
              <div
                className="label"
                style={{
                  marginBottom: 6, cursor: hasIncidents ? "pointer" : "default",
                  color: hasIncidents ? "var(--accent)" : undefined,
                  textDecoration: hasIncidents ? "underline" : undefined,
                }}
                onClick={hasIncidents ? toggle : undefined}
              >
                {cat.label} ({matched.length})
              </div>
              <Breakdown data={data} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
