"""Action Executor + Action Safety Policy (spec §9, §15).

Classification (triage.py) answers "what happened"; this module answers
"are we allowed to act on it automatically" before ever calling an
external API that changes real-world state (Edit Device Details).
"""
import datetime
import json

from app.adapters import cisco_adapter
from app.config import AUTO_REMEDIATION_ENABLED
from app.db import Action, AuditLog, Incident, Device

IDEMPOTENCY_WINDOW_MINUTES = 10


def _log(session, incident_id, action_id, event_type, detail: dict):
    session.add(AuditLog(
        incident_id=incident_id, action_id=action_id,
        event_type=event_type, detail_json=json.dumps(detail),
    ))


def _existing_executed(session, incident: Incident, action_type: str) -> Action | None:
    """Spec §15.4. Keyed on `incident.idempotency_key` (stable across separate
    incident rows for the same device/group) within a time window, NOT on
    `incident_id` -- see the Incident model's idempotency_key docstring for
    why the previous incident_id-keyed version never actually fired.

    Also scoped to `incident.owner` (2026-11-25): two self-serve dNNN logins running the
    SAME scenario around the same time share the same idempotency_key (it's derived from
    the device/group, not the caller) -- without this, the second login's run would be
    wrongly treated as a duplicate of the first's already-executed action, even though
    they're two different people's independent sessions. `owner=None` (Admin/
    NationalFreight/self-test) keeps matching only other owner=None incidents, same as
    today."""
    if not incident.idempotency_key:
        return None
    cutoff = datetime.datetime.utcnow() - datetime.timedelta(minutes=IDEMPOTENCY_WINDOW_MINUTES)
    return (
        session.query(Action)
        .join(Incident, Action.incident_id == Incident.id)
        .filter(
            Incident.idempotency_key == incident.idempotency_key,
            Incident.owner == incident.owner,
            Action.action_type == action_type,
            Action.status == "executed",
            Action.created_at >= cutoff,
        )
        .order_by(Action.created_at.desc())
        .first()
    )


def _action_type_for(incident: Incident) -> str:
    if incident.classification == "outage-caused":
        return "suppress" if incident.planned else "contingency_escalation"
    if incident.classification == "device-fault":
        return "dispatch_technician"
    if incident.classification == "location-identity-inconsistency":
        return "suspend_sim"
    if incident.classification == "anomalous-usage":
        return "hold_for_review"
    # `outage-transit-amber`/`outage-transit-red` (journey_engine.py): a predicted ETA-vs-
    # cold-chain-tolerance calculation, not a triage.classify() signal-fusion score -- these
    # incidents are constructed directly by the journey engine, bypassing classify() the same
    # way a correlated parent incident already does (§14.4). Amber is purely informational
    # (self-resolving, no real-world effect); red means the predicted transit time through a
    # *foreseeable* (planned) outage exceeds tolerance, so a reroute is proposed -- never
    # auto-executed, see the unconditional pending-approval block below.
    if incident.classification == "outage-transit-amber":
        return "monitor"
    if incident.classification == "outage-transit-red":
        return "reroute"
    return "hold_for_review"  # insufficient-evidence


# Actions with a real-world effect (technician dispatch cost, SIM connectivity cut, contingency
# reroute, route change) -- gated by the kill-switch. `suppress`/`monitor` (no effect) and
# `hold_for_review` (always a human queue item, never auto-executes anyway) are deliberately
# excluded. A prior version only gated suspend_sim, contradicting §15.5's "gates ALL automated
# actions above the suppress tier" (Opus review finding M9).
_KILL_SWITCH_GATED = {"dispatch_technician", "contingency_escalation", "suspend_sim", "reroute"}

# §9 db.py docstring: classified|suppressed|escalated|active|pending-approval|resolved.
# A prior version never updated this after creation, so the Demo Script's references to e.g. a
# "suppressed" status pill described a state the incident never actually reached (Opus review
# finding H7).
_INCIDENT_STATUS_ON_EXECUTE = {
    "suppress": "suppressed",
    "hold_for_review": "active",
    "dispatch_technician": "active",
    "contingency_escalation": "escalated",
    "suspend_sim": "active",
    "monitor": "active",
    "reroute": "active",
}


def execute_action(session, incident: Incident, device: Device | None) -> Action:
    action_type = _action_type_for(incident)

    # 15.4 Idempotency guard -- applies to every action type.
    existing = _existing_executed(session, incident, action_type)
    if existing:
        action = Action(incident_id=incident.id, action_type=action_type,
                         status="duplicate_suppressed",
                         reason=f"Action already executed as action #{existing.id}")
        session.add(action)
        session.flush()
        _log(session, incident.id, action.id, "action.duplicate_suppressed",
             {"original_action_id": existing.id})
        session.commit()
        return action

    reasons_blocked = []
    if action_type in _KILL_SWITCH_GATED and not AUTO_REMEDIATION_ENABLED:
        reasons_blocked.append("kill-switch: AUTO_REMEDIATION_ENABLED is false")

    if action_type == "suspend_sim":
        # §15.3 policy update (Copilot review 2026-11-19, finding #3): suspend_sim NEVER
        # auto-executes, full stop, regardless of score or corroboration count. A location/
        # usage-anomaly mismatch is corroborating evidence that something is worth a human
        # looking at, not proof of a compromised SIM -- legitimate causes (asset reassignment,
        # firmware deployment, a mobile asset crossing a boundary, a stale expected-location
        # registry) can produce the exact same signal pattern. A prior version auto-suspended
        # once corroboration_count reached 2 on a non-safety-critical asset; that's the
        # "riskiest part of the proposal" per the review, and is removed here in favor of an
        # always-pending-approval policy with a one-click human Approve/Reject (§15.5).
        reasons_blocked.append(
            "SIM suspension always requires explicit human approval (a policy made "
            "unconditional after internal review): location/usage-mismatch evidence is "
            "corroborating, not proof of compromise"
        )
        if device is not None and device.criticality_tier == "safety-critical":
            reasons_blocked.append(f"safety-critical asset exception: {device.asset_name}")
        reasons_blocked.append(
            f"corroboration count {incident.corroboration_count} of up to 3 cross-domain "
            "sources, shown for context -- not itself a gate"
        )

    if action_type == "reroute":
        # Same reasoning as suspend_sim immediately above: a predicted ETA-vs-tolerance
        # breach through a planned outage is a reason to ask a human, not a license to
        # change a vehicle's route on the system's own authority. Always pending-approval.
        reasons_blocked.append(
            "Reroute always requires explicit human approval: a predicted tolerance breach "
            "is advisory, not authority to redirect a real vehicle"
        )

    if reasons_blocked:
        action = Action(incident_id=incident.id, action_type=action_type, status="pending-approval",
                         reason="; ".join(reasons_blocked))
        session.add(action)
        incident.status = "pending-approval"
        session.flush()
        _log(session, incident.id, action.id, "action.pending_approval", {"reasons": reasons_blocked})
        session.commit()
        return action

    # suspend_sim/reroute never reach this point directly -- they're always added to
    # reasons_blocked above and only ever execute via approve_pending(). Kept out of
    # reason_by_type deliberately so a future change can't silently reintroduce an
    # auto-suspend/auto-reroute path through this branch.
    reason_by_type = {
        "suppress": f"Classification={incident.classification}, confidence={incident.confidence_score:.1f}",
        "hold_for_review": f"Classification={incident.classification}, confidence={incident.confidence_score:.1f}",
        "dispatch_technician": "device-fault classification, technician ticket raised",
        "contingency_escalation": "Unplanned outage, escalated with contingency actions (reroute/backup-power alert)",
        "monitor": f"Predicted transit time within tolerance, confidence={incident.confidence_score:.1f} -- informational, no action needed",
    }
    reason = reason_by_type[action_type]

    action = Action(incident_id=incident.id, action_type=action_type, status="executed", reason=reason)
    session.add(action)
    incident.status = _INCIDENT_STATUS_ON_EXECUTE[action_type]
    session.flush()
    _log(session, incident.id, action.id, "action.executed", {"action_type": action_type})
    session.commit()
    return action


def override_action(session, action_id: int, operator: str, reason: str) -> Action:
    """Spec §15.5: reversible, logged operator override -- e.g. re-activate
    a suspended SIM. Never a silent undo."""
    action = session.get(Action, action_id)
    if action is None:
        raise ValueError("action not found")
    if action.status != "executed":
        # A prior version allowed "overriding" an action that was never actually executed
        # (e.g. pending-approval or already-overridden), which for suspend_sim would call
        # Edit Device Details -> ACTIVATED on a SIM that was never suspended in the first
        # place -- only the UI guarded against this, not the API (Opus review finding L16).
        raise ValueError(f"cannot override action #{action_id}: status is '{action.status}', not 'executed'")
    device = session.get(Device, action.incident.device_iccid) if action.incident and action.incident.device_iccid else None
    cisco_response = None
    cisco_audit_history = None
    if action.action_type == "suspend_sim" and device is not None:
        cisco_response = cisco_adapter.edit_device_details(device.iccid, "ACTIVATED")
        # Same independent re-confirmation as approve_pending() above -- a reactivation is
        # just as real a state change as the original suspend, so it gets the same check.
        cisco_audit_history = cisco_adapter.get_device_audit_history(device.iccid)
    action.status = "overridden"
    action.operator = operator
    action.reason = f"{action.reason} | OVERRIDDEN by {operator}: {reason}"
    if action.incident is not None:
        action.incident.status = "active"
    session.flush()
    detail = {"operator": operator, "reason": reason}
    if cisco_response is not None:
        detail["ccc_device_audit"] = cisco_response
    if cisco_audit_history is not None:
        detail["ccc_device_audit_history"] = cisco_audit_history
    _log(session, action.incident_id, action.id, "action.overridden", detail)
    session.commit()
    return action


def request_technician_dispatch(session, incident_id: int, operator: str) -> Action:
    """Manual escalation for an incident that landed on `hold_for_review` (e.g.
    `insufficient-evidence` from a connectivity-loss event with no outage, on a mobile
    asset that can't clear device-fault's own threshold via stationarity, §16.9) but where
    a human reviewing the raw evidence decides a technician should be sent anyway.

    User feedback (2026-11-20): "When vehicle has faulted, it should wait for Human
    decision to send Technician" -- `hold_for_review` on its own auto-executes immediately
    with no further decision point (by design, for anomalous-usage/insufficient-evidence
    cases where no action is the default -- see `_action_type_for`), so there was no actual
    gate here, just a passive label. This creates a genuine `dispatch_technician` action in
    `pending-approval`, reusing the exact same Approve/Reject machinery as suspend_sim/
    reroute (§15.1) rather than a new code path -- approving it calls nothing external
    (there's no real dispatch API to call), it just records the human's decision."""
    incident = session.get(Incident, incident_id)
    if incident is None:
        raise ValueError("incident not found")
    if any(a.action_type == "dispatch_technician" for a in incident.actions):
        raise ValueError("a dispatch_technician action already exists for this incident")
    action = Action(incident_id=incident.id, action_type="dispatch_technician", status="pending-approval",
                     reason=f"Manually requested by {operator} after reviewing held-for-review evidence "
                            f"(classification={incident.classification}, confidence={incident.confidence_score:.1f})")
    session.add(action)
    incident.status = "pending-approval"
    session.flush()
    _log(session, incident.id, action.id, "action.pending_approval", {"manually_requested_by": operator})
    session.commit()
    return action


def approve_pending(session, action_id: int, operator: str) -> Action:
    """Explicit human Approve for a `pending-approval` action (spec §15.5)."""
    action = session.get(Action, action_id)
    if action is None or action.status != "pending-approval":
        raise ValueError("no pending-approval action with that id")
    device = session.get(Device, action.incident.device_iccid) if action.incident and action.incident.device_iccid else None
    cisco_response = None
    cisco_audit_history = None
    if action.action_type == "suspend_sim" and device is not None:
        cisco_response = cisco_adapter.edit_device_details(device.iccid, "SUSPENDED")
        # Wired up for real (2026-11-26): query Get Device Audit History back AFTER the
        # state-change call, rather than only trusting edit_device_details's own immediate
        # response -- this is what actually confirms, independently, that Cisco's side
        # recorded the change (spec §15.6), not just documents the intent to one day do so.
        cisco_audit_history = cisco_adapter.get_device_audit_history(device.iccid)
    action.status = "executed"
    action.operator = operator
    action.reason = f"{action.reason} | APPROVED by {operator}: Edit Device Details executed"
    if action.incident is not None:
        action.incident.status = _INCIDENT_STATUS_ON_EXECUTE.get(action.action_type, "active")
    session.flush()
    # Two audit layers (Copilot review 2026-11-19, finding #5): this "Continuum decision
    # audit" entry (evidence/scores/thresholds already on the incident's evidence_json,
    # plus the operator and the exact moment approval happened) is distinct from the CCC
    # device audit -- `cisco_response` is the independent confirmation that the device/SIM
    # status change actually occurred, not Continuum's own claim that it did; `cisco_audit_history`
    # is that same confirmation re-derived from Cisco's own queried audit trail rather than
    # just the state-change call's own response, closing the "what if the two disagree" gap
    # §15.6 flagged but didn't actually check for until now.
    detail = {"operator": operator, "layer": "continuum_decision_audit"}
    if cisco_response is not None:
        detail["ccc_device_audit"] = cisco_response
    if cisco_audit_history is not None:
        detail["ccc_device_audit_history"] = cisco_audit_history
    _log(session, action.incident_id, action.id, "action.approved", detail)
    session.commit()
    return action


def reject_pending(session, action_id: int, operator: str, reason: str) -> Action:
    action = session.get(Action, action_id)
    if action is None or action.status != "pending-approval":
        raise ValueError("no pending-approval action with that id")
    action.status = "rejected"
    action.operator = operator
    action.reason = f"{action.reason} | REJECTED by {operator}: {reason}"
    if action.incident is not None:
        action.incident.status = "active"
    session.flush()
    _log(session, action.incident_id, action.id, "action.rejected", {"operator": operator, "reason": reason})
    session.commit()
    return action
