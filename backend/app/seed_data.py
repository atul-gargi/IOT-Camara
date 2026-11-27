import json

from app.db import Device, get_session

# Every device below has an `industry` (fleet-filtering dimension, not an access-control
# boundary) and a `vendor` (the real-world platform its telemetry would actually come
# through -- Cisco IoT Control Center, Fleet Complete, Teletrac Navman, Telstra
# Infrastructure Monitoring, or a customer's own IoT platform -- see the Telstra
# SharePoint brief §5.3's evidence-source labels). `customer_id` IS the access-control
# boundary: app/tenant_scope.py scopes every devices/incidents/audit query to it, so a
# partner account only ever sees its own fleet while Telstra (admin) sees everything
# (2026-11-21).
DEVICES = [
    # Scenario 1: Melbourne CBD planned maintenance
    dict(
        iccid="ICCID-MEL-0001", msisdn="+61411000001", session_ip="10.10.1.1",
        customer_id="CUST-COLDCHAIN-01", industry="cold-chain-logistics", vendor="Customer IoT Platform",
        asset_name="Depot Sensor - Melbourne CBD", asset_type="depot-sensor",
        suburb="Melbourne", state="VIC", postcode="3000",
        expected_geofence=json.dumps({"type": "circle", "lat": -37.8136, "lon": 144.9631, "radius_m": 200}),
        criticality_tier="standard",
        mobility_type="fixed",
    ),
    # Scenario 2: Port Botany GPS spoofing / cargo theft
    dict(
        iccid="ICCID-PBY-0002", msisdn="+61411000002", session_ip="10.10.2.1",
        customer_id="CUST-LOGISTICS-07", industry="freight-logistics", vendor="Fleet Complete",
        asset_name="Truck 14 - Refrigerated Cargo", asset_type="truck",
        suburb="Port Botany", state="NSW", postcode="2036",
        expected_geofence=json.dumps({"type": "circle", "lat": -33.9730, "lon": 151.2270, "radius_m": 300}),
        criticality_tier="standard",
        mobility_type="mobile",
    ),
    # Scenario 3: Fremantle hardware fault
    dict(
        iccid="ICCID-FRE-0003", msisdn="+61411000003", session_ip="10.10.3.1",
        customer_id="CUST-COLDCHAIN-01", industry="cold-chain-logistics", vendor="Customer IoT Platform",
        asset_name="Depot Sensor 3 - Fremantle", asset_type="depot-sensor",
        suburb="Fremantle", state="WA", postcode="6160",
        expected_geofence=json.dumps({"type": "circle", "lat": -32.0569, "lon": 115.7439, "radius_m": 150}),
        criticality_tier="standard",
        mobility_type="fixed",
    ),
    # Scenario 3b: same fault signature, but a MOBILE asset -- demonstrates that
    # position-overlap can't be used as device-fault corroboration for a device
    # that's expected to move.
    dict(
        iccid="ICCID-FRE-0010", msisdn="+61411000010", session_ip="10.10.3.2",
        customer_id="CUST-FIELDSVC-02", industry="field-services", vendor="Teletrac Navman",
        asset_name="Field Service Van - Fremantle", asset_type="truck",
        suburb="Fremantle", state="WA", postcode="6160",
        expected_geofence=json.dumps({"type": "circle", "lat": -32.0600, "lon": 115.7470, "radius_m": 500}),
        criticality_tier="standard",
        mobility_type="mobile",
    ),
    # Scenario 4: Regional NSW unplanned mass outage (multi-site)
    dict(
        iccid="ICCID-RNSW-0004", msisdn="+61411000004", session_ip="10.10.4.1",
        customer_id="CUST-COLDCHAIN-01", industry="cold-chain-logistics", vendor="Customer IoT Platform",
        asset_name="Cold-Chain Depot - Lismore", asset_type="depot-sensor",
        suburb="Lismore", state="NSW", postcode="2480",
        expected_geofence=json.dumps({"type": "circle", "lat": -28.8132, "lon": 153.2846, "radius_m": 400}),
        criticality_tier="standard",
        mobility_type="fixed",
    ),
    dict(
        iccid="ICCID-RNSW-0005", msisdn="+61411000005", session_ip="10.10.4.2",
        customer_id="CUST-WATERCORP-03", industry="utilities-water", vendor="Telstra Infrastructure Monitoring (T-IM)",
        asset_name="Water Pump Station 1 - Lismore", asset_type="pump",
        suburb="Lismore", state="NSW", postcode="2480",
        expected_geofence=json.dumps({"type": "circle", "lat": -28.8200, "lon": 153.2900, "radius_m": 250}),
        criticality_tier="safety-critical",
        mobility_type="fixed",
    ),
    dict(
        iccid="ICCID-RNSW-0006", msisdn="+61411000006", session_ip="10.10.4.3",
        customer_id="CUST-LOGISTICS-07", industry="freight-logistics", vendor="Fleet Complete",
        asset_name="Delivery Truck 22 - Lismore Route", asset_type="truck",
        suburb="Lismore", state="NSW", postcode="2480",
        expected_geofence=json.dumps({"type": "circle", "lat": -28.8050, "lon": 153.2780, "radius_m": 500}),
        criticality_tier="standard",
        mobility_type="mobile",
    ),
    dict(
        iccid="ICCID-RNSW-0007", msisdn="+61411000007", session_ip="10.10.4.4",
        customer_id="CUST-UTILITIES-05", industry="utilities-power", vendor="Cisco IoT Control Center",
        asset_name="Backup Generator Sensor - Lismore Substation", asset_type="generator",
        suburb="Lismore", state="NSW", postcode="2480",
        expected_geofence=json.dumps({"type": "circle", "lat": -28.8170, "lon": 153.2820, "radius_m": 150}),
        criticality_tier="safety-critical",
        mobility_type="fixed",
    ),
    # Scenario 8: two distinct, unrelated, simultaneous outages (Opus review M8 scenario-level test)
    dict(
        iccid="ICCID-BNE-0008", msisdn="+61411000008", session_ip="10.10.5.1",
        customer_id="CUST-COLDCHAIN-01", industry="cold-chain-logistics", vendor="Customer IoT Platform",
        asset_name="Depot Sensor - Brisbane CBD", asset_type="depot-sensor",
        suburb="Brisbane", state="QLD", postcode="4000",
        expected_geofence=json.dumps({"type": "circle", "lat": -27.4698, "lon": 153.0251, "radius_m": 200}),
        criticality_tier="standard",
        mobility_type="fixed",
    ),
    dict(
        iccid="ICCID-BNE-0009", msisdn="+61411000009", session_ip="10.10.5.2",
        customer_id="CUST-LOGISTICS-07", industry="freight-logistics", vendor="Fleet Complete",
        asset_name="Delivery Truck 31 - Brisbane Route", asset_type="truck",
        suburb="Brisbane", state="QLD", postcode="4000",
        expected_geofence=json.dumps({"type": "circle", "lat": -27.4710, "lon": 153.0280, "radius_m": 300}),
        criticality_tier="standard",
        mobility_type="mobile",
    ),
    # journey_engine.py's Live Journey demo: Melbourne -> Sydney cold-chain run. A single
    # mobile asset whose outage-relevant location changes leg by leg (see scenario_player.py's
    # per-event network_availability override) -- suburb/state/postcode here are just its home
    # depot registration, not where any of the journey's legs actually take place.
    # criticality_tier="safety-critical" (user feedback, 2026-11-23): this run carries
    # essential medical supply -- losing the SIM's connectivity is itself a real cost (you
    # lose the ability to track/recover the asset), so leg 4's suspend_sim decision should
    # default to "don't suspend" rather than suspend-on-suspicion, same reasoning Scenario 5
    # already applies to its own safety-critical asset.
    dict(
        iccid="ICCID-MELSYD-0011", msisdn="+61411000011", session_ip="10.20.1.1",
        customer_id="CUST-LOGISTICS-07", industry="cold-chain-logistics", vendor="Fleet Complete",
        asset_name="Cold-Chain Truck - Melbourne-Sydney Run (Medical Supply)", asset_type="truck",
        suburb="Melbourne", state="VIC", postcode="3000",
        expected_geofence=json.dumps({"type": "circle", "lat": -37.8136, "lon": 144.9631, "radius_m": 300}),
        criticality_tier="safety-critical",
        mobility_type="mobile",
    ),
]


# --- Fleet-scale filler (2026-11-21): ~90 more devices across 5 new partner tenants and
# industries drawn from the Telstra SharePoint brief's example infrastructure estate
# (§2.4) -- utilities, roadside/ITS, mining, manufacturing, healthcare/pharma -- on top of
# the hand-authored 11 above that the 8 scenarios + Live Journey reference by exact ICCID.
# None of these are referenced by any scenario/journey JSON (scenario_player.py only ever
# looks up the exact device_iccid an event names, never scans "all devices near X"), so
# adding more here can't change any existing scenario's outcome -- purely fleet-scale/
# filtering/tenant-isolation demo material.
_CITIES = [
    ("Adelaide", "SA", "5000", -34.9285, 138.6007),
    ("Darwin", "NT", "0800", -12.4634, 130.8456),
    ("Hobart", "TAS", "7000", -42.8821, 147.3272),
    ("Canberra", "ACT", "2600", -35.2809, 149.1300),
    ("Newcastle", "NSW", "2300", -32.9283, 151.7817),
    ("Geelong", "VIC", "3220", -38.1499, 144.3617),
    ("Townsville", "QLD", "4810", -19.2590, 146.8169),
    ("Cairns", "QLD", "4870", -16.9203, 145.7710),
    ("Toowoomba", "QLD", "4350", -27.5598, 151.9507),
    ("Ballarat", "VIC", "3350", -37.5622, 143.8503),
    ("Bendigo", "VIC", "3550", -36.7570, 144.2794),
    ("Alice Springs", "NT", "0870", -23.6980, 133.8807),
    ("Broken Hill", "NSW", "2880", -31.9530, 141.4537),
    ("Mount Isa", "QLD", "4825", -20.7256, 139.4927),
    ("Karratha", "WA", "6714", -20.7364, 116.8459),
    ("Kalgoorlie", "WA", "6430", -30.7489, 121.4656),
    ("Wagga Wagga", "NSW", "2650", -35.1082, 147.3598),
    ("Launceston", "TAS", "7250", -41.4332, 147.1441),
    ("Rockhampton", "QLD", "4700", -23.3791, 150.5100),
    ("Bunbury", "WA", "6230", -33.3271, 115.6414),
]

_FLEET_VENDOR = "Fleet Complete"
_FLEET_VENDOR_ALT = "Teletrac Navman"
_INDUSTRIAL_VENDOR = "Telstra Infrastructure Monitoring (T-IM)"
_INDUSTRIAL_VENDOR_ALT = "Cisco IoT Control Center"
_CUSTOMER_PLATFORM = "Customer IoT Platform"

_NEW_TENANTS = [
    dict(customer_id="CUST-PHARMA-06", industry="pharma-cold-chain", name_prefix="Pharma", count=18, asset_specs=[
        ("refrigerated-vehicle", "mobile", "standard", [_FLEET_VENDOR, _FLEET_VENDOR_ALT]),
        ("vaccine-fridge", "fixed", "safety-critical", [_CUSTOMER_PLATFORM]),
    ]),
    dict(customer_id="CUST-ROADSIDE-08", industry="roadside-its", name_prefix="Roadside", count=18, asset_specs=[
        ("traffic-signal", "fixed", "safety-critical", [_INDUSTRIAL_VENDOR, _INDUSTRIAL_VENDOR_ALT]),
        ("variable-message-sign", "fixed", "standard", [_INDUSTRIAL_VENDOR]),
        ("roadside-cctv", "fixed", "standard", [_INDUSTRIAL_VENDOR_ALT]),
        ("weather-station", "fixed", "standard", [_INDUSTRIAL_VENDOR]),
    ]),
    dict(customer_id="CUST-MINING-09", industry="mining", name_prefix="Mining", count=18, asset_specs=[
        ("haul-road-cabinet", "fixed", "safety-critical", [_INDUSTRIAL_VENDOR_ALT]),
        ("environmental-monitor", "fixed", "standard", [_INDUSTRIAL_VENDOR]),
        ("fixed-plant-sensor", "fixed", "standard", [_INDUSTRIAL_VENDOR_ALT]),
    ]),
    dict(customer_id="CUST-MANUFACTURING-10", industry="manufacturing", name_prefix="Manufacturing", count=18, asset_specs=[
        ("production-line-plc", "fixed", "standard", [_INDUSTRIAL_VENDOR_ALT]),
        ("edge-cabinet", "fixed", "standard", [_INDUSTRIAL_VENDOR]),
        ("robotics-controller", "fixed", "standard", [_INDUSTRIAL_VENDOR_ALT]),
    ]),
    dict(customer_id="CUST-HEALTHCARE-11", industry="healthcare", name_prefix="Health", count=17, asset_specs=[
        ("patient-monitor", "mobile", "safety-critical", [_CUSTOMER_PLATFORM]),
        ("vaccine-cold-storage", "fixed", "safety-critical", [_CUSTOMER_PLATFORM]),
    ]),
]


def _generate_fleet_devices():
    generated = []
    city_cursor = 0
    counter = 100  # starts past the hand-authored ICCID-*-0001..0011 range above
    for tenant_idx, tenant in enumerate(_NEW_TENANTS):
        for i in range(tenant["count"]):
            asset_type, mobility_type, criticality_tier, vendors = tenant["asset_specs"][i % len(tenant["asset_specs"])]
            vendor = vendors[i % len(vendors)]
            suburb, state, postcode, lat, lon = _CITIES[city_cursor % len(_CITIES)]
            city_cursor += 1
            counter += 1
            # Small deterministic jitter so devices in the same city don't all sit on the
            # exact same coordinate -- not meant to be geographically precise, same
            # "hand-authored, honestly labeled" convention as the scenario JSONs (§6).
            jitter = (i % 7) * 0.01
            generated.append(dict(
                iccid=f"ICCID-GEN-{counter:04d}",
                msisdn=f"+61412{counter:06d}",
                session_ip=f"10.90.{tenant_idx + 1}.{(i % 250) + 1}",
                customer_id=tenant["customer_id"],
                industry=tenant["industry"],
                vendor=vendor,
                asset_name=f"{asset_type.replace('-', ' ').title()} {i + 1} - {suburb}",
                asset_type=asset_type,
                suburb=suburb, state=state, postcode=postcode,
                expected_geofence=json.dumps({
                    "type": "circle", "lat": lat + jitter, "lon": lon + jitter,
                    "radius_m": 500 if mobility_type == "mobile" else 150,
                }),
                criticality_tier=criticality_tier,
                mobility_type=mobility_type,
            ))
    return generated


DEVICES = DEVICES + _generate_fleet_devices()


def seed_devices():
    session = get_session()
    try:
        for d in DEVICES:
            existing = session.get(Device, d["iccid"])
            if existing is None:
                session.add(Device(**d))
            else:
                # Backfills fields onto rows seeded before they existed -- db.py's
                # auto-migration adds the column, but only this re-seed pass can fill in
                # a value for devices that were already there.
                for field in ("customer_id", "industry", "vendor"):
                    if getattr(existing, field) is None:
                        setattr(existing, field, d[field])
        session.commit()
    finally:
        session.close()
