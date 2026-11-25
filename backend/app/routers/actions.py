from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import action_executor
from app.db import Action, get_session
from app.tenant_scope import current_tenant, current_owner, incident_visible_to_tenant, incident_visible_to_owner

router = APIRouter(prefix="/api/actions", tags=["actions"])


class OperatorRequest(BaseModel):
    operator: str
    reason: str = ""


def _check_ownership_of_action(session, action_id: int, tenant: str | None, owner: str | None):
    """2026-11-25 fix: approve/reject/override change real state (execute/undo a
    suspend_sim, dispatch, reroute, ...) and had NO tenant check at all -- a tenant login
    could approve or reject any OTHER tenant's pending action just by knowing its id,
    since the frontend only decides what to SHOW, never what the API will actually accept.
    Raises 404 (matching incidents.py's own incident-id checks) rather than 403, so this
    doesn't even confirm the action id exists to a tenant it doesn't belong to. Owner check
    (2026-11-25) is the same idea for a self-serve dNNN login."""
    action = session.get(Action, action_id)
    if action is None:
        raise HTTPException(status_code=404, detail="action not found")
    if not incident_visible_to_tenant(session, action.incident, tenant) or not incident_visible_to_owner(action.incident, owner):
        raise HTTPException(status_code=404, detail="action not found")


@router.post("/{action_id}/approve")
def approve(action_id: int, body: OperatorRequest, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    session = get_session()
    try:
        _check_ownership_of_action(session, action_id, tenant, owner)
        a = action_executor.approve_pending(session, action_id, body.operator)
        return {"id": a.id, "status": a.status}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    finally:
        session.close()


@router.post("/{action_id}/reject")
def reject(action_id: int, body: OperatorRequest, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    session = get_session()
    try:
        _check_ownership_of_action(session, action_id, tenant, owner)
        a = action_executor.reject_pending(session, action_id, body.operator, body.reason)
        return {"id": a.id, "status": a.status}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    finally:
        session.close()


@router.post("/{action_id}/override")
def override(action_id: int, body: OperatorRequest, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    session = get_session()
    try:
        _check_ownership_of_action(session, action_id, tenant, owner)
        a = action_executor.override_action(session, action_id, body.operator, body.reason)
        return {"id": a.id, "status": a.status}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    finally:
        session.close()
