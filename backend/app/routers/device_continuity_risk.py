"""Device Continuity Risk API.

Telstra IoT Fest 2026's CareLink Guardian brief proposed a future Telstra capability:
`GET /device-continuity-risk/{deviceId}` -- a derived risk snapshot answering "is this
device okay right now, and if not, why." Continuum already computes every field that
response needs as a side effect of normal triage (classification, confidence, the V/O
signals, the chosen action) -- this endpoint packages that existing data into that shape
rather than adding new scoring logic. It's the server-side, publicly-callable counterpart
to `frontend/src/deviceStatus.js`'s client-side derivation of the same thing.
"""
from fastapi import APIRouter, HTTPException

from app.db import Device, Incident, get_session

router = APIRouter(prefix="/api/device-continuity-risk", tags=["device-continuity-risk"])

# classification -> an external-facing cause label. Deliberately NOT named "SPOOFING" or
# "THEFT" for location-identity-inconsistency -- this endpoint is reused across verticals,
# and a home-medical-device deployment would read "location mismatch" as "did the patient
# move/evacuate", not "is this
# fraud" -- the same caution the classification's own rename (Copilot review 2026-11-19,
# finding #1) was about. The raw `classification` field is still included below for anyone
# who needs the original.
LIKELY_CAUSE = {
    "outage-caused": "AREA_NETWORK_INTERRUPTION",
    "device-fault": "DEVICE_OR_POWER_FAILURE",
    "location-identity-inconsistency": "LOCATION_MISMATCH_OR_UNAUTHORIZED_MOVEMENT",
    "anomalous-usage": "SIM_OR_USAGE_ANOMALY",
    "insufficient-evidence": "UNRESOLVED_INSUFFICIENT_EVIDENCE",
}

RECOMMENDED_ACTION = {
    "suppress": "NONE_KNOWN_OUTAGE",
    "dispatch_technician": "DISPATCH_TECHNICIAN",
    "suspend_sim": "SIM_SUSPENDED",
    "hold_for_review": "CONTACT_AND_REVIEW",
    "contingency_escalation": "ESCALATE_CONTINGENCY_ACTIONS",
}


def _effective(incident: Incident, session) -> Incident:
    """A device that's part of a correlated group (Scenario 4/8) has its own incident row
    stuck at status="classified" forever -- the action executor only ever acts on the
    group's PARENT incident, never each member -- so the member's real-world outcome has
    to be read off its parent, not itself. Mirrors deviceStatus.js's same reasoning."""
    if incident.status == "classified" and incident.group_incident_id is not None:
        parent = session.get(Incident, incident.group_incident_id)
        if parent is not None:
            return parent
    return incident


def _risk_level(incident: Incident | None) -> str:
    if incident is None or incident.status == "resolved":
        return "LOW"
    if incident.status == "pending-approval":
        return "HIGH"  # flagged, awaiting a human -- never leave this looking "fine"
    if incident.classification == "location-identity-inconsistency":
        return "CRITICAL"
    if incident.classification == "device-fault":
        return "HIGH"
    if incident.status == "escalated":
        return "HIGH"
    if incident.status == "suppressed":
        return "LOW"  # explained by a known outage, no action needed
    return "MEDIUM"  # anomalous-usage / insufficient-evidence / active, unresolved


def _bool_or_none(value: float | None, threshold: float, below_is_true: bool) -> bool | None:
    if value is None:
        return None
    return (value < threshold) if below_is_true else (value >= threshold)


@router.get("/{device_id}")
def get_device_continuity_risk(device_id: str):
    session = get_session()
    try:
        device = session.get(Device, device_id)
        if device is None:
            raise HTTPException(status_code=404, detail="device not found")

        latest = (
            session.query(Incident)
            .filter(Incident.device_iccid == device_id)
            .order_by(Incident.created_at.desc())
            .first()
        )

        if latest is None:
            return {
                "deviceId": device_id,
                "assetName": device.asset_name,
                "criticalityTier": device.criticality_tier,
                "riskLevel": "LOW",
                "likelyCause": "NONE",
                "classification": None,
                "confidence": None,
                "locationVerified": None,
                "networkAvailable": None,
                "recommendedAction": "NONE",
                "incidentId": None,
                "lastUpdated": None,
            }

        effective = _effective(latest, session)
        signals = (effective.evidence() or {}).get("signals", {})
        # V: Location Verification mismatch, 0 (TRUE/verified) - 100 (FALSE). O: outage
        # overlap, 0 (no outage here) - 100 (fully inside the outage area). Both already
        # computed by the triage engine (see triage.py).
        location_verified = _bool_or_none(signals.get("V"), 50.0, below_is_true=True)
        network_available = _bool_or_none(signals.get("O"), 50.0, below_is_true=True)

        executed_action = next(
            (a for a in effective.actions if a.status in ("executed", "pending-approval")), None
        )
        if executed_action:
            recommended_action = RECOMMENDED_ACTION.get(executed_action.action_type, executed_action.action_type)
            if executed_action.status == "pending-approval":
                recommended_action = f"{recommended_action}_PENDING_APPROVAL"
        else:
            # No executed/pending action on THIS incident doesn't mean nothing is in effect --
            # a duplicate_suppressed action (the §15.4 idempotency guard) means an earlier
            # incident already took the real action (e.g. the SIM is still suspended from a
            # prior suspend_sim), so the device's actual state must still reflect that, not "NONE".
            dup = next((a for a in effective.actions if a.status == "duplicate_suppressed"), None)
            recommended_action = (
                f"{RECOMMENDED_ACTION.get(dup.action_type, dup.action_type)}_ALREADY_APPLIED"
                if dup else "NONE"
            )

        return {
            "deviceId": device_id,
            "assetName": device.asset_name,
            "criticalityTier": device.criticality_tier,
            "riskLevel": _risk_level(effective),
            "likelyCause": LIKELY_CAUSE.get(effective.classification, "UNKNOWN"),
            "classification": effective.classification,
            "confidence": effective.confidence_score,
            "locationVerified": location_verified,
            "networkAvailable": network_available,
            "recommendedAction": recommended_action,
            "incidentId": effective.id,
            "lastUpdated": effective.created_at.isoformat() if effective.created_at else None,
        }
    finally:
        session.close()
