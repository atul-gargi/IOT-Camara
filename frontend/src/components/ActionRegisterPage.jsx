import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import {
  isRegisterItem, registerStatus, registerStatusLabel, isRegisterPending, registerPriority, sortRegister,
  registerDecisionAction, REGISTER_STATUS_COLOR, SUSPEND_SIM_APPROVE_REMINDER, ACTION_VERB, REJECT_VERB,
  priorityWeight,
} from "../priority.js";
import SortableTh from "./SortableTh.jsx";
import { useTable } from "../useTable.js";
import { summarizeIncident as summarize } from "../incidentSummary.js";

// "Action Register ... should be simple: Device, customer, what happened, risk, impact
// and action, more like a tabular format as there might be many" (user feedback,
// 2026-11-21) -- a durable, filterable log, not a stack of full evidence cards (that's
// Diagnostics' job, one click away via the View column). Entries are never removed once
// decided; a Status column and a pending/closed filter track that instead.
export default function ActionRegisterPage({ incidents, onChanged, isAdmin, onViewDiagnostics, onViewMap, onViewJourney, onViewDeviceRegistry, focusIncident }) {
  // Sortable/filterable column headers (2026-11-24 feature request, same pattern as
  // Device Register) -- replaces the old dropdown-based FilterBar entirely, including its
  // separate "pending vs closed" status dropdown (now just a Status column text filter,
  // e.g. typing "pending"). A separate free-text box at the top was removed as redundant
  // once every relevant column already has its own filter (2026-11-24 follow-up feedback).
  const [submittingId, setSubmittingId] = useState(null);

  // Scroll/highlight the row this page was navigated to for -- same pattern Diagnostics
  // already uses (2026-11-21: "option to go to Action Register from Diagnostics if there
  // is a pending action"). A brief delay lets the just-rendered rows exist in the DOM first.
  useEffect(() => {
    if (!focusIncident) return;
    const t = setTimeout(() => {
      document.getElementById(`incident-${focusIncident.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
    return () => clearTimeout(t);
  }, [focusIncident]);

  const register = useMemo(() => incidents.filter(isRegisterItem), [incidents]);
  const sorted = useMemo(() => sortRegister(register), [register]);

  const accessors = useMemo(() => ({
    priority: (i) => priorityWeight(i),
    device: (i) => i.asset_name || i.device_iccid || "",
    customer_id: (i) => i.customer_id || "",
    status: (i) => registerStatusLabel(i),
  }), []);

  const table = useTable(sorted, { accessors });
  const filtered = table.rows;

  async function handle(fn, incidentId) {
    setSubmittingId(incidentId);
    try {
      await fn();
      onChanged();
    } finally {
      setSubmittingId(null);
    }
  }

  // An extra confirm step specifically for approving a suspend_sim (user feedback,
  // 2026-11-21) -- see SUSPEND_SIM_APPROVE_REMINDER's docstring in priority.js for why:
  // suspending cuts off the device's OWN future location updates at the same moment it cuts
  // off whoever/whatever triggered the suspicion, so the right sequence is "grab a last-known
  // reading, then suspend" -- easy to get backwards in the moment without a prompt.
  function approvePendingAction(action, incidentId) {
    if (action.action_type === "suspend_sim" && !window.confirm(SUSPEND_SIM_APPROVE_REMINDER)) {
      return;
    }
    handle(() => api.approveAction(action.id, "demo-operator", "reviewed via action register"), incidentId);
  }

  return (
    <div>
      {register.length === 0 && <p style={{ color: "#6b7280" }}>Nothing in the register yet.</p>}
      {register.length > 0 && table.activeColumnFilterCount > 0 && (
        <div style={{ margin: "0 0 12px" }}>
          <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} onClick={table.clearColumnFilters}>
            Clear column filters ({table.activeColumnFilterCount})
          </button>
        </div>
      )}
      {register.length > 0 && filtered.length === 0 && (
        <p style={{ color: "#6b7280" }}>No register entries match these filters.</p>
      )}
      {filtered.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <SortableTh label="Priority" sortKeyName="priority" table={table} />
                <SortableTh label="Device" sortKeyName="device" table={table} />
                {isAdmin && <SortableTh label="Customer" sortKeyName="customer_id" table={table} />}
                <th>What happened</th>
                <th>Risk</th>
                <th>Impact</th>
                <SortableTh label="Status" sortKeyName="status" table={table} />
                <th>Action</th>
                <th>View</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((incident) => {
                const { whatHappened, risk, impact } = summarize(incident);
                const status = registerStatus(incident);
                const priority = registerPriority(incident);
                const pendingAction = incident.actions?.find((a) => a.status === "pending-approval");
                const submitting = submittingId === incident.id;
                const isJourney = (incident.scenario || "").startsWith("journey_");
                const statusLabel = registerStatusLabel(incident);
                // Fix 2026-11-21: an EXECUTED suspend_sim had no path back anywhere once
                // Diagnostics went read-only -- the old "Override (reactivate)" button lived
                // only on IncidentCard, hidden there now, and this column previously only
                // ever handled pending-approval/awaiting-request, leaving executed suspends
                // stuck showing "SIM suspended" on the Dashboard forever with nothing to
                // click. Reversing a suspension is itself consequential, so it's a real,
                // logged action here -- not a silent clear.
                const decisionAction = registerDecisionAction(incident);
                const canOverride = !pendingAction && decisionAction?.action_type === "suspend_sim" && decisionAction.status === "executed";
                return (
                  <tr
                    key={incident.id}
                    id={`incident-${incident.id}`}
                    style={focusIncident?.id === incident.id ? { outline: "3px solid var(--accent)", outlineOffset: -2 } : undefined}
                  >
                    <td>
                      <span style={{ fontSize: 11, fontWeight: 700, color: priority.color, textTransform: "uppercase" }}>
                        {priority.label}
                      </span>
                    </td>
                    <td>{incident.asset_name || incident.device_iccid || "—"}</td>
                    {isAdmin && <td>{incident.customer_id || "—"}</td>}
                    <td style={{ maxWidth: 220 }}>{whatHappened}</td>
                    <td style={{ maxWidth: 220 }}>{risk}</td>
                    <td style={{ maxWidth: 200 }}>{impact}</td>
                    <td>
                      <span style={{ fontSize: 12, fontWeight: 600, color: REGISTER_STATUS_COLOR[status] }}>
                        {statusLabel}
                      </span>
                    </td>
                    <td>
                      {pendingAction && (
                        <div style={{ display: "flex", gap: 6 }}>
                          <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} disabled={submitting}
                                  onClick={() => approvePendingAction(pendingAction, incident.id)}>
                            {ACTION_VERB[pendingAction.action_type] || "Approve"}
                          </button>
                          <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} disabled={submitting}
                                  onClick={() => handle(() => api.rejectAction(pendingAction.id, "demo-operator", "reviewed via action register"), incident.id)}>
                            {REJECT_VERB[pendingAction.action_type] || "Reject"}
                          </button>
                        </div>
                      )}
                      {!pendingAction && status === "awaiting-request" && (
                        <div style={{ display: "flex", gap: 6 }}>
                          <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} disabled={submitting}
                                  onClick={() => handle(() => api.requestTechnicianDispatch(incident.id, "demo-operator"), incident.id)}>
                            Request dispatch
                          </button>
                          <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} disabled={submitting}
                                  onClick={() => handle(() => api.resolveIncident(incident.id), incident.id)}>
                            Mark resolved
                          </button>
                        </div>
                      )}
                      {/* anomalous-usage: no dispatch to request, just close it out once
                          reviewed (fix 2026-11-21 -- see isRegisterItem's docstring). */}
                      {!pendingAction && status === "held-for-review" && (
                        <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} disabled={submitting}
                                onClick={() => handle(() => api.resolveIncident(incident.id), incident.id)}>
                          Mark resolved
                        </button>
                      )}
                      {canOverride && (
                        <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} disabled={submitting}
                                onClick={() => handle(() => api.overrideAction(decisionAction.id, "demo-operator", "reactivated via action register"), incident.id)}>
                          Override (reactivate SIM)
                        </button>
                      )}
                      {!pendingAction && status !== "awaiting-request" && status !== "held-for-review" && !canOverride && (
                        <span style={{ fontSize: 12, color: "#6b7280" }}>—</span>
                      )}
                    </td>
                    <td>
                      {/* Icon-only, no text label, to save space in a table that can run to
                          many rows (2026-11-25 feature request) -- `title` keeps each one
                          identifiable on hover, same convention DeviceLinks.jsx now uses. */}
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        <button className="btn" style={{ fontSize: 13, padding: "2px 6px" }} onClick={() => onViewDiagnostics(incident.id)} title="Diagnostics">
                          🔍
                        </button>
                        {incident.device_iccid && (
                          <button className="btn" style={{ fontSize: 13, padding: "2px 6px" }} onClick={() => onViewMap(incident.device_iccid)} title="Show on map">
                            🗺
                          </button>
                        )}
                        {isJourney && (
                          <button className="btn" style={{ fontSize: 13, padding: "2px 6px" }} onClick={() => onViewJourney()} title="Fleet Pulse">
                            🚚
                          </button>
                        )}
                        {incident.device_iccid && onViewDeviceRegistry && (
                          <button className="btn" style={{ fontSize: 13, padding: "2px 6px" }} onClick={() => onViewDeviceRegistry(incident.device_iccid)} title="Device Register">
                            📇
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
