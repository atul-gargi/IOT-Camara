import { useState } from "react";
import { api } from "../api.js";
import { SCENARIO_META } from "../scenarioMeta.js";

export default function ScenarioPlayer({ scenarios, onChanged }) {
  const [running, setRunning] = useState(null);
  const [lastResult, setLastResult] = useState(null);

  async function run(name) {
    setRunning(name);
    try {
      const result = await api.runScenario(name);
      setLastResult(result);
      onChanged();
    } finally {
      setRunning(null);
    }
  }

  const ordered = [...scenarios].sort((a, b) => (SCENARIO_META[a]?.number ?? 99) - (SCENARIO_META[b]?.number ?? 99));

  return (
    <div>
      <h2>Scenario Player</h2>
      <p style={{ color: "#6b7280", maxWidth: 640 }}>
        Each scenario replays a deterministic, versioned JSON event sequence through the real
        Telstra/Cisco adapters, triage engine, and action executor — the same pipeline a live
        event would use.
      </p>

      {ordered.map((s) => {
        const meta = SCENARIO_META[s];
        return (
          <div className="incident-card" key={s}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
              <strong>
                {meta ? `Scenario ${meta.number} · ${meta.name}` : s}
              </strong>
              <button className="btn primary" disabled={running === s} onClick={() => run(s)}>
                {running === s ? "Running…" : "Run"}
              </button>
            </div>
            <p style={{ color: "#6b7280", fontSize: 13, marginTop: 6, marginBottom: 0 }}>
              {meta?.description || "No description available."}
            </p>
          </div>
        );
      })}

      {lastResult && (
        <div className="incident-card">
          <strong>Last run:</strong> {SCENARIO_META[lastResult.scenario]
            ? `Scenario ${SCENARIO_META[lastResult.scenario].number} · ${SCENARIO_META[lastResult.scenario].name}`
            : lastResult.scenario}
          <div style={{ fontSize: 13, marginTop: 6 }}>
            device incidents: {lastResult.device_incident_ids.join(", ")}
            {lastResult.parent_incident_ids?.length > 0 && (
              <> · correlated parent incident(s): {lastResult.parent_incident_ids.join(", ")}</>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
