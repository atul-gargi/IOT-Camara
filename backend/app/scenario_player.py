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
from app.db import AuditLog, Device, Incident, get_session


def list_scenarios() -> list[str]:
    if not os.path.isdir(SCENARIOS_DIR):
        return []
    return sorted(f[:-5] for f in os.listdir(SCENARIOS_DIR) if f.endswith(".json"))


def _load(scenario_name: str) -> dict:
    path = os.path.join(SCENARIOS_DIR, f"{scenario_name}.json")
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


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


def _process_device_event(session, scenario_name: str, event: dict, weights: dict) -> Incident:
    device = session.get(Device, event["device_iccid"])
    na_cfg = event.get("network_availability", {})
    lv_cfg = event.get("location_verification")
    lr_cfg = event.get("location_retrieval")
    usage_cfg = event.get("usage")
    session_cfg = event.get("session")
    sms_cfg = event.get("sms_ping")
    device_gps = event.get("device_reported_gps")
    device_point = (device_gps["lat"], device_gps["lon"]) if device_gps else None

    api_calls = []  # spec: collapsible per-incident trace of every API call, input & output

    def _trace(api_name: str, inputs: dict, output: dict, derived: dict | None = None):
        # `derived` holds values this code computes ITSELF from the response (e.g. the
        # outage-overlap %), kept separate from `output` so the UI never implies the raw
        # API actually returned a field it didn't (Network Availability has no matchRate
        # of its own -- that's this app's geo-normalization layer, spec §9/§14.1).
        entry = {"api": api_name, "input": inputs, "output": output}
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
    na_input = {"suburb": device.suburb, "state": device.state, "postcode": device.postcode}
    na_response = telstra_adapter.get_network_availability(
        device.suburb, device.state, device.postcode,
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
            "device_suburb": f"{device.suburb}, {device.state} {device.postcode}",
        }
    _trace("Telstra Network Availability (GET /network-availability/v1/status)", na_input, na_response, na_derived)
    # Identifies WHICH outage this device's event was attributed to, so correlation-grouping
    # (§14.4/FR-8) only merges devices affected by the SAME outage, not any 2+ outage-caused
    # incidents in the same scenario run regardless of location (Opus review finding M8).
    outage_key = affected_area_from_response or f"{device.suburb}|{device.state}|{device.postcode}"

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
    telstra_point = None
    if lr_cfg:
        lr_input = {"device": {"phoneNumber": device.msisdn}, "maxSurface": lr_cfg.get("radius_m", 100)}
        lr_response = telstra_adapter.retrieve_location(
            device.msisdn, lr_cfg["lat"], lr_cfg["lon"], lr_cfg.get("radius_m", 100)
        )
        _trace("Telstra Location Retrieval (POST /location-retrieval/retrieve)", lr_input, lr_response)
        c = lr_response["area"]["center"]
        telstra_point = (c["latitude"], c["longitude"])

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

    # --- Cisco Session Details ---
    cisco_point = None
    if session_cfg:
        session_input = {"iccid": device.iccid, "ip": session_cfg.get("ip", device.session_ip)}
        session_response = cisco_adapter.get_session_details(
            device.iccid, session_cfg.get("ip", device.session_ip),
            session_cfg.get("lat"), session_cfg.get("lon"),
        )
        loc = session_response.get("sessionLocation")
        if loc and loc.get("latitude") is not None:
            cisco_point = (loc["latitude"], loc["longitude"])
        _trace("Cisco Get Session Details", session_input, session_response)

    # --- 3-way location disagreement (used in the location-spoofed score formula) ---
    D = None
    if sum(p is not None for p in (telstra_point, cisco_point, device_point)) >= 2:
        D = geo.three_way_disagreement([telstra_point, cisco_point, device_point])

    # Corroboration source C (spec §15.1): Cisco-session-vs-device-GPS distance SPECIFICALLY,
    # not the overall 3-way D above -- D is also driven by the Telstra-vs-GPS gap, which is the
    # same evidence V already measures. Conflating them let a single signal masquerade as two
    # independent corroboration sources (Opus review finding C1).
    Dc = geo.pairwise_disagreement_km_scaled(cisco_point, device_point)

    # Like O above, D/Dc are computed by THIS code from three independently-sourced points --
    # none of Location Retrieval, Get Session Details or the device's self-reported GPS ever
    # returns a "these disagree by N km" figure on its own, so without this, the single most
    # important evidence behind a location-spoofed verdict (the fact that three sources point
    # at three different places) was never visible anywhere in the UI, only the final D/Dc
    # numbers in the evidence grid.
    location_points_derived = None
    if sum(p is not None for p in (telstra_point, cisco_point, device_point)) >= 2:
        location_points_derived = {
            "telstra_point": telstra_point,
            "cisco_point": cisco_point,
            "device_reported_point": device_point,
            "three_way_disagreement_km": D,
            "cisco_vs_device_km_scaled": Dc,
        }
        # Attach to the last location-bearing call made (session details if present, else
        # location retrieval) so the diagram sits next to evidence the reviewer already expanded.
        for entry in reversed(api_calls):
            if entry["api"].startswith("Cisco Get Session Details") or entry["api"].startswith("Telstra Location Retrieval"):
                entry["derived"] = location_points_derived
                break

    # --- Cisco Send SMS diagnostic ping ---
    P = None
    if sms_cfg and sms_cfg.get("attempted"):
        sms_input = {"iccid": device.iccid, "msisdn": device.msisdn, "message": "diagnostic ping"}
        sms_response = cisco_adapter.send_sms(
            device.iccid, device.msisdn, "diagnostic ping", sms_cfg.get("will_succeed", True)
        )
        _trace("Cisco Send SMS (diagnostic ping)", sms_input, sms_response)
        P = 100.0 if sms_response["status"] == "FAILED" else 0.0

    S = 100.0 if event.get("stationary") else (0.0 if "stationary" in event else None)

    signals = {"O": O, "TimeMatch": time_match, "V": V, "D": D, "Dc": Dc, "U": U, "P": P, "S": S}
    result = triage.classify(signals, weights)

    incident = Incident(
        device_iccid=device.iccid,
        idempotency_key=f"device:{device.iccid}",
        scenario=scenario_name,
        classification=result["classification"],
        confidence_score=result["confidence_score"],
        corroboration_count=result["corroboration_count"],
        planned=planned,
        status="classified",
        evidence_json=json.dumps({
            "signals": signals,
            "scores": result["scores"],
            "weights_used": weights,
            "api_calls": api_calls,
            "outage_key": outage_key,
        }),
    )
    session.add(incident)
    session.flush()
    return incident


def run_scenario(scenario_name: str) -> dict:
    cfg = _load(scenario_name)
    session = get_session()
    try:
        weights = weights_config.get_weights(session)
        device_incidents = []
        for event in cfg["events"]:
            incident = _process_device_event(session, scenario_name, event, weights)
            device_incidents.append(incident)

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
            targets = parent_incidents if parent_incidents else [
                i for i in device_incidents if i.id not in correlated_ids
            ]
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
