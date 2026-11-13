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
    name: "Port Botany — GPS spoofing / cargo theft",
    description: "A truck's app claims it's inside the depot, but network verification says otherwise, usage spikes, and session location disagrees. Expected: location-spoofed, SIM auto-suspended.",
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
    description: "Outage-overlap AND spoofing signals fire together, with the outage score numerically higher. Expected: location-spoofed still wins (precedence beats raw score); same evidence auto-suspends a standard asset but is held for approval on a safety-critical one.",
  },
  scenario_6_anomalous_usage: {
    number: 6,
    name: "Anomalous usage — no location mismatch",
    description: "Zero-usage plus a roaming change, but all location sources agree (not spoofing). Expected: anomalous-usage, held for human review — never auto-acted on.",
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
