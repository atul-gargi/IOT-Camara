/**
 * Classifies an API-call trace entry's significance for the incident it
 * belongs to, AND explains exactly which field/value drove that verdict --
 * not just "red/green" but "because `verificationResult` was `FALSE`".
 *
 * Returns { verdict, reason } where verdict is "negative" (red -- pushes
 * toward a fault/fraud finding, or a punitive action taken), "positive"
 * (teal/green -- confirms a benign/legitimate state), or null (neutral --
 * informational, no pass/fail semantics of its own).
 *
 * Only calls with genuine pass/fail semantics are colored; a location fetch
 * or session lookup is just data until compared against something else, so
 * those stay neutral rather than being colored arbitrarily.
 */
export function apiVerdict(call) {
  const name = call.api || "";
  const out = call.output || {};

  if (name.includes("Location Verification")) {
    if (out.verificationResult === "TRUE") {
      return { verdict: "positive", reason: "verificationResult = \"TRUE\" — network's location estimate is fully contained within the claimed area." };
    }
    if (out.verificationResult === "FALSE") {
      return { verdict: "negative", reason: "verificationResult = \"FALSE\" — network's location estimate does not overlap the claimed area at all." };
    }
    if (out.verificationResult === "PARTIAL") {
      return { verdict: "negative", reason: `verificationResult = "PARTIAL" (matchRate = ${out.matchRate ?? "?"}%) — only a partial overlap, treated as a flag rather than a pass.` };
    }
    return null;
  }

  if (name.includes("Send SMS")) {
    if (out.status === "DELIVERED") {
      return { verdict: "positive", reason: "status = \"DELIVERED\" — device responded to the diagnostic ping." };
    }
    if (out.status === "FAILED") {
      return { verdict: "negative", reason: "status = \"FAILED\" — device did not respond to the diagnostic ping." };
    }
    return null;
  }

  if (name.includes("Edit Device Details")) {
    if (out.newState === "SUSPENDED") {
      return { verdict: "negative", reason: "newState = \"SUSPENDED\" — punitive action: SIM connectivity cut." };
    }
    if (out.newState === "ACTIVATED") {
      return { verdict: "positive", reason: "newState = \"ACTIVATED\" — SIM reactivated." };
    }
    return null;
  }

  if (name.includes("Get Device Usage") && !name.includes("Zone")) {
    if (out.zeroUsage) {
      return { verdict: "negative", reason: "zeroUsage = true — device reporting no data usage at all." };
    }
    const baseline = out.baselineUsageMB ?? 0;
    const actual = out.dataUsageMB ?? 0;
    if (baseline > 0 && actual > baseline * 1.5) {
      return {
        verdict: "negative",
        reason: `dataUsageMB = ${actual} is more than 1.5× baselineUsageMB = ${baseline} — usage spike flagged as anomalous.`,
      };
    }
    if (out.roamingChange) {
      return { verdict: "negative", reason: "roamingChange = true — unexpected roaming/zone change flagged." };
    }
    return { verdict: "positive", reason: `dataUsageMB = ${actual} is within normal range of baselineUsageMB = ${baseline}, no roaming change.` };
  }

  if (name.includes("Network Availability")) {
    const current = out.current || [];
    if (current.length === 0) {
      // "No outage found" DOES establish something: it rules out the network-side
      // explanation, which is exactly why a device-fault/spoofing incident's own evidence
      // trail used to go silent on O entirely (Scenario 3 had nothing here to explain why
      // outage-caused lost) -- this isn't neutral, it's the finding that pushes the
      // classification toward "look elsewhere for the cause".
      return { verdict: "positive", reason: "current = [] — no network outage reported near this device right now, ruling out a network-side explanation for the disruption." };
    }
    const ev = current[0];
    if (ev.is_planned) {
      return { verdict: "positive", reason: `current[0].is_planned = true (root_cause: "${ev.root_cause}") — scheduled maintenance, a benign explanation for the disruption.` };
    }
    return { verdict: "negative", reason: `current[0].is_planned = false (root_cause: "${ev.root_cause}") — unplanned disruption, no scheduled-maintenance excuse available.` };
  }

  if (name.includes("Loss of Connectivity")) {
    return { verdict: "negative", reason: `eventType = "${out.eventType}" — the triggering signal: this device dropped off the network.` };
  }

  return null;
}

export const VERDICT_LABEL = { positive: "OK", negative: "FLAG" };
