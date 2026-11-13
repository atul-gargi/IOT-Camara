"""Triage / scoring engine (spec §14).

Per-hypothesis weighted scoring, not one composite score, with a
signal-completeness gate and fixed severity precedence for conflicts.
Weights/thresholds are injected (from app.weights_config), not hardcoded,
so they're editable from the Configuration UI -- see weights_config.py's
module docstring for the "is this industry standard" caveat.
"""

PRECEDENCE = ["location-spoofed", "device-fault", "anomalous-usage", "outage-caused"]

# Single source of truth for the correlation-grouping overlap threshold (spec FR-8).
# A prior version hardcoded 80.0 independently in both triage.py's default param and
# scenario_player.py's own filter, so the two could silently diverge (Opus review M8).
CORRELATION_OVERLAP_THRESHOLD = 80.0


def score_outage(O: float, time_match: float, U: float, w: dict) -> float:
    return w["O"] * O + w["TimeMatch"] * time_match + w["U_inv"] * (100 - U)


def score_spoof(V: float, D: float, U: float, w: dict) -> float:
    return w["V"] * V + w["D"] * D + w["U"] * U


def score_fault(P: float, O: float, S: float, w: dict) -> float:
    return w["P"] * P + w["O_inv"] * (100 - O) + w["S"] * S


def score_usage(U: float, D: float, w: dict) -> float:
    return w["U"] * U + w["D_inv"] * (100 - D)


def corroboration_count(V: float | None, U: float | None, Dc: float | None, ct: dict) -> int:
    """Spec §15.1: count of independent evidence sources firing.
    `Dc` is the Cisco-session-vs-device-GPS distance specifically (NOT the
    overall 3-way `D` used in the location-spoofed score, which is also
    driven by V's own domain -- Telstra-vs-GPS). Using the full 3-way figure
    here double-counted the same evidence as V (Opus review finding C1);
    Dc is a genuinely separate vendor/API measurement."""
    count = 0
    if V is not None and V >= ct["V"]:
        count += 1
    if U is not None and U >= ct["U"]:
        count += 1
    if Dc is not None and Dc >= ct["D"]:
        count += 1
    return count


def classify(signals: dict, weights: dict) -> dict:
    """signals: dict with optional keys O, TimeMatch, V, D, U, P, S (None/missing if unavailable).
    weights: the full config dict from weights_config (per-hypothesis weights + thresholds
    + corroboration_thresholds), so the caller controls exactly which version was used.
    Returns classification, confidence_score, corroboration_count, and all computed scores
    for the evidence trail (spec §14.3 step 5)."""
    O = signals.get("O")
    time_match = signals.get("TimeMatch")
    V = signals.get("V")
    D = signals.get("D")
    U = signals.get("U")
    P = signals.get("P")
    S = signals.get("S")

    thresholds = weights["thresholds"]
    scores = {}

    if O is not None and time_match is not None:
        scores["outage-caused"] = score_outage(O, time_match, U or 0.0, weights["outage-caused"])
    if V is not None and D is not None:
        scores["location-spoofed"] = score_spoof(V, D, U or 0.0, weights["location-spoofed"])
    if P is not None and O is not None:
        scores["device-fault"] = score_fault(P, O, S or 0.0, weights["device-fault"])
    if U is not None and D is not None:
        scores["anomalous-usage"] = score_usage(U, D, weights["anomalous-usage"])

    if not scores:
        return {
            "classification": "insufficient-evidence",
            "confidence_score": 0.0,
            "corroboration_count": 0,
            "scores": {},
        }

    qualifying = [h for h in scores if scores[h] >= thresholds[h]]

    # anomalous-usage only counts if location-spoofed did NOT already clear (§14.2)
    if "anomalous-usage" in qualifying and scores.get("location-spoofed", 0) >= thresholds["location-spoofed"]:
        qualifying.remove("anomalous-usage")

    corr = corroboration_count(V, U, signals.get("Dc"), weights["corroboration_thresholds"])

    if not qualifying:
        return {
            "classification": "insufficient-evidence",
            "confidence_score": max(scores.values()) if scores else 0.0,
            "corroboration_count": corr,
            "scores": scores,
        }

    winner = next(h for h in PRECEDENCE if h in qualifying)
    return {
        "classification": winner,
        "confidence_score": scores[winner],
        "corroboration_count": corr,
        "scores": scores,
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
