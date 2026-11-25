"""Tenant-scoping dependency (2026-11-21) -- see tenants.py's module docstring for the
honest caveat (this identifies a tenant, it doesn't authenticate one).

`current_tenant` is a FastAPI dependency returning `None` for the admin view (Telstra:
no header, or "ADMIN") or the tenant's `customer_id` string otherwise. Every router that
exposes devices/incidents/audit entries depends on this and filters by it -- centralized
here so "how a tenant gets scoped" has exactly one definition, not one per router.
"""
from fastapi import Header


def current_tenant(x_tenant: str | None = Header(None)) -> str | None:
    if not x_tenant or x_tenant.upper() == "ADMIN":
        return None
    return x_tenant


# "Owner" is a SEPARATE scoping dimension from tenant (2026-11-25 feature request: "Allow
# any user to login as their own user-id dxxxxx ... It should be able to see all devices
# just like Admin. However, ... incidents raised etc. should be independent of other
# users"). A self-serve dNNN login sends no X-Tenant (full device visibility, same as
# Admin) but DOES send its own X-Owner -- so two people trying the app at once don't see
# or act on each other's incidents/actions/audit entries/decision-rubric edits, even though
# they're both browsing the exact same shared device fleet. `None` (no header -- the
# literal Admin/NationalFreight logins, and the self-test suite) means "no extra
# restriction," identical to today's behavior for both of those.
def current_owner(x_owner: str | None = Header(None)) -> str | None:
    return x_owner or None


def tenant_device_iccids(session, tenant: str | None) -> set[str] | None:
    """Returns the set of ICCIDs belonging to `tenant`, or None for admin (meaning "no
    filter needed" -- the caller should treat None as "don't restrict")."""
    if tenant is None:
        return None
    from app.db import Device
    rows = session.query(Device.iccid).filter(Device.customer_id == tenant).all()
    return {r[0] for r in rows}


def incident_visible_to_tenant(session, incident, tenant: str | None) -> bool:
    """Same visibility rule list_incidents/list_audit_log already use (routers/
    incidents.py, routers/audit.py): visible if it's the tenant's own device, or -- for a
    correlated parent incident (device_iccid is None) -- if ANY of its member incidents
    belongs to the tenant. `tenant=None` (admin) always sees everything.

    2026-11-25 fix: every ACTION endpoint (approve/reject/override/resolve/request-
    dispatch, plus the bare GET /incidents/{id}) used to skip this check entirely -- a
    tenant login could see its own scoped list, but nothing stopped it from acting on (or
    reading the full evidence of) any OTHER tenant's incident by id, since those endpoints
    never looked at X-Tenant at all. This is the one shared check all of them now use."""
    if tenant is None:
        return True
    tenant_iccids = tenant_device_iccids(session, tenant)
    if incident.device_iccid is not None:
        return incident.device_iccid in tenant_iccids
    from app.db import Incident
    members = session.query(Incident).filter(Incident.group_incident_id == incident.id).all()
    return any(m.device_iccid in tenant_iccids for m in members)


def incident_visible_to_owner(incident, owner: str | None) -> bool:
    """Companion to `incident_visible_to_tenant` for the owner dimension -- much simpler,
    since `owner` is stamped directly onto EVERY incident row at creation time (including a
    correlated parent, scenario_player.py's `_finalize_batch`), unlike tenant/customer_id
    which only lives on `Device` and has to be looked up through a join. `owner=None`
    (Admin/NationalFreight, or the self-test suite) always sees everything, same as tenant."""
    return owner is None or incident.owner == owner
