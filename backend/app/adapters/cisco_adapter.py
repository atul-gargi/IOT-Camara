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
    return {"iccid": iccid, "zone": zone, "dataUsageMB": usage_mb}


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


def edit_device_details(iccid: str, new_state: str) -> dict:
    """SIM lifecycle state change (e.g. ACTIVATED -> SUSPENDED). Real action,
    not a notification -- this is what gets gated by the action-safety
    policy (spec §15) before it is ever called."""
    return {
        "iccid": iccid,
        "previousState": "ACTIVATED",
        "newState": new_state,
        "status": "SUCCESS",
        "timestamp": datetime.datetime.utcnow().isoformat() + "Z",
    }


def send_sms(iccid: str, msisdn: str, message: str, will_succeed: bool) -> dict:
    return {
        "iccid": iccid,
        "msisdn": msisdn,
        "status": "DELIVERED" if will_succeed else "FAILED",
        "timestamp": datetime.datetime.utcnow().isoformat() + "Z",
        "_source": "cisco-contract-simulation",
    }


def get_device_audit_history(iccid: str) -> list[dict]:
    """Stub pass-through -- Continuum maintains its own audit_log table
    (spec §15.4); this function exists so the adapter surface matches the
    documented Cisco function set for any future live swap-in."""
    return []
