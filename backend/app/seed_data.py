import json

from app.db import Device, get_session

DEVICES = [
    # Scenario 1: Melbourne CBD planned maintenance
    dict(
        iccid="ICCID-MEL-0001", msisdn="+61411000001", session_ip="10.10.1.1",
        asset_name="Depot Sensor - Melbourne CBD", asset_type="depot-sensor",
        suburb="Melbourne", state="VIC", postcode="3000",
        expected_geofence=json.dumps({"type": "circle", "lat": -37.8136, "lon": 144.9631, "radius_m": 200}),
        criticality_tier="standard",
        mobility_type="fixed",
    ),
    # Scenario 2: Port Botany GPS spoofing / cargo theft
    dict(
        iccid="ICCID-PBY-0002", msisdn="+61411000002", session_ip="10.10.2.1",
        asset_name="Truck 14 - Refrigerated Cargo", asset_type="truck",
        suburb="Port Botany", state="NSW", postcode="2036",
        expected_geofence=json.dumps({"type": "circle", "lat": -33.9730, "lon": 151.2270, "radius_m": 300}),
        criticality_tier="standard",
        mobility_type="mobile",
    ),
    # Scenario 3: Fremantle hardware fault
    dict(
        iccid="ICCID-FRE-0003", msisdn="+61411000003", session_ip="10.10.3.1",
        asset_name="Depot Sensor 3 - Fremantle", asset_type="depot-sensor",
        suburb="Fremantle", state="WA", postcode="6160",
        expected_geofence=json.dumps({"type": "circle", "lat": -32.0569, "lon": 115.7439, "radius_m": 150}),
        criticality_tier="standard",
        mobility_type="fixed",
    ),
    # Scenario 4: Regional NSW unplanned mass outage (multi-site)
    dict(
        iccid="ICCID-RNSW-0004", msisdn="+61411000004", session_ip="10.10.4.1",
        asset_name="Cold-Chain Depot - Lismore", asset_type="depot-sensor",
        suburb="Lismore", state="NSW", postcode="2480",
        expected_geofence=json.dumps({"type": "circle", "lat": -28.8132, "lon": 153.2846, "radius_m": 400}),
        criticality_tier="standard",
        mobility_type="fixed",
    ),
    dict(
        iccid="ICCID-RNSW-0005", msisdn="+61411000005", session_ip="10.10.4.2",
        asset_name="Water Pump Station 1 - Lismore", asset_type="pump",
        suburb="Lismore", state="NSW", postcode="2480",
        expected_geofence=json.dumps({"type": "circle", "lat": -28.8200, "lon": 153.2900, "radius_m": 250}),
        criticality_tier="safety-critical",
        mobility_type="fixed",
    ),
    dict(
        iccid="ICCID-RNSW-0006", msisdn="+61411000006", session_ip="10.10.4.3",
        asset_name="Delivery Truck 22 - Lismore Route", asset_type="truck",
        suburb="Lismore", state="NSW", postcode="2480",
        expected_geofence=json.dumps({"type": "circle", "lat": -28.8050, "lon": 153.2780, "radius_m": 500}),
        criticality_tier="standard",
        mobility_type="mobile",
    ),
    dict(
        iccid="ICCID-RNSW-0007", msisdn="+61411000007", session_ip="10.10.4.4",
        asset_name="Backup Generator Sensor - Lismore Substation", asset_type="generator",
        suburb="Lismore", state="NSW", postcode="2480",
        expected_geofence=json.dumps({"type": "circle", "lat": -28.8170, "lon": 153.2820, "radius_m": 150}),
        criticality_tier="safety-critical",
        mobility_type="fixed",
    ),
    # Scenario 8: two distinct, unrelated, simultaneous outages (Opus review M8 scenario-level test)
    dict(
        iccid="ICCID-BNE-0008", msisdn="+61411000008", session_ip="10.10.5.1",
        asset_name="Depot Sensor - Brisbane CBD", asset_type="depot-sensor",
        suburb="Brisbane", state="QLD", postcode="4000",
        expected_geofence=json.dumps({"type": "circle", "lat": -27.4698, "lon": 153.0251, "radius_m": 200}),
        criticality_tier="standard",
        mobility_type="fixed",
    ),
    dict(
        iccid="ICCID-BNE-0009", msisdn="+61411000009", session_ip="10.10.5.2",
        asset_name="Delivery Truck 31 - Brisbane Route", asset_type="truck",
        suburb="Brisbane", state="QLD", postcode="4000",
        expected_geofence=json.dumps({"type": "circle", "lat": -27.4710, "lon": 153.0280, "radius_m": 300}),
        criticality_tier="standard",
        mobility_type="mobile",
    ),
]


def seed_devices():
    session = get_session()
    try:
        for d in DEVICES:
            existing = session.get(Device, d["iccid"])
            if existing is None:
                session.add(Device(**d))
        session.commit()
    finally:
        session.close()
