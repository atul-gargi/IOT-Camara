import { api } from "../api.js";
import { apiVerdict, VERDICT_LABEL } from "../apiVerdict.js";
import { scenarioLabel } from "../scenarioMeta.js";
import { ACTION_VERB, REJECT_VERB } from "../priority.js";
import LocationOverlapDiagram from "./LocationOverlapDiagram.jsx";
import OutageOverlapDiagram from "./OutageOverlapDiagram.jsx";
import DeviceLinks from "./DeviceLinks.jsx";

const ACTION_LABEL = {
  suppress: "Suppressed (no ticket)",
  dispatch_technician: "Technician dispatch",
  // Was "SIM suspended" -- read as a done deed even while the pill next to it said
  // "rejected" (fix 2026-11-23: a "don't suspend" decision, e.g. a safety-critical asset
  // where cutting connectivity is its own risk, looked self-contradictory: "SIM suspended
  // [rejected]"). A neutral noun for the action TYPE reads correctly either way it settles.
  suspend_sim: "SIM suspension",
  hold_for_review: "Held for human review",
  contingency_escalation: "Escalated (contingency actions)",
};

const SUB_REASON_LABEL = {
  possible_asset_movement: "Possible explanation: legitimate asset movement (mobile asset) — not necessarily tampering",
  possible_tampering: "Possible explanation: tampering/SIM-asset separation — but corroborating, not proven",
  unexpected_location: "Possible explanation: unexpected location — could be a stale expected-location registry, not necessarily tampering",
  usage_pattern_anomaly_location_consistent: "Usage pattern anomaly, with location sources agreeing — not a location/identity mismatch",
};

// Maps a weight key to the raw signal it's derived from, and whether the formula uses
// the signal directly or inverted (100 - signal) -- e.g. device-fault's `O_inv` weight
// applies to `100 - O`, not `O` itself. Needed to show the actual value a weight was
// multiplied by, not just the weight number on its own.
const WEIGHT_KEY_SIGNAL = {
  O: { signal: "O", inverted: false },
  TimeMatch: { signal: "TimeMatch", inverted: false },
  U_inv: { signal: "U", inverted: true },
  V: { signal: "V", inverted: false },
  U: { signal: "U", inverted: false },
  P: { signal: "P", inverted: false },
  O_inv: { signal: "O", inverted: true },
  S: { signal: "S", inverted: false },
  V_inv: { signal: "V", inverted: true },
};

const SOURCE_LABEL = {
  "live-sandbox": "LIVE SANDBOX",
  simulated: "SIMULATED FALLBACK",
  "scenario-override": "SCENARIO OVERRIDE",
  "cisco-contract-simulation": "CCC CONTRACT SIMULATION",
};

export default function IncidentCard({ incident, onChanged, compact, highlighted, readOnly, onViewMap, onViewActionRegister, onViewDeviceRegistry }) {
  const signals = incident.evidence?.signals || {};
  const scores = incident.evidence?.scores || {};
  const subReason = incident.evidence?.sub_reason;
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

  // "Signal" = the plain-English facts actually observed, reusing apiVerdict's reasons
  // (it already names the exact field/value) rather than re-deriving them. Calls with no
  // pass/fail verdict (apiVerdict returns null for those on purpose -- e.g. a bare location
  // fetch) are informational only and left for the technical-evidence trace below, not shown
  // here, so this list stays to the facts that actually moved the decision.
  const signalFacts = apiCalls
    .map((c) => ({ call: c, result: apiVerdict(c) }))
    .filter((x) => x.result?.reason);

  const stageLabel = (n, title) => (
    <div style={{ fontSize: 11, fontWeight: 700, color: "#6b7280", letterSpacing: 0.5, marginTop: 14, marginBottom: 4 }}>
      {n} {title.toUpperCase()}
    </div>
  );

  return (
    <div
      id={`incident-${incident.id}`}
      className="incident-card"
      style={highlighted ? { outline: "3px solid var(--accent)", outlineOffset: 2 } : undefined}
    >
      <div style={{ fontWeight: 700, marginBottom: 4 }}>{title}</div>
      <div>
        <span className={`badge ${incident.classification}`}>{incident.classification}</span>
        <span className={`status-pill ${incident.status}`}>{incident.status}</span>
        <span style={{ marginLeft: 8, color: "#6b7280", fontSize: 12 }}>
          {incident.device_iccid ? `Device ID: ${incident.device_iccid} · ` : ""}
          confidence {incident.confidence_score?.toFixed(1)}% · corroboration {incident.corroboration_count}
          {incident.planned ? " · planned" : " · unplanned"}
          {executedAt ? ` · run at ${executedAt}` : ""}
        </span>
      </div>
      {(onViewMap || onViewActionRegister || onViewDeviceRegistry) && (
        <div style={{ marginTop: 4 }}>
          <DeviceLinks incident={incident} onViewMap={onViewMap} onViewActionRegister={onViewActionRegister} onViewDeviceRegistry={onViewDeviceRegistry} />
        </div>
      )}

      {stageLabel("①", "Signal — what was observed")}
      {signalFacts.length > 0 ? (
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
          {signalFacts.map(({ call, result }, idx) => (
            <li key={idx} style={{ color: result.verdict === "negative" ? "var(--red)" : result.verdict === "positive" ? "var(--teal)" : "inherit", marginBottom: 2 }}>
              <strong style={{ color: "#111827" }}>{call.api.split(" (")[0]}:</strong> {result.reason}
            </li>
          ))}
        </ul>
      ) : (
        <p style={{ margin: 0, fontSize: 13, color: "#6b7280" }}>No distinguishing signal available.</p>
      )}

      {stageLabel("②", "Insight — what it means")}
      <p style={{ margin: 0, fontSize: 13 }}>
        Classified as <strong className={`badge ${incident.classification}`} style={{ display: "inline" }}>{incident.classification}</strong>{" "}
        with <strong>{incident.confidence_score?.toFixed(1)}%</strong> confidence, corroborated by{" "}
        <strong>{incident.corroboration_count}</strong> cross-domain signal source{incident.corroboration_count === 1 ? "" : "s"}
        {" "}(Telstra + Cisco evidence agreeing — not a statistical-independence guarantee).
      </p>
      {subReason && SUB_REASON_LABEL[subReason] && (
        <p style={{ margin: "4px 0 0", fontSize: 12, color: "#6b7280", fontStyle: "italic" }}>
          {SUB_REASON_LABEL[subReason]}
        </p>
      )}
      {Object.keys(scores).length > 0 && (
        <details style={{ fontSize: 12, marginTop: 4 }}>
          <summary style={{ cursor: "pointer", color: "#6b7280" }}>How this score was computed</summary>
          <div style={{ marginTop: 6 }}>
            <div className="evidence-grid">
              {Object.entries(signals).map(([k, v]) => (
                <div className="sig" key={k}>
                  <span className="k">{k}</span>
                  <span className="v">{v === null || v === undefined ? "—" : Math.round(v)}</span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 12, color: "#6b7280", margin: "6px 0" }}>
              hypothesis scores: {Object.entries(scores).map(([k, v]) => `${k}=${v.toFixed(1)}`).join("  ·  ")}
            </div>
            {/* Only the signals + weights behind the WINNING classification -- the full
                weights/thresholds/corroboration-thresholds config used is already captured
                verbatim in this incident's audit trail (FR-14), so repeating it here would
                just duplicate that record instead of explaining this one decision. */}
            {weightsUsed?.[incident.classification] && (
              <div style={{ fontSize: 12 }}>
                <strong>Why {incident.classification} scored {incident.confidence_score?.toFixed(1)}:</strong>
                <table style={{ marginTop: 4, borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ color: "#6b7280" }}>
                      <th style={{ textAlign: "left", paddingRight: 10 }}>signal</th>
                      <th style={{ textAlign: "right", paddingRight: 10 }}>value used</th>
                      <th style={{ textAlign: "right", paddingRight: 10 }}>weight</th>
                      <th style={{ textAlign: "right" }}>contribution</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(weightsUsed[incident.classification]).map(([weightKey, weight]) => {
                      const map = WEIGHT_KEY_SIGNAL[weightKey];
                      const raw = map ? signals[map.signal] : null;
                      const used = raw == null ? null : (map.inverted ? 100 - raw : raw);
                      return (
                        <tr key={weightKey}>
                          <td>{weightKey}{map?.inverted ? ` (100−${map.signal})` : ""}</td>
                          <td style={{ textAlign: "right" }}>{used == null ? "—" : used.toFixed(1)}</td>
                          <td style={{ textAlign: "right" }}>{weight}</td>
                          <td style={{ textAlign: "right" }}>{used == null ? "—" : (used * weight).toFixed(1)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </details>
      )}

      {incident.actions?.length > 0 && (
        <>
          {stageLabel("③", "Decision — why this response")}
          {incident.actions.map((a) => (
            <p key={a.id} style={{ margin: "0 0 4px", fontSize: 13, color: "#6b7280" }}>{a.reason}</p>
          ))}
        </>
      )}

      {incident.actions?.length > 0 && stageLabel("④", "Action — what happened")}
      {incident.actions?.map((a) => (
        <div className="action-row" key={a.id}>
          <span>{ACTION_LABEL[a.action_type] || a.action_type}</span>
          <span className={`status-pill ${a.status}`}>{a.status}</span>
          {!readOnly && a.status === "pending-approval" && (
            <>
              <button className="btn" onClick={() => act(api.approveAction, a.id)}>
                {ACTION_VERB[a.action_type] || "Approve"}
              </button>
              <button className="btn" onClick={() => act(api.rejectAction, a.id)}>
                {REJECT_VERB[a.action_type] || "Reject"}
              </button>
            </>
          )}
          {!readOnly && a.status === "executed" && a.action_type === "suspend_sim" && (
            <button className="btn" onClick={() => act(api.overrideAction, a.id)}>Override (reactivate)</button>
          )}
        </div>
      ))}

      {/* "held for review" on its own has no further decision point -- it auto-executed
          with no gate (correct for anomalous-usage, but a real gap when the underlying
          cause might actually be a fault: user feedback 2026-11-20, "when vehicle has
          faulted, it should wait for human decision to send technician"). Shown only when
          a ping was actually attempted (signals.P != null) and no dispatch_technician
          action exists yet -- otherwise this button would show on every unrelated
          insufficient-evidence/anomalous-usage incident. */}
      {!readOnly && incident.classification === "insufficient-evidence" &&
        signals.P != null &&
        !incident.actions?.some((a) => a.action_type === "dispatch_technician") && (
          <div style={{ marginTop: 8 }}>
            <button
              className="btn"
              onClick={() => act((id, operator) => api.requestTechnicianDispatch(id, operator), incident.id)}
            >
              Request technician dispatch
            </button>
          </div>
        )}

      {!readOnly && incident.status !== "resolved" && (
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

      {apiCalls.length > 0 && (
        <details style={{ fontSize: 12, marginTop: 12 }}>
          <summary style={{ cursor: "pointer", color: "#6b7280" }}>
            Technical evidence — full API trace ({apiCalls.length} calls)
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
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong>{c.api}</strong>
                    {c.source && (
                      <span
                        title="How this data was obtained (Copilot review 2026-11-19, finding #3) — never implied by the raw output above, which mirrors only the real documented response shape"
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          padding: "1px 6px",
                          borderRadius: 999,
                          background: "#e5e7eb",
                          color: "#374151",
                        }}
                      >
                        {SOURCE_LABEL[c.source] || c.source.toUpperCase()}
                      </span>
                    )}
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
                    <em>input:</em>
                    <pre style={{
                      margin: "2px 0 0", fontFamily: "monospace", fontSize: 11.5, whiteSpace: "pre-wrap",
                      wordBreak: "break-word", background: "#eef0f3", borderRadius: 4, padding: "6px 8px",
                    }}>
                      {JSON.stringify(c.input, null, 2)}
                    </pre>
                  </div>
                  <div style={{ marginTop: 4 }}>
                    <em>output:</em>
                    <pre style={{
                      margin: "2px 0 0", fontFamily: "monospace", fontSize: 11.5, whiteSpace: "pre-wrap",
                      wordBreak: "break-word", background: "#eef0f3", borderRadius: 4, padding: "6px 8px",
                      color: chipColor !== "var(--grey)" ? chipColor : undefined,
                    }}>
                      {JSON.stringify(c.output, null, 2)}
                    </pre>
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
                </div>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
}
