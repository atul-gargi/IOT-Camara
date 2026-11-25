# Continuum — Real-World Use Case (for external review)

**Purpose of this document:** a self-contained description of the problem Continuum solves, the real APIs it fuses, how the decision logic works, and — deliberately — the honest boundary between what's real and what's simulated. Written for critical review (Copilot / Gemini), not for a pitch audience, so it leads with the weak points rather than hiding them.

---

## 1. The problem in plain terms

An organization operates a fleet of connected, unattended assets: refrigerated trucks, depot sensors, water pumps, backup generators, remote cameras. Each asset has a SIM in it. When one goes dark — stops sending data — there are four very different real-world causes, and today nobody can tell them apart quickly:

1. **A known network outage.** The telco is doing maintenance or has an unplanned outage in that area. Nothing is wrong with the asset. Correct response: do nothing, don't dispatch anyone.
2. **A hardware fault.** The device itself has failed or lost power. Correct response: dispatch a technician.
3. **A location/identity inconsistency.** A device (or an app reporting on its behalf) claims to be somewhere the network-measured location disagrees with — e.g. a cargo truck's tracking app says "still in the depot" while the network says otherwise. This is evidence worth a human's attention, not proof of theft or GPS spoofing: the same pattern also follows from a legitimate reassignment, a stale expected-location registry, or an honest SIM/device swap. Correct response: recommend containment, require human approval before anything happens to the SIM.
4. **A usage anomaly without a location mismatch.** Data usage on the SIM spikes or drops to zero, but location evidence doesn't disagree with where the device should be. This is ambiguous — could be legitimate (new firmware, failover behavior) or early-stage misuse — and should go to a human, not get auto-suspended.

Today these four cases are invisible from each other because the evidence for telling them apart lives in two unconnected systems:

- **The telco's network-side view** (CAMARA-aligned Telstra APIs): is there a known outage here, where does the network itself say this device actually is, and is that location consistent with what it should be — all measured at the network/RF layer, which is a layer the device or an app sitting on top of it cannot fake.
- **The SIM-management view** (Cisco IoT Control Center): is this SIM's usage pattern consistent with its own baseline, has its session/roaming behavior changed.

Nobody is currently fusing these two together into one decision. Operators either ignore the ambiguity (slow, manual triage) or build brittle single-signal alerting (e.g. "usage changed → alert", with no way to tell a false positive from a real one, and definitely no automated remediation, because nobody trusts a single signal enough to auto-act on it).

**Continuum's premise:** fuse exactly two genuinely independent, real evidence sources — one network-measured, one SIM-behavior-measured — into one scored, auditable classification, and only take an automated remediation action (suppress / dispatch / suspend / escalate) when the evidence clears both a confidence threshold *and* an independent-corroboration-count gate, with a hard exception for safety-critical assets that always routes to a human instead of auto-acting.

---

## 2. The APIs actually in use, and what's real vs. simulated

This is the section most likely to get picked apart, so it's stated plainly rather than glossed over.

| API | Vendor | What it's used for | Real or simulated in this POC |
|---|---|---|---|
| **Network Availability** | Telstra (CAMARA-aligned) | Is there a known outage (planned/unplanned, current, with an affected area) overlapping this device's location and the time it went dark? | **Live sandbox call.** Appears genuinely query-driven (accepts real suburb/state/postcode and returns different results for different inputs). |
| **Location Retrieval** | Telstra (CAMARA-aligned) | Where does the network itself currently say this device is (circle: center + radius)? | Live call attempted for contract/auth shape, but Telstra's sandbox for this API is closed-beta and returns fixed sample data regardless of input — so a scenario-override layer substitutes the narrative-driving values on top of a real call. **Simulated data, real contract shape.** |
| **Location Verification** | Telstra (CAMARA-aligned) | Does the network-measured location match a *specific area the device is expected to be in* (TRUE / FALSE / PARTIAL with a matchRate)? This is the real anti-spoofing check — it's measured at the network/RF layer, so a spoofed device or a tampered app cannot fake it. | Same as above: live call attempted, closed-beta sandbox returns fixed data, scenario-override substitutes the value. **Simulated data, real contract shape.** |
| **IoT Loss of Connectivity** | Telstra (CAMARA-aligned) | The trigger event itself — a device has gone dark. | Same pattern as above. |
| **Get Device Usage** | Cisco IoT Control Center | Current data usage vs. this SIM's own baseline, plus roaming-change flag. | **Fully simulated** — no sandbox access exists for Control Center at all. Built strictly to Cisco's published REST function docs (field names, response shape), swappable for the live API by a config flag, no code change. |
| **Get Session Details** | Cisco IoT Control Center | Session start/end time and IP address for the current session. | Fully simulated, same basis. **Important finding from this review pass:** this API's real, documented response contains *only* `iccid`, `dateSessionStarted`, `dateSessionEnded`, `ipAddress`, `ipv6Address` — it does **not** return any location or cell-tower field. An earlier version of this system assumed it could, and used that assumption to build a 3-way location-disagreement check. That assumption was wrong, and the feature was removed (see §5). |
| **Send SMS** / **Edit Device Details** (suspend/activate) / **Get Device Audit History** | Cisco IoT Control Center | Diagnostic ping to a non-responsive device; the actual remediation action (SIM suspension); audit trail of every automated action taken. | Fully simulated, same basis as above. |

**The honest summary:** the *shape* of every call is real (built against the actual OpenAPI specs for Telstra and the actual published docs for Cisco), and the outage-check call is genuinely live. The location and usage *values* that drive the demo scenarios are supplied by the system itself rather than fetched from a live closed-beta sandbox or a Cisco sandbox that doesn't exist for this hackathon. Nothing is invented that isn't in the real documented contract — but the data is not flowing from production systems.

---

## 3. What a device can and cannot self-report — a correction made during this build

An early design assumed a device could self-report its own GPS coordinates, and planned to use that as a third, independent "does this match" data point. On checking Cisco's actual Control Center API documentation, two things turned out to be false:

- Cisco Control Center's session data has no location field (see table above).
- There is no real ingestion path in this architecture for a device's self-reported GPS at all — it would have required a device-side app/firmware integration entirely outside the scope of either API family in use.

Rather than keep a plausible-looking but fabricated signal, it was removed. This matters for the fraud-detection story specifically: **Location Verification already does the real version of this check.** It doesn't compare two independently-sourced points (one of which doesn't actually exist) — it answers "is the network-measured location of this device consistent with the specific area it's contractually expected to be in," computed by the telco at the network/RF layer. That's the actual anti-spoofing mechanism, it was already present, and it needed nothing invented to make it work. The lesson generalizes: a secondary signal built to *look* corroborating is worse than one real signal used honestly, because it manufactures false confidence.

---

## 4. The decision engine

For each connectivity-loss event, six signals are computed, each 0–100 and each backed by exactly one of the API calls above:

| Signal | Meaning | Source |
|---|---|---|
| `O` | Outage overlap % — does this device's expected location fall inside a currently-active outage area? | Network Availability |
| `TimeMatch` | Did the device go dark inside the outage's time window? | Network Availability |
| `V` | Location verification mismatch (0 = confirmed match, 100 = confirmed mismatch, partial scaled by matchRate) — checked against the device's *own* registered expected location, no external GPS needed | Location Verification |
| `U` | Usage anomaly severity — zero-usage, data-spike-vs-baseline, roaming change | Get Device Usage |
| `P` | SMS diagnostic ping result — delivered vs. failed | Send SMS |
| `S` | Location stationarity — has the device's network-measured location actually stayed put between lookups? (only meaningful for fixed-location assets, intentionally not evaluated for mobile ones — a moving truck isn't "stationary" by failing to overlap its last position, that's just it doing its job) | Location Retrieval, compared against Continuum's own record of the device's last reading |

Each of four competing hypotheses — `outage-caused`, `device-fault`, `location-identity-inconsistency`, `anomalous-usage` — is scored independently as a weighted combination of the relevant signals (not one global score). A hypothesis only wins if its score clears its own threshold *and* it's the highest-precedence qualifying hypothesis, with a fixed precedence order (`location-identity-inconsistency > device-fault > anomalous-usage > outage-caused`) — so a case where the raw outage-overlap score is numerically higher than the identity-mismatch score still correctly resolves to the mismatch if both clear their thresholds, rather than naively picking the bigger number. If nothing clears threshold, the event is routed to a human as `insufficient-evidence` rather than forcing a guess.

**Note on the name (addendum, 2026-11-19):** this hypothesis was originally called `location-spoofed`. A second external review correctly flagged that as overclaiming — Location Verification proves a network-measured location mismatch against the device's own registered expected area, not fraud, tampering, or GPS spoofing specifically; a mismatch has several innocent explanations (asset moved legitimately, stale registry, SIM moved to another device). Renamed to `location-identity-inconsistency`, with a heuristic (clearly-labeled, not proof) sub-reason attached in the evidence panel. `device-fault` also gained an explicit floor requiring the failed-ping and no-outage signals to each individually hold, not just contribute to a weighted average — a failed SMS ping has too many benign causes to be decisive alone.

The weights and thresholds are a hand-tuned, transparent, auditable rubric — explicitly *not* a statistically fitted model (no historical incident data exists for a hackathon POC) — and are exposed on a configuration page with the formula and rationale shown, rather than hidden as a black box.

---

## 5. The safety gate on automated action

The part most worth scrutinizing: **when does the system act on its own, and when must a human approve?**

- **`suspend_sim` always requires explicit human approval (updated 2026-11-19)** — for every asset, at any confidence score or corroboration count, full stop. An earlier version auto-executed the suspension once two cross-domain signals (`V`, network-measured location mismatch; `U`, SIM usage anomaly) both cleared their own threshold on a non-safety-critical asset. A second review correctly flagged that bar — even after removing the earlier fabricated third signal — as still too risky for an irreversible real-world action: the two signals are corroborating evidence something is worth a human looking at, not proof of compromise, since the same pattern also follows from asset reassignment, firmware deployment, a mobile asset crossing a boundary, or a stale registry. The corroboration count is still computed and shown for operator context; it's no longer a gate that can authorize the action by itself.
- **Safety-critical exception:** an asset flagged `safety-critical` in the registry has that fact called out explicitly in the pending-approval reason, on top of the blanket approval-gate above that already applies to every tier.
- **System kill-switch:** a single environment-level flag can disable all automated remediation fleet-wide.
- **Idempotency guard:** a 10-minute window keyed on an idempotency key prevents the same device from being re-suspended (or otherwise re-acted-on) on a duplicate/retried event.
- **Two-layer audit trail:** a Continuum decision audit (evidence, scores, thresholds, the exact weight configuration used, operator, approval/rejection) is logged separately from the CCC device audit — the independent confirmation that the SIM/device status change actually occurred via Cisco's `Edit Device Details`/`Get Device Audit History`. These are related but distinct claims, and are no longer described as one merged "audit trail."

---

## 6. What this is explicitly *not* claiming

- Not a fraud-detection system trained on real incident data — it's a transparent rubric calibrated to reproduce intended outcomes on a fixed set of demo scenarios.
- Not validated against false-positive/false-negative rates on real traffic.
- Not a production-ready auth/multi-tenant system (single-tenant hackathon POC, no auth, open CORS).
- Not proof that Cisco Control Center can supply location or GPS data — it explicitly cannot, and the design no longer depends on it doing so.
- Not dependent on live Telstra sandbox data for its narrative — the outage-check call is live; the location/verification/usage values driving each scenario are supplied by Continuum itself against real contract shapes, not fetched live.

---

## 7. What's worth attacking in review

Questions a reviewer should actually press on:

1. ~~Is reducing the corroboration requirement from "3 independent sources" to "2" still a defensible bar for auto-suspending a SIM?~~ **Resolved 2026-11-19:** it no longer auto-suspends at all, at any corroboration count — see §5.
2. `V` (Location Verification) and `U` (usage anomaly) are correlated in *measurement layer* (both tied to the same mobile service/network context) — this is now stated directly rather than claimed as independence (see the §5 update). Still open: is there a real-world scenario where both would move in the same direction for a reason other than the device being compromised (e.g. a legitimate firmware update that changes both roaming behavior and triggers a verification mismatch during a provider handoff), and would that be worth surfacing as its own sub_reason?
3. The hand-tuned weights were calibrated to reproduce expected outcomes on a *fixed* set of demo scenarios — is there any evidence this generalizes, or is this purely a demonstration of the mechanism rather than the specific numbers?
4. Stationarity (`S`) depends on Continuum's own memory of a device's last known location, since CAMARA has no location-history endpoint — what happens to that memory across a restart, and is it safe to treat a cold-start (no prior reading) as a default rather than a gap?
