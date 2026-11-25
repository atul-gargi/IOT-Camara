from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import journey_engine
from app.db import Device, Incident, get_session
from app.routers.incidents import serialize_incident
from app.tenant_scope import current_tenant, current_owner


class PositionUpdate(BaseModel):
    lat: float
    lon: float

router = APIRouter(prefix="/api/journeys", tags=["journeys"])


def _check_tenant_owns_journey(journey_name: str, tenant: str | None):
    """2026-11-25 feature request ("All pages should be filtered only for National
    Freight ... cannot execute any operation which will impact IOT devices not belonging
    to it"): the one seeded journey happens to be National Freight's own truck, so this
    is a no-op for that login today, but it's the same ownership check every other
    device-touching endpoint now has, for whichever tenant a journey's device belongs to."""
    if tenant is None:
        return
    device_iccid = journey_engine.journey_device_iccid(journey_name)
    session = get_session()
    try:
        device = session.get(Device, device_iccid)
        if device is None or device.customer_id != tenant:
            raise HTTPException(status_code=404, detail="journey not found")
    finally:
        session.close()


@router.get("")
def list_journeys():
    return {"journeys": journey_engine.list_journeys()}


def _with_incidents(result: dict) -> dict:
    """Both start/continue return bare incident_ids -- resolve them to full serialized
    incidents here (reusing incidents.py's exact serializer, FR-13/FR-15) so the frontend
    gets the same evidence/action shape IncidentCard already knows how to render,
    without a second, drifting copy of that serialization logic."""
    ids = result.get("incident_ids")
    if ids:
        session = get_session()
        try:
            result["incidents"] = [
                serialize_incident(session.get(Incident, i)) for i in ids
            ]
        finally:
            session.close()
    return result


@router.get("/{journey_name}/status")
def journey_status(journey_name: str, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    try:
        _check_tenant_owns_journey(journey_name, tenant)
        return _with_incidents(journey_engine.get_progress(journey_name, owner))
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="journey not found")


@router.post("/{journey_name}/start")
def start_journey(journey_name: str, tenant: str | None = Depends(current_tenant)):
    try:
        _check_tenant_owns_journey(journey_name, tenant)
        return _with_incidents(journey_engine.start_journey(journey_name))
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="journey not found")


@router.post("/{journey_name}/continue")
def continue_journey(journey_name: str, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    try:
        _check_tenant_owns_journey(journey_name, tenant)
        return _with_incidents(journey_engine.continue_journey(journey_name, owner))
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="journey not found")


@router.post("/{journey_name}/position")
def update_position(journey_name: str, body: PositionUpdate, tenant: str | None = Depends(current_tenant)):
    try:
        _check_tenant_owns_journey(journey_name, tenant)
        return journey_engine.update_position(journey_name, body.lat, body.lon)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="journey not found")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/{journey_name}/legs/{leg_type}/trigger")
def trigger_leg(journey_name: str, leg_type: str, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    try:
        _check_tenant_owns_journey(journey_name, tenant)
        return _with_incidents(journey_engine.trigger_leg(journey_name, leg_type, owner))
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="journey not found")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
