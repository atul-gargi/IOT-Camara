"""Triage / scoring engine (spec §14).

Per-hypothesis weighted scoring, not one composite score, with a
signal-completeness gate and fixed severity precedence for conflicts.
Weights/thresholds are injected (from app.weights_config), not hardcoded,
so they're editable from the Configuration UI -- see weights_config.py's
module docstring for the "is this industry standard" caveat.
"""

PRECEDENCE = ["location-identity-inconsistency", "device-fault", "anomalous-usage", "outage-caused"]

# Device-fault additionally requires BOTH of these to individually clear, not just a weighted
# average (Copilot review 2026-11-19, finding #2): a failed SMS ping alone proves nothing (SMS
# barring, roaming restrictions, delayed delivery are all benign causes of a failed ping), and
# a missing outage alone proves nothing either. The weighted score still has to clear its own
# threshold on top of this -- this is a floor, not a replacement.
DEVICE_FAULT_PING_FLOOR = 70.0
DEVICE_FAULT_NO_OUTAGE_CEILING = 20.0

# Single source of truth for the correlation-grouping overlap threshold (spec FR-8).
# A prior version hardcoded 80.0 independently in both triage.py's default param and
# scenario_player.py's own filter, so the two could silently diverge (Opus review M8).
CORRELATION_OVERLAP_THRESHOLD = 80.0


def score_outage(O: float, time_match: float, U: float, w: dict) -> float:
    return w["O"] * O + w["TimeMatch"] * time_match + w["U_inv"] * (100 - U)


def score_identity_inconsistency(V: float, U: float, G: float | None, Z: float | None, w: dict) -> float:
    """Blends whichever of up to four signals are available for this incident: V (Telstra
    CAMARA Location Verification against this device's own registered location), U (Cisco
    Control Center usage anomaly), G (the device's own self-reported GPS, compared against
    Telstra's real network-measured point when one was taken), and Z (Cisco Get Device
    Usage by Zone -- what share of this SIM's total usage is concentrated in a zone it
    isn't expected to be in, 2026-11-26) -- "use any or all inputs if available"
    (2026-11-24, extended for Z 2026-11-26). None of these alone proves tampering/theft --
    a mismatch also follows from legitimate movement, a stale registry, or a benign
    SIM/device swap -- this only scores how strongly the evidence points at a mismatch; see
    `derive_sub_reason` for the best-guess narrowing and action_executor.py for why this
    classification alone never auto-executes an action.

    G and Z are each optional and, when absent, drop out of the average entirely rather
    than being counted as zero -- the remaining signals' weights rescale (by dividing by
    their own weight sum) to fill the gap, so an incident with only a subset of these four
    available scores exactly as it would have before the other(s) existed."""
    parts = [("V", V), ("U", U)]
    if G is not None:
        parts.append(("G", G))
    if Z is not None:
        parts.append(("Z", Z))
    weight_sum = sum(w[k] for k, _ in parts)
    return sum(w[k] * val for k, val in parts) / weight_sum


def score_fault(P: float, O: float, S: float, w: dict) -> float:
    return w["P"] * P + w["O_inv"] * (100 - O) + w["S"] * S


def score_usage(U: float, V: float, w: dict) -> float:
    """(100-V) replaces a former (100-D): "does Location Verification agree" is the real
    signal the old 3-way-disagreement figure was standing in for -- same role (corroborate
    "not a location/identity mismatch"), real data instead of a fabricated Cisco location +
    unavailable GPS."""
    return w["U"] * U + w["V_inv"] * (100 - V)


def corroboration_count(V: float | None, U: float | None, G: float | None, Z: float | None, ct: dict) -> int:
    """Spec §15.1: count of cross-domain corroborating evidence sources firing -- up to 4
    now that Z (Cisco Get Device Usage by Zone, 2026-11-26) joins G (device self-reported
    GPS vs. Telstra's network reading) as an optional input alongside V (Telstra Location
    Verification) and U (Cisco usage). These are not claimed to be statistically
    independent -- both V and U ultimately observe behaviour tied to the same mobile
    service/network context -- so this is evidence strength, not proof, which is why this
    count alone never triggers an automatic action (see action_executor.py)."""
    count = 0
    if V is not None and V >= ct["V"]:
        count += 1
    if U is not None and U >= ct["U"]:
        count += 1
    if G is not None and G >= ct["G"]:
        count += 1
    if Z is not None and Z >= ct["Z"]:
        count += 1
    return count


def derive_sub_reason(classification: str, V: float | None, U: float | None,
                       mobility_type: str | None, corr: int) -> str | None:
    """Best-effort qualifier for *why* a hypothesis fired, per Copilot review 2026-11-19
    (finding #1): a location/usage mismatch alone does not prove tampering or theft -- it
    could equally be legitimate asset movement, a stale expected-location registry, or a
    benign SIM/device pairing change. This is a heuristic label for the evidence panel, not
    a separately-proven fact -- always shown alongside the raw V/U scores, never in place of
    them."""
    if classification == "location-identity-inconsistency":
        if mobility_type == "mobile":
            return "possible_asset_movement"
        if corr >= 2:
            return "possible_tampering"
        return "unexpected_location"
    if classification == "anomalous-usage":
        return "usage_pattern_anomaly_location_consistent"
    return None


def classify(signals: dict, weights: dict) -> dict:
    """signals: dict with optional keys O, TimeMatch, V, U, P, S (None/missing if unavailable).
    weights: the full config dict from weights_config (per-hypothesis weights + thresholds
    + corroboration_thresholds), so the caller controls exactly which version was used.
    Returns classification, confidence_score, corroboration_count, and all computed scores
    for the evidence trail (spec §14.3 step 5)."""
    O = signals.get("O")
    time_match = signals.get("TimeMatch")
    V = signals.get("V")
    U = signals.get("U")
    P = signals.get("P")
    S = signals.get("S")
    G = signals.get("G")
    Z = signals.get("Z")

    thresholds = weights["thresholds"]
    scores = {}

    if O is not None and time_match is not None:
        scores["outage-caused"] = score_outage(O, time_match, U or 0.0, weights["outage-caused"])
    if V is not None:
        scores["location-identity-inconsistency"] = score_identity_inconsistency(
            V, U or 0.0, G, Z, weights["location-identity-inconsistency"]
        )
    if P is not None and O is not None:
        scores["device-fault"] = score_fault(P, O, S or 0.0, weights["device-fault"])
    if U is not None and V is not None:
        scores["anomalous-usage"] = score_usage(U, V, weights["anomalous-usage"])

    if not scores:
        return {
            "classification": "insufficient-evidence",
            "confidence_score": 0.0,
            "corroboration_count": 0,
            "scores": {},
            "sub_reason": None,
        }

    qualifying = [h for h in scores if scores[h] >= thresholds[h]]

    # device-fault additionally needs its own floor/ceiling (Copilot review 2026-11-19,
    # finding #2) -- a failed ping and an absent outage must each individually be strong
    # enough on their own, not just contribute to a weighted average that could clear
    # threshold some other way.
    if "device-fault" in qualifying and not (
        P is not None and P >= DEVICE_FAULT_PING_FLOOR
        and O is not None and O <= DEVICE_FAULT_NO_OUTAGE_CEILING
    ):
        qualifying.remove("device-fault")

    # anomalous-usage only counts if location-identity-inconsistency did NOT already
    # clear (§14.2)
    if "anomalous-usage" in qualifying and scores.get("location-identity-inconsistency", 0) >= thresholds["location-identity-inconsistency"]:
        qualifying.remove("anomalous-usage")

    corr = corroboration_count(V, U, G, Z, weights["corroboration_thresholds"])

    if not qualifying:
        return {
            "classification": "insufficient-evidence",
            "confidence_score": max(scores.values()) if scores else 0.0,
            "corroboration_count": corr,
            "scores": scores,
            "sub_reason": None,
        }

    winner = next(h for h in PRECEDENCE if h in qualifying)
    return {
        "classification": winner,
        "confidence_score": scores[winner],
        "corroboration_count": corr,
        "scores": scores,
        "sub_reason": derive_sub_reason(winner, V, U, signals.get("mobility_type"), corr),
    }


def group_correlated_incidents(device_incidents: list[dict],
                                threshold: float = CORRELATION_OVERLAP_THRESHOLD) -> list[list[int]]:
    """Spec §14.4 Scenario 4 / FR-8: which device-level `outage-caused` incidents
    (each already classified) should be grouped into one parent incident?

    `device_incidents` is a list of dicts, each with `classification`, `scores`,
    and `outage_key` (identifies WHICH outage this device's event was attributed
    to -- the outage's WKT polygon if present, else a suburb/state/postcode key).
    Only devices sharing the same `outage_key`, each clearing the overlap
    threshold, are grouped together.

    A prior version grouped ANY 2+ `outage-caused` incidents in a scenario run
    regardless of outage identity -- so two unrelated outages in different
    states would have been merged into one incident (Opus review finding M8).

    Returns a list of groups, each a list of indices into `device_incidents`
    (not booleans), so multiple distinct simultaneous-but-unrelated outages in
    one run correctly produce multiple separate parent incidents."""
    qualifying_by_key: dict[str, list[int]] = {}
    for i, d in enumerate(device_incidents):
        if d["classification"] == "outage-caused" and d["scores"].get("outage-caused", 0) >= threshold:
            qualifying_by_key.setdefault(d["outage_key"], []).append(i)
    return [idxs for idxs in qualifying_by_key.values() if len(idxs) >= 2]
