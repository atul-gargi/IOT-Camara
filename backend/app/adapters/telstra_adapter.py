"""Telstra adapter (spec §6).

Network Availability: attempts a real live call to the sandbox when
USE_LIVE_TELSTRA is set, since that endpoint is documented as accepting
real suburb/state/postcode query params. Falls back to a simulated
response (shaped to the local OAS file) on any failure -- the triage
engine never knows which path served the data.

Location Retrieval / Location Verification / Loss of Connectivity: these
are documented as closed-beta with fixed sample sandbox data regardless of
input, so no live call is attempted for them at all (a live call to a
closed-beta endpoint that ignores its input would prove nothing and could
only silently fail) -- they are pure scenario-override functions, built to
return the real response *shape* with narrative-driving field values
substituted per the active scenario config (spec §6, §8). An earlier
version of this docstring claimed a live call was "attempted for contract
proof" here; that wasn't true of the code and has been corrected (Copilot
review 2026-11-19).
"""
import datetime
import uuid

import httpx

from app.config import USE_LIVE_TELSTRA, TELSTRA_BASE_URL, TELSTRA_CLIENT_ID, TELSTRA_CLIENT_SECRET

_token_cache = {"access_token": None, "expires_at": 0}


def _get_token() -> str | None:
    import time
    if _token_cache["access_token"] and _token_cache["expires_at"] > time.time():
        return _token_cache["access_token"]
    try:
        resp = httpx.post(
            f"{TELSTRA_BASE_URL}/token",
            data={
                "grant_type": "client_credentials",
                "client_id": TELSTRA_CLIENT_ID,
                "client_secret": TELSTRA_CLIENT_SECRET,
                # required per the OAS -- omitting it was Opus-review finding H6(b)
                "scope": "iot-naap-network-availability:read",
            },
            timeout=5.0,
        )
        resp.raise_for_status()
        data = resp.json()
        _token_cache["access_token"] = data["access_token"]
        _token_cache["expires_at"] = time.time() + int(data.get("expires_in", 3600)) - 30
        return _token_cache["access_token"]
    except Exception:
        return None


def get_network_availability(suburb: str, state: str, postcode: str,
                              sim_planned: bool, sim_current: bool,
                              sim_affected_area_wkt: str | None,
                              sim_duration_minutes: int | None = None) -> dict:
    """Returns the Network Availability response shape. Live call attempted
    first when enabled; simulated fallback otherwise (spec §6)."""
    if USE_LIVE_TELSTRA:
        token = _get_token()
        if token:
            try:
                resp = httpx.get(
                    f"{TELSTRA_BASE_URL}/network-availability/v1/status",
                    params={"suburb": suburb, "state": state, "postcode": postcode},
                    headers={
                        "Authorization": f"Bearer {token}",
                        "Accept": "application/json",
                        "Accept-Charset": "utf-8",
                        "Content-Type": "application/json",
                        "Content-Language": "en-au",
                        "Correlation-Id": str(uuid.uuid4()),
                    },
                    timeout=5.0,
                )
                resp.raise_for_status()
                body = resp.json()
                body["_source"] = "live-sandbox"
                return body
            except Exception:
                pass  # fall through to simulated

    # Field names below match the real OAS (Open API Specification/network-availability-api_openapi.json)
    # exactly -- a prior version invented field names (cause/planned/startTime/endTime) that drifted from
    # the repo's own ground truth (Opus review finding H6(d)).
    now = datetime.datetime.utcnow()
    event = {
        "suburb": suburb.upper(),
        "postcode": postcode,
        "start_timestamp": (now - datetime.timedelta(minutes=10)).strftime("%Y-%m-%d %H:%M:%S Australia/Melbourne"),
        "end_timestamp": (now + datetime.timedelta(hours=1)).strftime("%Y-%m-%d %H:%M:%S Australia/Melbourne")
        if sim_planned else None,
        "root_cause": "Planned Maintenance" if sim_planned else "Telstra Network (Hardware/Software/Config)",
        # ETR (Expected Time to Restore), in seconds. A real unplanned event may or may not
        # carry one -- `sim_duration_minutes` lets a scenario/journey simulate "Telstra has
        # an estimate for this one" without hardcoding it to always-None for every unplanned
        # outage (2026-11-21, Live Journey's unplanned-outage reroute-or-ignore decision).
        "duration": sim_duration_minutes * 60 if sim_duration_minutes is not None else (3600 if sim_planned else None),
        "description": "Planned Maintenance." if sim_planned else "Unplanned network disruption.",
        "is_planned": sim_planned,
        "technology": "5G",
    }
    if sim_affected_area_wkt:
        event["affected_area"] = sim_affected_area_wkt
    return {
        "correlation-id": str(uuid.uuid4()),
        "status": 200,
        "timeStamp": int(now.timestamp() * 1000),
        "past": [],
        "current": [event] if sim_current else [],
        "near_future": [],
        "far_future": [],
        "_source": "simulated",
    }


def verify_location(msisdn: str, lat: float, lon: float, radius_m: float,
                     sim_result: str, sim_match_rate: float | None,
                     sim_last_location_time: str | None = None) -> dict:
    """Location Verification response shape (CAMARA 3.0.0). `sim_result` is
    one of TRUE/FALSE/PARTIAL, driven by the active scenario config."""
    body = {
        "verificationResult": sim_result,
        "lastLocationTime": sim_last_location_time or datetime.datetime.utcnow().isoformat() + "Z",
        "_source": "scenario-override",
    }
    if sim_result == "PARTIAL" and sim_match_rate is not None:
        body["matchRate"] = sim_match_rate
    return body


def retrieve_location(msisdn: str, sim_lat: float, sim_lon: float, sim_radius_m: float,
                       sim_last_location_time: str | None = None) -> dict:
    """Location Retrieval response shape (CAMARA 0.5.0)."""
    return {
        "area": {
            "areaType": "CIRCLE",
            "center": {"latitude": sim_lat, "longitude": sim_lon},
            "radius": sim_radius_m,
        },
        "lastLocationTime": sim_last_location_time or datetime.datetime.utcnow().isoformat() + "Z",
        "_source": "scenario-override",
    }


def loss_of_connectivity_event(msisdn: str, event_time: str | None = None) -> dict:
    """Simulated webhook payload shape for a Loss of Connectivity subscription event."""
    return {
        "msisdn": msisdn,
        "eventType": "CONNECTIVITY_LOST",
        "eventTime": event_time or datetime.datetime.utcnow().isoformat() + "Z",
        "_source": "scenario-override",
    }
