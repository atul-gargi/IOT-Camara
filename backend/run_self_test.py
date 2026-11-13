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

from app.db import init_db, Incident, Action, get_session  # noqa: E402
from app.seed_data import seed_devices  # noqa: E402
from app import scenario_player  # noqa: E402

init_db()
seed_devices()

# Per-device expectations: (classification, min_corroboration_or_None, expected_action_type, expected_action_status)
EXPECTED_DEVICE = {
    "scenario_1_melbourne_planned_maintenance": {
        "ICCID-MEL-0001": ("outage-caused", None, "suppress", "executed"),
    },
    "scenario_2_port_botany_spoofing": {
        "ICCID-PBY-0002": ("location-spoofed", 2, "suspend_sim", "executed"),
    },
    "scenario_3_fremantle_hardware_fault": {
        "ICCID-FRE-0003": ("device-fault", None, "dispatch_technician", "executed"),
    },
    "scenario_5_conflicting_signals": {
        "ICCID-FRE-0003": ("location-spoofed", 2, "suspend_sim", "executed"),
        "ICCID-RNSW-0005": ("location-spoofed", 2, "suspend_sim", "pending-approval"),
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
# Re-running the fraud scenario should NOT fire a second real suspend -- it should recognize
# the device was already suspended within the idempotency window and record duplicate_suppressed.
print("\n=== idempotency re-run: scenario_2_port_botany_spoofing (second run) ===")
result2 = scenario_player.run_scenario("scenario_2_port_botany_spoofing")
session = get_session()
try:
    second_incident = session.get(Incident, result2["device_incident_ids"][0])
    actions = [(a.action_type, a.status) for a in second_incident.actions]
    print(f"  second-run actions: {actions}")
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

print("\nALL SCENARIOS OK" if all_ok else "\nSOME SCENARIOS MISMATCHED")
sys.exit(0 if all_ok else 1)
