// Single source of truth for "what is this device's current state", derived from its most
// recent incident + that incident's actions -- used by Device Registry, the Map, and the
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

function labelFor(incident) {
  if (incident.status === "resolved") return { label: "Resolved", color: "var(--teal)" };
  if (incident.status === "suppressed") return { label: "Outage — suppressed, no ticket", color: "var(--grey)" };
  if (incident.status === "escalated") return { label: "Outage — escalated", color: "#b45309" };
  if (incident.status === "pending-approval") return { label: "Flagged — pending human approval", color: "#b45309" };

  if (incident.status === "active") {
    if (incident.classification === "location-spoofed") {
      const suspended = incident.actions?.some((a) => a.action_type === "suspend_sim" && a.status === "executed");
      return suspended
        ? { label: "SIM suspended", color: "var(--red)" }
        : { label: "Flagged — spoofing suspected", color: "var(--red)" };
    }
    if (incident.classification === "device-fault") {
      return { label: "Technician dispatched", color: "#b45309" };
    }
    return { label: "Held for human review", color: "#b45309" };
  }

  return null; // "classified" -- the device-level incident itself never got an action (see below)
}

// `incidents` is the full list, needed because a device that's part of a correlated group
// (e.g. Scenario 4/8) has its OWN incident row stuck at status="classified" forever -- the
// action executor only ever runs against the group's parent incident, not each member -- so
// the member's real-world outcome has to be read off its parent, not itself.
export function deviceStatus(incident, incidents) {
  if (!incident) return { label: "Healthy", color: "var(--teal)" };

  const own = labelFor(incident);
  if (own) return own;

  if (incident.group_incident_id != null) {
    const parent = incidents?.find((i) => i.id === incident.group_incident_id);
    const parentLabel = parent && labelFor(parent);
    if (parentLabel) return { ...parentLabel, label: `${parentLabel.label} (correlated outage)` };
  }

  return { label: "Classified — awaiting decision", color: "var(--grey)" };
}
