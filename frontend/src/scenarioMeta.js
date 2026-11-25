// Single source of truth for scenario display names/descriptions, used by both the
// Scenario Player (full list + description) and incident titles (short label only).
export const SCENARIO_META = {
  scenario_1_melbourne_planned_maintenance: {
    number: 1,
    name: "Melbourne — Planned maintenance",
    description: "A SIM drops during a known, currently-active planned maintenance window. Expected: outage-caused, suppressed — no ticket raised.",
  },
  scenario_2_port_botany_spoofing: {
    number: 2,
    name: "Port Botany — possible cargo theft / SIM-asset separation",
    description: "A truck's app claims it's inside the depot, but Telstra's network-measured location says otherwise, and Cisco usage spikes with a roaming change. Expected: location-identity-inconsistency (not a proven spoofing verdict — see evidence panel), SIM suspension recommended, held for human approval.",
  },
  scenario_3_fremantle_hardware_fault: {
    number: 3,
    name: "Fremantle — Hardware fault",
    description: "A SIM drops with no matching outage, a stationary last-known location, and a failed diagnostic ping. Expected: device-fault, technician dispatched.",
  },
  scenario_4_regional_nsw_mass_outage: {
    number: 4,
    name: "Regional NSW — Unplanned mass outage",
    description: "Four sites (cold-chain depot, water pump, truck, generator) drop simultaneously in an unplanned outage. Expected: correlated into one parent incident, escalated with contingency actions, auto-resolves once connectivity is scripted as restored.",
  },
  scenario_5_conflicting_signals: {
    number: 5,
    name: "Conflicting signals — precedence vs. raw score",
    description: "Outage-overlap AND location/identity-mismatch signals fire together, with the outage score numerically higher. Expected: location-identity-inconsistency still wins (precedence beats raw score); same evidence is held for human approval on both a standard and a safety-critical asset — suspend_sim never auto-executes either way.",
  },
  scenario_6_anomalous_usage: {
    number: 6,
    name: "Anomalous usage — no location mismatch",
    description: "Zero-usage plus a roaming change, but all location sources agree (not a location/identity mismatch). Expected: anomalous-usage, held for human review — never auto-acted on.",
  },
  scenario_7_insufficient_evidence: {
    number: 7,
    name: "Insufficient evidence",
    description: "A weak, ambiguous outage signal with nothing else available to corroborate or contradict it. Expected: insufficient-evidence, routed to human triage rather than guessing.",
  },
  scenario_8_distinct_outages: {
    number: 8,
    name: "Two distinct simultaneous outages",
    description: "Two unrelated outages (Lismore NSW and Brisbane QLD) happen at the same time. Expected: two separate correlated parent incidents — not merged into one.",
  },
};

export function scenarioLabel(scenarioKey) {
  const meta = SCENARIO_META[scenarioKey];
  if (!meta) return scenarioKey;
  return `Scenario ${meta.number} · ${meta.name}`;
}
