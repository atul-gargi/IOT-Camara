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
    why the previous incident_id-keyed version never actually fired."""
    if not incident.idempotency_key:
        return None
    cutoff = datetime.datetime.utcnow() - datetime.timedelta(minutes=IDEMPOTENCY_WINDOW_MINUTES)
    return (
        session.query(Action)
        .join(Incident, Action.incident_id == Incident.id)
        .filter(
            Incident.idempotency_key == incident.idempotency_key,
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
    if incident.classification == "location-spoofed":
        return "suspend_sim"
    if incident.classification == "anomalous-usage":
        return "hold_for_review"
    return "hold_for_review"  # insufficient-evidence


# Actions with a real-world effect (technician dispatch cost, SIM connectivity cut, contingency
# reroute) -- gated by the kill-switch. `suppress` (does nothing) and `hold_for_review` (always a
# human queue item, never auto-executes anyway) are deliberately excluded. A prior version only
# gated suspend_sim, contradicting §15.5's "gates ALL automated actions above the suppress tier"
# (Opus review finding M9).
_KILL_SWITCH_GATED = {"dispatch_technician", "contingency_escalation", "suspend_sim"}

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
        if device is not None and device.criticality_tier == "safety-critical":
            reasons_blocked.append(f"safety-critical asset exception (§15.3): {device.asset_name}")
        if incident.corroboration_count < 2:
            reasons_blocked.append(
                f"corroboration count {incident.corroboration_count} < 2 independent sources (§15.1)"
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

    reason_by_type = {
        "suppress": f"Classification={incident.classification}, confidence={incident.confidence_score:.1f}",
        "hold_for_review": f"Classification={incident.classification}, confidence={incident.confidence_score:.1f}",
        "dispatch_technician": "device-fault classification, technician ticket raised",
        "contingency_escalation": "Unplanned outage, escalated with contingency actions (reroute/backup-power alert)",
    }
    cisco_response = None
    if action_type == "suspend_sim":
        cisco_response = cisco_adapter.edit_device_details(device.iccid, "SUSPENDED")
        reason = (f"location-spoofed confidence={incident.confidence_score:.1f}, "
                  f"corroboration={incident.corroboration_count}; Edit Device Details -> SUSPENDED")
    else:
        reason = reason_by_type[action_type]

    action = Action(incident_id=incident.id, action_type=action_type, status="executed", reason=reason)
    session.add(action)
    incident.status = _INCIDENT_STATUS_ON_EXECUTE[action_type]
    session.flush()
    detail = {"action_type": action_type}
    if cisco_response is not None:
        detail["cisco_response"] = cisco_response
    _log(session, incident.id, action.id, "action.executed", detail)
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
    if action.action_type == "suspend_sim" and device is not None:
        cisco_adapter.edit_device_details(device.iccid, "ACTIVATED")
    action.status = "overridden"
    action.operator = operator
    action.reason = f"{action.reason} | OVERRIDDEN by {operator}: {reason}"
    if action.incident is not None:
        action.incident.status = "active"
    session.flush()
    _log(session, action.incident_id, action.id, "action.overridden", {"operator": operator, "reason": reason})
    session.commit()
    return action


def approve_pending(session, action_id: int, operator: str) -> Action:
    """Explicit human Approve for a `pending-approval` action (spec §15.5)."""
    action = session.get(Action, action_id)
    if action is None or action.status != "pending-approval":
        raise ValueError("no pending-approval action with that id")
    device = session.get(Device, action.incident.device_iccid) if action.incident and action.incident.device_iccid else None
    if action.action_type == "suspend_sim" and device is not None:
        cisco_adapter.edit_device_details(device.iccid, "SUSPENDED")
    action.status = "executed"
    action.operator = operator
    if action.incident is not None:
        action.incident.status = _INCIDENT_STATUS_ON_EXECUTE.get(action.action_type, "active")
    session.flush()
    _log(session, action.incident_id, action.id, "action.approved", {"operator": operator})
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
