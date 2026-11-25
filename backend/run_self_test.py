"""Standalone self-test: runs all 7 demo scenarios against a throwaway DB
and asserts per-device classification/action outcomes, plus a dedicated
idempotency re-run check, so the pipeline can be sanity-checked without
starting the API server.

A prior version only checked a scenario-level "top level" classification,
had no EXPECTED entry for scenario 5, and never exercised the idempotency
guard at all (it's keyed on a value that's unique per run, so it could
never fire) -- Opus review findings H4/M10. This version asserts per-ICCID
outcomes and explicitly re-runs a scenario to prove the guard works.
"""
import os
import sys

os.environ["DB_PATH"] = "self_test.db"
if os.path.exists("self_test.db"):
    os.remove("self_test.db")

sys.path.insert(0, os.path.dirname(__file__))

from app.db import init_db, Incident, Action, Device, get_session  # noqa: E402
from app.seed_data import seed_devices  # noqa: E402
from app import scenario_player, action_executor, journey_engine  # noqa: E402

init_db()
seed_devices()

# Per-device expectations: (classification, min_corroboration_or_None, expected_action_type, expected_action_status)
EXPECTED_DEVICE = {
    "scenario_1_melbourne_planned_maintenance": {
        "ICCID-MEL-0001": ("outage-caused", None, "suppress", "executed"),
    },
    "scenario_2_port_botany_spoofing": {
        # suspend_sim always requires explicit human approval now (§15.3 policy update,
        # Copilot review 2026-11-19, finding #3) -- it never auto-executes, even at
        # corroboration=2 on a standard asset.
        "ICCID-PBY-0002": ("location-identity-inconsistency", 2, "suspend_sim", "pending-approval"),
    },
    "scenario_3_fremantle_hardware_fault": {
        "ICCID-FRE-0003": ("device-fault", None, "dispatch_technician", "executed"),
        # Same symptoms, mobile asset: position-overlap can't corroborate "stationary" for
        # something expected to move, so the score lands below the device-fault threshold
        # on P+O_inv alone -- correctly less confident, not blindly dispatched.
        "ICCID-FRE-0010": ("insufficient-evidence", None, "hold_for_review", "executed"),
    },
    "scenario_5_conflicting_signals": {
        # Both now land on pending-approval -- the standard/safety-critical distinction still
        # shows up in the reason string (safety-critical asset exception is one of several
        # reasons listed), but suspend_sim itself is approval-gated for every asset tier.
        "ICCID-FRE-0003": ("location-identity-inconsistency", 2, "suspend_sim", "pending-approval"),
        "ICCID-RNSW-0005": ("location-identity-inconsistency", 2, "suspend_sim", "pending-approval"),
    },
    "scenario_6_anomalous_usage": {
        "ICCID-MEL-0001": ("anomalous-usage", None, "hold_for_review", "executed"),
    },
    "scenario_7_insufficient_evidence": {
        "ICCID-FRE-0003": ("insufficient-evidence", None, "hold_for_review", "executed"),
    },
}
EXPECTED_PARENT = {
    "scenario_4_regional_nsw_mass_outage": ("outage-caused", "contingency_escalation", "executed"),
}

all_ok = True


def check(label, actual, expected):
    global all_ok
    ok = actual == expected
    all_ok = all_ok and ok
    print(f"  {'OK' if ok else 'MISMATCH'}: {label} expected={expected} actual={actual}")


for name in scenario_player.list_scenarios():
    print(f"\n=== {name} ===")
    result = scenario_player.run_scenario(name)
    session = get_session()
    try:
        ids = result["device_incident_ids"] + result["parent_incident_ids"]
        by_iccid = {}
        for iid in ids:
            incident = session.get(Incident, iid)
            tag = "PARENT" if incident.device_iccid is None else incident.device_iccid
            actions = [(a.action_type, a.status) for a in incident.actions]
            print(f"  [{tag}] classification={incident.classification} "
                  f"confidence={incident.confidence_score:.1f} corroboration={incident.corroboration_count} "
                  f"status={incident.status} planned={incident.planned} actions={actions}")
            if incident.device_iccid:
                by_iccid[incident.device_iccid] = (incident, actions)
            elif name in EXPECTED_PARENT:
                exp_cls, exp_action_type, exp_action_status = EXPECTED_PARENT[name]
                check(f"{name} [PARENT] classification", incident.classification, exp_cls)
                actual_action = actions[0] if actions else None
                check(f"{name} [PARENT] action", actual_action, (exp_action_type, exp_action_status))

        for iccid, (exp_cls, exp_min_corr, exp_action_type, exp_action_status) in EXPECTED_DEVICE.get(name, {}).items():
            if iccid not in by_iccid:
                print(f"  MISMATCH: expected device {iccid} not found in results")
                all_ok = False
                continue
            incident, actions = by_iccid[iccid]
            check(f"{name} [{iccid}] classification", incident.classification, exp_cls)
            if exp_min_corr is not None:
                check(f"{name} [{iccid}] corroboration >= {exp_min_corr}",
                      incident.corroboration_count >= exp_min_corr, True)
            matching_action = next((a for a in actions if a[0] == exp_action_type), None)
            check(f"{name} [{iccid}] action", matching_action, (exp_action_type, exp_action_status))

        # --- Auto-resolve persistence check (FR-10 / Opus review M11a) ---
        if name == "scenario_4_regional_nsw_mass_outage":
            all_incidents = [session.get(Incident, iid) for iid in ids]
            for inc in all_incidents:
                tag = "PARENT" if inc.device_iccid is None else inc.device_iccid
                check(f"{name} [{tag}] auto-resolved status", inc.status, "resolved")
                check(f"{name} [{tag}] resolved_by", inc.resolved_by, "auto")
                check(f"{name} [{tag}] downtime_seconds persisted (~5400)",
                      inc.downtime_seconds is not None and 5390 <= inc.downtime_seconds <= 5410, True)
    finally:
        session.close()

# --- Idempotency guard re-run check (spec §15.4, Opus review M10) ---
# suspend_sim is now always pending-approval until a human calls approve_pending (§15.3
# policy update, Copilot review 2026-11-19, finding #3), so the idempotency guard -- which is
# keyed on an already-EXECUTED action within the window -- can only be exercised by actually
# approving once first. Re-running the scenario a second time after that approval should NOT
# fire a second real suspend -- it should recognize the device was already suspended within
# the idempotency window and record duplicate_suppressed.
print("\n=== idempotency re-run: scenario_2_port_botany_spoofing ===")
result1 = scenario_player.run_scenario("scenario_2_port_botany_spoofing")
session = get_session()
try:
    first_incident = session.get(Incident, result1["device_incident_ids"][0])
    pending = next(a for a in first_incident.actions if a.action_type == "suspend_sim" and a.status == "pending-approval")
    action_executor.approve_pending(session, pending.id, "self_test_operator")
finally:
    session.close()

result2 = scenario_player.run_scenario("scenario_2_port_botany_spoofing")
session = get_session()
try:
    second_incident = session.get(Incident, result2["device_incident_ids"][0])
    actions = [(a.action_type, a.status) for a in second_incident.actions]
    print(f"  second-run actions (after approving the first): {actions}")
    check("idempotency re-run action status", actions[0] if actions else None,
          ("suspend_sim", "duplicate_suppressed"))
finally:
    session.close()

# --- M8 scenario-level check: two distinct simultaneous outages must NOT merge ---
print("\n=== scenario_8_distinct_outages (M8 scenario-level check) ===")
result8 = scenario_player.run_scenario("scenario_8_distinct_outages")
session = get_session()
try:
    check("scenario_8 parent incident count", len(result8["parent_incident_ids"]), 2)
    outage_keys = set()
    for pid in result8["parent_incident_ids"]:
        p = session.get(Incident, pid)
        members = session.query(Incident).filter_by(group_incident_id=p.id).all()
        key = p.evidence().get("outage_key")
        outage_keys.add(key)
        print(f"  [PARENT {p.id}] outage_key={key} members={[m.device_iccid for m in members]}")
        check(f"scenario_8 parent {p.id} has exactly 2 members", len(members), 2)
    check("scenario_8 outage_keys are distinct", len(outage_keys), 2)
finally:
    session.close()

# --- Live Journey smoke test (2026-11-20): predictive legs bypass classify(), reactive
# legs reuse it directly -- see journey_engine.py's module docstring. ---
print("\n=== journey_melbourne_sydney ===")
jr = journey_engine.start_journey("journey_melbourne_sydney")
check("journey start_journey creates no incidents", jr["incident_ids"], [])
session = get_session()
try:
    # Planned leg is lazily triggered now too (user feedback 2026-11-21: shouldn't surface
    # until the truck has just cleared the unplanned outage, not at trip origin) -- and
    # can't be triggered before the unplanned leg exists.
    try:
        journey_engine.trigger_leg("journey_melbourne_sydney", "planned_outage_ahead")
        check("journey planned-leg blocked before unplanned leg", "no error raised", "ValueError")
    except ValueError:
        check("journey planned-leg blocked before unplanned leg", True, True)

    # Unplanned leg: 30km through the outage zone at 90km/h is 20min, against this
    # journey's 15-min cold-chain tolerance -- so this is "red" too, same as the planned
    # leg, but with an ETR (Expected Time to Restore) attached (2026-11-21 feature): the
    # outage itself is short, so a human might reasonably reroute OR ignore it. Both
    # choices are real, auditable, first-class paths -- not one stubbed out like the
    # planned leg's reject branch.
    trig = journey_engine.trigger_leg("journey_melbourne_sydney", "unplanned_outage_transit")
    unplanned = session.get(Incident, trig["incident_ids"][0])
    check("journey unplanned-leg classification", unplanned.classification, "outage-transit-red")
    check("journey unplanned-leg has an ETR", unplanned.evidence()["predictive"]["eta_restore_minutes"], 10.0)
    unplanned_reroute_action = next((a for a in unplanned.actions if a.action_type == "reroute"), None)
    check("journey unplanned-leg action (before decision)",
          (unplanned_reroute_action.action_type, unplanned_reroute_action.status) if unplanned_reroute_action else None,
          ("reroute", "pending-approval"))

    # get_progress (2026-11-21, frontend page-refresh fix): reports whichever legs already
    # exist regardless of simulated truck position, so the page can rehydrate after an F5.
    progress = journey_engine.get_progress("journey_melbourne_sydney")
    check("journey get_progress sees the unplanned leg", unplanned.id in progress["incident_ids"], True)

    # Device location sync (2026-11-21 fix): the truck's last_known_lat/lon should move to
    # where THIS leg actually is (Albury-Wodonga, ~km 300), not stay at its Melbourne home
    # depot -- otherwise the Dashboard map and Fleet Pulse disagree about where it is.
    truck = session.get(Device, "ICCID-MELSYD-0011")
    check("journey updates device last_known location", truck.last_known_lat is not None, True)
    check("journey device location near Albury not Melbourne", abs(truck.last_known_lat - (-37.8136)) > 0.5, True)

    # "I would like to select ignore as outage is small duration" -- Reject is a fully
    # supported, scripted continuation here (unlike the planned leg's reject branch): the
    # truck just carries on down the main route, no detour needed for this short zone.
    action_executor.reject_pending(session, unplanned_reroute_action.id, "self_test_operator", "outage is short (ETR 10 min), continuing")
    check("journey unplanned-leg ignored", unplanned_reroute_action.status, "rejected")

    trig2 = journey_engine.trigger_leg("journey_melbourne_sydney", "planned_outage_ahead")
    red = session.get(Incident, trig2["incident_ids"][0])
    check("journey red-leg classification", red.classification, "outage-transit-red")
    reroute_action = next((a for a in red.actions if a.action_type == "reroute"), None)
    check("journey red-leg action (before approval)", (reroute_action.action_type, reroute_action.status) if reroute_action else None,
          ("reroute", "pending-approval"))

    # Continuing before approval should not advance the journey.
    blocked = journey_engine.continue_journey("journey_melbourne_sydney")
    check("journey continue before approval", blocked["status"], "awaiting_approval")

    # Reactive legs can't be triggered before the reroute is approved -- the truck can't
    # physically be past Yass without having gone through that decision.
    try:
        journey_engine.trigger_leg("journey_melbourne_sydney", "connectivity_loss_no_outage")
        check("journey reactive leg blocked before reroute approval", "no error raised", "ValueError")
    except ValueError:
        check("journey reactive leg blocked before reroute approval", True, True)

    action_executor.approve_pending(session, reroute_action.id, "self_test_operator")
finally:
    session.close()

jc = journey_engine.continue_journey("journey_melbourne_sydney")
check("journey continue after approval", jc["status"], "continued")

# Fix 2026-11-20: legs 3/4 used to both be created the instant the reroute was approved --
# so route_deviation could appear before the truck had even reached the earlier
# connectivity-loss point, or before a human had been asked about a technician dispatch.
# Now both are lazily triggered on demand, same as the unplanned-outage leg: nothing
# from continue_journey itself, only once trigger_leg is called for each.
session = get_session()
try:
    all_legs = {i.evidence().get("leg") for i in session.query(Incident).filter_by(scenario="journey_melbourne_sydney").all()}
    check("journey reactive legs not created by continue_journey",
          "connectivity_loss_no_outage" in all_legs or "route_deviation" in all_legs, False)
finally:
    session.close()

fault_trig = journey_engine.trigger_leg("journey_melbourne_sydney", "connectivity_loss_no_outage")
deviation_trig = journey_engine.trigger_leg("journey_melbourne_sydney", "route_deviation")

session = get_session()
try:
    fault = session.get(Incident, fault_trig["incident_ids"][0])
    # Mobile asset: device-fault can't clear its own threshold without stationarity
    # corroboration (§16.9) -- correctly insufficient-evidence/hold_for_review, not an
    # automatic dispatch, same honesty gate as Scenario 3's mobile device.
    check("journey connectivity-loss-leg classification", fault.classification, "insufficient-evidence")
    # "When vehicle has faulted, it should wait for human decision to send technician"
    # (user feedback 2026-11-20): hold_for_review alone has no decision gate, so a human
    # can manually request a dispatch, which lands pending-approval like everything else.
    dispatch_action = action_executor.request_technician_dispatch(session, fault.id, "self_test_operator")
    check("journey manual technician-dispatch request", (dispatch_action.action_type, dispatch_action.status),
          ("dispatch_technician", "pending-approval"))

    deviation = session.get(Incident, deviation_trig["incident_ids"][0])
    check("journey route-deviation-leg classification", deviation.classification, "location-identity-inconsistency")
    suspend_action = next((a for a in deviation.actions if a.action_type == "suspend_sim"), None)
    check("journey route-deviation-leg action", (suspend_action.action_type, suspend_action.status) if suspend_action else None,
          ("suspend_sim", "pending-approval"))
finally:
    session.close()

print("\nALL SCENARIOS OK" if all_ok else "\nSOME SCENARIOS MISMATCHED")
sys.exit(0 if all_ok else 1)
