import { useRef, useState } from "react";
import { api } from "../api.js";
import { SCENARIO_META } from "../scenarioMeta.js";

// A real operator doesn't "run a scenario" -- signals arrive from the network/SIM estate on
// their own. The old Scenario Player page implied the user drives the system by picking
// scenarios off a menu, which is backwards for this product's story. This is a compact,
// out-of-the-way control (for demoing/testing only) that simulates a signal arriving, rather
// than a primary page a device owner would ever use.
export default function SignalSimulator({ scenarios, onChanged }) {
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(null);
  const ref = useRef(null);

  async function run(name) {
    setRunning(name);
    try {
      await api.runScenario(name);
      onChanged();
    } finally {
      setRunning(null);
      setOpen(false);
    }
  }

  const ordered = [...scenarios].sort((a, b) => (SCENARIO_META[a]?.number ?? 99) - (SCENARIO_META[b]?.number ?? 99));

  return (
    <div style={{ position: "relative" }} ref={ref}>
      <button className="btn" onClick={() => setOpen((v) => !v)}>
        Simulate incoming signal ▾
      </button>
      {open && (
        <div
          style={{
            // Leaflet's own panes/zoom controls use z-index up to 1000 (see MapView.jsx,
            // now rendered on the same Dashboard page) -- this has to clear that, not just
            // sit above ordinary page content.
            position: "absolute", right: 0, top: "calc(100% + 4px)", zIndex: 2000,
            background: "white", border: "1px solid var(--border)", borderRadius: 8,
            boxShadow: "0 8px 24px rgba(0,0,0,0.12)", width: 360, maxHeight: 420, overflowY: "auto",
            padding: 8,
          }}
        >
          <div style={{ fontSize: 12, color: "#6b7280", padding: "4px 8px 8px" }}>
            For demo/testing only — injects a simulated network/SIM event, exactly as if it had
            arrived from Telstra or Cisco in production.
          </div>
          {ordered.map((s) => {
            const meta = SCENARIO_META[s];
            return (
              <button
                key={s}
                className="btn"
                disabled={running === s}
                onClick={() => run(s)}
                style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 4 }}
              >
                {running === s ? "Running…" : meta ? `${meta.number} · ${meta.name}` : s}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
