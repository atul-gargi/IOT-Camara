import { useState } from "react";
import { scenarioLabel } from "../scenarioMeta.js";
import { needsAction } from "../priority.js";

// Makes a Dashboard stat tile's number act like a hyperlink: hovering reveals exactly which
// incidents are counted in it. Clicking one of THOSE listed incidents (2026-11-25 feedback:
// "should take to corresponding Action Register entry instead of Diagnostic. Similarly,
// where action is not pending, it should take to Device Register entry instead of
// Diagnostic") goes to whichever place actually has something to DO about it: Action
// Register if a decision is still waiting (needsAction), otherwise the incident's own device
// in Device Register -- a correlated parent incident has no single device of its own, so
// that case alone still falls back to Diagnostics (onSelectIncident).
//
// Clicking the NUMBER ITSELF (not one of the listed incidents) is a different action --
// `onSelectStat` (2026-11-25: "If user clicks on any of 7 stats, it should apply as filter
// for all tiles below including map") toggles this whole category on as a filter for
// everything else on the page, rather than navigating anywhere.
export default function StatTile({ value, label, incidents, onSelectIncident, onViewActionRegister, onViewDeviceRegistry, selected, onSelectStat }) {
  const [open, setOpen] = useState(false);
  const hasIncidents = incidents.length > 0;

  return (
    <div
      className="stat-tile"
      style={{ position: "relative", outline: selected ? "2px solid var(--accent)" : undefined }}
      onMouseEnter={() => hasIncidents && setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <div
        className="value"
        onClick={onSelectStat}
        title="Click to filter the Map and tiles below by this"
        style={{ cursor: "pointer", color: selected ? "var(--accent)" : undefined }}
      >
        {value}
      </div>
      <div className="label" onClick={onSelectStat} style={{ cursor: "pointer" }}>{label}</div>

      {/* Visible on hover as before, but ALSO stays visible once this stat is the active
          filter (2026-11-25 feedback: "List for applicable stats, should be visible, after
          user clicks on the stat") -- a click is a persistent choice, not a hover, so the
          list shouldn't require the mouse to stay over the tile to keep showing it. Still
          gated on `hasIncidents` either way -- nothing to click through if there's nothing
          to list. */}
      {(open || selected) && hasIncidents && (
        <div
          style={{
            position: "absolute", left: 0, top: "100%", zIndex: 2000, marginTop: 4,
            background: "white", border: "1px solid var(--border)", borderRadius: 8,
            boxShadow: "0 8px 24px rgba(0,0,0,0.12)", width: 320, maxHeight: 280, overflowY: "auto",
            padding: 6, textAlign: "left",
          }}
        >
          {incidents.map((inc) => (
            <button
              key={inc.id}
              className="btn"
              onClick={() => {
                if (needsAction(inc)) {
                  onViewActionRegister(inc.id);
                } else if (inc.device_iccid) {
                  onViewDeviceRegistry(inc.device_iccid);
                } else {
                  onSelectIncident(inc.id);
                }
              }}
              style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 4, fontSize: 12 }}
            >
              <strong>{inc.asset_name || `Parent incident #${inc.id}`}</strong>
              <div style={{ color: "#6b7280", fontWeight: 400 }}>
                {scenarioLabel(inc.scenario)} · {inc.classification}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
