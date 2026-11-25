// Shared "what does an admin need to act on right now" ranking (2026-11-21) -- used to
// sort and visually highlight across Dashboard/Live Incidents/Device Register so the same
// incident doesn't get a different urgency story on different pages.
export function needsAction(incident) {
  return incident.actions?.some((a) => a.status === "pending-approval") ?? false;
}

// Broader than needsAction: also true for an incident that COULD have a manual action
// requested on it but doesn't yet (today, only insufficient-evidence's "Request
// technician dispatch" -- see action_executor.request_technician_dispatch). This is the
// Action Register / Diagnostics split (2026-11-21): Action Register shows exactly the
// incidents where this is true -- a human decision is either already waiting, or available
// and not yet taken -- Diagnostics shows everything else (already resolved/auto-executed/
// informational-only).
export function needsManualDecision(incident) {
  if (needsAction(incident)) return true;
  if (incident.classification === "insufficient-evidence") {
    return !incident.actions?.some((a) => a.action_type === "dispatch_technician");
  }
  return false;
}

// 3 = a human decision is sitting there unresolved (highest); 2 = an unplanned/escalated
// situation with no pending decision (already acted on, but notable); 1 = held for review,
// nobody's blocked but nobody's looked yet; 0 = routine/resolved/self-explained.
export function priorityScore(incident) {
  if (needsAction(incident)) return 3;
  if (incident.status === "escalated") return 2;
  if (incident.status === "resolved") return 0;
  // `anomalous-usage` genuinely has no decision point at all (see IncidentCard's own note)
  // -- it's meant to stay a standing "look at this when you have time" item until someone
  // explicitly marks it resolved, so priority 1 forever (short of that) is intentional.
  if (incident.classification === "anomalous-usage") return 1;
  // `insufficient-evidence` DOES have one -- "Request technician dispatch" -- and once
  // that's happened (pending, approved, or rejected; any of the three means a human has
  // actually looked at it and acted), it's no longer an open "needs review" item. Fix
  // 2026-11-21: this used to flag by classification alone, so an incident with an already-
  // EXECUTED dispatch_technician action (decision made, technician literally sent) kept
  // showing "Needs review" on the Dashboard forever, because dispatching doesn't set
  // incident.status to "resolved" -- it stays "active" (see action_executor.py).
  if (incident.classification === "insufficient-evidence" && !incident.actions?.some((a) => a.action_type === "dispatch_technician")) {
    return 1;
  }
  return 0;
}

export const PRIORITY_COLOR = { 3: "#b91c1c", 2: "#b45309", 1: "#6b7280", 0: "#d1d5db" };
export const PRIORITY_LABEL = { 3: "Needs approval", 2: "Escalated", 1: "Needs review", 0: null };

export function priorityLabel(incident) {
  return PRIORITY_LABEL[priorityScore(incident)];
}

export function priorityColor(incident) {
  return PRIORITY_COLOR[priorityScore(incident)];
}

// Highest-priority first, most-recent first within the same priority -- the default sort
// for anything showing "what needs attention" rather than a pure activity feed. Fix
// 2026-11-21 ("is there priority of listed actions... based on type of device and type of
// action itself"): ties within the same priorityScore tier used to fall back straight to
// recency, so a just-created standard-asset dispatch sat ABOVE an older but much more
// consequential safety-critical SIM-suspend decision, purely because it was newer.
// `priorityWeight` (below) breaks ties by actual stakes before falling back to recency.
export function sortByPriority(incidents) {
  return [...incidents].sort((a, b) => {
    const diff = priorityScore(b) - priorityScore(a);
    if (diff !== 0) return diff;
    const weightDiff = priorityWeight(b) - priorityWeight(a);
    if (weightDiff !== 0) return weightDiff;
    return (b.created_at || "").localeCompare(a.created_at || "");
  });
}

// --- Action Register (2026-11-21 rework) -------------------------------------------
// The register is a durable log of every incident that ever went through one of the
// three consequential action types -- it does NOT disappear once decided (user
// feedback: "do not remove the entry from register after it is actioned"). A `status`
// column tracks where each one landed instead.
const DECISION_ACTION_TYPES = new Set(["suspend_sim", "reroute", "dispatch_technician"]);

export function isRegisterItem(incident) {
  if (incident.actions?.some((a) => DECISION_ACTION_TYPES.has(a.action_type))) return true;
  // insufficient-evidence is a register item even before anyone has requested a
  // technician dispatch for it -- that request is itself the action being registered.
  if (incident.classification === "insufficient-evidence") return true;
  // Fix 2026-11-21 ("how will Needs Review clear for anomalous-usage"): this classification
  // auto-executes hold_for_review with no further decision point at all (see IncidentCard's
  // own note) -- so before this, it was NEVER a register item, had no Action Register row,
  // and IncidentCard's "Mark resolved" button is hidden everywhere it's rendered (Diagnostics
  // is read-only). There was genuinely no path anywhere in the UI to clear it, so it sat on
  // the Dashboard's "Needs review" list forever. Now a register item like insufficient-
  // evidence's awaiting-request case, just with no dispatch option -- only Mark resolved.
  return incident.classification === "anomalous-usage";
}

// The one Action row this register entry is actually tracking -- suspend_sim/reroute/
// dispatch_technician, whichever exists (an incident only ever gets one of these). Needed
// (not just the bare status string) because the right word for "rejected" depends on
// which of the three this is -- see REJECTED_LABEL_BY_ACTION_TYPE below.
export function registerDecisionAction(incident) {
  return incident.actions?.find((a) => DECISION_ACTION_TYPES.has(a.action_type)) || null;
}

// --- Priority weighting matrix (2026-11-21) -----------------------------------------
// Priority used to come from classification alone (REGISTER_PRIORITY below) -- a pending
// suspend_sim on a vaccine fridge ranked identically to one on a standard delivery truck,
// and a dispatch_technician outranked nothing just because its classification string
// happened to map to "Medium". This combines two independent dimensions the user asked
// for directly: how consequential the ACTION TYPE itself is, and how critical the DEVICE
// is -- added together into one weight, which both the Dashboard's "needs attention" sort
// and the Action Register's priority column/sort now use instead of classification alone.

// How much real-world weight each action type itself carries, independent of device --
// SIM suspension is the hardest to reverse and the most security-sensitive (cuts a line
// entirely); reroute redirects a real vehicle; dispatch sends a person out but is the
// most easily undone of the three. Informational-only action types (suppress/monitor/
// hold_for_review) never reach the register at all today, so they're not listed here --
// anything not in this table weighs 0, same as those would if they ever did.
const ACTION_TYPE_WEIGHT = {
  suspend_sim: 3,
  reroute: 2,
  dispatch_technician: 1,
  contingency_escalation: 1,
};

// Device criticality is the second half of the matrix -- a safety-critical asset
// (vaccine fridge, traffic signal, patient monitor, backup generator -- see
// seed_data.py) pushes ANY action type up a tier, not just suspend_sim.
const CRITICALITY_WEIGHT = { "safety-critical": 2, standard: 0 };

// The action type this incident's priority should be weighted by -- the real decision
// action if one exists, or "dispatch_technician" for an insufficient-evidence incident
// that hasn't had one requested yet (that's the only decision it CAN get, so it's weighted
// as if it already had -- consistent with registerStatus's own "awaiting-request" handling).
function decisionActionTypeFor(incident) {
  const decisionAction = registerDecisionAction(incident);
  if (decisionAction) return decisionAction.action_type;
  if (incident.classification === "insufficient-evidence") return "dispatch_technician";
  return null;
}

// Approve-flow reminder for suspend_sim (2026-11-21): suspending a SIM cuts off its own
// future location updates at the same moment it cuts off the thief/fault's access -- it's
// a connectivity control, not a vehicle immobilizer or a recovery mechanism by itself. The
// right sequence is "capture a last-known location first, THEN suspend", not the reverse,
// or you can blind yourself to the asset at the exact moment you'd most want to keep
// watching it. Shared text so Action Register and Fleet Pulse's approve flow (the two
// places suspend_sim can actually be approved from) say the identical thing.
export const SUSPEND_SIM_APPROVE_REMINDER =
  "Before you suspend this SIM: have you already captured its last-known location " +
  "(Map / Diagnostics) for whoever's handling recovery? Suspending cuts off its future " +
  "location updates too, not just its connectivity -- you won't get another reading after " +
  "this.\n\nClick OK to approve the suspension now, or Cancel to go check the location first.";

// Combined 0-5 weight: action-type stakes + device-criticality stakes. Exported so both
// sortByPriority (Dashboard) and sortRegister (Action Register) can use the exact same
// number as their tie-breaker, rather than two drifting copies of "how urgent is this".
export function priorityWeight(incident) {
  const actionType = decisionActionTypeFor(incident);
  const actionWeight = actionType ? (ACTION_TYPE_WEIGHT[actionType] ?? 0) : 0;
  const criticalityWeight = CRITICALITY_WEIGHT[incident.criticality_tier] ?? 0;
  return actionWeight + criticalityWeight;
}

// Raw status string: a real Action.status ("pending-approval"/"executed"/"rejected"/
// "duplicate_suppressed"/"overridden"), "awaiting-request" for an insufficient-evidence
// incident nobody has requested a dispatch for yet (no Action row exists at all yet), or
// "resolved" for one of those same incidents that a human has explicitly closed out
// WITHOUT ever requesting a dispatch (fix 2026-11-21: an insufficient-evidence incident
// with no decision action had no way to ever leave "awaiting-request" -- it had no Action
// row for Approve/Reject to settle, and "Mark resolved" lives on IncidentCard, which is
// hidden wherever readOnly is set, i.e. everywhere this incident is actually readable. Dead
// end: stuck on the Dashboard's "needs review" list forever, with nothing in Action
// Register to clear it either).
export function registerStatus(incident) {
  const decisionAction = registerDecisionAction(incident);
  if (decisionAction) return decisionAction.status;
  if (incident.status === "resolved") return "resolved";
  // anomalous-usage has no dispatch (or any other) action to request -- it's a standing
  // "look at this when you have time" item with nothing waiting on anyone but a human
  // deciding they're done looking (fix 2026-11-21) -- distinct from insufficient-evidence's
  // "awaiting-request", which DOES have a concrete next step (request a dispatch).
  if (incident.classification === "anomalous-usage") return "held-for-review";
  return "awaiting-request";
}

export function isRegisterPending(incident) {
  const status = registerStatus(incident);
  return status === "pending-approval" || status === "awaiting-request" || status === "held-for-review";
}

export const REGISTER_STATUS_LABEL = {
  "pending-approval": "Pending approval",
  "awaiting-request": "Awaiting request",
  "held-for-review": "Held for review",
  executed: "Approved",
  rejected: "Rejected",
  duplicate_suppressed: "Duplicate (auto-suppressed)",
  overridden: "Overridden",
  // Generic wording (fix 2026-11-21): this key now covers both insufficient-evidence (no
  // dispatch requested) AND anomalous-usage (no decision point at all) closing out, so it
  // no longer names "dispatch" specifically -- see registerStatus's own docstring.
  resolved: "Resolved",
};
export const REGISTER_STATUS_COLOR = {
  "pending-approval": "#b45309",
  "awaiting-request": "#b45309",
  "held-for-review": "#b45309",
  executed: "#0d9488",
  rejected: "#6b7280",
  duplicate_suppressed: "#6b7280",
  overridden: "#6b7280",
  resolved: "#0d9488",
};

// A "rejected" consequential action isn't a failed/denied request -- it's a human
// reviewing the evidence and deliberately choosing NOT to act, which is just as
// legitimate an outcome as approving (user feedback, 2026-11-21: widened from just the
// unplanned-leg reroute to every decision type, so the register never implies something
// went wrong when a human simply decided there was nothing to do).
export const REJECTED_LABEL_BY_ACTION_TYPE = {
  suspend_sim: "Not suspended",
  reroute: "Ignored",
  dispatch_technician: "No technician sent",
};

// Button wording for the two sides of a decision -- shared by Action Register, Fleet
// Pulse, and the generic IncidentCard (moved here 2026-11-23, was duplicated in
// ActionRegisterPage.jsx) so the same action_type reads identically everywhere it can be
// decided. Mirrors REJECTED_LABEL_BY_ACTION_TYPE above (that one's a noun for a settled
// status, these are the imperative verbs for the still-pending buttons).
export const ACTION_VERB = {
  suspend_sim: "Suspend SIM",
  reroute: "Reroute",
  dispatch_technician: "Dispatch technician",
};
export const REJECT_VERB = {
  suspend_sim: "Don't suspend",
  reroute: "Ignore",
  dispatch_technician: "Don't dispatch",
};

// The label to show for this incident's current register status -- the one place that
// combines the generic status map with the action-type-aware override for "rejected".
export function registerStatusLabel(incident) {
  const status = registerStatus(incident);
  if (status === "rejected") {
    const decisionAction = registerDecisionAction(incident);
    return REJECTED_LABEL_BY_ACTION_TYPE[decisionAction?.action_type] || REGISTER_STATUS_LABEL.rejected;
  }
  return REGISTER_STATUS_LABEL[status] || status;
}

// Priority tier is a property of WHAT this is, not whether it's still open -- so a
// resolved entry keeps the same priority tier it always had, rather than dropping to
// "none" the instant it's decided (closed rows stay meaningfully sortable/filterable).
// Fix 2026-11-21: tier now comes from `priorityWeight` (action type + device criticality
// combined), not classification alone -- see its own docstring above for why. A weight of
// 4-5 (e.g. suspend_sim + safety-critical) is "Critical", a tier that didn't exist before.
export function registerPriority(incident) {
  const weight = priorityWeight(incident);
  if (weight >= 4) return { label: "Critical", color: "#7f1d1d" };
  if (weight >= 2) return { label: "High", color: "#b91c1c" };
  if (weight >= 1) return { label: "Medium", color: "#b45309" };
  return { label: "Low", color: "#6b7280" };
}

// Default Action Register order (user feedback, 2026-11-21): latest pending item on top,
// then the rest of the pending queue by recency, then closed entries by recency. Weight
// (action type + device criticality) now breaks ties within each group first, same reason
// as sortByPriority above -- a brand-new standard dispatch shouldn't float above an older
// but more consequential safety-critical SIM-suspend decision just for being newer.
export function sortRegister(incidents) {
  return [...incidents].sort((a, b) => {
    const pendingDiff = Number(isRegisterPending(b)) - Number(isRegisterPending(a));
    if (pendingDiff !== 0) return pendingDiff;
    const weightDiff = priorityWeight(b) - priorityWeight(a);
    if (weightDiff !== 0) return weightDiff;
    return (b.created_at || "").localeCompare(a.created_at || "");
  });
}
