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
    # V/U keep their original 0.75:0.25 ratio; G's 0.25 share only applies when a
    # device-self-reported GPS reading is actually available for a given incident
    # (2026-11-24: "use any or all three inputs if available") -- see
    # triage.score_identity_inconsistency for how that's kept mathematically exact
    # when G is missing, so adding it changes nothing for incidents that never had it.
    "location-identity-inconsistency": {"V": 0.5625, "U": 0.1875, "G": 0.25},
    "device-fault": {"P": 0.40, "O_inv": 0.30, "S": 0.30},
    "anomalous-usage": {"U": 0.70, "V_inv": 0.30},
    "thresholds": {
        "outage-caused": 85.0,
        "location-identity-inconsistency": 90.0,
        "device-fault": 80.0,
        "anomalous-usage": 75.0,
    },
    "corroboration_thresholds": {"V": 70.0, "U": 60.0, "G": 60.0},
}

# Static metadata for the Configuration page -- kept short and outcome-focused
# (2026-11-24 feature request: this is for the end user deciding whether to trust/adjust
# a weight, not a development log) -- not user-editable; the numbers above are.
METADATA = {
    "signals": {
        "O": "Outage overlap % -- how much of the device's expected area sits inside a known network outage. 0-100.",
        "TimeMatch": "100 if the connectivity-loss moment falls inside the outage window, else 0.",
        "V": "Telstra network location check -- does the device's real network position match where it's expected to be? 0 = matches, 100 = doesn't.",
        "U": "Cisco usage anomaly -- unusual data use, zero usage, or a roaming change on this SIM. 0-100.",
        "P": "Diagnostic SMS ping result -- 0 = delivered, 100 = failed, blank = not attempted.",
        "S": "Location stationarity -- 100 if the last-known location hasn't moved between checks (fixed assets only).",
        "G": "Device's own self-reported GPS vs. Telstra's network-measured location. 0 = they agree, 100 = they disagree. Only used when a GPS reading is available.",
    },
    "formulas": {
        "outage-caused": {
            "formula": "O*O_w + TimeMatch*TimeMatch_w + (100-U)*U_inv_w",
            "rationale": "Outage overlap is the main driver; timing confirms it lines up; a usage anomaly present at the same time counts slightly against a pure-outage explanation.",
        },
        "location-identity-inconsistency": {
            "formula": "V*V_w + U*U_w + G*G_w (G only when available)",
            "rationale": "Telstra's network check leads, since it's measured independently of anything on the device. Cisco's usage signal corroborates from a separate vendor. When the device's own GPS is available too, a GPS reading that disagrees with Telstra's network measurement adds further weight. This never proves theft or tampering on its own -- a genuine route change or a stale location record can look the same -- so this classification never auto-suspends a SIM; a human always decides.",
        },
        "device-fault": {
            "formula": "P*P_w + (100-O)*O_inv_w + S*S_w",
            "rationale": "A failed diagnostic ping is the most direct signal, so it leads. Ruling out a competing outage and a changed location both corroborate 'genuinely unreachable' over other explanations.",
        },
        "anomalous-usage": {
            "formula": "U*U_w + (100-V)*V_inv_w",
            "rationale": "Usage anomaly is the hypothesis itself; it only applies when the network location check agrees (otherwise location-identity-inconsistency is the better explanation).",
        },
    },
    "thresholds_note": "A hypothesis only 'wins' if its score clears its own threshold AND it's the highest-priority one that qualifies (location-identity-inconsistency > device-fault > anomalous-usage > outage-caused).",
    "corroboration_note": "How many independent signals agree, shown for transparency: V, U, and G (when available) each count once they individually clear their own threshold. More agreement is stronger evidence, not proof -- SIM suspension always requires a human's explicit approval regardless of this count.",
    "validation_status": (
        "These weights and thresholds are a hand-tuned, transparent starting point, not an industry "
        "standard or a model fitted to real incident history. They're editable here so the reasoning stays "
        "inspectable rather than hidden in code."
    ),
}


def get_weights(session, owner: str | None = None) -> dict:
    """`owner=None` is the one shared rubric every Admin/NationalFreight login (and the
    self-test suite) reads -- unchanged behavior. A self-serve dNNN login's own `owner`
    value gets its OWN row, seeded from the same defaults the first time it's read, so
    editing the rubric under one login never affects another's classifications
    (2026-11-25 feature request: "configuration settings ... should be independent of
    other users")."""
    row = session.query(WeightConfig).filter_by(owner=owner).first()
    if row is None:
        return json.loads(json.dumps(DEFAULT_WEIGHTS))  # deep copy
    return json.loads(row.config_json)


def save_weights(session, new_weights: dict, owner: str | None = None) -> dict:
    _validate(new_weights)
    row = session.query(WeightConfig).filter_by(owner=owner).first()
    if row is None:
        row = WeightConfig(owner=owner, config_json=json.dumps(new_weights))
        session.add(row)
    else:
        row.config_json = json.dumps(new_weights)
    session.commit()
    return new_weights


_REQUIRED_KEYS = {
    "outage-caused": {"O", "TimeMatch", "U_inv"},
    "location-identity-inconsistency": {"V", "U", "G"},
    "device-fault": {"P", "O_inv", "S"},
    "anomalous-usage": {"U", "V_inv"},
}
_THRESHOLD_KEYS = {"outage-caused", "location-identity-inconsistency", "device-fault", "anomalous-usage"}
_CORROBORATION_KEYS = {"V", "U", "G"}


def _validate(weights: dict):
    """Strict schema + range validation. A prior version only checked that
    the four hypothesis keys existed and that each individual weight was in
    [0,2] -- it accepted missing/extra weight keys (-> KeyError 500s at
    classification time), missing threshold keys (-> KeyError 500s), string
    thresholds, and weight sums wildly outside [0,1] (e.g. a payload with
    every threshold set to 0 would classify any incident as location-identity-inconsistency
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
