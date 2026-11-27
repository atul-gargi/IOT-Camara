import { useEffect, useRef, useState } from "react";
import { scenarioLabel } from "../scenarioMeta.js";
import { needsAction } from "../priority.js";

// Makes a Dashboard stat tile's number act like a hyperlink: clicking it reveals exactly
// which incidents are counted in it. Clicking one of THOSE listed incidents (2026-11-25
// feedback: "should take to corresponding Action Register entry instead of Diagnostic.
// Similarly, where action is not pending, it should take to Device Register entry instead
// of Diagnostic") goes to whichever place actually has something to DO about it: Action
// Register if a decision is still waiting (needsAction), otherwise the incident's own device
// in Device Register -- a correlated parent incident has no single device of its own, so
// that case alone still falls back to Diagnostics (onSelectIncident).
//
// Clicking the NUMBER/LABEL also toggles `onSelectStat` (2026-11-25: "If user clicks on any
// of 7 stats, it should apply as filter for all tiles below including map") -- this whole
// category becomes the active filter for everything else on the page, alongside opening
// this list. That's a separate, independent effect from the list's own open/closed state.
//
// The list itself is click-triggered only, not hover (2026-11-25 feedback: "Drop down list
// should only appear when user clicks on stats count box") -- it closes again on a second
// click of the same stat, a click anywhere else on the page, or when a DIFFERENT stat
// becomes the active filter instead (the effect below, keyed on `selected`).
export default function StatTile({ value, label, incidents, onSelectIncident, onViewActionRegister, onViewDeviceRegistry, selected, onSelectStat }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const hasIncidents = incidents.length > 0;

  useEffect(() => {
    if (!selected) setOpen(false);
  }, [selected]);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  function handleToggle() {
    onSelectStat();
    if (hasIncidents) setOpen((o) => !o);
  }

  // A stat sitting at 0 has nothing to show/filter down to, so it shouldn't LOOK clickable
  // either (2026-11-28 feedback: "the stats numbers if no 0, should show as clickable links
  // else User might not even know that") -- a non-zero number now renders as an actual
  // link (underlined, accent-colored), while a 0 stays plain, muted text with no click
  // handler at all, so the two are visually and functionally distinct instead of every
  // number looking identically "clickable" regardless of whether anything happens.
  return (
    <div
      ref={containerRef}
      className="stat-tile"
      style={{ position: "relative", outline: selected ? "2px solid var(--accent)" : undefined }}
    >
      <div
        className="value"
        onClick={hasIncidents ? handleToggle : undefined}
        title={hasIncidents ? "Click to filter the Map and tiles below by this" : undefined}
        style={
          hasIncidents
            ? { cursor: "pointer", color: "var(--accent)", textDecoration: "underline" }
            : { cursor: "default", color: "#9ca3af" }
        }
      >
        {value}
      </div>
      <div
        className="label"
        onClick={hasIncidents ? handleToggle : undefined}
        style={{ cursor: hasIncidents ? "pointer" : "default" }}
      >
        {label}
      </div>

      {open && hasIncidents && (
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
