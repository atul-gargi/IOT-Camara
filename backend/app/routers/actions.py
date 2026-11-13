from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app import action_executor
from app.db import get_session

router = APIRouter(prefix="/api/actions", tags=["actions"])


class OperatorRequest(BaseModel):
    operator: str
    reason: str = ""


@router.post("/{action_id}/approve")
def approve(action_id: int, body: OperatorRequest):
    session = get_session()
    try:
        a = action_executor.approve_pending(session, action_id, body.operator)
        return {"id": a.id, "status": a.status}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    finally:
        session.close()


@router.post("/{action_id}/reject")
def reject(action_id: int, body: OperatorRequest):
    session = get_session()
    try:
        a = action_executor.reject_pending(session, action_id, body.operator, body.reason)
        return {"id": a.id, "status": a.status}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    finally:
        session.close()


@router.post("/{action_id}/override")
def override(action_id: int, body: OperatorRequest):
    session = get_session()
    try:
        a = action_executor.override_action(session, action_id, body.operator, body.reason)
        return {"id": a.id, "status": a.status}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    finally:
        session.close()
