import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import action_executor
from app.db import Incident, get_session
from app.scenario_player import resolve_incident as resolve_incident_fn
from app.tenant_scope import current_tenant, current_owner, tenant_device_iccids, incident_visible_to_tenant, incident_visible_to_owner

router = APIRouter(prefix="/api/incidents", tags=["incidents"])


class OperatorRequest(BaseModel):
    operator: str


def _outage_geometry(i: Incident) -> dict:
    """Pulls out whatever this incident already carries about WHICH outage caused it and
    WHERE it is -- all of it was already computed server-side (triage's `outage_key`,
    Telstra Network Availability's `affected_area_wkt`/`device_geofence` derived fields),
    just never surfaced as its own field for the map/UI to draw with (2026-11-28 feature
    request: "is there an Outage ID ... and can outage be shown on map by plotting a circle
    or polygon?"). `outage_key` is the same string triage.group_correlated_incidents already
    uses to decide which device incidents share one outage -- a real authored WKT polygon
    when a scenario provides one (Scenario 4), else the suburb/state/postcode string a
    suburb-only match falls back to. A parent/group incident has no api_calls of its own
    (synthesized by _finalize_batch, not run through _process_device_event), so its
    geometry is read off the `note` the parent's evidence_json carries instead -- member
    incidents (which DO have api_calls) are the real source for `outage_area_wkt`/
    `outage_geofence`, and the frontend reads those off member incidents, not the parent,
    for exactly that reason."""
    ev = i.evidence() or {}
    outage_key = ev.get("outage_key") or (ev.get("note") or {}).get("outage_key")
    wkt = None
    geofence = None
    for call in ev.get("api_calls", []):
        derived = call.get("derived") or {}
        if "affected_area_wkt" in derived or "device_geofence" in derived:
            wkt = wkt or derived.get("affected_area_wkt")
            geofence = geofence or derived.get("device_geofence")
    return {"outage_key": outage_key, "outage_area_wkt": wkt, "outage_geofence": geofence}


def serialize_incident(i: Incident) -> dict:
    geometry = _outage_geometry(i)
    return {
        "id": i.id,
        "device_iccid": i.device_iccid,
        "asset_name": i.device.asset_name if i.device else None,
        # Fleet-filtering fields (2026-11-21) -- sourced from the device so the frontend
        # can filter the incident list by industry/vendor/customer without a second
        # device lookup per row. None for a group/parent incident (no single device).
        "customer_id": i.device.customer_id if i.device else None,
        "industry": i.device.industry if i.device else None,
        "vendor": i.device.vendor if i.device else None,
        "asset_type": i.device.asset_type if i.device else None,
        # Needed by the frontend's priority-weighting matrix (2026-11-21) -- a pending
        # suspend_sim on a safety-critical asset should outrank one on a standard asset,
        # which the frontend can't do without this field (it was captured on Device and
        # shown as context in IncidentCard, but never actually sent on the incident itself).
        "criticality_tier": i.device.criticality_tier if i.device else None,
        "group_incident_id": i.group_incident_id,
        "scenario": i.scenario,
        "classification": i.classification,
        "confidence_score": i.confidence_score,
        "corroboration_count": i.corroboration_count,
        "planned": i.planned,
        "status": i.status,
        "outage_key": geometry["outage_key"],
        "outage_area_wkt": geometry["outage_area_wkt"],
        "outage_geofence": geometry["outage_geofence"],
        "evidence": i.evidence(),
        "created_at": i.created_at.isoformat() if i.created_at else None,
        "resolved_at": i.resolved_at.isoformat() if i.resolved_at else None,
        "downtime_seconds": i.downtime_seconds,
        "resolved_by": i.resolved_by,
        "actions": [
            {
                "id": a.id,
                "action_type": a.action_type,
                "status": a.status,
                "reason": a.reason,
                "operator": a.operator,
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in i.actions
        ],
    }


@router.get("")
def list_incidents(tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    session = get_session()
    try:
        incidents = session.query(Incident).order_by(Incident.created_at.desc()).all()
        if owner is not None:
            # Simpler than the tenant filter below: `owner` is stamped directly on every
            # incident (including a correlated parent) at creation, so no device-join
            # workaround is needed the way tenant/customer_id requires.
            incidents = [i for i in incidents if i.owner == owner]
        tenant_iccids = tenant_device_iccids(session, tenant)
        if tenant_iccids is not None:
            # A device-level incident is visible if it's this tenant's own device. A
            # group/parent incident (device_iccid is None -- e.g. a correlated mass
            # outage, scenario_player.py §14.4) is visible if ANY of its member incidents
            # belongs to this tenant -- simplification for the demo: the member list shown
            # inside it isn't itself redacted down to just this tenant's members, so a
            # tenant can see *that* other customers were also affected by the same outage,
            # just not act on those other incidents (every action endpoint is unscoped by
            # tenant today, which is a real gap -- see backlog entry).
            member_parent_ids = {
                i.group_incident_id for i in incidents
                if i.group_incident_id is not None and i.device_iccid in tenant_iccids
            }
            incidents = [
                i for i in incidents
                if (i.device_iccid in tenant_iccids)
                or (i.device_iccid is None and i.id in member_parent_ids)
            ]
        return {"incidents": [serialize_incident(i) for i in incidents]}
    finally:
        session.close()


@router.get("/{incident_id}")
def get_incident(incident_id: int, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    session = get_session()
    try:
        incident = session.get(Incident, incident_id)
        if incident is None:
            raise HTTPException(status_code=404, detail="incident not found")
        # 2026-11-25 fix: this was the one incident-reading endpoint with no tenant check
        # at all -- a tenant login's own list is scoped (see list_incidents above), but
        # anyone could still fetch any OTHER tenant's incident directly by id. 404 (not
        # 403) so this doesn't even confirm the id exists to someone it isn't theirs.
        # Owner check (2026-11-25) is the same idea for a self-serve dNNN login, which has
        # no tenant restriction at all (full device visibility) but must still only reach
        # its OWN incidents.
        if not incident_visible_to_tenant(session, incident, tenant) or not incident_visible_to_owner(incident, owner):
            raise HTTPException(status_code=404, detail="incident not found")
        return serialize_incident(incident)
    finally:
        session.close()


@router.post("/{incident_id}/resolve")
def resolve_incident(incident_id: int, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    session = get_session()
    try:
        incident = session.get(Incident, incident_id)
        if incident is None:
            raise HTTPException(status_code=404, detail="incident not found")
        if not incident_visible_to_tenant(session, incident, tenant) or not incident_visible_to_owner(incident, owner):
            raise HTTPException(status_code=404, detail="incident not found")
    finally:
        session.close()
    try:
        return resolve_incident_fn(incident_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/{incident_id}/request-technician-dispatch")
def request_technician_dispatch(incident_id: int, body: OperatorRequest, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    """Manual escalation path for a held-for-review incident -- see
    action_executor.request_technician_dispatch's docstring."""
    session = get_session()
    try:
        incident = session.get(Incident, incident_id)
        if incident is None:
            raise HTTPException(status_code=404, detail="incident not found")
        # 2026-11-25 fix: an action endpoint that performs a real state change (raises a
        # dispatch request) must check tenant/owner ownership itself -- it can't rely on the
        # frontend only ever showing this button for incidents the caller can already see,
        # since nothing stopped a crafted request straight to the API otherwise.
        if not incident_visible_to_tenant(session, incident, tenant) or not incident_visible_to_owner(incident, owner):
            raise HTTPException(status_code=404, detail="incident not found")
        a = action_executor.request_technician_dispatch(session, incident_id, body.operator)
        return {"id": a.id, "status": a.status}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    finally:
        session.close()
