from fastapi import APIRouter, Depends

from app.db import Device, get_session
from app.tenant_scope import current_tenant

router = APIRouter(prefix="/api/devices", tags=["devices"])


@router.get("")
def list_devices(tenant: str | None = Depends(current_tenant)):
    session = get_session()
    try:
        query = session.query(Device)
        if tenant is not None:
            query = query.filter(Device.customer_id == tenant)
        devices = query.all()
        return {
            "devices": [
                {
                    "iccid": d.iccid,
                    "msisdn": d.msisdn,
                    "customer_id": d.customer_id,
                    "industry": d.industry,
                    "vendor": d.vendor,
                    "asset_name": d.asset_name,
                    "asset_type": d.asset_type,
                    "suburb": d.suburb,
                    "state": d.state,
                    "postcode": d.postcode,
                    "criticality_tier": d.criticality_tier,
                    "mobility_type": d.mobility_type,
                    "expected_geofence": d.geofence(),
                    "last_known_lat": d.last_known_lat,
                    "last_known_lon": d.last_known_lon,
                    "last_known_at": d.last_known_at.isoformat() if d.last_known_at else None,
                }
                for d in devices
            ]
        }
    finally:
        session.close()
