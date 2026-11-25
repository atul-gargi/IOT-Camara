import json

from fastapi import APIRouter, Depends

from app.db import AuditLog, Incident, get_session
from app.tenant_scope import current_tenant, current_owner, tenant_device_iccids

router = APIRouter(prefix="/api/audit", tags=["audit"])


@router.get("")
def list_audit_log(tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    session = get_session()
    try:
        rows = session.query(AuditLog).order_by(AuditLog.timestamp.desc()).all()
        tenant_iccids = tenant_device_iccids(session, tenant)
        if tenant_iccids is not None or owner is not None:
            # An audit entry is scoped by its incident's visibility -- same rule as
            # list_incidents (own device directly, or a member of a group incident that
            # includes one of this tenant's own devices; for owner, the incident's `owner`
            # column directly -- see incident_visible_to_owner). Entries with no
            # incident_id at all (none currently exist, but defensively) are admin-only.
            incident_ids = {i for i in {r.incident_id for r in rows} if i is not None}
            incidents_by_id = {i.id: i for i in session.query(Incident).filter(Incident.id.in_(incident_ids)).all()}
            member_parent_ids = {
                i.group_incident_id for i in incidents_by_id.values()
                if i.group_incident_id is not None and tenant_iccids is not None and i.device_iccid in tenant_iccids
            }

            def visible(incident_id):
                inc = incidents_by_id.get(incident_id)
                if inc is None:
                    return False
                if owner is not None and inc.owner != owner:
                    return False
                if tenant_iccids is not None and not (
                    (inc.device_iccid in tenant_iccids) or (inc.device_iccid is None and inc.id in member_parent_ids)
                ):
                    return False
                return True

            rows = [r for r in rows if visible(r.incident_id)]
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
