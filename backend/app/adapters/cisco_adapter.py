"""Cisco IoT Control Center adapter (spec §6).

No sandbox/test account is available for Control Center, so this is fully
simulated -- built strictly to the documented REST function shapes
(Get Device Usage, Get Device Usage by Zone, Get Session Details,
Edit Device Details, Send SMS, Get Device Audit History) so it is
swappable for the live API by a config change only, per the hybrid
strategy in spec §6.
"""
import datetime


def get_device_usage(iccid: str, usage_mb: float, baseline_mb: float,
                      zero_usage: bool = False, roaming_change: bool = False) -> dict:
    return {
        "iccid": iccid,
        "period": "current_cycle",
        "dataUsageMB": usage_mb,
        "baselineUsageMB": baseline_mb,
        "zeroUsage": zero_usage,
        "roamingChange": roaming_change,
        "_source": "cisco-contract-simulation",
    }


def get_device_usage_by_zone(iccid: str, zone: str, usage_mb: float) -> dict:
    return {"iccid": iccid, "zone": zone, "dataUsageMB": usage_mb, "_source": "cisco-contract-simulation"}


def zone_usage_mismatch_score(zone_response: dict, total_usage_mb: float, expected_zone: bool) -> float:
    """Derives `Z` (spec §14.1) from a Get Device Usage by Zone response: what share of this
    SIM's TOTAL usage (from Get Device Usage) is concentrated in the zone just checked. A
    large share sitting in a zone the device is NOT expected to be in (expected_zone=False)
    is corroborating evidence for location-identity-inconsistency -- the SIM's traffic is
    happening somewhere other than where the device is registered, separately from whatever
    Location Verification/GPS already said about a single point-in-time position. The
    reverse (most usage sitting in the device's own expected zone) isn't suspicious at all,
    so this scores 0 rather than a negative/corroborating-the-opposite value -- it's a
    one-directional fraud signal, not a two-way agreement check like V/G."""
    if not expected_zone and total_usage_mb > 0:
        zone_share = (zone_response.get("dataUsageMB", 0.0) / total_usage_mb) * 100.0
        return max(0.0, min(100.0, zone_share))
    return 0.0


def usage_anomaly_score(usage: dict) -> float:
    """Derives `U` (spec §14.1) from a Get Device Usage response."""
    if usage.get("zeroUsage"):
        return 100.0
    baseline = max(usage.get("baselineUsageMB", 0.0), 1e-6)
    actual = usage.get("dataUsageMB", 0.0)
    spike_score = max(0.0, min(100.0, ((actual - baseline) / baseline) * 100.0))
    roaming_bonus = 20.0 if usage.get("roamingChange") else 0.0
    return max(0.0, min(100.0, spike_score * 0.8 + roaming_bonus))


def get_session_details(iccid: str, session_ip: str) -> dict:
    """Real, documented response shape only (developer.cisco.com/docs/control-center/
    get-session-details/): iccid, dateSessionStarted, dateSessionEnded, ipAddress,
    ipv6Address. A prior version invented `sessionLocation`/`cellId`/`status` fields that
    don't exist on this API at all, and used the fabricated location as a "3rd independent
    source" for spoof detection -- see triage.py's score_spoof docstring for the fix."""
    now = datetime.datetime.utcnow()
    return {
        "iccid": iccid,
        "dateSessionStarted": (now - datetime.timedelta(minutes=30)).isoformat() + "Z",
        "dateSessionEnded": None,  # None = session still current/active
        "ipAddress": session_ip,
        "ipv6Address": None,
        "_source": "cisco-contract-simulation",
    }


# Standing in for Cisco's own persisted device-state history (2026-11-26: wiring up
# get_device_audit_history for real, not as a dead `return []` stub -- see its own
# docstring below). Module-level, in-process only: this simulates CCC's OWN separate
# record of SIM state changes, which this project doesn't own or persist in its own DB by
# design (spec §15.6's two-audit-layers distinction) -- it resets on backend restart, same
# as every other adapter here having no real backing store, not a bug to fix with
# persistence Continuum itself has no business owning.
_device_audit_history: dict[str, list[dict]] = {}


def edit_device_details(iccid: str, new_state: str) -> dict:
    """SIM lifecycle state change (e.g. ACTIVATED -> SUSPENDED). Real action,
    not a notification -- this is what gets gated by the action-safety
    policy (spec §15) before it is ever called. Appends to the device's own
    audit trail (see `_device_audit_history` above) so `get_device_audit_history`
    has something genuine to return afterward."""
    history = _device_audit_history.setdefault(iccid, [])
    previous_state = history[-1]["newState"] if history else "ACTIVATED"
    entry = {
        "iccid": iccid,
        "previousState": previous_state,
        "newState": new_state,
        "status": "SUCCESS",
        "timestamp": datetime.datetime.utcnow().isoformat() + "Z",
    }
    history.append(entry)
    return entry


def send_sms(iccid: str, msisdn: str, message: str, will_succeed: bool) -> dict:
    return {
        "iccid": iccid,
        "msisdn": msisdn,
        "status": "DELIVERED" if will_succeed else "FAILED",
        "timestamp": datetime.datetime.utcnow().isoformat() + "Z",
        "_source": "cisco-contract-simulation",
    }


def get_device_audit_history(iccid: str) -> list[dict]:
    """Wired up for real (2026-11-26) -- previously a dead `return []` stub. Continuum
    maintains its own DECISION audit (`AuditLog` table, spec §15.4) as the authoritative
    record of why an action happened; this is the SEPARATE, independent CCC device audit
    (spec §15.6) -- Cisco's own confirmation that a SIM/device status change actually
    occurred on their side, queried back after every `edit_device_details` call rather
    than just trusting that call's own immediate response. The two can disagree in
    principle (Continuum believes it suspended a SIM but the Cisco call silently failed) --
    querying this independently, instead of only reading edit_device_details's own return
    value, is what actually closes that gap rather than merely documenting it."""
    return list(_device_audit_history.get(iccid, []))
