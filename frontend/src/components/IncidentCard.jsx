import { api } from "../api.js";
import { apiVerdict, VERDICT_LABEL } from "../apiVerdict.js";
import { scenarioLabel } from "../scenarioMeta.js";
import LocationOverlapDiagram from "./LocationOverlapDiagram.jsx";
import OutageOverlapDiagram from "./OutageOverlapDiagram.jsx";
import LocationDisagreementDiagram from "./LocationDisagreementDiagram.jsx";

const ACTION_LABEL = {
  suppress: "Suppressed (no ticket)",
  dispatch_technician: "Technician dispatched",
  suspend_sim: "SIM suspended",
  hold_for_review: "Held for human review",
  contingency_escalation: "Escalated (contingency actions)",
};

export default function IncidentCard({ incident, onChanged, compact }) {
  const signals = incident.evidence?.signals || {};
  const scores = incident.evidence?.scores || {};
  const weightsUsed = incident.evidence?.weights_used;
  const apiCalls = incident.evidence?.api_calls || [];

  async function act(fn, actionId) {
    const operator = "demo-operator";
    await fn(actionId, operator, "reviewed via dashboard");
    onChanged();
  }

  // Member incidents are nested directly under their parent's card (which already shows
  // the full scenario label), so repeating "Scenario N · Name —" on every one of them is
  // just noise -- a compact title (asset name only) is enough in that context.
  const title = compact
    ? incident.asset_name || `Incident #${incident.id}`
    : `${scenarioLabel(incident.scenario)} — ${incident.asset_name || `Parent incident #${incident.id}`}`;

  const executedAt = incident.created_at
    ? new Date(incident.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "medium" })
    : null;

  return (
    <div className="incident-card">
      <div style={{ fontWeight: 700, marginBottom: 4 }}>{title}</div>
      <div>
        <span className={`badge ${incident.classification}`}>{incident.classification}</span>
        <span className={`status-pill ${incident.status}`}>{incident.status}</span>
        <span style={{ marginLeft: 8, color: "#6b7280", fontSize: 12 }}>
          confidence {incident.confidence_score?.toFixed(1)}% · corroboration {incident.corroboration_count}
          {incident.planned ? " · planned" : " · unplanned"}
          {executedAt ? ` · run at ${executedAt}` : ""}
        </span>
      </div>

      <div className="evidence-grid">
        {Object.entries(signals).map(([k, v]) => (
          <div className="sig" key={k}>
            <span className="k">{k}</span>
            <span className="v">{v === null || v === undefined ? "—" : Math.round(v)}</span>
          </div>
        ))}
      </div>

      {Object.keys(scores).length > 0 && (
        <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 6 }}>
          hypothesis scores: {Object.entries(scores).map(([k, v]) => `${k}=${v.toFixed(1)}`).join("  ·  ")}
        </div>
      )}

      {weightsUsed && (
        <details style={{ fontSize: 12, marginBottom: 8 }}>
          <summary style={{ cursor: "pointer", color: "#6b7280" }}>
            Weights used for this classification (Configuration page snapshot at the time)
          </summary>
          <div style={{ marginTop: 6 }}>
            {Object.entries(weightsUsed)
              .filter(([k]) => k !== "thresholds" && k !== "corroboration_thresholds")
              .map(([hyp, w]) => (
                <div key={hyp} style={{ marginBottom: 4 }}>
                  <strong>{hyp}:</strong>{" "}
                  {Object.entries(w).map(([k, v]) => `${k}=${v}`).join(", ")}
                </div>
              ))}
            <div>
              <strong>thresholds:</strong>{" "}
              {Object.entries(weightsUsed.thresholds || {}).map(([k, v]) => `${k}=${v}`).join(", ")}
            </div>
            <div>
              <strong>corroboration thresholds:</strong>{" "}
              {Object.entries(weightsUsed.corroboration_thresholds || {}).map(([k, v]) => `${k}=${v}`).join(", ")}
            </div>
          </div>
        </details>
      )}

      {apiCalls.length > 0 && (
        <details style={{ fontSize: 12, marginBottom: 8 }}>
          <summary style={{ cursor: "pointer", color: "#6b7280" }}>
            API calls made for this incident ({apiCalls.length})
          </summary>
          <div style={{ marginTop: 6 }}>
            {apiCalls.map((c, idx) => {
              const result = apiVerdict(c);
              const verdict = result?.verdict;
              const borderColor = verdict === "negative" ? "var(--red)" : verdict === "positive" ? "var(--teal)" : "var(--border)";
              const chipBg = verdict === "negative" ? "var(--red-bg)" : verdict === "positive" ? "var(--teal-bg)" : "var(--grey-bg)";
              const chipColor = verdict === "negative" ? "var(--red)" : verdict === "positive" ? "var(--teal)" : "var(--grey)";
              return (
                <div
                  key={idx}
                  style={{
                    marginBottom: 10,
                    background: "#f7f8fa",
                    borderRadius: 6,
                    padding: 8,
                    borderLeft: `3px solid ${borderColor}`,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <strong>{c.api}</strong>
                    {verdict && (
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          padding: "1px 6px",
                          borderRadius: 999,
                          background: chipBg,
                          color: chipColor,
                        }}
                      >
                        {VERDICT_LABEL[verdict]}
                      </span>
                    )}
                  </div>
                  {result?.reason && (
                    <div style={{ marginTop: 4, color: chipColor, fontStyle: "italic" }}>{result.reason}</div>
                  )}
                  <div style={{ marginTop: 4 }}>
                    <em>input:</em>{" "}
                    <span style={{ fontFamily: "monospace" }}>{JSON.stringify(c.input)}</span>
                  </div>
                  <div style={{ marginTop: 2 }}>
                    <em>output:</em>{" "}
                    <span style={{ fontFamily: "monospace", color: chipColor !== "var(--grey)" ? chipColor : undefined }}>
                      {JSON.stringify(c.output)}
                    </span>
                  </div>
                  {c.api?.includes("Location Verification") && c.output?.verificationResult && (
                    <LocationOverlapDiagram
                      result={c.output.verificationResult}
                      matchRate={c.output.matchRate}
                      lastLocationTime={c.output.lastLocationTime}
                    />
                  )}
                  {c.api?.includes("Network Availability") && c.derived && (
                    <OutageOverlapDiagram derived={c.derived} />
                  )}
                  {(c.api?.startsWith("Cisco Get Session Details") || c.api?.startsWith("Telstra Location Retrieval")) && c.derived && (
                    <LocationDisagreementDiagram derived={c.derived} />
                  )}
                </div>
              );
            })}
          </div>
        </details>
      )}

      {incident.actions?.map((a) => (
        <div className="action-row" key={a.id}>
          <span>{ACTION_LABEL[a.action_type] || a.action_type}</span>
          <span className={`status-pill ${a.status}`}>{a.status}</span>
          <span style={{ color: "#6b7280" }}>{a.reason}</span>
          {a.status === "pending-approval" && (
            <>
              <button className="btn" onClick={() => act(api.approveAction, a.id)}>Approve</button>
              <button className="btn" onClick={() => act(api.rejectAction, a.id)}>Reject</button>
            </>
          )}
          {a.status === "executed" && a.action_type === "suspend_sim" && (
            <button className="btn" onClick={() => act(api.overrideAction, a.id)}>Override (reactivate)</button>
          )}
        </div>
      ))}

      {incident.status !== "resolved" && (
        <div style={{ marginTop: 8 }}>
          <button
            className="btn"
            onClick={async () => {
              await api.resolveIncident(incident.id);
              onChanged();
            }}
          >
            Mark resolved
          </button>
        </div>
      )}
    </div>
  );
}
