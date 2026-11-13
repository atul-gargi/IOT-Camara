"""Configurable decision-rubric weights (spec §14 + the Rationale & Validation
Status note). These are a hand-tuned, transparent heuristic rubric -- NOT an
industry standard and NOT statistically fitted against historical incident
data (none exists for a hackathon POC). They were calibrated by hand to
reproduce the expected classification on each demo scenario. Exposing them
here, editable, is deliberate: it keeps the system auditable rather than a
black box, and makes the "how was this decided" conversation something the
UI can show, not just something we say in a pitch.
"""
import json

from app.db import WeightConfig

DEFAULT_WEIGHTS = {
    "outage-caused": {"O": 0.60, "TimeMatch": 0.25, "U_inv": 0.15},
    "location-spoofed": {"V": 0.50, "D": 0.30, "U": 0.20},
    "device-fault": {"P": 0.40, "O_inv": 0.30, "S": 0.30},
    "anomalous-usage": {"U": 0.70, "D_inv": 0.30},
    "thresholds": {
        "outage-caused": 85.0,
        "location-spoofed": 90.0,
        "device-fault": 80.0,
        "anomalous-usage": 75.0,
    },
    "corroboration_thresholds": {"V": 70.0, "U": 60.0, "D": 60.0},
}

# Static metadata for the Configuration page -- signal meanings, formula
# strings, and weight descriptions. Not user-editable; the numbers above are.
METADATA = {
    "signals": {
        "O": "Outage overlap % -- device's expected geofence inside the outage polygon (Network Availability). 0-100.",
        "TimeMatch": "100 if the connectivity-loss timestamp falls inside the outage window, else 0.",
        "V": "Location verification mismatch -- TRUE->0, FALSE->100, PARTIAL->100-matchRate (Telstra Location Verification).",
        "D": "3-way location disagreement -- Telstra network location vs. Cisco session location vs. device-reported GPS. 0=agree, 100=diverge (>=5km).",
        "U": "Usage anomaly severity -- zero-usage->100; data-spike scaled vs. baseline; roaming-change adds a bonus (Cisco Get Device Usage).",
        "P": "SMS diagnostic ping result -- 0=delivered, 100=failed, null=not attempted (Cisco Send SMS).",
        "S": "Location stationarity -- 100 if last-known location hasn't moved across lookups (Telstra Location Retrieval).",
    },
    "formulas": {
        "outage-caused": {
            "formula": "O*O_w + TimeMatch*TimeMatch_w + (100-U)*U_inv_w",
            "rationale": "O dominates because outage-overlap is the hypothesis's whole premise. TimeMatch confirms the timing lines up. (100-U) is a mild penalty if a usage anomaly is present (less consistent with a pure outage).",
        },
        "location-spoofed": {
            "formula": "V*V_w + D*D_w + U*U_w",
            "rationale": "V leads -- it's Telstra's own direct network-vs-claimed-location check, the most authoritative single signal. D corroborates from an independent data path (Cisco session vs. device GPS). U is weighted lowest -- a usage anomaly alone has too many innocent explanations to weight heavily, but it should nudge the score when it agrees with V and D.",
        },
        "device-fault": {
            "formula": "P*P_w + (100-O)*O_inv_w + S*S_w",
            "rationale": "P (failed ping) is the most direct reachability test, so it leads. (100-O) rules out a competing outage explanation; S (stationary location) corroborates 'sitting dead' rather than 'moving while reporting'. Both supporting signals weighted equally.",
        },
        "anomalous-usage": {
            "formula": "U*U_w + (100-D)*D_inv_w",
            "rationale": "U leads because usage anomaly IS the hypothesis. (100-D) requires location sources to roughly agree -- if they don't, location-spoofed is the better explanation (see precedence rule, spec §14.3), not anomalous-usage.",
        },
    },
    "thresholds_note": "A hypothesis only 'wins' if its score clears its own threshold AND it is the highest-precedence qualifying hypothesis (location-spoofed > device-fault > anomalous-usage > outage-caused). Raw score does not decide ties -- see Scenario 5.",
    "corroboration_note": "Independent evidence-source count (spec §15.1) required before suspend_sim can auto-execute: needs >=2 of {V>=threshold (Telstra verification), U>=threshold (Cisco usage), Dc>=threshold (Cisco session location vs. device GPS, NOT the same 3-way D used in the score formula above)}, regardless of the combined score.",
    "validation_status": (
        "These weights and thresholds are a hand-tuned, transparent heuristic rubric, not an industry "
        "standard. The only standards-derived piece is the matchRate overlap formula (R∩N)/N*100, taken "
        "directly from the CAMARA Location Verification spec. Weights were set by domain reasoning (which "
        "signal is most diagnostic per hypothesis) and calibrated until all 5 demo scenarios reproduced "
        "their intended classification -- not fitted against real historical incident data, which does not "
        "exist for a hackathon POC. No sensitivity analysis or false-positive/negative rate has been "
        "measured. Treat this as a transparent, inspectable starting point for a production calibration "
        "pass, not a validated model."
    ),
}


def get_weights(session) -> dict:
    row = session.get(WeightConfig, 1)
    if row is None:
        return json.loads(json.dumps(DEFAULT_WEIGHTS))  # deep copy
    return json.loads(row.config_json)


def save_weights(session, new_weights: dict) -> dict:
    _validate(new_weights)
    row = session.get(WeightConfig, 1)
    if row is None:
        row = WeightConfig(id=1, config_json=json.dumps(new_weights))
        session.add(row)
    else:
        row.config_json = json.dumps(new_weights)
    session.commit()
    return new_weights


_REQUIRED_KEYS = {
    "outage-caused": {"O", "TimeMatch", "U_inv"},
    "location-spoofed": {"V", "D", "U"},
    "device-fault": {"P", "O_inv", "S"},
    "anomalous-usage": {"U", "D_inv"},
}
_THRESHOLD_KEYS = {"outage-caused", "location-spoofed", "device-fault", "anomalous-usage"}
_CORROBORATION_KEYS = {"V", "U", "D"}


def _validate(weights: dict):
    """Strict schema + range validation. A prior version only checked that
    the four hypothesis keys existed and that each individual weight was in
    [0,2] -- it accepted missing/extra weight keys (-> KeyError 500s at
    classification time), missing threshold keys (-> KeyError 500s), string
    thresholds, and weight sums wildly outside [0,1] (e.g. a payload with
    every threshold set to 0 would classify any incident as location-spoofed
    with confidence 0 and still pass the §15 gate, since the gate only
    compares against these same attacker-controlled thresholds). This is a
    hackathon POC with no auth and wildcard CORS (see README/§16.4) -- this
    validation is the only thing standing between a malformed/malicious
    config write and every safety gate in §15 (Opus review finding C2)."""
    if not isinstance(weights, dict):
        raise ValueError("weights must be an object")

    for hyp, required_keys in _REQUIRED_KEYS.items():
        if hyp not in weights or not isinstance(weights[hyp], dict):
            raise ValueError(f"missing or invalid hypothesis '{hyp}'")
        actual_keys = set(weights[hyp].keys())
        if actual_keys != required_keys:
            raise ValueError(
                f"{hyp} must have exactly keys {sorted(required_keys)}, got {sorted(actual_keys)}"
            )
        for k, v in weights[hyp].items():
            if not isinstance(v, (int, float)) or isinstance(v, bool) or v < 0 or v > 2:
                raise ValueError(f"weight {hyp}.{k}={v!r} must be a number in [0,2]")
        total = sum(weights[hyp].values())
        if not (0.95 <= total <= 1.05):
            raise ValueError(
                f"{hyp} weights sum to {total:.3f}, must be within [0.95,1.05] to keep scores in 0-100 range"
            )

    if "thresholds" not in weights or not isinstance(weights["thresholds"], dict):
        raise ValueError("missing thresholds")
    if set(weights["thresholds"].keys()) != _THRESHOLD_KEYS:
        raise ValueError(f"thresholds must have exactly keys {sorted(_THRESHOLD_KEYS)}")
    for k, v in weights["thresholds"].items():
        if not isinstance(v, (int, float)) or isinstance(v, bool) or v < 0 or v > 100:
            raise ValueError(f"threshold {k}={v!r} must be a number in [0,100]")

    if "corroboration_thresholds" not in weights or not isinstance(weights["corroboration_thresholds"], dict):
        raise ValueError("missing corroboration_thresholds")
    if set(weights["corroboration_thresholds"].keys()) != _CORROBORATION_KEYS:
        raise ValueError(f"corroboration_thresholds must have exactly keys {sorted(_CORROBORATION_KEYS)}")
    for k, v in weights["corroboration_thresholds"].items():
        if not isinstance(v, (int, float)) or isinstance(v, bool) or v < 0 or v > 100:
            raise ValueError(f"corroboration_thresholds.{k}={v!r} must be a number in [0,100]")
