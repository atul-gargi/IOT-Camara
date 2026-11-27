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
    # V still leads (3x U, same ratio as before); G (device GPS) and Z (Cisco zone-usage
    # concentration, 2026-11-26) share the remaining 0.40 evenly -- both are corroborating-
    # but-indirect signals compared to V's first-party network measurement, and each only
    # applies when that particular reading/breakdown is actually available for a given
    # incident ("use any or all inputs if available", 2026-11-24, extended 2026-11-26). See
    # triage.score_identity_inconsistency for how the formula rescales to whichever subset
    # of {V,U,G,Z} is present, so adding Z changes nothing for incidents that never have it.
    "location-identity-inconsistency": {"V": 0.45, "U": 0.15, "G": 0.20, "Z": 0.20},
    "device-fault": {"P": 0.40, "O_inv": 0.30, "S": 0.30},
    "anomalous-usage": {"U": 0.70, "V_inv": 0.30},
    "thresholds": {
        "outage-caused": 85.0,
        "location-identity-inconsistency": 90.0,
        "device-fault": 80.0,
        "anomalous-usage": 75.0,
    },
    "corroboration_thresholds": {"V": 70.0, "U": 60.0, "G": 60.0, "Z": 60.0},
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
        "Z": "Zone-usage concentration -- what share of this SIM's total data usage is sitting in a zone the device is NOT expected to be in. 0-100. Only used when a per-zone usage breakdown is checked.",
    },
    "formulas": {
        "outage-caused": {
            "formula": "O*O_w + TimeMatch*TimeMatch_w + (100-U)*U_inv_w",
            "rationale": "Outage overlap is the main driver; timing confirms it lines up; a usage anomaly present at the same time counts slightly against a pure-outage explanation.",
        },
        "location-identity-inconsistency": {
            "formula": "V*V_w + U*U_w + G*G_w + Z*Z_w (G, Z only when available)",
            "rationale": "Telstra's network check leads, since it's measured independently of anything on the device. Cisco's usage signal corroborates from a separate vendor. When the device's own GPS is available too, a GPS reading that disagrees with Telstra's network measurement adds further weight. When a per-zone usage breakdown is available too, usage concentrated in an unexpected zone adds further weight again -- the SIM's own traffic pattern saying it's active somewhere other than where it's registered. This never proves theft or tampering on its own -- a genuine route change or a stale location record can look the same.",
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
    # Plain-language "how is this actually measured" text for the Configuration page's
    # expandable per-signal description (2026-11-28 feature request: "prepare an
    # expandable Description for user to understand each Signal, how is it measured by
    # including other inputs and not just APIs. No need to provide code level details") --
    # deliberately written in terms of what data goes in and how it's combined, with no
    # function/file/code references, for an end user deciding whether to trust a weight.
    "how_measured": {
        "O": "Compares the device's own registered service area against the geographic area Telstra's outage report covers. When Telstra's report includes an actual outage boundary, this is a real overlap calculation: what percentage of the device's area falls inside that boundary. When the report doesn't include a boundary (not every outage type carries one), this falls back to a simpler check instead: whether the device's suburb matches the outage's suburb -- a full match counts as fully overlapping, anything else as no overlap at all.",
        "TimeMatch": "A straightforward yes/no check: was there an outage already active, according to Telstra's report, at the moment this device's connectivity actually dropped? If so, this is a full match; if the device went dark with no active outage on record, it isn't.",
        "V": "Telstra's own network-side measurement of where the device really is, checked against the device's registered service area -- not anything the device itself reports. The result comes back as a clear match, a clear mismatch, or a partial match with its own percentage; a partial result is converted here so that a bigger mismatch produces a higher score.",
        "U": "Compares the SIM's actual data usage this billing cycle against its own normal baseline, both supplied by the Cisco platform. A usage spike well above baseline, or usage dropping to zero, pushes this score up; a change in roaming status (e.g. normally local, now showing as roaming) adds a smaller additional amount on top of that.",
        "P": "A diagnostic text message is sent to the device specifically to test whether it can still be reached at all. A failed delivery scores this high; a successful delivery scores it at zero. When no such ping was attempted for a given incident, this is left out of the score entirely rather than assumed either way.",
        "S": "Only meaningful for devices that are supposed to stay in one place, never for vehicles or other moving assets. Continuum keeps its own record of where a device's network position was last measured, and compares each new network reading against that stored record: if the two readings still substantially overlap, the device is treated as having stayed put; if they've diverged, as having moved. For a moving asset this comparison doesn't mean anything, so it's left out of the score entirely rather than ever being guessed.",
        "G": "The device or its app reports its own GPS position, which is compared against whatever Telstra's network separately measured for that same device around the same time (or, if no network reading was taken, against the device's registered service area instead). The more the two positions disagree, the higher this score. Only used at all when a GPS reading actually happens to be available for that incident.",
        "Z": "Looks at how much of the SIM's total data usage for the cycle is concentrated in one particular network zone, and whether that's a zone the device is actually registered to operate in. A large share of total usage sitting in a zone the device shouldn't be in pushes this score up; usage sitting in the device's own expected zone doesn't count against it at all. Only used when this particular zone breakdown is actually checked for an incident.",
    },
    # Which real-world API actually produces each signal, and who can see it (2026-11-26
    # feature request: list the APIs in use on the Configuration page, and distinguish
    # Telstra's own access -- Telstra CAMARA + Cisco IoT Control Center (Jasper) APIs only,
    # NEVER a device's own telemetry -- from an IoT customer's access to their own
    # telemetry feed, which Telstra itself has no visibility into).
    "apis": {
        "O": {"api": "Telstra Network Availability (CAMARA)", "provider": "telstra-camara"},
        "TimeMatch": {"api": "Telstra Network Availability (CAMARA)", "provider": "telstra-camara"},
        "V": {"api": "Telstra Location Verification (CAMARA)", "provider": "telstra-camara"},
        "U": {"api": "Cisco Get Device Usage (IoT Control Center)", "provider": "cisco-jasper"},
        "P": {"api": "Cisco Send SMS -- diagnostic ping (IoT Control Center)", "provider": "cisco-jasper"},
        "S": {"api": "Telstra Location Retrieval (CAMARA), compared against Continuum's own stored last-known position", "provider": "telstra-camara"},
        "G": {"api": "Device/app's own self-reported GPS -- the IoT customer's own platform telemetry", "provider": "customer-telemetry"},
        # Wired up for real 2026-11-26 (previously defined but never called at all).
        "Z": {"api": "Cisco Get Device Usage by Zone (IoT Control Center)", "provider": "cisco-jasper"},
    },
    # APIs Continuum genuinely calls but that are NOT scored inputs to triage.classify() --
    # kept out of "signals"/"apis" above on purpose (2026-11-26 feedback: "Should Trigger
    # be also moved out, because its not a signal" -- correct, and the same question
    # applies to Get Device Audit History once that was wired up for real too). Both fire
    # at a different point in the pipeline than a signal: Trigger fires BEFORE
    # classification even starts (it's what creates the event in the first place); the
    # audit-history query fires AFTER an action has already been approved and executed
    # (it's a confirmation of a decision already made, see §15.6's two-audit-layer split),
    # never an input the decision itself was based on.
    "non_signal_apis": {
        "Trigger": {
            "description": "Connectivity-loss event -- the device going dark is what starts triage in the first place, before any signal above is even looked up.",
            "api": "Telstra IoT Loss of Connectivity (CAMARA)",
            "provider": "telstra-camara",
        },
        "Audit confirmation": {
            "description": "Queried AFTER a suspend/reactivate action already executed, to independently confirm the SIM's state actually changed on Cisco's side -- not evidence used to decide anything, a check on a decision already made and acted on.",
            "api": "Cisco Get Device Audit History (IoT Control Center)",
            "provider": "cisco-jasper",
        },
    },
    # Simplified 2026-11-28 (feedback: shorten this) and de-"Admin"-ified the same pass
    # (feedback: "No where Telstra should be called as Admin") -- Telstra is Telstra, full
    # stop; "Admin" is only ever the literal login credential, never Telstra's own name.
    "api_access_note": (
        "Telstra only ever sees Telstra CAMARA APIs and Cisco IoT Control Center (Jasper) "
        "APIs -- never a device's own telemetry. G (device self-reported GPS) is the one "
        "exception: it's the IoT customer's own telemetry, available only when that "
        "customer is logged in with its own feed wired in -- never from Telstra's side."
    ),
    "thresholds_note": "A hypothesis only 'wins' if its score clears its own threshold AND it's the highest-priority one that qualifies (location-identity-inconsistency > device-fault > anomalous-usage > outage-caused).",
    "corroboration_note": "How many independent signals agree, shown for transparency: V, U, and G (when available) each count once they individually clear their own threshold. More agreement is stronger evidence, not proof -- SIM suspension always requires a human's explicit approval regardless of this count.",
    "validation_status": (
        "These weights and thresholds are a hand-tuned, transparent starting point, not an industry "
        "standard or a model fitted to real incident history. They're editable here so the reasoning stays "
        "inspectable."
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
    stored = json.loads(row.config_json)
    # Merge onto a fresh copy of the defaults rather than returning `stored` as-is: a row
    # saved before a new weight key existed (e.g. "Z", added 2026-11-26) would otherwise
    # come back missing that key forever, since nothing here ever migrates an old row --
    # and triage.py indexes these dicts directly (w["Z"]), so a missing key is a 500, not
    # a silently-wrong score. New keys fall back to their default; anything the row already
    # has (including a deliberate 0) wins.
    merged = json.loads(json.dumps(DEFAULT_WEIGHTS))
    for key, value in stored.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key].update(value)
        else:
            merged[key] = value
    return merged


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
    "location-identity-inconsistency": {"V", "U", "G", "Z"},
    "device-fault": {"P", "O_inv", "S"},
    "anomalous-usage": {"U", "V_inv"},
}
_THRESHOLD_KEYS = {"outage-caused", "location-identity-inconsistency", "device-fault", "anomalous-usage"}
_CORROBORATION_KEYS = {"V", "U", "G", "Z"}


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
