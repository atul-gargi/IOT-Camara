from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.db import AlertDismissal, Incident, get_session
from app.tenant_scope import current_tenant, current_owner, incident_visible_to_tenant, incident_visible_to_owner

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


class DismissRequest(BaseModel):
    incident_ids: list[int]


@router.get("/dismissed")
def list_dismissed(owner: str | None = Depends(current_owner)):
    """Which incident ids THIS login has already cleared from its own Alerts view -- see
    AlertDismissal's docstring for why this is scoped by owner, not tenant (clearing an
    alert never touches the incident itself, so there's nothing for tenant visibility to
    re-check here the way the action endpoints below need to)."""
    session = get_session()
    try:
        rows = session.query(AlertDismissal.incident_id).filter_by(owner=owner).all()
        return {"incident_ids": [r[0] for r in rows]}
    finally:
        session.close()


@router.post("/dismiss")
def dismiss_alerts(payload: DismissRequest, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    """Clears one or more alerts for this login -- "clear one alert or all selected"
    (2026-11-28 feature request). Each incident must actually be visible to this
    tenant/owner (same check every other incident-reading endpoint uses) so a crafted
    request can't probe or silence another tenant's alerts; already-dismissed ids are
    silently skipped (idempotent -- clicking Clear twice, or selecting an alert that was
    already cleared in another tab, isn't an error)."""
    session = get_session()
    try:
        already = {
            r[0] for r in session.query(AlertDismissal.incident_id).filter_by(owner=owner).all()
        }
        dismissed_count = 0
        for incident_id in payload.incident_ids:
            if incident_id in already:
                continue
            incident = session.get(Incident, incident_id)
            if incident is None:
                raise HTTPException(status_code=404, detail=f"incident {incident_id} not found")
            if not incident_visible_to_tenant(session, incident, tenant) or not incident_visible_to_owner(incident, owner):
                raise HTTPException(status_code=404, detail=f"incident {incident_id} not found")
            session.add(AlertDismissal(incident_id=incident_id, owner=owner))
            already.add(incident_id)
            dismissed_count += 1
        session.commit()
        return {"dismissed_count": dismissed_count, "incident_ids": sorted(already)}
    finally:
        session.close()
