from fastapi import APIRouter

from app.db import Device, get_session

router = APIRouter(prefix="/api/devices", tags=["devices"])


@router.get("")
def list_devices():
    session = get_session()
    try:
        devices = session.query(Device).all()
        return {
            "devices": [
                {
                    "iccid": d.iccid,
                    "msisdn": d.msisdn,
                    "asset_name": d.asset_name,
                    "asset_type": d.asset_type,
                    "suburb": d.suburb,
                    "state": d.state,
                    "postcode": d.postcode,
                    "criticality_tier": d.criticality_tier,
                    "mobility_type": d.mobility_type,
                    "expected_geofence": d.geofence(),
                }
                for d in devices
            ]
        }
    finally:
        session.close()
