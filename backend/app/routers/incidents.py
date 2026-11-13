import json

from fastapi import APIRouter, HTTPException

from app.db import Incident, get_session
from app.scenario_player import resolve_incident as resolve_incident_fn

router = APIRouter(prefix="/api/incidents", tags=["incidents"])


def _serialize(i: Incident) -> dict:
    return {
        "id": i.id,
        "device_iccid": i.device_iccid,
        "asset_name": i.device.asset_name if i.device else None,
        "group_incident_id": i.group_incident_id,
        "scenario": i.scenario,
        "classification": i.classification,
        "confidence_score": i.confidence_score,
        "corroboration_count": i.corroboration_count,
        "planned": i.planned,
        "status": i.status,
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
def list_incidents():
    session = get_session()
    try:
        incidents = session.query(Incident).order_by(Incident.created_at.desc()).all()
        return {"incidents": [_serialize(i) for i in incidents]}
    finally:
        session.close()


@router.get("/{incident_id}")
def get_incident(incident_id: int):
    session = get_session()
    try:
        incident = session.get(Incident, incident_id)
        if incident is None:
            raise HTTPException(status_code=404, detail="incident not found")
        return _serialize(incident)
    finally:
        session.close()


@router.post("/{incident_id}/resolve")
def resolve_incident(incident_id: int):
    try:
        return resolve_incident_fn(incident_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
