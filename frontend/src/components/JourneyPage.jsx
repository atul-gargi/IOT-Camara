import { useEffect, useRef, useState, useCallback } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { api } from "../api.js";
import { CLASSIFICATION_COLOR, deviceDivIcon, addBaseTileLayer } from "../mapIcons.js";
import { SUSPEND_SIM_APPROVE_REMINDER, ACTION_VERB, REJECT_VERB } from "../priority.js";

// Plain-language summary per classification -- the Journey page shows "what happened and
// what do you want to do about it", not the full evidence/weights breakdown (that already
// lives on the Diagnostics page, one click away via "View full details"). Numbers from
// `predictive` (set on legs 1/2's evidence -- see journey_engine.py) are threaded in where
// available so the risk line isn't just generic text.
function buildSummary(incident) {
  const predictive = incident.evidence?.predictive;
  const subReason = incident.evidence?.sub_reason;
  const etr = predictive?.eta_restore_minutes;
  const isUnplanned = incident.evidence?.leg === "unplanned_outage_transit";
  switch (incident.classification) {
    case "outage-transit-amber":
      return {
        event: "Truck is moving through a known network outage area.",
        risk: predictive
          ? `Estimated time inside the outage: ${predictive.predicted_minutes} min, within the ${predictive.tolerance_minutes}-min cold-chain tolerance.`
          : "Estimated transit time is within the cold-chain tolerance window.",
        impact: "No risk to cargo expected — self-resolving.",
        action: "Monitor only — no approval needed.",
      };
    case "outage-transit-red":
      // The unplanned leg carries an ETR (Expected Time to Restore) when Telstra's network
      // data has one -- that's genuine decision-support for a human choosing between
      // rerouting and just riding out a short outage, distinct from the planned leg (no
      // ETR shown; a scheduled, longer-duration maintenance window where rerouting is the
      // only scripted path forward -- see module docstring in journey_engine.py).
      if (isUnplanned) {
        return {
          event: etr != null
            ? `Truck is entering an unplanned outage area. Telstra's network data estimates it will clear in about ${etr} min.`
            : "Truck is entering an unplanned outage area, with no outage-duration estimate available.",
          risk: predictive
            ? `Estimated time inside the outage: ${predictive.predicted_minutes} min, against a ${predictive.tolerance_minutes}-min cold-chain tolerance.`
            : "Estimated transit time exceeds the cold-chain tolerance window.",
          impact: etr != null && etr <= predictive?.tolerance_minutes
            ? "Likely minor — the outage itself is short, so cargo exposure should be brief even without rerouting."
            : "Risk to cargo — a cold-chain breach if the truck continues through the outage.",
          action: "Reroute around it, or ignore it since it's expected to clear soon — your call.",
        };
      }
      return {
        event: "An outage ahead on the route is predicted to exceed the cold-chain tolerance.",
        risk: predictive
          ? `Estimated time inside the outage: ${predictive.predicted_minutes} min, against a ${predictive.tolerance_minutes}-min tolerance.`
          : "Estimated transit time exceeds the cold-chain tolerance window.",
        impact: "Risk to cargo — a cold-chain breach if the truck continues through the outage.",
        action: "Reroute around the outage — approve the detour?",
      };
    case "insufficient-evidence":
      return {
        event: "Connectivity was lost, with no network outage covering this area.",
        risk: "Possibly a device/hardware fault -- but a moving asset can't be corroborated by location-stationarity the way a fixed asset can, so the evidence alone is inconclusive.",
        impact: "Cargo is untracked until this is resolved.",
        action: "Review the evidence — dispatch a technician?",
      };
    case "device-fault":
      return {
        event: "Connectivity was lost, with no network outage covering this area.",
        risk: "Probable device/hardware fault.",
        impact: "Cargo is untracked until this is resolved.",
        action: "Dispatch a technician?",
      };
    case "location-identity-inconsistency": {
      // User feedback (2026-11-23): this run carries essential medical supply (see
      // seed_data.py's criticality_tier="safety-critical" for ICCID-MELSYD-0011) --
      // suspending the SIM is itself a cost, not just a safeguard: it cuts off the asset's
      // own future location updates at the exact moment this might turn out to be benign
      // (a route change, a reassignment), which is a risk the business can't take on
      // medical cargo. The decision is still a genuine two-way call -- the evidence alone
      // can't prove theft either way -- but the impact/action framing says so explicitly,
      // same way Scenario 5 calls out its own safety-critical exception in plain language.
      const isCriticalCargo = incident.criticality_tier === "safety-critical";
      return {
        event: "The network-measured location no longer matches the expected route, alongside a usage/roaming anomaly.",
        risk: subReason === "possible_asset_movement"
          ? "Could be a legitimate route change, or could be cargo theft/SIM-asset separation — this evidence alone can't tell which."
          : "Possible cargo theft or SIM-asset separation — though an innocent explanation can't be ruled out from this evidence alone.",
        impact: isCriticalCargo
          ? "This run carries essential medical supply — suspending the SIM also cuts off the ability to track/recover it if this isn't theft, which is its own real risk."
          : "Risk of losing custody of the refrigerated cargo, if this is real.",
        action: isCriticalCargo
          ? "Suspend the SIM, or leave it active and keep tracking — can't risk losing connectivity if this isn't theft."
          : "Suspend the SIM pending investigation — approve?",
      };
    }
    default:
      return {
        event: `Classified as "${incident.classification.replace(/-/g, " ")}".`,
        risk: "See the full incident for the evidence behind this.",
        impact: "Not summarized here — open the full incident.",
        action: "Review the full incident.",
      };
  }
}

const ACTION_DONE_LABEL = {
  monitor: "Monitored automatically — no action needed.",
  reroute: "Truck rerouted via the approved detour.",
  dispatch_technician: "Technician dispatched.",
  suspend_sim: "SIM suspended pending investigation.",
};
const ACTION_REJECTED_LABEL = {
  // Was "... (not modeled further in this demo)" -- stale since 2026-11-28: rejecting the
  // planned-outage reroute now genuinely continues the journey (legs 3/4 still fire,
  // journey_engine.trigger_leg's gate accepts a settled reject same as an approval), it
  // just stays on the original route instead of taking the detour.
  reroute: "Reroute rejected — truck continues on the original route through the outage.",
  dispatch_technician: "Technician dispatch rejected — no technician sent.",
  // Was "SIM suspension rejected -- no action taken" (read as a denial). "Don't suspend"
  // is a deliberate, equally-legitimate call -- not suspending keeps the asset trackable,
  // which matters most exactly when the evidence doesn't prove theft either way.
  suspend_sim: "Not suspended — SIM left active so the asset stays trackable if this isn't theft.",
};

// The unplanned leg's reroute action is a genuine two-way "reroute or ignore" choice
// (2026-11-21 feature), unlike the planned leg's reroute (approve-only path; reject is
// deliberately not modeled further -- see journey_engine.py's module docstring) -- so its
// result text and button labels need to read differently even though it's the exact same
// action_type/status under the hood.
function actionResultLabel(incident, action) {
  if (action.action_type === "reroute" && incident.evidence?.leg === "unplanned_outage_transit") {
    return action.status === "rejected"
      ? "Ignored — continuing straight through; the outage is expected to clear on its own."
      : "Reroute approved and logged (no separate detour mapped for this short unplanned zone in the demo).";
  }
  return action.status === "rejected"
    ? ACTION_REJECTED_LABEL[action.action_type] || `${action.action_type} rejected.`
    : ACTION_DONE_LABEL[action.action_type] || `${action.action_type} done.`;
}

// A rejected reroute (either leg) is a legitimate, fully-scripted outcome, not a dead end
// -- it shouldn't read as a failure (✗, red). Widened 2026-11-28: the planned leg's reject
// branch used to be the one real dead end in this demo (journey_engine.py's module
// docstring), so it was deliberately excluded from this list; now that rejecting it also
// continues the journey (just without the detour), it gets the same neutral treatment the
// unplanned leg's "Ignore" already had. A rejected suspend_sim ("Don't suspend") is
// equally legitimate -- widened 2026-11-23 to match priority.js's
// REJECTED_LABEL_BY_ACTION_TYPE, which already treats every suspend_sim rejection as a
// neutral, deliberate outcome (grey, not red) on Action Register -- this page was the one
// place still styling it as a failure.
function isBenignRejection(incident, action) {
  if (action.action_type === "reroute") return true;
  if (action.action_type === "suspend_sim") return true;
  return false;
}

// Replaces the full IncidentCard on this page (user feedback, 2026-11-21): a short
// event/risk/impact/expected-action summary plus the actual Approve/Reject/request
// buttons, with the full evidence/API-call/scoring breakdown just a click away on
// Diagnostics instead of duplicated inline.
function JourneySummaryCard({ incident, onChanged, onViewDetails }) {
  const [submitting, setSubmitting] = useState(false);
  const summary = buildSummary(incident);
  const relevantActions = (incident.actions || []).filter((a) => a.action_type !== "hold_for_review");
  const pendingAction = relevantActions.find((a) => a.status === "pending-approval");
  const settledAction = !pendingAction
    ? relevantActions.find((a) => a.status === "executed" || a.status === "rejected")
    : null;
  const dispatchRequested = incident.actions?.some((a) => a.action_type === "dispatch_technician");
  const isUnplannedReroute = pendingAction?.action_type === "reroute" && incident.evidence?.leg === "unplanned_outage_transit";

  async function handle(fn) {
    setSubmitting(true);
    try {
      await fn();
      onChanged();
    } finally {
      setSubmitting(false);
    }
  }

  // Same approve-flow reminder as Action Register (user feedback, 2026-11-21) -- the
  // route-deviation leg's suspend_sim can be approved from here too, so both places suspend
  // can actually be approved from need the identical prompt, not just one of them.
  function approvePendingAction() {
    if (pendingAction.action_type === "suspend_sim" && !window.confirm(SUSPEND_SIM_APPROVE_REMINDER)) {
      return;
    }
    handle(() => api.approveAction(pendingAction.id, "demo-operator", "reviewed via live journey"));
  }

  return (
    <div className="incident-card" style={{ fontSize: 13 }}>
      <p style={{ margin: "0 0 6px" }}><strong>Event:</strong> {summary.event}</p>
      <p style={{ margin: "0 0 6px" }}><strong>Risk:</strong> {summary.risk}</p>
      <p style={{ margin: "0 0 6px" }}><strong>Impact:</strong> {summary.impact}</p>
      <p style={{ margin: "0 0 8px" }}><strong>Expected action:</strong> {summary.action}</p>

      {pendingAction && (
        <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <button
            className="btn"
            disabled={submitting}
            onClick={approvePendingAction}
          >
            {isUnplannedReroute ? "Reroute" : (ACTION_VERB[pendingAction.action_type] || "Approve")}
          </button>
          <button
            className="btn"
            disabled={submitting}
            onClick={() => handle(() => api.rejectAction(pendingAction.id, "demo-operator", "reviewed via live journey"))}
          >
            {isUnplannedReroute ? "Ignore" : (REJECT_VERB[pendingAction.action_type] || "Reject")}
          </button>
        </div>
      )}

      {!pendingAction && settledAction && (() => {
        const isFailure = settledAction.status === "rejected" && !isBenignRejection(incident, settledAction);
        return (
          <p style={{ margin: "0 0 8px", fontWeight: 600, color: isFailure ? "var(--red)" : "#0d9488" }}>
            {isFailure ? "✗ " : "✓ "}
            {actionResultLabel(incident, settledAction)}
          </p>
        );
      })()}

      {!pendingAction && !dispatchRequested && incident.classification === "insufficient-evidence" && (
        <div style={{ marginBottom: 8 }}>
          <button
            className="btn"
            disabled={submitting}
            onClick={() => handle(() => api.requestTechnicianDispatch(incident.id, "demo-operator"))}
          >
            Request technician dispatch
          </button>
        </div>
      )}

      <button
        className="btn"
        style={{ fontSize: 12, padding: "2px 8px" }}
        onClick={() => onViewDetails?.(incident.id)}
      >
        View full details in Diagnostics →
      </button>
    </div>
  );
}

// Each demo "leg" maps to one real Incident, created either directly by journey_engine.py
// (legs 1/2 -- predicted ETA-vs-tolerance, no triage.classify() analog) or by the exact
// same reactive engine every other scenario uses (legs 3/4). See journey_engine.py's
// module docstring for the full reasoning.
const LEG_ORDER = [
  { type: "unplanned_outage_transit", title: "1 · Unplanned outage near Albury-Wodonga" },
  { type: "planned_outage_ahead", title: "2 · Planned outage ahead, Yass → Goulburn" },
  { type: "connectivity_loss_no_outage", title: "3 · Unexplained connectivity loss, Mittagong" },
  { type: "route_deviation", title: "4 · Route deviation approaching Sydney" },
];

// Every leg is created lazily, only once the truck's simulated position actually
// warrants it -- never the instant some earlier gate clears. Fix 2026-11-20 (legs 3/4):
// they used to both be created together the moment the reroute was approved, so
// route-deviation could appear before the truck had even reached the connectivity-loss
// point, or before a human had been asked to dispatch a technician for it. Fix
// 2026-11-21 (leg 2): the planned outage used to fire at trip origin ("foreseeable in
// advance") -- per user feedback it should instead surface only once the truck has just
// cleared the unplanned outage, so it now uses `afterLegExit` instead of its own km.
// `requiresRerouted: true` means the backend additionally refuses to create it before the
// reroute action is `executed` -- the truck physically can't be past Yass without having
// gone through that decision.
const LAZY_LEGS = [
  { type: "unplanned_outage_transit", kmField: "enter_km", requiresRerouted: false },
  { type: "planned_outage_ahead", afterLegExit: "unplanned_outage_transit", requiresRerouted: false },
  { type: "connectivity_loss_no_outage", kmField: "at_km", requiresRerouted: true },
  // Route deviation additionally needs leg 3's technician-dispatch decision to have
  // actually been SETTLED, not merely still pending (user feedback 2026-11-24: "should not
  // appear until pending action for 3rd is executed"; widened 2026-11-28 to also accept a
  // rejected dispatch, not only an approved one -- see the effect below) --
  // `requiresLegExecuted` checks that leg's dispatch_technician action status directly,
  // below. It also uses no
  // lookahead lead at all (`leadKm: 0`, overriding LEG_LEAD_KM): this journey's own km
  // markers put leg 3's at_km (670) exactly LEG_LEAD_KM (60) before leg 4's at_km (730), so
  // the shared 60km lookahead window was creating leg 4's card the instant the truck
  // reached leg 3's OWN pause point -- before leg 3 had even been decided, and well before
  // the truck had actually reached km 730 on the map. leadKm:0 means this card is only
  // created once currentKm has actually reached leg 4's own point, not ahead of it.
  { type: "route_deviation", kmField: "at_km", requiresRerouted: true, requiresLegExecuted: "connectivity_loss_no_outage", leadKm: 0 },
];
// How close the truck needs to be before a kmField-based lazy leg fires -- bumped from 20
// to 60 (user feedback, 2026-11-23: "the event does not show up below the map in time when
// truck has 'Paused -- awaiting technician-dispatch decision below'"). Root cause: legs 3/4
// also gate on `requiresRerouted`, so their lead window only starts counting once the
// reroute is actually approved, not simply "within LEG_LEAD_KM of the threshold" -- at this
// journey's pacing (KM_PER_SECOND * speedMultiplier), 20km of lead was only ~1-2 real
// seconds, often not enough for the trigger_leg API round-trip + re-render to finish before
// the animation reached the pause point. 60km gives a few more seconds of real margin.
const LEG_LEAD_KM = 60;

const KM_PER_SECOND = 8; // pure demo pacing -- not derived from the journey's speed_kmh,
// which only drives the backend's ETA-vs-tolerance math (journey_engine.py), not how fast
// this page's animation plays. Scripted replay with play/pause/speed, not real-time pacing.

const DEFAULT_SPEED_MULTIPLIER = 4; // 4x (user feedback, 2026-11-21 -- was 2x before that).

function interpolatePosition(points, km) {
  if (!points || !points.length) return null;
  if (km <= points[0].km) return [points[0].lat, points[0].lon];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    if (km <= b.km) {
      const t = b.km === a.km ? 0 : (km - a.km) / (b.km - a.km);
      return [a.lat + (b.lat - a.lat) * t, a.lon + (b.lon - a.lon) * t];
    }
  }
  const last = points[points.length - 1];
  return [last.lat, last.lon];
}

function buildActivePath(route, detourRoute, rerouted) {
  if (!rerouted || !detourRoute?.length) return route;
  const detourStartKm = detourRoute[0].km;
  const detourEndKm = detourRoute[detourRoute.length - 1].km;
  const before = route.filter((p) => p.km < detourStartKm);
  const after = route.filter((p) => p.km > detourEndKm);
  return [...before, ...detourRoute, ...after];
}

export default function JourneyPage({ onSelectIncident, active, resetToken, onBack, onChanged }) {
  const [journeyName, setJourneyName] = useState(null);
  const [journeyInfo, setJourneyInfo] = useState(null); // start_journey response (route/legs/leg-2 incident)
  const [extraIncidents, setExtraIncidents] = useState([]); // all lazily-triggered legs (1, 3, 4)
  const [loading, setLoading] = useState(false);
  const [currentKm, setCurrentKm] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState(DEFAULT_SPEED_MULTIPLIER);
  // true when the animation auto-paused at a decision point (reroute or technician-dispatch)
  // rather than because the user clicked Pause -- drives the auto-resume effect below.
  const [pausedForDecision, setPausedForDecision] = useState(false);

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const staticLayerRef = useRef(null);
  const truckMarkerRef = useRef(null);
  const traveledLineRef = useRef(null);
  const rafRef = useRef(null);
  const lastTsRef = useRef(null);
  const triggeringRef = useRef(new Set()); // leg types currently mid-request, to avoid double-firing

  // Rehydrates from the backend's already-persisted progress on mount -- fix 2026-11-21:
  // all of this page's state used to live only in React component state, so a hard page
  // refresh (which wipes it) made an in-progress journey look like it had vanished, even
  // though the backend's incidents/actions were completely untouched. `getJourneyStatus`
  // returns whichever lazy legs already exist regardless of simulated truck position; the
  // truck's on-screen position (`currentKm`) is separately restored from localStorage,
  // since the backend has no notion of "where the animation currently is" at all.
  // Guards the persist-write effect below until rehydration has actually run. Fix
  // 2026-11-21: `setJourneyName(name)` commits its own render with `journeyName` now set
  // but `currentKm` still at its initial 0 (the async rehydrate hadn't reached
  // `setCurrentKm(savedKm)` yet) -- the persist effect saw that render, matched its
  // `[currentKm, journeyName]` deps, and wrote "0" into localStorage, clobbering the saved
  // progress a few lines below *before* this same mount callback read it back out. Net
  // effect: the saved km was wiped on every single reload, so Fleet Pulse always came back
  // at the start of the route no matter how far the truck had gotten.
  const hydratedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    api.listJourneys().then(async (r) => {
      const name = r.journeys[0] || null;
      if (cancelled) return;
      setJourneyName(name);
      if (!name) {
        hydratedRef.current = true;
        return;
      }
      const status = await api.getJourneyStatus(name);
      if (cancelled) return;
      if (!status.incidents?.length) {
        hydratedRef.current = true;
        return;
      }
      const r1 = await api.startJourney(name);
      if (cancelled) return;
      setJourneyInfo(r1);
      setExtraIncidents(status.incidents);
      let savedKm = 0;
      try {
        savedKm = Number(localStorage.getItem(`continuum:journey:${name}:km`)) || 0;
      } catch {
        // private-browsing/blocked storage -- fall back to 0, not worth surfacing
      }
      hydratedRef.current = true;
      setCurrentKm(savedKm);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persists the truck's simulated position so it survives a page refresh too (see above)
  // -- the backend only knows which legs have been triggered, not where the animation is.
  useEffect(() => {
    if (!journeyName || !hydratedRef.current) return;
    try {
      localStorage.setItem(`continuum:journey:${journeyName}:km`, String(currentKm));
    } catch {
      // ignore -- see try/catch above
    }
  }, [currentKm, journeyName]);

  const incidentForLeg = useCallback(
    (legType) => {
      const fromPhase1 = journeyInfo?.incidents?.find((i) => i.evidence?.leg === legType);
      const fromExtra = extraIncidents.find((i) => i.evidence?.leg === legType);
      return fromPhase1 || fromExtra || null;
    },
    [journeyInfo, extraIncidents]
  );

  const rerouteIncident = incidentForLeg("planned_outage_ahead");
  const rerouteAction = rerouteIncident?.actions?.find((a) => a.action_type === "reroute");
  const rerouted = rerouteAction?.status === "executed";
  // DECIDED (either way), separate from `rerouted` (2026-11-28 feedback: "model all
  // options for each of 4 events because user can click on anything while trying") --
  // `rerouted` alone drives the detour POLYLINE (no detour if rejected), but gating legs
  // 3/4 on it specifically meant clicking "Reject" here silently stalled the whole rest of
  // the journey with no further scripted path, same backend gate relaxed in
  // journey_engine.trigger_leg. A rejection is a settled decision, not an unresolved one --
  // the truck just continues on the original route instead of the detour.
  const rerouteDecisionMade = rerouteAction?.status === "executed" || rerouteAction?.status === "rejected";

  // The unplanned leg's reroute decision (2026-11-21 feature) is a genuine two-way choice
  // -- Reroute or Ignore -- informed by the outage's own ETR, unlike the planned leg's
  // approve-only path. Both Approve AND Reject are fully scripted continuations here (no
  // "not modeled further" dead end), so either one settles the decision and lets the truck
  // move again; there's no separate detour geometry for this short zone either way, so
  // `rerouted` above (which drives the detour polyline) intentionally doesn't include it.
  const unplannedRerouteIncident = incidentForLeg("unplanned_outage_transit");
  const unplannedRerouteAction = unplannedRerouteIncident?.actions?.find((a) => a.action_type === "reroute");
  const unplannedDecisionMade = unplannedRerouteAction?.status === "executed" || unplannedRerouteAction?.status === "rejected";

  // The device-fault leg lands as insufficient-evidence/hold-for-review with no action of
  // its own -- nothing is actually waiting on a human until "Request technician dispatch"
  // is clicked (see action_executor.request_technician_dispatch). The animation pauses at
  // that leg's point until the resulting dispatch_technician action is actually *settled*
  // (Approved or Rejected) -- user feedback 2026-11-21: merely requesting a dispatch isn't
  // a decision yet, the truck shouldn't move again until a human has actually said yes or
  // no (unlike the reroute's reject branch, a rejected dispatch has no further scripted
  // dependency on it, so there's no reason to keep the journey stuck either way).
  const faultIncident = incidentForLeg("connectivity_loss_no_outage");
  const faultDispatchAction = faultIncident?.actions?.find((a) => a.action_type === "dispatch_technician");
  const faultDecisionMade = faultDispatchAction?.status === "executed" || faultDispatchAction?.status === "rejected";

  // Re-fetches from the backend -- idempotent on both start_journey and trigger_leg, so
  // this is just "give me the current truth" rather than something that needs careful
  // local state surgery after an Approve/Reject/dispatch-request click. Lazily-triggered
  // legs (1, 3, 4) live in extraIncidents, not journeyInfo -- start_journey only ever
  // creates/returns the leg-2 incident, so any already-triggered lazy leg needs its own
  // re-fetch to pick up a new action (e.g. a just-requested technician dispatch).
  const refresh = useCallback(async () => {
    if (!journeyName) return;
    const r1 = await api.startJourney(journeyName);
    setJourneyInfo(r1);
    const legTypes = [...new Set(extraIncidents.map((i) => i.evidence?.leg).filter(Boolean))];
    if (legTypes.length) {
      const updated = await Promise.all(
        legTypes.map((t) => api.triggerJourneyLeg(journeyName, t).then((r) => r.incidents?.[0]))
      );
      setExtraIncidents(updated.filter(Boolean));
    }
    // 2026-11-28 bug report: "Action Register logs new actions which are cleared from
    // simulation [but] Menu item status for Dot is not automatically updated" -- this
    // refresh only ever re-fetched JourneyPage's OWN local journey/incident state, never
    // App.jsx's top-level `incidents` (the only thing the sidebar's pending-action dot and
    // Alerts dot are computed from), which otherwise only re-fetches on a tab switch. Every
    // approve/reject inside Fleet Pulse now also refreshes that top-level state in the same
    // beat, not just its own local view of it.
    onChanged?.();
  }, [journeyName, extraIncidents, onChanged]);

  async function handleStart() {
    setLoading(true);
    try {
      setExtraIncidents([]);
      await refresh();
      setCurrentKm(0);
      // Don't autoplay -- land paused so the map/route/zones are visible first and the
      // user explicitly starts the animation with Play.
      setPlaying(false);
      setPausedForDecision(false);
    } finally {
      setLoading(false);
    }
  }

  const unplannedPauseKm = journeyInfo?.legs?.find((l) => l.type === "unplanned_outage_transit")?.enter_km ?? null;
  const pauseKm = journeyInfo?.legs?.find((l) => l.type === "planned_outage_ahead")?.enter_km ?? null;
  const faultPauseKm = journeyInfo?.legs?.find((l) => l.type === "connectivity_loss_no_outage")?.at_km ?? null;
  const activePath = journeyInfo ? buildActivePath(journeyInfo.route, journeyInfo.detour_route, rerouted) : [];
  const maxKm = activePath.length ? activePath[activePath.length - 1].km : 0;

  // Fires each lazy leg once the truck's simulated position actually warrants it --
  // separate from the render-time `incidentForLeg` lookup since this needs to make a real
  // API call as a side effect of currentKm changing. A `kmField` leg fires once the truck
  // is within its lead distance (`leadKm`, defaulting to LEG_LEAD_KM) of its own threshold;
  // an `afterLegExit` leg (the planned outage) instead fires immediately once the
  // referenced leg's incident exists AND the truck has passed that leg's exit_km -- "just
  // cleared it", not "almost at its own point". A `requiresRerouted` leg is skipped until
  // the reroute DECISION has been made, matching the backend's own gate
  // (journey_engine.trigger_leg) -- belt-and-suspenders, since currentKm can't naturally
  // reach a reactive leg's point before then anyway (the animation pauses at the reroute
  // decision point first). A `requiresLegExecuted` leg additionally needs the NAMED leg's
  // own dispatch_technician action to already be SETTLED -- approved ("executed") or
  // rejected -- not merely still pending.
  //
  // Previously required "executed" specifically (2026-11-24 feedback: "should not appear
  // until pending action for 3rd is executed"), which quietly meant clicking "Don't
  // dispatch" for leg 3 left leg 4 permanently unreachable -- the same class of dead end
  // as the planned-outage reroute's reject branch, flagged again 2026-11-28 ("Not
  // dispatching technician for 3rd event still does not trigger 4th event"). A rejected
  // dispatch is just as real and settled a decision as an approved one -- the truck keeps
  // driving either way, so leg 4 should too.
  useEffect(() => {
    if (!journeyInfo) return;
    for (const { type, kmField, afterLegExit, requiresRerouted, requiresLegExecuted, leadKm } of LAZY_LEGS) {
      if (triggeringRef.current.has(type)) continue;
      if (incidentForLeg(type)) continue;
      if (requiresRerouted && !rerouteDecisionMade) continue;
      if (requiresLegExecuted) {
        const depIncident = incidentForLeg(requiresLegExecuted);
        const depAction = depIncident?.actions?.find((a) => a.action_type === "dispatch_technician");
        if (depAction?.status !== "executed" && depAction?.status !== "rejected") continue;
      }
      if (afterLegExit) {
        const depLeg = journeyInfo.legs.find((l) => l.type === afterLegExit);
        if (!depLeg || currentKm < depLeg.exit_km) continue;
        if (!incidentForLeg(afterLegExit)) continue;
      } else {
        const leg = journeyInfo.legs.find((l) => l.type === type);
        const lead = leadKm ?? LEG_LEAD_KM;
        if (!leg || currentKm < leg[kmField] - lead) continue;
      }
      triggeringRef.current.add(type);
      api.triggerJourneyLeg(journeyName, type)
        .then((r) => {
          setExtraIncidents((prev) => [...prev, ...(r.incidents || [])]);
          // Same top-level-state gap as `refresh()` above -- a lazily-triggered leg (3, 4)
          // creates a brand-new incident/action entirely outside that function, so without
          // this the sidebar dot wouldn't reflect it until a tab switch either.
          onChanged?.();
        })
        .finally(() => { triggeringRef.current.delete(type); });
    }
  }, [currentKm, journeyInfo, journeyName, incidentForLeg, rerouteDecisionMade, onChanged]);

  // Animation loop: a simulated clock, not real elapsed time (see KM_PER_SECOND) --
  // auto-pauses exactly at the reroute decision point until it's resolved.
  useEffect(() => {
    if (!playing || !activePath.length) return;
    function tick(ts) {
      if (lastTsRef.current == null) lastTsRef.current = ts;
      const dtSeconds = (ts - lastTsRef.current) / 1000;
      lastTsRef.current = ts;
      setCurrentKm((km) => {
        let next = km + KM_PER_SECOND * speedMultiplier * dtSeconds;
        // Ordered by ascending km -- the earliest unresolved decision point always wins,
        // since each is a separate `if` (not else-if) but a tiny per-frame step can only
        // realistically cross one threshold at a time.
        if (!unplannedDecisionMade && unplannedPauseKm != null && next >= unplannedPauseKm) {
          next = unplannedPauseKm;
          setPlaying(false);
          setPausedForDecision(true);
        }
        if (!rerouteDecisionMade && pauseKm != null && next >= pauseKm) {
          next = pauseKm;
          setPlaying(false);
          setPausedForDecision(true);
        }
        if (!faultDecisionMade && faultPauseKm != null && next >= faultPauseKm) {
          next = faultPauseKm;
          setPlaying(false);
          setPausedForDecision(true);
        }
        if (next >= maxKm) {
          next = maxKm;
          setPlaying(false);
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    }
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastTsRef.current = null;
    };
  }, [playing, speedMultiplier, activePath.length, unplannedPauseKm, pauseKm, faultPauseKm, unplannedDecisionMade, rerouteDecisionMade, faultDecisionMade, maxKm]);

  // Auto-resumes the animation once whatever it was paused for gets actually *settled* by
  // a human -- Approve/Reject on the unplanned leg's reroute-or-ignore choice,
  // Approve/Reject on the planned leg's reroute, or Approve/Reject on the
  // technician-dispatch request (user feedback 2026-11-21: resuming right after merely
  // clicking "Request technician dispatch" was wrong -- that's raising the request, not
  // deciding it; the truck should wait for the real decision). No need to click Play again
  // either way.
  //
  // Was `rerouted` (executed-only) here, meaning a REJECTED planned-leg reroute never
  // resumed the animation at all -- the truck sat frozen at that km forever, re-clamped
  // back to `pauseKm` every single frame by the tick() check above (also fixed, same
  // condition). 2026-11-28 bug report ("Ignore on Planned Outage reroute still gives
  // error... [and separately] Not dispatching technician for 3rd event still does not
  // trigger 4th event") traced back to exactly this: `trigger_leg`'s own gate and the
  // LAZY_LEGS effect were both already fixed to accept a rejected decision, but the journey
  // could never actually REACH leg 3/4's km in the first place, since the clock itself
  // never advanced past leg 2's point after a reject. `rerouteDecisionMade` (settled either
  // way) fixes the root cause, not just its two downstream symptoms.
  useEffect(() => {
    if (!pausedForDecision) return;
    if (unplannedDecisionMade || rerouteDecisionMade || faultDecisionMade) {
      setPausedForDecision(false);
      setPlaying(true);
    }
  }, [pausedForDecision, unplannedDecisionMade, rerouteDecisionMade, faultDecisionMade]);

  // Map setup (once).
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    mapRef.current = L.map(containerRef.current, { scrollWheelZoom: true }).setView([-35.3, 148.5], 6);
    addBaseTileLayer(mapRef.current);
    staticLayerRef.current = L.layerGroup().addTo(mapRef.current);
    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  // App.jsx now keeps this page mounted (hidden via CSS, not unmounted) when the user
  // navigates to another tab and back -- fix 2026-11-21: it used to be conditionally
  // rendered (`{page === "journey" && <JourneyPage />}`), so switching away and back (e.g.
  // following the new "View full details" link to Diagnostics) threw away all journey
  // state and made it look like the events had vanished after the journey finished. Being
  // hidden via `display:none` means Leaflet sized the map against a zero-size container,
  // so re-fit it whenever this page becomes the visible one again.
  useEffect(() => {
    if (!active || !mapRef.current) return;
    mapRef.current.invalidateSize();
    if (journeyInfo) {
      const bounds = L.polyline(journeyInfo.route.map((p) => [p.lat, p.lon])).getBounds();
      mapRef.current.fitBounds(bounds, { padding: [20, 20] });
    }
  }, [active, journeyInfo]);

  // Re-syncs with the backend whenever this tab becomes the visible one. Fix 2026-11-21:
  // this page keeps its own copy of the journey's incidents/actions (journeyInfo /
  // extraIncidents) instead of sharing App.jsx's global incidents list, so a decision made
  // elsewhere -- e.g. rejecting the reroute from Action Register -- never reached this
  // page's state. The truck's on-screen position silently went stale (still showing the
  // pre-decision spot) and the auto-resume effect never fired because its
  // unplannedDecisionMade/rerouted/faultDecisionMade checks were still reading the old,
  // pending status, so there was nothing left to click to make it move again -- not even
  // Restart, which only resets currentKm, not the (stale) decision state gating playback.
  // Keyed only on `active` (not on refresh/journeyInfo) so this fires once per tab-switch,
  // not every time refresh() itself produces a new object.
  useEffect(() => {
    // Fix 2026-11-21 (found while building the recording automation): `refresh()` calls
    // `api.startJourney()` unconditionally, which always returns a valid route/legs
    // response regardless of whether anything has actually been triggered yet -- so this
    // effect was silently setting journeyInfo (and hiding the "Start Journey" button in
    // favor of Play/Restart) just from VISITING the tab, even on a freshly-reset journey
    // with zero incidents. Gating on `journeyInfo` already being set makes this strictly
    // a re-sync of an ALREADY-started journey (the bug this effect actually exists to fix,
    // see above) -- not an implicit auto-start.
    if (!active || !journeyInfo) return;
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Static layer: full route, outage zones, detour, and point-events -- redrawn only when
  // the journey data or phase-2/reroute state changes, not on every animation frame.
  useEffect(() => {
    if (!mapRef.current || !journeyInfo) return;
    staticLayerRef.current.clearLayers();

    L.polyline(journeyInfo.route.map((p) => [p.lat, p.lon]), {
      color: "#9ca3af", weight: 3, dashArray: "4 6", opacity: 0.8,
    }).addTo(staticLayerRef.current);

    for (const leg of journeyInfo.legs) {
      if (leg.outage_area) {
        const incident = incidentForLeg(leg.type);
        const color = incident ? CLASSIFICATION_COLOR[incident.classification] || "#9ca3af" : "#9ca3af";
        L.circle([leg.outage_area.lat, leg.outage_area.lon], {
          radius: leg.outage_area.radius_m, color, fillColor: color, fillOpacity: 0.12, weight: 1.5,
        }).bindTooltip(leg.label, { sticky: true }).addTo(staticLayerRef.current);
      }
      if (leg.at_km != null) {
        const pos = interpolatePosition(journeyInfo.route, leg.at_km);
        const incident = incidentForLeg(leg.type);
        const color = incident ? CLASSIFICATION_COLOR[incident.classification] || "#6b7280" : "#6b7280";
        if (pos) {
          L.circleMarker(pos, { radius: 7, color, fillColor: color, fillOpacity: 0.85, weight: 2 })
            .bindTooltip(leg.label, { sticky: true })
            .addTo(staticLayerRef.current);
        }
      }
    }

    if (rerouted && journeyInfo.detour_route?.length) {
      L.polyline(journeyInfo.detour_route.map((p) => [p.lat, p.lon]), {
        color: "#2563eb", weight: 3, dashArray: "2 6",
      }).bindTooltip("Approved detour", { sticky: true }).addTo(staticLayerRef.current);
    }

    const bounds = L.polyline(journeyInfo.route.map((p) => [p.lat, p.lon])).getBounds();
    mapRef.current.fitBounds(bounds, { padding: [20, 20] });
  }, [journeyInfo, rerouted, incidentForLeg]);

  // Truck marker + traveled line: updated every frame, kept separate from the static
  // layer above so a 60fps animation doesn't redraw the whole route/zones each tick.
  useEffect(() => {
    if (!mapRef.current || !activePath.length) return;
    const traveled = activePath.filter((p) => p.km <= currentKm).map((p) => [p.lat, p.lon]);
    const pos = interpolatePosition(activePath, currentKm);
    if (pos) traveled.push(pos);

    if (traveledLineRef.current) mapRef.current.removeLayer(traveledLineRef.current);
    traveledLineRef.current = L.polyline(traveled, { color: "#0d9488", weight: 4 }).addTo(mapRef.current);

    const atAPause =
      (!unplannedDecisionMade && unplannedPauseKm != null && currentKm >= unplannedPauseKm) ||
      (!rerouteDecisionMade && pauseKm != null && currentKm >= pauseKm) ||
      (!faultDecisionMade && faultPauseKm != null && currentKm >= faultPauseKm);
    const truckColor = atAPause ? "#b91c1c" : "#0d9488";
    if (pos) {
      if (!truckMarkerRef.current) {
        truckMarkerRef.current = L.marker(pos, { icon: deviceDivIcon("truck", truckColor, "healthy") }).addTo(mapRef.current);
      } else {
        truckMarkerRef.current.setLatLng(pos);
        truckMarkerRef.current.setIcon(deviceDivIcon("truck", truckColor, "healthy"));
      }
    }
  }, [currentKm, activePath, unplannedDecisionMade, unplannedPauseKm, rerouteDecisionMade, pauseKm, faultDecisionMade, faultPauseKm]);

  // Pushes the truck's current simulated position to the backend so it stops being
  // frozen at whichever leg's km-marker last triggered an incident (fix 2026-11-21 --
  // see journey_engine.update_position's docstring: Device.last_known_lat/lon used to be
  // written only from _create_transit_incident/_create_reactive_incident, once per leg, so
  // between legs Fleet Pulse kept animating the truck further down the route while the
  // Dashboard map stayed stuck at the previous leg's point). Rounds to the nearest km and
  // skips repeats so this fires a handful of times per leg, not once per animation frame.
  const lastPushedKmRef = useRef(null);
  useEffect(() => {
    if (!journeyName || !activePath.length) return;
    const roundedKm = Math.round(currentKm);
    if (lastPushedKmRef.current === roundedKm) return;
    lastPushedKmRef.current = roundedKm;
    const pos = interpolatePosition(activePath, currentKm);
    if (!pos) return;
    api.updateJourneyPosition(journeyName, pos[0], pos[1]).catch(() => {
      // best-effort -- a missed position ping isn't worth surfacing to the user
    });
  }, [currentKm, activePath, journeyName]);

  // Clears this page's own journey state on a real "Reset demo data" click (App.jsx bumps
  // `resetToken` specifically for that, never for an ordinary scenario run). Fix
  // 2026-11-21: Fleet Pulse keeps journeyInfo/extraIncidents/currentKm entirely in its own
  // React state plus a localStorage-persisted km, none of which the backend reset (which
  // wipes incidents/actions and the device's last-known location) has any way to reach --
  // so the page kept showing the pre-reset truck position and leg cards untouched. This
  // returns it to the pre-"Start Journey" state, matching what the backend now actually
  // holds, rather than re-triggering legs against stale local state. Compares against a
  // ref (not a plain `useEffect(..., [resetToken])` with no guard) so the very first
  // render -- where `resetToken` is already whatever value it starts at -- doesn't also
  // wipe a journey the user never asked to reset.
  const resetTokenRef = useRef(resetToken);
  useEffect(() => {
    if (resetToken === resetTokenRef.current) return;
    resetTokenRef.current = resetToken;
    setPlaying(false);
    setPausedForDecision(false);
    setJourneyInfo(null);
    setExtraIncidents([]);
    setCurrentKm(0);
    lastPushedKmRef.current = null;
    triggeringRef.current.clear();
    if (journeyName) {
      try {
        localStorage.removeItem(`continuum:journey:${journeyName}:km`);
      } catch {
        // ignore -- see other try/catch blocks above
      }
    }
  }, [resetToken, journeyName]);

  const atUnplannedDecision = !unplannedDecisionMade && unplannedPauseKm != null && currentKm >= unplannedPauseKm && journeyInfo;
  const atRerouteDecision = !rerouteDecisionMade && pauseKm != null && currentKm >= pauseKm && journeyInfo;
  const atTechnicianDecision = !faultDecisionMade && faultPauseKm != null && currentKm >= faultPauseKm && journeyInfo;
  const atDecisionPoint = atUnplannedDecision || atRerouteDecision || atTechnicianDecision;

  return (
    <div>
      {onBack && (
        <button className="btn" style={{ fontSize: 12, padding: "2px 8px", marginBottom: 10 }} onClick={onBack}>
          ← Back to Simulators
        </button>
      )}
      <p style={{ color: "#6b7280", fontSize: 13, margin: "0 0 8px" }}>
        A single refrigerated truck carrying essential medical supply in cold storage,
        Melbourne → Sydney, tracked live via Telstra CAMARA. Because the cargo can't take a
        connectivity gap it doesn't need, every decision on this run weighs that cost explicitly —
        suspending the SIM to contain a possible theft is not free here, it also cuts off the
        ability to track and recover the shipment if the evidence turns out to be a false alarm.
        This is a scripted replay (play/pause/speed, not real elapsed time) of a richer sequence
        than the 8 discrete scenarios: a predicted-ETA amber/red transit-risk check, a proactive
        reroute approval, a genuine reactive incident, and a route-deviation flag — the full
        journey is listed below regardless of where the animation currently is.
      </p>

      {!journeyInfo && (
        <button className="btn" onClick={handleStart} disabled={loading || !journeyName} style={{ marginBottom: 8 }}>
          {loading ? "Starting…" : "Start Journey"}
        </button>
      )}

      {journeyInfo && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
          <button className="btn" onClick={() => setPlaying((p) => !p)} disabled={currentKm >= maxKm || atDecisionPoint}>
            {playing ? "Pause" : "Play"}
          </button>
          <button className="btn" onClick={() => { setCurrentKm(0); setPlaying(false); setPausedForDecision(false); }}>
            Restart animation
          </button>
          <label style={{ fontSize: 12, color: "#6b7280" }}>
            Speed:{" "}
            <select value={speedMultiplier} onChange={(e) => setSpeedMultiplier(Number(e.target.value))}>
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
              <option value={4}>4×</option>
              <option value={8}>8×</option>
            </select>
          </label>
          <span style={{ fontSize: 12, color: "#6b7280" }}>
            {Math.round(currentKm)} / {Math.round(maxKm)} km
          </span>
          {atUnplannedDecision && (
            <span style={{ fontSize: 12, color: "var(--red)", fontWeight: 700 }}>
              Paused — awaiting reroute-or-ignore decision below
            </span>
          )}
          {!atUnplannedDecision && atRerouteDecision && (
            <span style={{ fontSize: 12, color: "var(--red)", fontWeight: 700 }}>
              Paused — awaiting reroute decision below
            </span>
          )}
          {!atUnplannedDecision && !atRerouteDecision && atTechnicianDecision && (
            <span style={{ fontSize: 12, color: "var(--red)", fontWeight: 700 }}>
              Paused — awaiting technician-dispatch decision below
            </span>
          )}
        </div>
      )}

      {/* Map and the event list sit side by side (2026-11-24: "use full wide screen ...
          the events should be on right of the map ... increase the size of the map"),
          instead of the map stacked above a full-width event list. The map div is always
          mounted (not conditional on journeyInfo) -- the map-creation effect below runs
          once on first mount and needs containerRef attached then, not later once a
          journey exists. A previous version only rendered this div after Start was
          clicked, so the Leaflet map was never actually created (finding: "animation is
          not visible", 2026-11-20). */}
      <div className="split-layout">
        <div className="split-main">
          <div ref={containerRef} style={{ height: 560, borderRadius: 10, border: "1px solid var(--border)" }} />
        </div>

        <div className="split-side">
          {journeyInfo && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {/* Most-recently-reached event first, so the thing that just happened is always
                  at the top rather than buried under earlier legs (user feedback, 2026-11-20).
                  Legs not yet reached keep their natural route order at the bottom. */}
              {[...LEG_ORDER]
                .map((entry) => ({ ...entry, leg: journeyInfo.legs.find((l) => l.type === entry.type), incident: incidentForLeg(entry.type) }))
                .sort((a, b) => {
                  if (!!a.incident !== !!b.incident) return a.incident ? -1 : 1;
                  if (!a.incident) return journeyInfo.legs.indexOf(a.leg) - journeyInfo.legs.indexOf(b.leg);
                  const kmA = a.leg?.enter_km ?? a.leg?.at_km ?? 0;
                  const kmB = b.leg?.enter_km ?? b.leg?.at_km ?? 0;
                  return kmB - kmA;
                })
                .map(({ type, title, leg, incident }) => {
                return (
                  <div key={type}>
                    <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>{title}</div>
                    {incident ? (
                      <JourneySummaryCard incident={incident} onChanged={refresh} onViewDetails={onSelectIncident} />
                    ) : (
                      <p style={{ margin: 0, fontSize: 13, color: "#6b7280" }}>
                        {type === "connectivity_loss_no_outage" || type === "route_deviation"
                          ? "Not reached yet — depends on the reroute decision above."
                          : "Not reached yet."}
                        {" "}{leg?.label}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
