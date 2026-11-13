import json

from fastapi import APIRouter

from app.db import AuditLog, get_session

router = APIRouter(prefix="/api/audit", tags=["audit"])


@router.get("")
def list_audit_log():
    session = get_session()
    try:
        rows = session.query(AuditLog).order_by(AuditLog.timestamp.desc()).all()
        return {
            "audit_log": [
                {
                    "id": r.id,
                    "incident_id": r.incident_id,
                    "action_id": r.action_id,
                    "event_type": r.event_type,
                    "detail": json.loads(r.detail_json) if r.detail_json else {},
                    "timestamp": r.timestamp.isoformat() if r.timestamp else None,
                }
                for r in rows
            ]
        }
    finally:
        session.close()
