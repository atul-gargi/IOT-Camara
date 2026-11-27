import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";

// Shared provider badge for an API entry, used by both the scored-signal list and the
// separate non-signal-API list below it (2026-11-26 feedback: "Should Trigger be also
// moved out, because its not a signal" -- pulled the rendering out once two sections
// needed the identical badge instead of copy-pasting it a second time).
function ApiBadge({ api }) {
  if (!api) return null;
  return (
    <div style={{ marginTop: 3, display: "flex", alignItems: "center", gap: 6 }}>
      <span
        style={{
          fontSize: 10, padding: "1px 6px", borderRadius: 10, flexShrink: 0,
          background: api.provider === "customer-telemetry" ? "#fef3c7" : "#e0f2f1",
          color: api.provider === "customer-telemetry" ? "#92400e" : "#0d6660",
          whiteSpace: "nowrap",
        }}
      >
        {api.provider === "telstra-camara" && "Telstra CAMARA"}
        {api.provider === "cisco-jasper" && "Cisco Jasper"}
        {api.provider === "customer-telemetry" && "Customer telemetry — not Telstra/Cisco"}
      </span>
      <span style={{ fontSize: 11, fontStyle: "italic" }}>{api.api}</span>
    </div>
  );
}

// Info icon + click-triggered popup, replacing the earlier <details> "How is this
// measured?" expandable (2026-11-28 feedback: "Instead of 'How is this measured', use an
// Icon for User to click and see in pop-up which clears is user clicks again or
// elsewhere") -- same click-to-open/click-again-or-outside-to-close pattern already used
// for the Dashboard's stat-tile incident lists (StatTile.jsx), so this behaves
// consistently with the rest of the app rather than introducing a second convention.
function InfoPopup({ text }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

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

  if (!text) return null;

  return (
    <span ref={containerRef} style={{ position: "relative", display: "inline-block", marginLeft: 6 }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="How is this measured?"
        aria-label="How is this measured?"
        style={{
          cursor: "pointer", border: "1px solid var(--border)", background: "white",
          color: "var(--accent)", borderRadius: "50%", width: 16, height: 16,
          fontSize: 11, lineHeight: "14px", padding: 0, fontStyle: "italic", fontWeight: 700,
        }}
      >
        i
      </button>
      {open && (
        <div
          style={{
            position: "absolute", left: 0, top: "100%", zIndex: 2000, marginTop: 4,
            background: "white", border: "1px solid var(--border)", borderRadius: 8,
            boxShadow: "0 8px 24px rgba(0,0,0,0.12)", width: 320, maxHeight: 280, overflowY: "auto",
            padding: 10, textAlign: "left", fontSize: 12, fontWeight: 400, fontStyle: "normal", color: "#374151",
          }}
        >
          {text}
        </div>
      )}
    </span>
  );
}

export default function ConfigurationPage() {
  const [weights, setWeights] = useState(null);
  const [metadata, setMetadata] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  async function load() {
    const data = await api.getConfig();
    setWeights(data.weights);
    setMetadata(data.metadata);
  }

  useEffect(() => {
    load();
  }, []);

  if (!weights || !metadata) return <div>Loading configuration…</div>;

  function setWeight(hypothesis, key, value) {
    setWeights((prev) => ({
      ...prev,
      [hypothesis]: { ...prev[hypothesis], [key]: parseFloat(value) || 0 },
    }));
  }

  function setThreshold(key, value) {
    setWeights((prev) => ({
      ...prev,
      thresholds: { ...prev.thresholds, [key]: parseFloat(value) || 0 },
    }));
  }

  function setCorroboration(key, value) {
    setWeights((prev) => ({
      ...prev,
      corroboration_thresholds: { ...prev.corroboration_thresholds, [key]: parseFloat(value) || 0 },
    }));
  }

  async function save() {
    setSaving(true);
    try {
      await api.updateConfig(weights);
      setMessage("Saved — applies to the next scenario run, not retroactively to past incidents.");
    } catch (e) {
      setMessage(`Error: ${e.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    setSaving(true);
    try {
      const data = await api.resetConfig();
      setWeights(data.weights);
      setMessage("Reset to defaults.");
    } finally {
      setSaving(false);
    }
  }

  const sumOf = (h) => Object.values(weights[h]).reduce((a, b) => a + b, 0);

  return (
    <div>
      <div className="incident-card" style={{ fontSize: 13, color: "#374151" }}>
        <p style={{ margin: 0 }}>{metadata.validation_status}</p>
      </div>

      <h3 style={{ marginTop: 24 }}>Signals</h3>
      {/* API badge merged directly into each signal's own definition (2026-11-26 feedback:
          "Merge two 'APIs in use' and 'Signals'. Wherever applicable, mention the APIs
          being used against the Signal definition itself") -- a separate standalone "APIs
          in use" section repeated the same key for every row for no reason once each
          signal already names which API produces it. The access-boundary note (Telstra
          CAMARA + Cisco Jasper only, never device telemetry) stays as a callout above the
          list since it applies to the table as a whole, not one row. */}
      {metadata.api_access_note && (
        <div className="incident-card" style={{ fontSize: 12, color: "#374151", marginBottom: 12 }}>
          {metadata.api_access_note}
        </div>
      )}
      <div className="evidence-grid" style={{ gridTemplateColumns: "1fr", marginBottom: 20 }}>
        {Object.entries(metadata.signals).map(([k, desc]) => (
          <div key={k} style={{ display: "flex", gap: 10, padding: "4px 0", alignItems: "baseline" }}>
            <strong style={{ width: 70, flexShrink: 0 }}>{k}</strong>
            <span style={{ color: "#6b7280" }}>
              {desc}
              <InfoPopup text={metadata.how_measured?.[k]} />
              <ApiBadge api={metadata.apis?.[k]} />
            </span>
          </div>
        ))}
      </div>

      {/* Separate from Signals on purpose (2026-11-26 feedback: "Should Trigger be also
          moved out, because its not a signal" -- correct, and the same applies to Get
          Device Audit History once that was wired up for real too, §16.7). Neither is a
          scored input to triage.classify(): Trigger fires BEFORE classification even
          starts, the audit-history query fires AFTER an action has already been approved
          and executed -- a confirmation of a decision already made, not evidence the
          decision was based on. */}
      {metadata.non_signal_apis && (
        <>
          <h3>Other APIs used (not scored signals)</h3>
          <div className="evidence-grid" style={{ gridTemplateColumns: "1fr", marginBottom: 20 }}>
            {Object.entries(metadata.non_signal_apis).map(([k, info]) => (
              <div key={k} style={{ display: "flex", gap: 10, padding: "4px 0", alignItems: "baseline" }}>
                <strong style={{ width: 110, flexShrink: 0 }}>{k}</strong>
                <span style={{ color: "#6b7280" }}>
                  {info.description}
                  <ApiBadge api={info} />
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      <h3>Decision weights, by classification</h3>
      {Object.entries(metadata.formulas).map(([hyp, info]) => (
        <div className="incident-card" key={hyp}>
          <span className={`badge ${hyp}`}>{hyp}</span>
          <code style={{ display: "block", margin: "8px 0", fontSize: 13 }}>{info.formula}</code>
          <p style={{ fontSize: 12, color: "#6b7280", marginTop: 0 }}>{info.rationale}</p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 8 }}>
            {Object.entries(weights[hyp]).map(([k, v]) => (
              <label key={k} style={{ fontSize: 12 }}>
                {k}_weight
                <br />
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="2"
                  value={v}
                  onChange={(e) => setWeight(hyp, k, e.target.value)}
                  style={{ width: 70 }}
                />
              </label>
            ))}
            <div style={{ fontSize: 12, color: sumOf(hyp) > 1.05 || sumOf(hyp) < 0.95 ? "#b45309" : "#6b7280" }}>
              sum = {sumOf(hyp).toFixed(2)} {sumOf(hyp) !== 1 && "(should be ≈1.00 to keep the score in 0–100 range)"}
            </div>
          </div>
          <div style={{ fontSize: 12, marginTop: 8 }}>
            classification threshold:{" "}
            <input
              type="number"
              value={weights.thresholds[hyp]}
              onChange={(e) => setThreshold(hyp, e.target.value)}
              style={{ width: 60 }}
            />
          </div>
        </div>
      ))}

      <h3>Corroboration thresholds</h3>
      <p style={{ fontSize: 12, color: "#6b7280" }}>{metadata.corroboration_note}</p>
      <div className="incident-card">
        {Object.entries(weights.corroboration_thresholds).map(([k, v]) => (
          <label key={k} style={{ fontSize: 12, marginRight: 16 }}>
            {k} ≥
            <input
              type="number"
              value={v}
              onChange={(e) => setCorroboration(k, e.target.value)}
              style={{ width: 60, marginLeft: 6 }}
            />
          </label>
        ))}
      </div>

      <div style={{ marginTop: 16 }}>
        <button className="btn primary" disabled={saving} onClick={save}>
          {saving ? "Saving…" : "Save weights"}
        </button>
        <button className="btn" disabled={saving} onClick={reset} style={{ marginLeft: 8 }}>
          Reset to defaults
        </button>
        {message && <span style={{ marginLeft: 12, fontSize: 13, color: "#0d9488" }}>{message}</span>}
      </div>
    </div>
  );
}
