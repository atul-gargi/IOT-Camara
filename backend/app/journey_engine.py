"""Live Journey engine: a single moving cold-chain truck (Melbourne -> Sydney) walking
through a richer sequence than the 8 discrete scenarios in scenario_player.py (user
request, 2026-11-20). Two genuinely new pieces here; everything else deliberately reuses
the existing reactive pipeline unchanged:

- Legs 1/2 (predicted transit-time-vs-cold-chain-tolerance through an outage area ahead)
  have no existing analog -- this is ETA math against a tolerance, not evidence-fusion
  scoring, so these Incident rows are constructed DIRECTLY, bypassing triage.classify()
  the same way a correlated parent incident already does (scenario_player.py, §14.4).
- Legs 3/4 (an actual connectivity-loss event with no outage present, and a route
  deviation) are just two more events fed through scenario_player._process_device_event()
  -- the exact same reactive engine every other scenario uses, with a moving device.

Every leg is created LAZILY, on demand, via trigger_leg() -- never batch-created the moment
some earlier gate clears. Fix 2026-11-20 (legs 3/4): they used to both be created together,
inside continue_journey(), the instant the leg-2 reroute was approved -- so a
route-deviation flag could appear before the truck had even reached the earlier
connectivity-loss point, or before a human had been asked to dispatch a technician for it.
Fix 2026-11-21 (leg 2): the planned outage used to be created immediately at
start_journey(), on the reasoning that "planned" is foreseeable in advance -- but per user
feedback, Continuum shouldn't surface it until the truck has just cleared the unplanned
outage, not at trip origin. So every leg now follows the same rule: created only once the
truck's simulated position actually warrants it (frontend-driven), with a same-package
dependency gate (`_REQUIRES_LEG_FIRST` / the reroute-approved check) enforcing the logical
ordering as a backend invariant, not just a frontend timing convention.

Feature 2026-11-21 (leg 1, ETR-informed reroute-or-ignore): leg 1's transit-vs-tolerance
math can land "red" too, same mechanism as leg 2 (classification -> action_executor's
`reroute`, always pending-approval). Unlike leg 2 though, BOTH decisions are fully
scripted here: Approve reroutes (logged, no separate detour mapped for this short zone in
the demo); Reject is a legitimate "ignore it, the outage is short" outcome -- not a dead
end -- since the leg's Network Availability data can carry an ETR (Expected Time to
Restore, read back from the response's `duration` field via `sim_duration_minutes`) that
gives a human a real basis for either choice. See journey_melbourne_sydney.json's leg-1
`duration_minutes` for how a scenario supplies one.
"""
import datetime
import json
import os

from app import scenario_player, action_executor, weights_config
from app.adapters import telstra_adapter
from app.config import JOURNEYS_DIR
from app.db import Device, Incident, get_session

_LAZY_PREDICTIVE_LEG_TYPES = {"unplanned_outage_transit", "planned_outage_ahead"}
# Both reactive legs are lazy too (see module docstring) -- gated additionally on the
# leg-2 reroute action being approved first, since physically the truck can't reach either
# of them without having passed that decision point.
_LAZY_REACTIVE_LEG_TYPES = {"connectivity_loss_no_outage", "route_deviation"}
# A predictive leg that can't be triggered until another leg's incident already exists --
# currently just the planned outage, which per user feedback (2026-11-21) shouldn't
# surface until the truck has just cleared the unplanned outage, not at trip origin.
_REQUIRES_LEG_FIRST = {"planned_outage_ahead": "unplanned_outage_transit"}


def list_journeys() -> list[str]:
    if not os.path.isdir(JOURNEYS_DIR):
        return []
    return sorted(f[:-5] for f in os.listdir(JOURNEYS_DIR) if f.endswith(".json"))


def _load(journey_name: str) -> dict:
    path = os.path.join(JOURNEYS_DIR, f"{journey_name}.json")
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def journey_device_iccid(journey_name: str) -> str:
    """Which device a journey belongs to -- lets the router (2026-11-25 feature request:
    "All pages should be filtered only for National Freight") check tenant ownership
    before letting a login start/advance/reroute it, the same way every other
    device-touching endpoint now does (see tenant_scope.incident_visible_to_tenant)."""
    return _load(journey_name)["device_iccid"]


def _trace(api_calls: list, api_name: str, inputs: dict, output: dict):
    # Same `_source`-popping convention as scenario_player._trace -- metadata about how the
    # data was obtained is kept out of `output` so the evidence panel never implies the real
    # API returned a field it doesn't (Copilot review 2026-11-19, finding #3).
    output = dict(output)
    source = output.pop("_source", None)
    entry = {"api": api_name, "input": inputs, "output": output}
    if source is not None:
        entry["source"] = source
    api_calls.append(entry)


def _interpolate_position(route: list, km: float) -> tuple[float, float]:
    """Same linear interpolation JourneyPage.jsx uses to draw the truck along the route --
    duplicated here (small, self-contained) so the backend can stamp a device's
    last-known location at the exact point a leg's incident is raised, instead of only
    the frontend's animation knowing where the truck actually is at that moment."""
    if km <= route[0]["km"]:
        return route[0]["lat"], route[0]["lon"]
    for a, b in zip(route, route[1:]):
        if km <= b["km"]:
            t = 0.0 if b["km"] == a["km"] else (km - a["km"]) / (b["km"] - a["km"])
            return a["lat"] + (b["lat"] - a["lat"]) * t, a["lon"] + (b["lon"] - a["lon"]) * t
    last = route[-1]
    return last["lat"], last["lon"]


def _update_device_location(device: Device, lat: float, lon: float, radius_m: float = 300.0):
    # Continuum's own memory of "where was this asset last seen" (see Device model's own
    # docstring -- CAMARA Location Retrieval has no history of its own, so this is the only
    # place that memory lives). In the real world this gets refreshed by an actual Telstra
    # CAMARA Location Retrieval call or the device's own reported GPS; here the journey
    # simulation feeds it the truck's simulated position at the moment each leg's incident
    # is raised. Fix 2026-11-21: this was never being written at all, so the Dashboard map
    # and Device Registry kept showing the truck's static home-depot registration while
    # Fleet Pulse showed it moving -- two different "current locations" for the same device.
    device.last_known_lat = lat
    device.last_known_lon = lon
    device.last_known_radius_m = radius_m
    device.last_known_at = datetime.datetime.utcnow()


def _predict(leg: dict, speed_kmh: float, tolerance_minutes: float) -> dict:
    distance_km = leg["exit_km"] - leg["enter_km"]
    predicted_minutes = (distance_km / speed_kmh) * 60.0
    severity = "amber" if predicted_minutes <= tolerance_minutes else "red"
    return {
        "distance_km": distance_km,
        "speed_kmh": speed_kmh,
        "predicted_minutes": round(predicted_minutes, 1),
        "tolerance_minutes": tolerance_minutes,
        "severity": severity,
    }


def _create_transit_incident(session, journey_name: str, device: Device, leg: dict,
                              speed_kmh: float, tolerance_minutes: float, route: list,
                              owner: str | None = None) -> Incident:
    lat, lon = _interpolate_position(route, leg["enter_km"])
    _update_device_location(device, lat, lon)

    na_cfg = leg["network_availability"]
    api_calls = []

    # The unplanned leg's triggering signal IS a Loss of Connectivity subscription event --
    # the truck's own connection just dropped the instant it entered the outage area, which
    # is a different (and more honest) story than the planned leg, where Continuum already
    # knows about the scheduled maintenance window in advance and is reasoning about it
    # ahead of time, not reacting to a connectivity drop that already happened (user
    # feedback 2026-11-21). Reuses the exact same adapter call scenario_player.py already
    # makes for every other connectivity-loss-triggered incident (see its own §80-87) --
    # no new API shape, just applied to this leg too.
    if not na_cfg.get("planned", False):
        loc_response = telstra_adapter.loss_of_connectivity_event(device.msisdn)
        _trace(api_calls, "Telstra Loss of Connectivity (subscription event)",
               {"msisdn": device.msisdn}, loc_response)

    na_response = telstra_adapter.get_network_availability(
        na_cfg["suburb"], na_cfg["state"], na_cfg["postcode"],
        sim_planned=na_cfg.get("planned", False),
        sim_current=na_cfg.get("current", False),
        sim_affected_area_wkt=None,
        sim_duration_minutes=na_cfg.get("duration_minutes"),
    )
    _trace(api_calls, "Telstra Network Availability (GET /network-availability/v1/status)",
           {"suburb": na_cfg["suburb"], "state": na_cfg["state"], "postcode": na_cfg["postcode"]},
           na_response)

    prediction = _predict(leg, speed_kmh, tolerance_minutes)
    # ETR (Expected Time to Restore) -- read back from the actual Network Availability
    # response, not re-derived from the leg's own config, so the evidence panel only ever
    # shows what the (simulated or, one day, live) API actually returned (2026-11-21: the
    # unplanned-outage leg's reroute-or-ignore decision is informed by this).
    current_events = na_response.get("current") or []
    duration_seconds = current_events[0].get("duration") if current_events else None
    prediction["eta_restore_minutes"] = round(duration_seconds / 60.0, 1) if duration_seconds else None
    confidence_score = min(100.0, round(
        prediction["predicted_minutes"] / tolerance_minutes * 100.0, 1
    ))
    classification = f"outage-transit-{prediction['severity']}"

    incident = Incident(
        device_iccid=device.iccid,
        idempotency_key=f"device:{device.iccid}:leg:{leg['type']}",
        scenario=journey_name,
        classification=classification,
        confidence_score=confidence_score,
        corroboration_count=0,  # not a corroboration-based classification -- see module docstring
        planned=bool(na_cfg.get("planned", False)),
        status="classified",
        owner=owner,
        evidence_json=json.dumps({
            "leg": leg["type"],
            "leg_label": leg.get("label"),
            "predictive": prediction,
            "outage_area": leg.get("outage_area"),
            "api_calls": api_calls,
        }),
    )
    session.add(incident)
    session.flush()
    action_executor.execute_action(session, incident, device)
    return incident


def _create_reactive_incident(session, journey_name: str, device: Device, leg: dict, weights: dict, route: list,
                               owner: str | None = None) -> Incident:
    lat, lon = _interpolate_position(route, leg["at_km"])
    _update_device_location(device, lat, lon)

    event = {
        "device_iccid": device.iccid,
        "connectivity_loss": leg.get("connectivity_loss", False),
        "network_availability": leg["network_availability"],
        "location_verification": leg.get("location_verification"),
        "location_retrieval": leg.get("location_retrieval"),
        "device_gps": leg.get("device_gps"),
        "usage": leg.get("usage"),
        "session": leg.get("session"),
        "sms_ping": leg.get("sms_ping"),
    }
    # Reuses the exact reactive engine every scenario already goes through -- see module
    # docstring. `_process_device_event` is "private" by convention (same package), not by
    # access control.
    incident = scenario_player._process_device_event(session, journey_name, event, weights, owner)
    incident.evidence_json = json.dumps({**incident.evidence(), "leg": leg["type"], "leg_label": leg.get("label")})
    session.flush()
    action_executor.execute_action(session, incident, device)
    return incident


def _incidents_by_leg(session, journey_name: str, owner: str | None = None) -> dict:
    # Scoped by owner too (2026-11-25: "multiple users can try the application
    # simultaneously") -- without this, two self-serve dNNN logins both running Fleet Pulse
    # would see and advance each other's SAME shared journey state, since `scenario` alone
    # (the journey name) doesn't distinguish who's driving which run of it.
    rows = session.query(Incident).filter_by(scenario=journey_name, owner=owner).all()
    return {i.evidence().get("leg"): i for i in rows}


def start_journey(journey_name: str) -> dict:
    """Returns the journey's static route/leg geometry only -- no leg is created yet, see
    module docstring. `incident_ids` is always empty; kept in the response shape so the
    frontend's generic `_with_incidents` resolver (journeys.py) still works unchanged."""
    journey = _load(journey_name)
    return {
        "journey": journey_name,
        "route": journey["route"],
        "detour_route": journey["detour_route"],
        "legs": journey["legs"],
        "speed_kmh": journey["speed_kmh"],
        "tolerance_minutes": journey["tolerance_minutes"],
        "incident_ids": [],
    }


def get_progress(journey_name: str, owner: str | None = None) -> dict:
    """Returns whichever leg incidents already exist for this journey, regardless of where
    the simulated truck currently is -- lets the frontend rehydrate after a hard page
    refresh (2026-11-21 fix: all of the journey's state lived only in React component
    state, so an F5 wiped it even though the backend's incidents/actions were untouched;
    the frontend now calls this on mount to recover them instead of forcing a restart)."""
    _load(journey_name)  # raises FileNotFoundError for an unknown journey, same as elsewhere
    session = get_session()
    try:
        existing = _incidents_by_leg(session, journey_name, owner)
        return {"incident_ids": [i.id for i in existing.values()]}
    finally:
        session.close()


def update_position(journey_name: str, lat: float, lon: float) -> dict:
    """NOT owner-scoped (2026-11-25): a device's last-known position is genuinely shared,
    global state (`Device.last_known_lat/lon`, one row per device, not per login) -- there
    is no per-owner shadow copy of "where is this truck right now." Two self-serve dNNN
    logins both running the one shared Fleet Pulse truck concurrently will each see the
    OTHER's position updates on the map, even though their own incidents/actions/journey
    progress stay correctly isolated (see `_incidents_by_leg`'s owner scoping above) --
    a known, documented limitation of this demo's single shared device table, not an
    oversight.

    Stamps the device's last-known location at the truck's CURRENT simulated position,
    not just wherever it happened to be when a leg's incident was last created. Fix
    2026-11-21: `_update_device_location` was only ever called from `_create_transit_incident`/
    `_create_reactive_incident` -- i.e. once per leg, at that leg's own km-marker -- so between
    legs the backend's last-known reading (what the Dashboard map shows) stayed frozen at the
    previous leg's point while Fleet Pulse's own animation kept moving the truck further down
    the route (and, once rerouted, down the detour -- a path this module's own route list
    doesn't know about). JourneyPage.jsx already computes the truck's exact lat/lon every
    frame (via its own interpolatePosition over the active path, detour included) to draw the
    marker, so it's simplest and most accurate for it to just hand that same point to the
    backend, rather than this module re-deriving an approximate one from a bare km against
    only the un-detoured route."""
    journey = _load(journey_name)
    session = get_session()
    try:
        device = session.get(Device, journey["device_iccid"])
        if device is None:
            raise ValueError(f"journey '{journey_name}' references unknown device")
        _update_device_location(device, lat, lon)
        session.commit()
        return {"lat": lat, "lon": lon}
    finally:
        session.close()


def trigger_leg(journey_name: str, leg_type: str, owner: str | None = None) -> dict:
    """Creates the Incident for a single lazily-triggered leg on demand -- predictive
    (`unplanned_outage_transit`, `planned_outage_ahead`) or reactive
    (`connectivity_loss_no_outage`, `route_deviation`); see module docstring. Idempotent:
    calling it again once the incident exists just returns the existing one. A leg listed
    in `_REQUIRES_LEG_FIRST` additionally requires that other leg's incident to already
    exist; a reactive leg additionally requires the leg-2 reroute DECISION to have already
    been made -- approved (`executed`) or rejected -- not merely still pending, since the
    truck can't physically reach either reactive leg's point on the route without having
    passed that decision point one way or the other. (2026-11-28 feedback: "model all
    options for each of 4 events because user can click on anything while trying" -- a
    REJECTED reroute used to block legs 3/4 forever, an undocumented dead end if a tester
    clicked anything other than the one scripted happy path; rejecting just means the truck
    stays on the original route instead of the detour, which legs 3/4 don't care about
    either way -- they're keyed by km along whichever path is actually active, not by
    which path that was.)"""
    journey = _load(journey_name)
    leg = next((l for l in journey["legs"] if l["type"] == leg_type), None)
    if leg is None:
        raise ValueError(f"journey '{journey_name}' has no leg of type '{leg_type}'")
    session = get_session()
    try:
        device = session.get(Device, journey["device_iccid"])
        existing = _incidents_by_leg(session, journey_name, owner)
        if leg_type in existing:
            incident = existing[leg_type]
        elif leg_type in _LAZY_PREDICTIVE_LEG_TYPES:
            required = _REQUIRES_LEG_FIRST.get(leg_type)
            if required and required not in existing:
                raise ValueError(f"'{leg_type}' can't be triggered before '{required}' has happened")
            incident = _create_transit_incident(
                session, journey_name, device, leg,
                journey["speed_kmh"], journey["tolerance_minutes"], journey["route"],
                owner,
            )
        elif leg_type in _LAZY_REACTIVE_LEG_TYPES:
            reroute_incident = existing.get("planned_outage_ahead")
            reroute_action = next(
                (a for a in reroute_incident.actions if a.action_type == "reroute"), None
            ) if reroute_incident else None
            if reroute_action is None or reroute_action.status not in ("executed", "rejected"):
                raise ValueError(
                    f"'{leg_type}' requires the planned-outage reroute to be decided first"
                )
            weights = weights_config.get_weights(session, owner)
            incident = _create_reactive_incident(session, journey_name, device, leg, weights, journey["route"], owner)
        else:
            raise ValueError(f"'{leg_type}' is not a lazily-triggered leg")
        session.commit()
        return {"incident_ids": [incident.id]}
    finally:
        session.close()


def continue_journey(journey_name: str, owner: str | None = None) -> dict:
    """Reports whether the leg-2 reroute decision has been made -- no longer creates any
    incidents itself (2026-11-20 fix: legs 3/4 are now lazily triggered via trigger_leg,
    same as the unplanned-outage leg, so they can't jump ahead of the truck's actual
    position on the route). Kept for the frontend's "has the reroute been resolved yet"
    status check."""
    journey = _load(journey_name)
    session = get_session()
    try:
        incidents = _incidents_by_leg(session, journey_name, owner)

        reroute_incident = incidents.get("planned_outage_ahead")
        if reroute_incident is None:
            return {"status": "not_started",
                    "message": "the planned-outage leg hasn't been triggered yet"}

        reroute_action = next(
            (a for a in reroute_incident.actions if a.action_type == "reroute"), None
        )
        if reroute_action is None or reroute_action.status == "pending-approval":
            return {"status": "awaiting_approval",
                    "message": "the reroute action is still pending human approval"}
        if reroute_action.status == "rejected":
            # Was a dead end (agreed MVP scope, 2026-11-20): only the approved branch
            # continued past this point. Reopened 2026-11-28 ("model all options ...
            # because user can click on anything while trying") -- a reject is just as
            # real a decision as an approval, so the journey keeps going on the ORIGINAL
            # route (no detour) rather than stalling; legs 3/4 are unblocked by
            # trigger_leg's own gate above, same as the approved branch.
            return {"status": "continued_without_reroute",
                    "message": "reroute was rejected -- truck continues on the original route, not the detour"}
        if reroute_action.status != "executed":
            return {"status": "blocked", "message": f"reroute action status is '{reroute_action.status}'"}
        return {"status": "continued"}
    finally:
        session.close()
