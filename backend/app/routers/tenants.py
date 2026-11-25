from fastapi import APIRouter

from app.tenants import list_tenants

router = APIRouter(prefix="/api/tenants", tags=["tenants"])


@router.get("")
def get_tenants():
    """Lists partner accounts for the frontend's tenant switcher. "Admin" (Telstra, sees
    everything) isn't in this list -- it's the frontend's default/no-header state, not a
    row here."""
    return {"tenants": list_tenants()}
