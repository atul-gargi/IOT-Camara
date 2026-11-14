import MapView from "./MapView.jsx";

export default function Dashboard({ incidents, devices }) {
  const suppressed = incidents.filter((i) =>
    i.actions.some((a) => a.action_type === "suppress" && a.status === "executed")
  ).length;
  const suspended = incidents.filter((i) =>
    i.actions.some((a) => a.action_type === "suspend_sim" && a.status === "executed")
  ).length;
  const dispatched = incidents.filter((i) =>
    i.actions.some((a) => a.action_type === "dispatch_technician" && a.status === "executed")
  ).length;
  const pending = incidents.filter((i) =>
    i.actions.some((a) => a.status === "pending-approval")
  ).length;
  const heldForReview = incidents.filter((i) =>
    i.actions.some((a) => a.action_type === "hold_for_review" && a.status === "executed")
  ).length;
  const resolved = incidents.filter((i) => i.status === "resolved").length;

  return (
    <div>
      {/* The live fleet map is the first thing a device owner should see -- "are my devices
          okay right now" -- rather than something tucked away on its own separate page. */}
      <MapView devices={devices} incidents={incidents} />

      <div className="stat-row" style={{ marginTop: 20 }}>
        <div className="stat-tile">
          <div className="value">{incidents.length}</div>
          <div className="label">Total incidents</div>
        </div>
        <div className="stat-tile">
          <div className="value">{suppressed}</div>
          <div className="label">Truck-rolls avoided (suppressed)</div>
        </div>
        <div className="stat-tile">
          <div className="value">{suspended}</div>
          <div className="label">SIMs auto-suspended (fraud)</div>
        </div>
        <div className="stat-tile">
          <div className="value">{dispatched}</div>
          <div className="label">Technicians dispatched</div>
        </div>
      </div>
      <div className="stat-row">
        <div className="stat-tile">
          <div className="value">{heldForReview}</div>
          <div className="label">Held for human review</div>
        </div>
        <div className="stat-tile">
          <div className="value">{pending}</div>
          <div className="label">Pending human approval</div>
        </div>
        <div className="stat-tile">
          <div className="value">{resolved}</div>
          <div className="label">Resolved (auto or manual)</div>
        </div>
      </div>
      {incidents.length === 0 && (
        <p style={{ color: "#6b7280" }}>No incidents yet — signals will appear here as they arrive.</p>
      )}
    </div>
  );
}
