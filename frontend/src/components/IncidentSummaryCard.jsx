import { useState } from "react";
import { api } from "../api.js";
import { summarizeIncident } from "../incidentSummary.js";
import {
  isRegisterItem, registerStatus, registerStatusLabel, REGISTER_STATUS_COLOR,
  SUSPEND_SIM_APPROVE_REMINDER, ACTION_VERB, REJECT_VERB,
} from "../priority.js";

// A short, decision-focused card: what happened, the risk, the impact, and whether a
// human still needs to do something about it -- with real Approve/Reject/request buttons,
// not just text. This is Fleet Pulse's own JourneySummaryCard pattern (JourneyPage.jsx),
// generalized for any incident rather than just a journey leg (2026-11-24 feature request:
// "'Fleet Pulse' type of description is shown as in what happened, what's the risk, what
// is action and if action is awaited from human. Links to Action Register and Diagnostics
// is provided"). The full API-trace/evidence breakdown stays on Diagnostics, one click
// away -- this card is deliberately not that.
export default function IncidentSummaryCard({ incident, onChanged, onViewDiagnostics, onViewActionRegister }) {
  const [submitting, setSubmitting] = useState(false);
  const { whatHappened, risk, impact } = summarizeIncident(incident);
  const isItem = isRegisterItem(incident);
  const status = isItem ? registerStatus(incident) : null;
  const pendingAction = incident.actions?.find((a) => a.status === "pending-approval");

  async function handle(fn) {
    setSubmitting(true);
    try {
      await fn();
      onChanged();
    } finally {
      setSubmitting(false);
    }
  }

  // Same reminder as Action Register/Fleet Pulse (2026-11-21): suspending cuts off the
  // device's OWN future location updates at the same moment it cuts off whoever/whatever
  // triggered the suspicion.
  function approvePendingAction() {
    if (pendingAction.action_type === "suspend_sim" && !window.confirm(SUSPEND_SIM_APPROVE_REMINDER)) {
      return;
    }
    handle(() => api.approveAction(pendingAction.id, "demo-operator", "reviewed via simulators"));
  }

  return (
    <div className="incident-card" style={{ fontSize: 13 }}>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>
        {incident.asset_name || incident.device_iccid || `Incident #${incident.id}`}
        <span className={`badge ${incident.classification}`} style={{ marginLeft: 8 }}>{incident.classification}</span>
      </div>
      <p style={{ margin: "0 0 6px" }}><strong>What happened:</strong> {whatHappened}</p>
      <p style={{ margin: "0 0 6px" }}><strong>Risk:</strong> {risk}</p>
      <p style={{ margin: "0 0 8px" }}><strong>Impact:</strong> {impact}</p>

      {pendingAction ? (
        <>
          <p style={{ margin: "0 0 8px", fontWeight: 600, color: "var(--amber)" }}>
            Awaiting your decision.
          </p>
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <button className="btn" disabled={submitting} onClick={approvePendingAction}>
              {ACTION_VERB[pendingAction.action_type] || "Approve"}
            </button>
            <button
              className="btn"
              disabled={submitting}
              onClick={() => handle(() => api.rejectAction(pendingAction.id, "demo-operator", "reviewed via simulators"))}
            >
              {REJECT_VERB[pendingAction.action_type] || "Reject"}
            </button>
          </div>
        </>
      ) : isItem && status === "awaiting-request" ? (
        <>
          <p style={{ margin: "0 0 8px", fontWeight: 600, color: "var(--amber)" }}>
            Awaiting your decision: is this worth dispatching a technician for?
          </p>
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <button className="btn" disabled={submitting} onClick={() => handle(() => api.requestTechnicianDispatch(incident.id, "demo-operator"))}>
              Request technician dispatch
            </button>
            <button className="btn" disabled={submitting} onClick={() => handle(() => api.resolveIncident(incident.id))}>
              Mark resolved
            </button>
          </div>
        </>
      ) : isItem && status === "held-for-review" ? (
        <>
          <p style={{ margin: "0 0 8px", fontWeight: 600, color: "var(--amber)" }}>
            No action required unless you want to close it out.
          </p>
          <div style={{ marginBottom: 8 }}>
            <button className="btn" disabled={submitting} onClick={() => handle(() => api.resolveIncident(incident.id))}>
              Mark resolved
            </button>
          </div>
        </>
      ) : (
        <p style={{ margin: "0 0 8px", fontWeight: 600, color: isItem ? REGISTER_STATUS_COLOR[status] : "#0d9488" }}>
          {isItem ? registerStatusLabel(incident) : "Handled automatically — no human action needed."}
        </p>
      )}

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} onClick={() => onViewDiagnostics?.(incident.id)}>
          🔍 Diagnostics
        </button>
        {isItem && (
          <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} onClick={() => onViewActionRegister?.(incident.id)}>
            📋 Action Register
          </button>
        )}
      </div>
    </div>
  );
}
