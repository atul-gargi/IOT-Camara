"""Scenario Player (spec §12 FR-12).

Loads a versioned JSON scenario config, drives each device's event through
the full pipeline (Telstra + Cisco adapters -> geo-normalization -> triage
-> action executor), and performs the event-correlation grouping for
multi-device scenarios (spec §14.4 Scenario 4 / FR-8).
"""
import datetime
import json
import os

from app.adapters import telstra_adapter, cisco_adapter
from app import geo, triage, action_executor, weights_config
from app.config import SCENARIOS_DIR
from app.db import Action, AlertDismissal, AuditLog, Device, Incident, get_session


def list_scenarios() -> list[str]:
    if not os.path.isdir(SCENARIOS_DIR):
        return []
    return sorted(f[:-5] for f in os.listdir(SCENARIOS_DIR) if f.endswith(".json"))


def _load(scenario_name: str) -> dict:
    path = os.path.join(SCENARIOS_DIR, f"{scenario_name}.json")
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def scenario_device_iccids(scenario_name: str) -> list[str]:
    """Which devices a scenario JSON would affect, WITHOUT running it (2026-11-24 feature
    request: clicking a scenario in Simulators should preview its devices on the map, not
    immediately run it again). Just reads `cfg["events"]`, the same list `run_scenario`
    iterates -- raises FileNotFoundError same as `_load` if the name doesn't exist."""
    cfg = _load(scenario_name)
    return [e["device_iccid"] for e in cfg["events"] if e.get("device_iccid")]


def _verification_mismatch(result: str | None, match_rate: float | None) -> float | None:
    if result is None:
        return None
    if result == "TRUE":
        return 0.0
    if result == "FALSE":
        return 100.0
    if result == "PARTIAL":
        return 100.0 - (match_rate or 0.0)
    return None


def _process_device_event(session, scenario_name: str, event: dict, weights: dict, owner: str | None = None) -> Incident:
    device = session.get(Device, event["device_iccid"])
    na_cfg = event.get("network_availability", {})
    lv_cfg = event.get("location_verification")
    lr_cfg = event.get("location_retrieval")
    usage_cfg = event.get("usage")
    session_cfg = event.get("session")
    sms_cfg = event.get("sms_ping")
    gps_cfg = event.get("device_gps")
    # Reinstated as an optional 3rd signal for location-identity-inconsistency (2026-11-24:
    # "use any or all three inputs if available" alongside Telstra's and Cisco's). Still a
    # scripted "ground truth" straight from scenario config -- there's no real device-side
    # GPS ingestion API in this stack -- but it's now compared against Telstra's own real
    # network-measured point (Location Retrieval), not a fabricated "Cisco session
    # location" the way the earlier, removed 3-way check was. See the device_gps block
    # below and triage.score_identity_inconsistency for how it's used.

    api_calls = []  # spec: collapsible per-incident trace of every API call, input & output

    def _trace(api_name: str, inputs: dict, output: dict, derived: dict | None = None):
        # `derived` holds values this code computes ITSELF from the response (e.g. the
        # outage-overlap %), kept separate from `output` so the UI never implies the raw
        # API actually returned a field it didn't (Network Availability has no matchRate
        # of its own -- that's this app's geo-normalization layer, spec §9/§14.1).
        #
        # `_source` (live-sandbox / simulated / scenario-override / cisco-contract-simulation,
        # set by the adapter) is popped out into its own `source` key rather than left inside
        # `output` -- it's metadata about HOW this data was obtained, not a field the real API
        # actually returns, and leaving it in `output` would misrepresent the real response
        # shape (Copilot review 2026-11-19, finding #3: make live-vs-simulated evidence visible
        # without pretending it's part of the contract).
        output = dict(output)
        source = output.pop("_source", None)
        entry = {"api": api_name, "input": inputs, "output": output}
        if source is not None:
            entry["source"] = source
        if derived is not None:
            entry["derived"] = derived
        api_calls.append(entry)
        return entry

    # --- Telstra Loss of Connectivity (the triggering event itself) ---
    # A prior version read event["connectivity_loss"] as a plain boolean never actually passed
    # through the adapter -- FR-1 says "ingest connectivity-loss events (Telstra Loss of
    # Connectivity contract)" but no such API call was ever made or traced (Opus review L15).
    if event.get("connectivity_loss"):
        loc_input = {"msisdn": device.msisdn}
        loc_response = telstra_adapter.loss_of_connectivity_event(device.msisdn)
        _trace("Telstra Loss of Connectivity (subscription event)", loc_input, loc_response)

    # --- Telstra Network Availability ---
    # Every static-asset scenario relies on the device's own registered suburb/state/
    # postcode, but a moving asset's outage-relevant location changes leg by leg -- the
    # journey engine (journey_engine.py) passes an explicit per-event override here rather
    # than mutating the shared Device row. Falls back to the device's registered location
    # exactly as before when the event doesn't specify one (every existing scenario).
    loc_suburb = na_cfg.get("suburb", device.suburb)
    loc_state = na_cfg.get("state", device.state)
    loc_postcode = na_cfg.get("postcode", device.postcode)
    na_input = {"suburb": loc_suburb, "state": loc_state, "postcode": loc_postcode}
    na_response = telstra_adapter.get_network_availability(
        loc_suburb, loc_state, loc_postcode,
        sim_planned=na_cfg.get("planned", False),
        sim_current=na_cfg.get("current", False),
        sim_affected_area_wkt=na_cfg.get("affected_area_wkt"),
    )
    # O/TimeMatch/planned are derived from the actual response, not the scenario config directly --
    # a prior version derived these from na_cfg regardless of what the API call returned, which made
    # the live-vs-simulated distinction meaningless (Opus review finding H5).
    current_events = na_response.get("current", [])
    time_match = 100.0 if current_events else 0.0
    planned = bool(current_events[0].get("is_planned", False)) if current_events else False
    affected_area_from_response = current_events[0].get("affected_area") if current_events else None
    O = geo.outage_overlap_percent(
        device.geofence(), affected_area_from_response, na_cfg.get("suburb_match", False)
    )
    # O is computed by THIS code from the device's registered geofence vs. the outage area --
    # Network Availability itself never returns an overlap %, so a prior version left this
    # "why is this device considered impacted" step entirely invisible even though it's the
    # deciding factor behind outage-caused classification, including the suburb-match fallback
    # case where no affected_area polygon is available at all (ties to Scenario 1's device).
    na_derived = None
    if current_events:
        na_derived = {
            "outage_overlap_percent": O,
            "device_geofence": device.geofence(),
            "affected_area_wkt": affected_area_from_response,
            "fallback_suburb_match": affected_area_from_response is None,
            "suburb_match": na_cfg.get("suburb_match", False),
            "device_suburb": f"{loc_suburb}, {loc_state} {loc_postcode}",
        }
    _trace("Telstra Network Availability (GET /network-availability/v1/status)", na_input, na_response, na_derived)
    # Identifies WHICH outage this device's event was attributed to, so correlation-grouping
    # (§14.4/FR-8) only merges devices affected by the SAME outage, not any 2+ outage-caused
    # incidents in the same scenario run regardless of location (Opus review finding M8).
    outage_key = affected_area_from_response or f"{loc_suburb}|{loc_state}|{loc_postcode}"

    # --- Telstra Location Verification ---
    V = None
    if lv_cfg:
        geofence = device.geofence()
        lv_input = {
            "device": {"phoneNumber": device.msisdn},
            "area": {"areaType": "CIRCLE",
                      "center": {"latitude": geofence["lat"], "longitude": geofence["lon"]},
                      "radius": geofence["radius_m"]},
        }
        lv_response = telstra_adapter.verify_location(
            device.msisdn, geofence["lat"], geofence["lon"],
            geofence["radius_m"], lv_cfg["result"], lv_cfg.get("match_rate"),
        )
        _trace("Telstra Location Verification (POST /location-verification/verify)", lv_input, lv_response)
        V = _verification_mismatch(lv_response["verificationResult"], lv_response.get("matchRate"))

    # --- Telstra Location Retrieval (network-side point location) ---
    S = None
    if lr_cfg:
        telstra_radius_m = lr_cfg.get("radius_m", 100)
        lr_input = {"device": {"phoneNumber": device.msisdn}, "maxSurface": telstra_radius_m}
        lr_response = telstra_adapter.retrieve_location(
            device.msisdn, lr_cfg["lat"], lr_cfg["lon"], telstra_radius_m
        )
        c = lr_response["area"]["center"]
        new_area = {"lat": c["latitude"], "lon": c["longitude"], "radius_m": telstra_radius_m}

        # S ("stationary") only has real meaning for a permanently-sited asset -- a mobile
        # asset (a truck) is EXPECTED to be somewhere different each reading, so "it moved"
        # is not evidence of anything for one, and asserting a stationary/moved verdict
        # anyway would be guessing. Left None (excluded from score_fault's formula, not
        # defaulted to 0) for mobile devices, same treatment as every other unavailable signal.
        #
        # Persisting the reading itself (last_known_lat/lon/at) is a SEPARATE question from
        # "is stationarity a fault signal" -- it's just "where was this asset actually seen",
        # which is exactly as true for a mobile asset as a fixed one. Fix 2026-11-21: this used
        # to be nested inside the `mobility_type == "fixed"` branch too, so a mobile device's
        # Map/Diagnostics "last known location" (and the suspend_sim approve reminder that
        # points an operator at it) silently never got a reading at all -- even for Scenario
        # 2's Port Botany truck, the system's own flagship "possible cargo theft" case, despite
        # a real Location Retrieval call fetching real coordinates for it on every run.
        overlap_for_trace = None
        if device.mobility_type == "fixed":
            if device.last_known_lat is None:
                # First-ever reading for this device: bootstrap from its registered
                # geofence (§7) -- "assume it starts out where it was installed" is a
                # defensible baseline; there is no prior Location Retrieval call to compare
                # against otherwise.
                geofence = device.geofence()
                device.last_known_lat = geofence["lat"]
                device.last_known_lon = geofence["lon"]
                device.last_known_radius_m = geofence["radius_m"]
            last_known_area = {
                "lat": device.last_known_lat, "lon": device.last_known_lon,
                "radius_m": device.last_known_radius_m,
            }
            overlap_for_trace = geo.area_overlap_percent(new_area, last_known_area)
            S = 100.0 if overlap_for_trace >= triage.CORRELATION_OVERLAP_THRESHOLD else 0.0

        device.last_known_lat = c["latitude"]
        device.last_known_lon = c["longitude"]
        device.last_known_radius_m = telstra_radius_m
        device.last_known_at = datetime.datetime.utcnow()

        _trace(
            "Telstra Location Retrieval (POST /location-retrieval/retrieve)", lr_input, lr_response,
            derived={
                "new_area": new_area,
                "mobility_type": device.mobility_type,
                "stationary_overlap_percent": overlap_for_trace,
                "stationary": S,
            } if device.mobility_type == "fixed" else {
                "new_area": new_area, "mobility_type": device.mobility_type,
                "note": "position-overlap not evaluated for a mobile asset -- movement is expected, not a fault signal",
            },
        )

    # --- Device GPS (self-reported) ---
    # Compared against Telstra's own real network-measured point when one was taken
    # (Location Retrieval, above) rather than the device's static registered geofence --
    # a device claiming to be at its expected address is NOT informative on its own (a
    # spoofed app can just report the expected address); it's a disagreement with the
    # network's OWN measurement that's the actual tell.
    G = None
    if gps_cfg:
        reference_area = new_area if lr_cfg else device.geofence()
        gps_radius_m = gps_cfg.get("accuracy_m", 20)
        gps_area = {"lat": gps_cfg["lat"], "lon": gps_cfg["lon"], "radius_m": gps_radius_m}
        gps_overlap = geo.area_overlap_percent(gps_area, reference_area)
        G = 100.0 - gps_overlap
        _trace(
            "Device GPS (self-reported)",
            {"lat": gps_cfg["lat"], "lon": gps_cfg["lon"], "accuracy_m": gps_radius_m},
            {"lat": gps_cfg["lat"], "lon": gps_cfg["lon"],
             "_source": "device-self-reported (simulated -- no real ingestion API exists for this)"},
            derived={
                "compared_against": "Telstra network-measured location" if lr_cfg else "registered expected geofence",
                "mismatch_score": G,
            },
        )

    # --- Cisco Usage ---
    U = None
    if usage_cfg:
        usage_input = {"iccid": device.iccid, **usage_cfg}
        usage_response = cisco_adapter.get_device_usage(
            device.iccid, usage_cfg["usage_mb"], usage_cfg["baseline_mb"],
            usage_cfg.get("zero_usage", False), usage_cfg.get("roaming_change", False),
        )
        _trace("Cisco Get Device Usage", usage_input, usage_response)
        U = cisco_adapter.usage_anomaly_score(usage_response)

    # --- Cisco Usage by Zone (2026-11-26: wired up for real, previously defined but never
    # called at all) -- optional, scenario-supplied like device_gps above: only present
    # when a scenario is actually demonstrating a zone-concentration finding, so an
    # incident with no `zone_check` block scores exactly as it always has (Z stays None
    # and drops out of score_identity_inconsistency's weighted average entirely, same
    # pattern as G). `expected_zone: false` means the zone just checked is NOT where this
    # device is registered to be -- that's what makes a high usage share there suspicious.
    Z = None
    zone_cfg = usage_cfg.get("zone_check") if usage_cfg else None
    if zone_cfg:
        zone_input = {"iccid": device.iccid, "zone": zone_cfg["zone"]}
        zone_response = cisco_adapter.get_device_usage_by_zone(
            device.iccid, zone_cfg["zone"], zone_cfg["zone_usage_mb"],
        )
        _trace("Cisco Get Device Usage by Zone", zone_input, zone_response)
        Z = cisco_adapter.zone_usage_mismatch_score(
            zone_response, usage_cfg.get("usage_mb", 0.0), zone_cfg.get("expected_zone", True),
        )

    # --- Cisco Session Details ---
    # Real, documented response fields only (confirmed against developer.cisco.com/docs/
    # control-center/get-session-details/): iccid, dateSessionStarted, dateSessionEnded,
    # ipAddress, ipv6Address. No location field exists on this API at all -- a prior version
    # invented a `sessionLocation` lat/lon here and used it as a "3rd independent location
    # source" for spoof detection, which wasn't a simulation of anything Cisco's real API
    # does. This call is still genuinely useful evidence (was there a recent/active session,
    # did it end abruptly), just never for location -- see triage.py's score_spoof docstring.
    if session_cfg:
        session_input = {"iccid": device.iccid, "ip": session_cfg.get("ip", device.session_ip)}
        session_response = cisco_adapter.get_session_details(
            device.iccid, session_cfg.get("ip", device.session_ip),
        )
        _trace("Cisco Get Session Details", session_input, session_response)

    # --- Cisco Send SMS diagnostic ping ---
    P = None
    if sms_cfg and sms_cfg.get("attempted"):
        sms_input = {"iccid": device.iccid, "msisdn": device.msisdn, "message": "diagnostic ping"}
        sms_response = cisco_adapter.send_sms(
            device.iccid, device.msisdn, "diagnostic ping", sms_cfg.get("will_succeed", True)
        )
        _trace("Cisco Send SMS (diagnostic ping)", sms_input, sms_response)
        P = 100.0 if sms_response["status"] == "FAILED" else 0.0

    # S is computed above, in the Location Retrieval block, from real position-overlap data
    # (not a scripted scenario flag) -- None for a mobile device or when no Location Retrieval
    # call was made at all, rather than ever being guessed.

    signals = {"O": O, "TimeMatch": time_match, "V": V, "U": U, "P": P, "S": S, "G": G, "Z": Z}
    # mobility_type isn't a scoring signal -- it's only read by derive_sub_reason to tell
    # "moved" apart from "tampered with" for a location/identity-inconsistency classification.
    result = triage.classify({**signals, "mobility_type": device.mobility_type}, weights)

    incident = Incident(
        device_iccid=device.iccid,
        idempotency_key=f"device:{device.iccid}",
        scenario=scenario_name,
        classification=result["classification"],
        confidence_score=result["confidence_score"],
        corroboration_count=result["corroboration_count"],
        planned=planned,
        status="classified",
        owner=owner,
        evidence_json=json.dumps({
            "signals": signals,
            "scores": result["scores"],
            "sub_reason": result.get("sub_reason"),
            "weights_used": weights,
            "api_calls": api_calls,
            "outage_key": outage_key,
        }),
    )
    session.add(incident)
    session.flush()
    return incident


def _finalize_batch(session, scenario_name: str, device_incidents: list[Incident], owner: str | None = None) -> list[Incident]:
    """Correlates `device_incidents` sharing the same outage_key into parent incidents
    (2+ members only), then runs action_executor on everything not absorbed into one --
    factored out of run_scenario (2026-11-24) so the dynamic custom-outage simulation
    (any user-chosen suburb, no fixed device list) can reuse the exact same
    correlation/action logic instead of a second, drifting copy of it."""
    parent_incidents = []
    correlated_ids = set()
    if len(device_incidents) >= 2:
        evidence = [json.loads(i.evidence_json) for i in device_incidents]
        incident_dicts = [
            {"classification": i.classification, "scores": ev["scores"], "outage_key": ev["outage_key"]}
            for i, ev in zip(device_incidents, evidence)
        ]
        # Each group is a set of devices sharing the SAME outage_key (§14.1 M8 fix) -- a
        # scenario with two distinct, unrelated simultaneous outages correctly produces two
        # separate parent incidents, not one incident merging unrelated outages.
        groups = triage.group_correlated_incidents(incident_dicts)
        for group_indices in groups:
            outage_members = [device_incidents[i] for i in group_indices]
            avg_conf = sum(i.confidence_score for i in outage_members) / len(outage_members)
            member_iccids = sorted(i.device_iccid for i in outage_members)
            parent_incident = Incident(
                device_iccid=None,
                idempotency_key=f"group:{','.join(member_iccids)}",
                scenario=scenario_name,
                classification="outage-caused",
                confidence_score=avg_conf,
                corroboration_count=0,
                planned=outage_members[0].planned,
                status="escalated" if not outage_members[0].planned else "suppressed",
                owner=owner,
                evidence_json=json.dumps({
                    "note": "correlated parent incident (FR-8) -- de-duplicates N simultaneous "
                            "connectivity-loss events inside one outage polygon into one incident",
                    "member_incident_ids": [i.id for i in outage_members],
                    "outage_key": incident_dicts[group_indices[0]]["outage_key"],
                }),
            )
            session.add(parent_incident)
            session.flush()
            for i in outage_members:
                i.group_incident_id = parent_incident.id
                correlated_ids.add(i.id)
            session.flush()
            action_executor.execute_action(session, parent_incident, None)
            parent_incidents.append(parent_incident)
        session.commit()

    # Any device incident NOT absorbed into a correlated parent gets its own action
    # (e.g. a device-fault classification mixed in among an outage-affected group).
    for i in device_incidents:
        if i.id not in correlated_ids:
            device = session.get(Device, i.device_iccid) if i.device_iccid else None
            action_executor.execute_action(session, i, device)

    return parent_incidents


class TenantScenarioError(ValueError):
    """Raised when a tenant-scoped caller tries to run a scenario/outage that touches a
    device outside its own fleet (2026-11-25 feature request: "disable Simulator
    scenarios which are outside national freight IOT devices") -- the router maps this to
    a 403, not the 404 ValueError already means elsewhere in this module."""


def run_scenario(scenario_name: str, tenant: str | None = None, owner: str | None = None) -> dict:
    cfg = _load(scenario_name)
    if tenant is not None:
        # Belt-and-suspenders with the frontend disabling these buttons for a tenant
        # login (SimulatorsPage.jsx) -- the API itself must refuse a crafted request that
        # would create/execute actions against a device outside the caller's own fleet.
        from app.tenant_scope import tenant_device_iccids
        session = get_session()
        try:
            tenant_iccids = tenant_device_iccids(session, tenant) or set()
        finally:
            session.close()
        scenario_iccids = {e["device_iccid"] for e in cfg["events"] if e.get("device_iccid")}
        if not scenario_iccids <= tenant_iccids:
            raise TenantScenarioError(
                f"scenario '{scenario_name}' affects a device outside this tenant's own fleet"
            )
    session = get_session()
    try:
        weights = weights_config.get_weights(session, owner)
        device_incidents = []
        for event in cfg["events"]:
            incident = _process_device_event(session, scenario_name, event, weights, owner)
            device_incidents.append(incident)

        parent_incidents = _finalize_batch(session, scenario_name, device_incidents, owner)

        # --- Auto-resolve on restoration (FR-10 / Opus review M11a) ---
        # A prior version had no automatic resolution at all -- `resolve_incident` was a
        # manual, non-cascading button that computed downtime but never persisted it. This
        # scenario-scripted "restoration" block is the most honest proxy available in a
        # scenario-replay POC for "connectivity was restored": a real deployment would trigger
        # this from a second Loss-of-Connectivity-cleared webhook rather than a config field,
        # but the resolution/cascade/persistence logic itself (_do_resolve) is the real behavior
        # that would run either way.
        restoration = cfg.get("restoration")
        if restoration:
            # `_finalize_batch` only ever creates a parent for a group of 2+ (see
            # triage.group_correlated_incidents) -- so if no parents came back, nothing
            # was correlated at all, and every device incident is still its own target.
            targets = parent_incidents if parent_incidents else device_incidents
            for target in targets:
                resolved_at = target.created_at + datetime.timedelta(seconds=restoration.get("delay_seconds", 0))
                _do_resolve(session, target, resolved_at, "auto")
            session.commit()

        session.commit()
        return {
            "scenario": scenario_name,
            "device_incident_ids": [i.id for i in device_incidents],
            "parent_incident_ids": [p.id for p in parent_incidents],
        }
    finally:
        session.close()


def run_custom_outage(suburb: str, state: str | None = None, tenant: str | None = None, owner: str | None = None) -> dict:
    """Generic 'declare an unplanned outage in any suburb' simulation (2026-11-24 feature
    request) -- unlike the 8 hand-authored scenario JSONs, this has no fixed device list:
    every seeded device registered to the given suburb (and state, if given, to
    disambiguate a shared suburb name across states) is treated as subscribed to this
    outage and gets a real connectivity-loss event run through the exact same engine
    every other scenario uses (_process_device_event). No affected_area WKT polygon
    exists for an arbitrary user-typed suburb, so this uses the same suburb/state/postcode
    fallback-match convention every hand-authored scenario already falls back to when it
    has no polygon either (see geo.outage_overlap_percent).

    `tenant` (2026-11-25 feature request: "disable Simulator scenarios which are outside
    national freight IOT devices") additionally restricts the match to that tenant's own
    devices -- a tenant login can only ever declare an outage affecting its own fleet, not
    merely have the OTHER tenants' matching devices hidden from the result afterward.

    All matched devices are given the SAME literal suburb/state/postcode strings (not each
    device's own registered values) so they share one outage_key and correlate into a
    single parent incident when there's more than one -- matching "one outage, several
    subscribed devices", not several unrelated per-device outages that happen to share a
    name."""
    session = get_session()
    try:
        weights = weights_config.get_weights(session, owner)
        suburb_norm = suburb.strip()
        suburb_lower = suburb_norm.lower()
        state_lower = state.strip().lower() if state else None
        matched = [
            d for d in session.query(Device).all()
            if (d.suburb or "").strip().lower() == suburb_lower
            and (state_lower is None or (d.state or "").strip().lower() == state_lower)
            and (tenant is None or d.customer_id == tenant)
        ]
        scenario_name = f"custom_outage_{suburb_lower.replace(' ', '_')}"

        device_incidents = []
        if matched:
            canonical_state = state or matched[0].state
            canonical_postcode = matched[0].postcode
            for device in matched:
                event = {
                    "device_iccid": device.iccid,
                    "connectivity_loss": True,
                    "network_availability": {
                        "suburb": suburb_norm, "state": canonical_state, "postcode": canonical_postcode,
                        "planned": False, "current": True, "suburb_match": True,
                    },
                }
                incident = _process_device_event(session, scenario_name, event, weights, owner)
                device_incidents.append(incident)

        parent_incidents = _finalize_batch(session, scenario_name, device_incidents, owner)
        session.commit()
        return {
            "scenario": scenario_name,
            "suburb": suburb_norm,
            "matched_device_count": len(matched),
            "device_incident_ids": [i.id for i in device_incidents],
            "parent_incident_ids": [p.id for p in parent_incidents],
        }
    finally:
        session.close()


def _do_resolve(session, target: Incident, resolved_at: datetime.datetime, resolved_by: str) -> list[int]:
    """Resolves `target` and, if it's a correlated parent, cascades to every member
    incident sharing its group_incident_id -- a prior version only resolved the single
    row it was given, so a Scenario 4-style parent incident could be "resolved" while
    its four member incidents stayed `classified` forever (Opus review M11a). Persists
    `downtime_seconds`/`resolved_by` on each row and writes an audit entry, instead of
    computing downtime and only returning it in the API response."""
    resolved_ids = []

    def _resolve_one(inc: Incident):
        inc.status = "resolved"
        inc.resolved_at = resolved_at
        inc.downtime_seconds = (resolved_at - inc.created_at).total_seconds()
        inc.resolved_by = resolved_by
        session.add(AuditLog(
            incident_id=inc.id, event_type="incident.resolved",
            detail_json=json.dumps({"downtime_seconds": inc.downtime_seconds, "resolved_by": resolved_by}),
        ))
        resolved_ids.append(inc.id)

    if target.device_iccid is None:
        for child in session.query(Incident).filter_by(group_incident_id=target.id).all():
            _resolve_one(child)
    _resolve_one(target)
    session.flush()
    return resolved_ids


def reset_demo_data(owner: str | None = None) -> dict:
    """Demo/testing-only reset (mirrors weights_config.py's /api/config/reset): wipes every
    incident, action, and audit-log entry, and clears each device's `last_known_*` fields
    (Continuum's own memory of its last Location Retrieval reading, §16.9) back to unset so
    the next scenario run bootstraps fresh from the registered geofence rather than comparing
    against a stale reading from a previous test run. Leaves devices, their registry fields
    (customer_id/asset_type/criticality_tier/mobility_type/expected_geofence), and the
    weights config untouched -- this resets *events*, not the fleet or its configuration.

    `owner` (2026-11-25, self-serve dNNN logins): scopes the wipe to just that owner's OWN
    incidents/actions/audit entries, leaving everyone else's demo run untouched -- a
    concurrent user's "start fresh for me" can't blow away another user's in-progress
    session. Device `last_known_*` is deliberately left alone in this scoped path (that
    memory is shared, global device state, not owned by any one login -- resetting it would
    yank another user's truck marker on the map out from under them)."""
    session = get_session()
    try:
        if owner is not None:
            owned_incident_ids = [i.id for i in session.query(Incident.id).filter_by(owner=owner).all()]
            deleted_audit = (
                session.query(AuditLog).filter(AuditLog.incident_id.in_(owned_incident_ids)).delete(synchronize_session=False)
                if owned_incident_ids else 0
            )
            deleted_actions = (
                session.query(Action).filter(Action.incident_id.in_(owned_incident_ids)).delete(synchronize_session=False)
                if owned_incident_ids else 0
            )
            deleted_incidents = session.query(Incident).filter_by(owner=owner).delete(synchronize_session=False)
            session.query(AlertDismissal).filter_by(owner=owner).delete(synchronize_session=False)
            session.commit()
            return {
                "incidents_deleted": deleted_incidents,
                "actions_deleted": deleted_actions,
                "audit_entries_deleted": deleted_audit,
                "devices_reset": 0,
            }
        deleted_audit = session.query(AuditLog).delete()
        deleted_actions = session.query(Action).delete()
        deleted_incidents = session.query(Incident).delete()
        session.query(AlertDismissal).delete()
        reset_devices = (
            session.query(Device)
            .filter(Device.last_known_lat.isnot(None))
            .update({
                Device.last_known_lat: None,
                Device.last_known_lon: None,
                Device.last_known_radius_m: None,
                Device.last_known_at: None,
            })
        )
        session.commit()
        return {
            "incidents_deleted": deleted_incidents,
            "actions_deleted": deleted_actions,
            "audit_entries_deleted": deleted_audit,
            "devices_reset": reset_devices,
        }
    finally:
        session.close()


def resolve_incident(incident_id: int, operator: str = "operator") -> dict:
    """Manual resolve (dashboard "Mark resolved" button). Resolving any member of a
    correlated group resolves the whole group together, not just the clicked row --
    see _do_resolve's docstring for why that cascade matters."""
    session = get_session()
    try:
        incident = session.get(Incident, incident_id)
        if incident is None:
            raise ValueError("incident not found")
        target = incident
        if incident.group_incident_id is not None:
            target = session.get(Incident, incident.group_incident_id)

        resolved_at = datetime.datetime.utcnow()
        resolved_ids = _do_resolve(session, target, resolved_at, operator)
        session.commit()
        return {"incident_id": incident_id, "resolved_ids": resolved_ids, "downtime_seconds": target.downtime_seconds}
    finally:
        session.close()
