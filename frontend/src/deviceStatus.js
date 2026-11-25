// Single source of truth for "what is this device's current state", derived from its most
// recent incident + that incident's actions -- used by Device Register, the Map, and the
// Dashboard so a device's status always reflects the actual outcome of the triage/action
// pipeline (healthy, under review, suspended, dispatched, resolved), not just a raw
// classification string a non-technical owner wouldn't recognize.
export function latestIncidentForDevice(iccid, incidents) {
  let latest = null;
  for (const inc of incidents) {
    if (inc.device_iccid !== iccid) continue;
    if (!latest || new Date(inc.created_at) > new Date(latest.created_at)) latest = inc;
  }
  return latest;
}

// `kind` is a stable, small taxonomy for picking a status icon/badge (e.g. MapView's
// marker overlay) -- separate from `label`/`color` so a UI can render an icon without
// string-matching the human-readable label text.
function labelFor(incident) {
  if (incident.status === "resolved") return { label: "Resolved", color: "var(--teal)", kind: "resolved" };
  if (incident.status === "suppressed") return { label: "Outage — suppressed, no ticket", color: "var(--grey)", kind: "suppressed" };
  if (incident.status === "escalated") return { label: "Outage — escalated", color: "#b45309", kind: "escalated" };
  if (incident.status === "pending-approval") return { label: "Flagged — pending human approval", color: "#b45309", kind: "pending-approval" };

  if (incident.status === "active") {
    if (incident.classification === "location-identity-inconsistency") {
      const suspended = incident.actions?.some((a) => a.action_type === "suspend_sim" && a.status === "executed");
      return suspended
        ? { label: "SIM suspended", color: "var(--red)", kind: "suspended" }
        : { label: "Flagged — location/identity mismatch", color: "var(--red)", kind: "flagged" };
    }
    // Checked ahead of (and independent of) the classification-specific branches below --
    // fix 2026-11-21: `device-fault` always auto-executes dispatch_technician, so it was
    // hardcoded here and never actually checked the action. But `insufficient-evidence`
    // only gets a dispatch_technician action once a human manually requests and approves
    // one (action_executor.request_technician_dispatch) -- that case fell all the way
    // through to the generic "Held for human review" below even AFTER a technician had
    // actually been dispatched and approved, because nothing here ever looked past the
    // classification string to check whether the dispatch had actually happened.
    const dispatchExecuted = incident.actions?.some((a) => a.action_type === "dispatch_technician" && a.status === "executed");
    if (dispatchExecuted) {
      return { label: "Technician dispatched", color: "#b45309", kind: "dispatched" };
    }
    if (incident.classification === "outage-transit-amber") {
      return { label: "En route through outage — on track, no action needed", color: "#b45309", kind: "monitoring" };
    }
    if (incident.classification === "outage-transit-red") {
      const rerouted = incident.actions?.some((a) => a.action_type === "reroute" && a.status === "executed");
      return rerouted
        ? { label: "Rerouted around outage", color: "#b45309", kind: "rerouted" }
        : { label: "Predicted to exceed tolerance — reroute suggested", color: "var(--red)", kind: "flagged" };
    }
    return { label: "Held for human review", color: "#b45309", kind: "held-for-review" };
  }

  return null; // "classified" -- the device-level incident itself never got an action (see below)
}

// `incidents` is the full list, needed because a device that's part of a correlated group
// (e.g. Scenario 4/8) has its OWN incident row stuck at status="classified" forever -- the
// action executor only ever runs against the group's parent incident, not each member -- so
// the member's real-world outcome has to be read off its parent, not itself.
export function deviceStatus(incident, incidents) {
  if (!incident) return { label: "Healthy", color: "var(--teal)", kind: "healthy" };

  const own = labelFor(incident);
  if (own) return own;

  if (incident.group_incident_id != null) {
    const parent = incidents?.find((i) => i.id === incident.group_incident_id);
    const parentLabel = parent && labelFor(parent);
    if (parentLabel) return { ...parentLabel, label: `${parentLabel.label} (correlated outage)` };
  }

  return { label: "Classified — awaiting decision", color: "var(--grey)", kind: "awaiting-decision" };
}
