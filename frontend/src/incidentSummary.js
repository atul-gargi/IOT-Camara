// One plain-English sentence per classification: what happened, the risk it implies, and
// the impact if nothing is done -- independent of whatever the current decision status is,
// so a CLOSED/auto-handled incident still reads sensibly. Shared between Action Register
// and Simulators (2026-11-24 feature request: "'Fleet Pulse' type of description ... what
// happened, what's the risk, what is action") so both pages describe the exact same
// incident identically, rather than two copies of this text drifting apart over time.
export function summarizeIncident(incident) {
  const predictive = incident.evidence?.predictive;
  const subReason = incident.evidence?.sub_reason;
  switch (incident.classification) {
    case "location-identity-inconsistency":
      return {
        whatHappened: "Network-measured location no longer matches the expected route/geofence, alongside a usage or roaming anomaly.",
        risk: subReason === "possible_asset_movement"
          ? "Could be a legitimate route change, or asset/SIM separation -- evidence alone can't tell which."
          : "Possible SIM/asset separation or cargo theft -- though an innocent explanation can't be ruled out from this evidence alone.",
        impact: "Risk of losing custody of the asset/cargo if this is real.",
      };
    case "insufficient-evidence":
      return {
        whatHappened: "Connectivity was lost with no network outage covering this area.",
        risk: "Possibly a device/hardware fault, but the evidence alone is inconclusive.",
        impact: "Asset is untracked until this is resolved.",
      };
    case "anomalous-usage":
      return {
        whatHappened: "A usage spike or roaming change was observed, with Location Verification agreeing (no location/identity mismatch).",
        risk: "Could be legitimate (data-heavy task, device swap, plan change) -- held for human review rather than treated as a security signal.",
        impact: "No action taken automatically; close this out once you've confirmed there's nothing to chase.",
      };
    case "device-fault":
      return {
        whatHappened: "Connectivity was lost with no network outage covering this area.",
        risk: "Device/hardware fault, corroborated by no competing outage and a failed reachability check.",
        impact: "Asset is untracked until a technician resolves it.",
      };
    case "outage-transit-red":
      return {
        whatHappened: "A moving asset is in/entering an outage area, predicted to exceed its cold-chain tolerance.",
        risk: predictive
          ? `Estimated time inside the outage: ${predictive.predicted_minutes} min, against a ${predictive.tolerance_minutes}-min tolerance.`
          : "Estimated transit time exceeds the cold-chain tolerance window.",
        impact: "Risk to cargo -- a cold-chain breach if the asset isn't rerouted.",
      };
    case "outage-caused":
      return {
        whatHappened: "This device dropped connectivity inside a known network outage.",
        risk: "Low -- the outage itself explains the drop; no competing explanation needed.",
        impact: "None expected once the outage clears; handled automatically.",
      };
    default:
      return {
        whatHappened: `Classified as "${incident.classification.replace(/-/g, " ")}".`,
        risk: `${incident.confidence_score != null ? Math.round(incident.confidence_score) + "% confidence" : "see full evidence"}.`,
        impact: "See Diagnostics for the full evidence behind this.",
      };
  }
}
