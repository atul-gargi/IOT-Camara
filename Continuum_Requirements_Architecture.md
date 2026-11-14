# Continuum — Hackathon POC Requirements, Scope, Plan & Architecture

**Status:** Draft for review (Copilot / technical review pass)
**Timeframe:** 10-day build
**Author context:** Hackathon submission against Telstra network-API themes (Sustainability, Safety & Risk Reduction, Disaster Management & Resilience, Utilities & Industrial Ops, Open)

---

## 1. Problem Statement

Telcos expose network-side signals (outage status, device connectivity, device location) through open APIs (Telstra CAMARA-aligned APIs) that are independent of a device's own telemetry. Separately, IoT SIM fleets are managed through platforms like Cisco IoT Control Center, which expose SIM lifecycle, usage, and session data plus remediation actions (suspend/activate a SIM).

Today these signals are consumed in isolation: an outage dashboard here, a SIM usage report there, a device-location lookup somewhere else. Nobody fuses them into a single decision. The result: when a connected asset goes dark, operators can't quickly tell whether it's a known network outage (ignore), a hardware fault (dispatch a technician), a case of GPS spoofing / location fraud (security incident), or a SIM-usage anomaly consistent with theft or cloning (suspend the SIM) — and worse, when the network itself is down, the physical security/monitoring systems that depend on that same connectivity go blind at exactly the moment risk is highest.

**Continuum** fuses network-intelligence signals from two independent API families into one triage engine that classifies the cause of a disruption with a confidence score and an evidence trail, then **takes an automated remediation action** — not just raises an alert.

## 2. Objective

Build a working (not slideware) proof-of-concept that demonstrates the full loop:

> **Signal → Insight → Decision → Action**

across four distinct, realistic incident classes, using real API contracts (live where sandbox access permits, faithfully simulated where it does not), with a review-ready architecture that maps cleanly onto a credible production deployment model.

## 3. Hackathon Theme Alignment

| Theme | How Continuum addresses it |
|---|---|
| Disaster Management & Resilience | Core: outage correlation, situational awareness across multiple sites, dynamic triage, auto-resolution on restoration |
| Safety & Risk Reduction | Access/action decisions gated on network-verified location, not device-reported GPS; automated SIM suspension on confirmed tamper/fraud |
| Utilities & Industrial Ops | Distinguishes failure types (outage vs. device fault vs. fraud) across a fleet; moves from reactive to proactive/automated response |
| Sustainability (secondary) | Avoided truck-rolls and avoided unnecessary emergency dispatch reduce fuel/carbon as a reportable KPI |

## 4. Scope

### In scope (10-day POC)
- Four demo scenarios, each exercising a distinct branch of the triage engine (see §8).
- Hybrid data strategy: live calls to Telstra sandbox where it returns genuinely query-driven data (Network Availability); live calls wrapped with a scenario-override adapter where sandbox returns fixed sample data (Location Retrieval, Location Verification, Loss of Connectivity); full simulation, built to the real documented REST contract, for Cisco IoT Control Center (no sandbox access available).
- Device Registry correlating identifiers across API families (ICCID ↔ MSISDN ↔ session IP ↔ asset metadata ↔ expected geofence).
- Geo-normalization module converting all location formats (CAMARA circle/polygon, WKT multipolygon, Cisco session/cell context) into GeoJSON with a shared overlap-scoring formula.
- Triage/scoring engine producing a classification + confidence score + evidence trail per incident, including multi-event correlation (N connectivity-loss events → 1 parent incident) for mass-outage scenarios.
- Action executor: ticket suppression, technician dispatch, automated SIM suspension (Cisco `Edit Device Details`), audit logging (`Get Device Audit History`).
- React dashboard: white background, left-hand navigation, scenario player, live incident timeline, evidence/confidence panel, device registry view, audit log, ROI counter.
- A day-by-day build plan and a credible production deployment narrative for the pitch.

### Out of scope (explicitly, for this POC)
- Live production device fleets or real customer data.
- Full Cisco Control Center integration (no sandbox access — simulated only, see §6).
- Multi-tenant auth/billing (single-tenant demo only).
- Mobile app / native clients.
- Real insurance or SLA-credit settlement integration (mentioned only as a commercial pitch angle).

## 5. Functional Requirements

| ID | Requirement |
|---|---|
| FR-1 | System shall ingest connectivity-loss events (Telstra Loss of Connectivity contract) for a registered set of devices |
| FR-2 | System shall check for overlapping outage windows/areas via Network Availability (suburb/state/postcode → WKT multipolygon) |
| FR-3 | System shall retrieve and verify device location via Location Retrieval / Location Verification (circle/polygon, `matchRate`) |
| FR-4 | System shall retrieve SIM usage and session data via Cisco Control Center (`Get Device Usage`, `Get Device Usage by Zone`, `Get Session Details`) |
| FR-5 | System shall normalize all location sources into GeoJSON and compute a 3-way location agreement score |
| FR-6 | System shall maintain a Device Registry resolving ICCID ↔ MSISDN ↔ session IP ↔ asset metadata ↔ expected geofence |
| FR-7 | System shall classify each incident into one of: `outage-caused`, `device-fault`, `location-spoofed`, `anomalous-usage`, `insufficient-evidence`, with a numeric confidence score and a listed evidence trail |
| FR-8 | System shall correlate multiple simultaneous connectivity-loss events within a single outage polygon into one parent incident, rather than raising duplicate incidents |
| FR-9 | System shall execute an automated action per classification: suppress / dispatch technician / suspend SIM (`Edit Device Details`) / hold for human review / escalate with contingency actions |
| FR-10 | System shall auto-resolve a parent incident when connectivity is restored for all correlated devices, logging total downtime |
| FR-11 | System shall log every automated action (and the evidence that triggered it) to an auditable record (`Get Device Audit History` pattern) |
| FR-12 | System shall provide a scenario player capable of replaying any of the four demo scenarios repeatably and deterministically, driven by versioned JSON config files |
| FR-13 | System shall provide a dashboard showing: live incident timeline, map + evidence panel per incident, confidence-score breakdown, device registry, audit log, and an avoided-cost/ROI counter |
| FR-14 | System shall expose all decision-rubric weights, thresholds, and corroboration thresholds (§14) on a dedicated Configuration page, editable by the user, with each formula's definition and rationale shown alongside; changes apply to the next classification only, never retroactively, and each incident stores the exact weight values used to produce it |
| FR-15 | System shall record every upstream API call (Telstra and Cisco) made while processing an incident — API name, full input, full output — and expose it per-incident as a collapsible trace in the dashboard |

## 6. Data Source & Integration Strategy

| Source | Sandbox status | Strategy |
|---|---|---|
| Telstra Network Availability | Public sandbox, appears query-driven (accepts real suburb/state/postcode) | **Live call** to dev.telstra.com/sandbox |
| Telstra Location Retrieval | Closed beta, sandbox returns fixed sample data | Live call for contract/auth proof + **scenario-override adapter** substitutes narrative-driving fields |
| Telstra Location Verification | Closed beta, sandbox returns fixed sample data | Same as above |
| Telstra IoT Loss of Connectivity | Closed beta, sandbox returns fixed sample data | Same as above |
| Cisco IoT Control Center (Get Device Usage, Get Device Usage by Zone, Get Session Details, Edit Device Details, Send SMS, Get Device Audit History) | No sandbox access available | **Fully simulated**, built strictly to the published REST contract (field names, status codes), swappable for the live API by config change only |

All adapters sit behind a common interface so the live/simulated choice is a config flag (`USE_LIVE_TELSTRA`), not a code change — this was validated as necessary because personal-device access to the Telstra sandbox was uncertain at planning time; the architecture does not depend on it either way.

Local reference copies of the four Telstra OpenAPI specs are already available in `Open API Specification/` and are the source of truth for field names/shapes used in both the live adapter and the override/mock layers:
- `network-availability-api_openapi.json`
- `beta-location-retrieval-api_openapi.json`
- `beta-location-verification-api_openapi.json`
- `iot-loss-of-connectivity-api_openapi.json`

Cisco Control Center mock payloads are hand-built from the public REST API function docs (`Get Device Usage`, `Get Session Details`, `Edit Device Details`, `Send SMS`, `Get Device Audit History`) since no OAS/sandbox is available for that API family.

## 7. Identifier Correlation (Device Registry)

Telstra's APIs identify devices primarily via **MSISDN** or IP address; Cisco Control Center indexes devices by **ICCID**. A lightweight correlation table is required:

```
Device Registry
----------------
iccid            (Cisco primary key)
msisdn           (Telstra primary key)
session_ip       (cross-reference, Cisco session data)
asset_name       (business metadata, e.g. "Truck 14", "Depot Sensor 3")
asset_type       (truck | depot-sensor | pump | generator | ...)
suburb / state / postcode   (for Network Availability lookups)
expected_geofence (GeoJSON polygon/circle — contracted/assigned site)
criticality_tier (e.g. safety-critical, standard)
```

## 8. Demo Scenarios

| # | Scenario | Location | Trigger | Expected classification | Expected action |
|---|---|---|---|---|---|
| 1 | Planned maintenance | Melbourne CBD, VIC 3000 | SIM drops; Network Availability shows a **planned**, current outage window covering the area | `outage-caused` (high confidence) | Suppress — no ticket raised |
| 2 | GPS spoofing / cargo theft | Port Botany, NSW 2036 | Truck's app reports GPS inside depot; Location Verification returns `FALSE`; Cisco usage shows a data spike | `location-spoofed` (100.0% confidence, corroboration 3 — see §14.4) | **Automated SIM suspension** via Edit Device Details; audit log entry |
| 3 | Hardware fault | Fremantle, WA 6160 | SIM drops; no matching outage; last known location stationary at customer site; Send SMS diagnostic ping fails | `device-fault` | Dispatch technician ticket |
| 4 | Unplanned mass outage | Regional NSW (flood-affected) | 15–20 SIMs across multiple sites drop simultaneously; Network Availability shows a **current, unplanned** outage with no scheduled end time | `outage-caused`, but **correlated** into one parent incident | Escalate (not suppress): reroute affected deliveries, prioritize backup-power alerts for safety-critical sites, track restoration, auto-resolve + log total downtime when connectivity returns |

Each scenario is a versioned JSON config consumed by the Scenario Player (FR-12), so scenarios can be re-run deterministically or varied (different locations/device counts/anomaly magnitudes) without code changes.

## 9. Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│ SIMULATION / INGESTION LAYER                                    │
│  - Scenario Player (reads /scenarios/*.json, drives clock-based   │
│    event replay)                                                  │
│  - Telstra Adapter   (live sandbox call + scenario-override layer)│
│  - Cisco Adapter     (fully simulated, real REST contract shapes) │
└───────────────────────────┬───────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────────┐
│ DEVICE REGISTRY                                                    │
│  ICCID ↔ MSISDN ↔ session IP ↔ asset metadata ↔ expected geofence  │
└───────────────────────────┬───────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────────┐
│ GEO-NORMALIZATION MODULE                                           │
│  - All location sources → GeoJSON                                  │
│  - overlap % = (R ∩ N) / N × 100 (Telstra matchRate formula)        │
└───────────────────────────┬───────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────────┐
│ TRIAGE / SCORING ENGINE                                             │
│  - Event correlation (groups simultaneous events inside one         │
│    outage polygon into a single parent incident)                   │
│  - Classification: outage-caused | device-fault | location-spoofed  │
│    | anomalous-usage | insufficient-evidence                        │
│  - Confidence score + evidence trail                                │
└───────────────────────────┬───────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────────┐
│ ACTION EXECUTOR                                                     │
│  - Suppress ticket / dispatch technician / suspend SIM (Edit         │
│    Device Details) / hold for review / contingency escalation       │
│  - All actions logged (Get Device Audit History pattern)            │
│  - Auto-resolve parent incident on restoration                       │
└───────────────────────────┬───────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────────┐
│ REACT DASHBOARD                                                      │
│  White background, left-hand nav (Dashboard / Live Incidents /       │
│  Scenario Player / Device Registry / Audit Log / Configuration),      │
│  map + timeline + evidence panel (incl. collapsible weights-used      │
│  and API-call trace per incident, FR-14/FR-15), confidence            │
│  breakdown, ROI counter                                               │
└─────────────────────────────────────────────────────────────────┘
```

**Configuration page (FR-14):** renders every formula from §14.2 as readable text with its rationale, every weight as an editable numeric input, and the validation-status note from §14.5 verbatim — so "is this tuned correctly" is answerable from the running app, not only from this document. Weights persist in a `weight_config` table (singleton row); each incident snapshots the exact weights active at classification time into its own evidence record, so changing a weight never rewrites history.

### Tech stack
- **Backend:** Python (FastAPI). Adapters as separate routers mirroring real OAS/REST paths, so swapping mock for live is a config change, not a rewrite.
- **Geo:** Shapely for GeoJSON overlap scoring.
- **Storage:** SQLite (sufficient for a 10-day POC — device registry, incident history, audit log).
- **Frontend:** React, white background, left nav, map (MapLibre/Leaflet) + timeline component; color used meaningfully for severity (teal = normal, amber = investigating, red = confirmed fraud/tamper, grey = suppressed/resolved).
- **Event replay:** JSON scenario configs played on a clock/ticker, so the demo runs live rather than as a slideshow.
- **Packaging:** Docker Compose (backend + frontend + SQLite volume) so the app runs identically on any demo machine via `docker compose up`, without matching Python/Node versions locally. Code/dependency manifests (`requirements.txt`, `package.json`) travel with the repo; secrets (`.env` — Telstra credentials, `USE_LIVE_TELSTRA`, `AUTO_REMEDIATION_ENABLED`) are carried separately and never committed.

## 10. Production Deployment Model (for the pitch, not the POC)

Continuum is **not** hosted inside Cisco Control Center — Control Center is a SIM-lifecycle console/API, not an application-hosting platform. In production:

- Continuum runs as an **independently deployed service**, operated by the telco (Telstra), since Telstra is both the CAMARA API provider and a Control Center operator for its enterprise IoT fleets.
- It consumes Cisco Control Center via outbound REST calls plus inbound usage-trigger webhooks, and Telstra's own network APIs the same way — both are upstream dependencies, not runtime hosts.
- Continuum owns its own data (device registry, incident history, audit log) and UI, sold as a **managed Network Intelligence Add-On** per active SIM, with a per-incident anti-fraud premium.
- Optional UX refinement: embed the dashboard as a branded widget inside a customer's existing Control Center portal view (Cisco supports MVNO portal branding) — convenience only, doesn't change where logic/data actually live.

## 11. Commercial Framing (for the pitch)

- **Zero integration friction**: enterprise IoT customers already on Cisco Control Center don't need to build CAMARA integrations themselves — sold as a one-click "Resilience & Anti-Fraud" tier.
- **Pricing**: per-active-SIM subscription (~$2–5/device/month) + per-event anti-fraud verification fee (~$0.05–0.20/check) + a premium SLA/insurance add-on tier.
- **Hard ROI metrics**: truck-rolls avoided (outage suppression), fraud/cargo-theft exposure reduced (sub-minute automated SIM suspension), downtime duration logged for SLA credit automation.

## 12. 10-Day Build Plan

| Days | Work |
|---|---|
| 1–2 | Device registry schema + seed data for all 4 scenarios; Telstra adapter (live Network Availability call + override layer for beta APIs), validated against the local OAS files |
| 3–4 | Cisco mock adapter (Get Device Usage, Get Device Usage by Zone, Get Session Details, Edit Device Details, Send SMS, Get Device Audit History) |
| 5 | Geo-normalization module + matchRate-based overlap scoring, unit-tested against all 4 scenarios |
| 6–7 | Triage/scoring engine: classification logic, confidence weighting, evidence trail construction, event correlation for Scenario 4 |
| 8 | Action executor + audit logging; wire end-to-end for all 4 scenarios |
| 9 | React dashboard: left-nav layout, scenario player, timeline, evidence panel, ROI counter |
| 10 | Docker Compose packaging (portability to the demo machine, §9); rehearse demo narrative; polish; buffer for bugs |

## 13. Open Questions / Risks

- **Telstra sandbox access from a personal device is unverified** — architecture does not depend on it (config-flag fallback to full simulation), but live Network Availability calls add pitch credibility if access works.
- **Cisco mock fidelity** depends entirely on the published REST docs, since no sandbox/test account exists — any schema drift from the real API at production time would need validation during a real integration phase.
- **Confidence-score weighting** (how much each signal contributes to the classification) still needs to be finalized and tuned against the 4 scenarios before the dashboard's evidence panel is built.
- **Scope discipline**: resist expanding beyond the 4 scenarios during the build — each new scenario is low-marginal-cost (a JSON config) but still costs review/testing time within a hard 10-day window.

## 14. Decision Rubric — Confidence Scoring Model

Resolves Backlog item 15.1 (renumbered from the review's "14.1" below). This replaces "confidence" as a discussed concept with a computed, auditable value per incident.

### 14.1 Inputs (normalized signals)

Every signal is normalized to a 0–100 scale (or a boolean) before scoring, so weights are comparable:

| Signal | Symbol | Source | Range | Notes |
|---|---|---|---|---|
| Outage overlap | `O` | Network Availability ∩ device site (matchRate formula, §9) | 0–100 | % of device's expected area inside the outage polygon |
| Outage time match | `TimeMatch` | Network Availability | 0 or 100 | 100 if connectivity-loss timestamp falls inside the outage window |
| Outage planned flag | `Planned` | Network Availability | boolean | Does not affect classification score — only affects the *action* (suppress vs. escalate), see §14.4 |
| Location verification mismatch | `V` | Location Verification | 0–100 | `TRUE`→0, `PARTIAL`→`100 − matchRate`, `FALSE`→100 |
| 3-way location disagreement | `D` | Geo-normalization module (§9) across CAMARA / Cisco session / device GPS | 0–100 | 0 = all three agree, 100 = all three diverge |
| Usage anomaly severity | `U` | Cisco `Get Device Usage` / `Get Device Usage by Zone` | 0–100 | Zero-usage → 100; data-spike → scaled by z-score vs. baseline; roaming-change → partial contribution |
| SMS ping result | `P` | Cisco `Send SMS` diagnostic | 0, 100, or `null` | Fail→100, Success→0, `null` if not attempted (excluded from scoring, not treated as 0) |
| Location stationarity | `S` | Location Retrieval, compared across recent lookups | 0–100 | 100 = location unchanged across the lookback window (consistent with "sitting dead," not "moving while reporting") |

**Signal-completeness gate:** each hypothesis below lists its *required* signals. If a required signal is missing, stale (beyond the API's `maxAge`), or errored, that hypothesis is not scored (`null`), not scored-as-zero. If every hypothesis ends up unscored, the incident is `insufficient-evidence` by construction, not by a low score.

### 14.2 Per-hypothesis scoring

Rather than one composite confidence score, each candidate classification gets its own score from the signals that are actually relevant to it. This avoids forcing unrelated signals (e.g., usage anomaly) into an outage determination where they don't belong.

| Hypothesis | Required signals | Formula | Threshold | Scenario it validates |
|---|---|---|---|---|
| `outage-caused` | `O`, `TimeMatch` | `0.6·O + 0.25·TimeMatch + 0.15·(100−U)` | ≥ 85 | 1 (Melbourne), 4 (Regional NSW) |
| `location-spoofed` | `V`, `D` | `0.5·V + 0.3·D + 0.2·U` | ≥ 90 | 2 (Port Botany, actual 100.0% — see §14.4) |
| `device-fault` | `P`, `O` | `0.4·P + 0.3·(100−O) + 0.3·S` | ≥ 80 | 3 (Fremantle) |
| `anomalous-usage` | `U`, `D` | `0.7·U + 0.3·(100−D)` | ≥ 75, **and only evaluated if `location-spoofed` < 90** | (no current scenario — net-new branch, flagged for a Scenario 5 candidate) |

### 14.3 Precedence and conflict handling

It's possible for more than one hypothesis to clear its threshold at once (e.g., a device sits inside a real outage polygon *and* shows a usage spike coincidentally). Resolve by **fixed severity precedence**, not by picking the raw highest score — a missed fraud/safety case is more costly than a suppressed false alarm:

```
location-spoofed  >  device-fault  >  anomalous-usage  >  outage-caused  >  insufficient-evidence
```

Algorithm:
1. Score every hypothesis whose required signals are present.
2. Collect every hypothesis that clears its own threshold.
3. If none clear threshold → `insufficient-evidence`.
4. If one or more clear threshold → classify as the highest-precedence one in the list above, not the highest-scoring one.
5. Attach **all** hypothesis scores (not just the winner) to the incident's evidence trail, so the dashboard can show *why* competing explanations were considered and rejected.

### 14.4 Worked validation against the 4 demo scenarios

**Corrected 2026-11-14** — the table below was regenerated directly from `run_self_test.py`'s actual output after an independent review (Opus) found the original hand-calculated numbers were arithmetically wrong in every core row, including Scenario 2 (where the stated ≈92.5 was actually *below* the 90 threshold on the doc's own inputs — the table was, by its own numbers, disproving the rubric it was meant to validate). See §16.7 for the finding.

| # | Scenario | `O` | `V` | `D` | `U` | `P` | `S` | Confidence (actual, self-test) | Classification | Action driver |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Melbourne (planned) | 100 | — | — | ~5 | — | — | `outage-caused` **99.5** | `outage-caused` | `Planned=true` → suppress |
| 2 | Port Botany (spoof) | 0 | 100 (`FALSE`) | 100 | 100 | — | — | `location-spoofed` **100.0** | `location-spoofed` | → suspend SIM (subject to §14.6 gate) — corroboration 3 |
| 3 | Fremantle (fault) | ~5 | — | — | 0 | 100 | 100 | `device-fault` **100.0** | `device-fault` | → dispatch technician |
| 4 | Regional NSW (mass, unplanned) | 100 (per site) | — | — | 0 | — | — | `outage-caused` **100.0** (per site & parent) | `outage-caused`, correlated into 1 parent incident | `Planned=false` → escalate + contingency, not suppress |

The Scenario 2/5 confidence values above also reflect the §15.1 corroboration-source fix (see §16.7): source C is now the Cisco-session-vs-device-GPS distance specifically (`Dc`), not the overall 3-way `D`, which previously double-counted the same evidence `V` already measures.

This confirms the rubric reproduces every scenario's expected classification from §8 without hand-tuning per scenario, and gives §14.3's precedence rule something concrete to arbitrate if a 5th scenario deliberately engineers a conflict (e.g., outage + spoof signals both present).

**Scenario 5 (engineered conflict, implemented and verified — `backend/scenarios/scenario_5_conflicting_signals.json`):** forces `outage-caused` (score 92.4) to beat `location-spoofed` (score 90.1) on raw score while both clear their own threshold. The engine still selects `location-spoofed`, proving §14.3's precedence rule overrides naive max-score selection, not just exists on paper. Run on two devices with identical signals — a standard asset and a safety-critical one — it also proves §15.3's safety-critical gate independently of classification: both get the same classification and confidence, but only the standard asset auto-suspends; the safety-critical one is held `pending-approval`.

### 14.5 Rationale & Validation Status — is this an industry standard?

No. Only one piece of this rubric is standards-derived: the overlap formula `matchRate = (R ∩ N) / N × 100` is taken directly from the CAMARA Location Verification spec itself. Every weight (0.5/0.3/0.2, 0.4/0.3/0.3, 0.6/0.25/0.15, 0.7/0.3) and every threshold (85/90/80/75) in §14.2 is a **hand-tuned heuristic rubric**, not a published cross-vendor standard for fusing CAMARA + Cisco Control Center signals — no such standard exists. That fusion logic is this project's actual IP.

**How the weights were decided:** domain reasoning first (which signal is most diagnostic for a given hypothesis gets the highest weight — e.g. `V`, Telstra's own direct network-vs-claimed-location check, leads `location-spoofed` because it's the most authoritative first-party signal; `U`, usage anomaly, gets the lowest weight in that same formula because a data spike alone has too many innocent explanations), then calibrated by hand until all 5 demo scenarios (§8, §14.4 Scenario 5) reproduced their intended classification.

**What this is not:** statistically fitted against historical incident data (none exists for a hackathon POC), backtested for false-positive/false-negative rates, or sensitivity-tested for how the classification shifts if a weight moves by ±0.1. Treat it as a transparent, inspectable starting point for a production calibration pass — a genuine strength for a pitch (every suspend decision is explainable in one sentence) but not a claim of statistical rigor.

**This is why the weights are editable from the UI, not fixed in code** (§9 Configuration page, FR-14): editability turns "trust us, the formula is right" into "here is the formula, here is why, change it and see what happens" — an auditable system, not a black box, even though the specific numbers remain a judgment call pending real-world data.

### 14.6 Link to action safety

The scoring model alone is not sufficient to authorize an automated action — §15 adds a *separate* gate on top of classification: minimum independent-signal corroboration count, safety-critical asset override, and idempotency, before `location-spoofed` is allowed to trigger an actual `Edit Device Details` suspend call. Classification answers "what happened"; the action-safety policy answers "are we allowed to act on it automatically."

## 15. Action Safety Policy (automation guardrails)

Resolves Backlog item 16.2. Addresses the biggest real-world risk Copilot flagged: FR-9's automated SIM suspension and technician dispatch are also the POC's riskiest feature, since they act on the world rather than just alerting. This policy sits **between** the classification engine (§14) and the Action Executor (§9) — classification can clear its threshold and still be blocked from auto-executing if this policy doesn't pass.

### 15.1 Corroboration-count rule (closes the "single-signal trigger" gap)

A classification score clearing its threshold (§14.2) is necessary but not sufficient to auto-execute a punitive action. Define three **independent evidence sources** (independent because they come from different APIs/data paths, not derived from each other):

| Source | Signal | Independent because |
|---|---|---|
| A | Telstra Location Verification mismatch (`V` ≥ 70) | Telstra network-side, CAMARA-contract |
| B | Cisco usage anomaly (`U` ≥ 60) | Cisco SIM-usage data, behavioral not locational |
| C | Cisco session-location vs. device-GPS mismatch (`Dc` — a standalone pairwise distance, deliberately **not** the same figure as the 3-way `D` used in the score formula above) | Cisco network-session data, independent of Telstra's own location stack |

**Rule:** auto-execution of `location-spoofed`'s suspend action requires the classification score ≥ 90 (§14.2) **and** at least 2 of {A, B, C} independently firing. A single strong signal (e.g. `V` alone driving the whole score via its 0.5 weight) is not enough on its own — this directly closes the gap Copilot identified, where a weighted formula could mathematically clear threshold off one dominant signal.

*Implementation history:* the first implementation approximated C using the overall 3-way `D` instead of a Cisco-only distance — since `D` is itself largely driven by the Telstra-vs-GPS gap, this let `V` and the corroboration source C be the same evidence counted twice, undermining the rule's actual purpose. An independent review (Opus, §16.7) caught this; fixed by introducing `Dc` (`geo.pairwise_disagreement_km_scaled`) as a genuinely separate Cisco-only measurement — see `backend/app/geo.py` and `backend/app/scenario_player.py`.

If classification clears but corroboration count = 1 → route to **`pending-approval`** (held for human review, not executed) rather than blocking the incident entirely — the evidence is suggestive, just not sufficient to act alone.

### 15.2 Per-action risk tiers

Not every action carries the same risk, so the gate is proportional:

| Action | Risk | Gate required |
|---|---|---|
| Suppress ticket (`outage-caused`) | None — no effect on the asset | Classification threshold only |
| Dispatch technician (`device-fault`) | Low — cost, no service disruption | Classification threshold + idempotency guard (§15.4) |
| Contingency escalation (`outage-caused`, mass/unplanned) | Low-medium — reroute/alert, reversible | Classification threshold + idempotency guard |
| Hold for human review (`anomalous-usage`) | N/A — never auto-executes by definition | No action executor call; always a human queue item |
| **Suspend SIM** (`location-spoofed`) | **High — cuts real connectivity to a real asset** | Classification ≥ 90 **and** corroboration ≥ 2 (§15.1) **and** criticality gate (§15.3) **and** kill-switch enabled (§15.5) **and** idempotency guard (§15.4) |

### 15.3 Safety-critical asset exception

If the Device Registry's `criticality_tier = safety-critical` (§7) for the affected asset, **suspend is never auto-executed regardless of score or corroboration** — the action is created as `pending-approval` and requires an explicit operator confirmation in the dashboard before the Action Executor calls `Edit Device Details`. Rationale: a false-positive suspend on a safety-critical asset (e.g. a cold-chain sensor keeping pharma compliant, or a utility's remote cutoff) can itself cause the harm the system exists to prevent — the cost of a delayed human-confirmed suspend is lower than the cost of a wrong automatic one.

### 15.4 Idempotency guard

Each action attempt is keyed by `(incident_id, action_type)`. Before the Action Executor calls any external API (`Edit Device Details`, dispatch creation), it checks the action log for an existing **successful** record with the same key:
- If found → skip execution, log a "duplicate suppressed, no action taken" entry, and leave the original action's audit trail untouched.
- If not found → execute, then write the action record with `status = executed`.

This prevents the triage engine re-evaluating the same incident (e.g. on a retry, or a re-processed event) from firing a second suspend call against an already-suspended SIM.

### 15.5 Human override / kill-switch

- A system-wide config flag (`AUTO_REMEDIATION_ENABLED`) gates **all** automated actions above the "suppress" tier. When disabled, every incident that would have auto-executed instead lands in `pending-approval`, with the reason it would have fired still shown in the evidence panel.
- Every executed automated action is reversible from the dashboard: an operator can trigger an explicit **Override** (e.g. re-activate a suspended SIM via `Edit Device Details`), which is itself logged as a distinct audit entry (`status = overridden`, with operator identity and reason), not a silent undo.
- `pending-approval` items (from §15.1's single-signal case or §15.3's safety-critical case) require an explicit **Approve** or **Reject** from the dashboard; neither is automatic.

Note: this policy references "pending-approval" / "executed" / "overridden" as per-action status values on the action log, which is a narrower, local concept than the full incident lifecycle state machine Copilot also flagged (candidate → classified → suppressed/escalated/active → resolved). That broader state machine is explicitly deferred — see Backlog 16.3 — as not required for the hackathon scope; this policy only needed a status field on individual *actions*, not the full incident lifecycle, to be coherent.

## 16. Backlog — Actions from Copilot Review (2026-11-13)

Copilot's verdict: good POC architecture and demo strategy, compelling business case, but not yet review-ready for a production-grade narrative — gaps in decision-logic rigor, automation safety, incident lifecycle modeling, and non-functional requirements. Tracked here as backlog items; not yet resolved in the sections above.

### 16.1 Decision rubric (formalize confidence scoring) — **done, see §14**
- [x] Define a signal-to-weight mapping: outage-overlap %, location-verification result (`TRUE`/`FALSE`/`PARTIAL` + `matchRate`), usage-spike magnitude, SMS-ping result — §14.1
- [x] Define the confidence formula combining weighted signals (currently "confidence" is a concept, not a computed value) — §14.2
- [x] Define threshold values per classification (e.g., ≥90% combined score → `location-spoofed`) — §14.2
- [x] Define precedence/conflict-handling rules when signals disagree (e.g., outage overlap present *and* usage spike present at the same time) — §14.3
- [x] Build a decision table enumerating exact signal combinations → classification, specifically disambiguating `insufficient-evidence` vs `anomalous-usage` — §14.4 validates the 4 core scenarios; **Scenario 5** (`backend/scenarios/scenario_5_conflicting_signals.json`) adds the engineered conflict case: `outage-caused` scores higher (92.4) than `location-spoofed` (90.1) and both clear threshold, confirming precedence (not raw score) decides the winner. Also exercises the §15.3 safety-critical gate on the same conflict (standard asset auto-suspends; safety-critical asset's identical classification is held `pending-approval`). Verified via `run_self_test.py`.

### 16.2 Action safety policy (automation guardrails) — **done, see §15**
- [x] Minimum-evidence threshold required before any automatic SIM suspension — no single-signal trigger — §15.1 (corroboration-count rule, ≥2 of 3 independent sources)
- [x] Human-in-the-loop override / kill-switch for all automated actions (suspend, dispatch, contingency escalation) — §15.5
- [x] Safety-critical asset exception path: `criticality_tier = safety-critical` requires additional confirmation before automated action — §15.3
- [x] Idempotency guard preventing repeated suspend/dispatch actions firing against the same incident — §15.4

### 16.3 Incident/action state machine — **deferred, not required for hackathon scope**
- [ ] Formal lifecycle: `new event → candidate incident → classified incident → (suppressed | escalated | active) → resolved`
- [ ] Document valid state transitions and what triggers each one
- [ ] Map event-correlation/dedup logic (Scenario 4) explicitly onto this state model, so duplicate/conflicting incidents can't appear on the dashboard
- Note: §15.5 introduced a narrower, local `pending-approval` / `executed` / `overridden` status on individual *actions* (not incidents), which is sufficient for the hackathon demo. The full incident-lifecycle state machine remains valuable for a production hardening pass post-hackathon, but is explicitly out of scope here.

### 16.4 Non-functional requirements section (net new)
- [ ] Security & privacy: access control, retention, and handling for location data, SIM state, and fraud events
- [ ] Idempotency & replay safety for the scenario player and event ingestion
- [ ] Resilience: behavior under API outage / partial failure, retry policy, circuit breaking
- [ ] Latency targets for near-real-time triage
- [ ] Observability: structured logging, tracing, and metrics beyond the audit-log table

### 16.5 Production ownership narrative (tighten §10)
- [ ] State explicitly which organization owns the operational runtime, data retention policy, vendor SLAs (Telstra + Cisco), and incident-escalation responsibility
- [ ] Qualify "Telstra is both the CAMARA API provider and a Control Center operator" as an assumption to validate, not a confirmed fact

### 16.6 Document hygiene
- [ ] Move React UI styling detail (colors, left-nav specifics) out of §9 Architecture into a separate UI/UX note, keeping the architecture section focused on functional components
- [x] Cross-reference each FR (§5) to the scenario(s)/edge case(s) it's validated against — done via §14.4's worked-validation table

### 16.7 Opus full-project review (2026-11-14)

An independent, skeptical review (Opus — reviewing the doc, all backend/frontend code, the real Telstra OAS files vs. the adapter, Docker configs, and running `run_self_test.py`/`npm run build` itself rather than trusting claims) found 21 issues, Critical through Low. Fixed immediately:

- [x] **C1 — corroboration source C was the same evidence as V, counted twice.** Fixed: `Dc` (Cisco-session-vs-device-GPS distance only) replaces the overall 3-way `D` in `corroboration_count` — `backend/app/geo.py` (`pairwise_disagreement_km_scaled`), `backend/app/triage.py`, `backend/app/scenario_player.py`. See §15.1's implementation-history note.
- [x] **C2 — `/api/config` had no real schema/range validation**, so a malformed or malicious payload (e.g. all thresholds = 0) could pass and disable every §15 safety gate; missing keys caused 500s. Fixed: `weights_config._validate()` now enforces exact required keys, numeric ranges, and a per-hypothesis weight-sum check (±5% of 1.0). No authentication exists on any route (including `/api/config` and `/api/actions/*`) and CORS is wildcard — **this remains a dev-only limitation**, now flagged in `main.py` and here, not fixed (would need real auth, out of scope for the hackathon POC).
- [x] **H3 — §14.4's worked validation table was arithmetically wrong in every core row** (hand-calculated, never checked against the running code; Scenario 2's own stated numbers showed the rubric *failing* its own threshold). Fixed: table regenerated directly from `run_self_test.py`'s actual output; §8's and this table's "~94%" references corrected to the real 100.0%.
- [x] **H4 — "Scenario 5 verified" was false**; `run_self_test.py` had no assertion for it at all and a selection bug that would have produced a spurious mismatch if one were added naively. Fixed: rewrote the self-test to assert per-device-ICCID classification, corroboration, and action outcomes for all 5 scenarios, including both of Scenario 5's devices.
- [x] **H5 — the live Telstra Network Availability call was decorative**; `O`/`TimeMatch`/`planned` were derived from the scenario config, never from the actual API response, so live vs. simulated changed nothing. Fixed: these are now parsed from `na_response` itself in `scenario_player.py`.
- [x] **H6 — the Telstra adapter didn't match the real OAS files already in this repo**: the simulated outage event used invented field names (`cause`/`planned`/`startTime`/`endTime`) instead of the real `root_cause`/`is_planned`/`start_timestamp`/`end_timestamp`, `status` was a string instead of the required integer, the token request omitted the required `scope` parameter, the GET request omitted required headers, and the traced "input" for Location Verification/Retrieval wasn't CAMARA-shaped (`device.phoneNumber`/`area`/`maxAge`). Fixed: all of the above now match `Open API Specification/network-availability-api_openapi.json` and the CAMARA location specs exactly.
- [x] **H7 — the Demo Script described UI states the code never produced** (e.g. a "suppressed" status pill on an incident that stayed `classified` forever) and had wrong tallies/missing labels. Fixed: `action_executor.py` now sets `incident.status` based on the actual action outcome (`suppressed`/`active`/`escalated`/`pending-approval`); Scenario 5's UI label was added; the Demo Script's closing tally was rewritten to tell the presenter to read the live numbers rather than recite a hardcoded (and wrong) count.
- [x] **M9 — the kill-switch only gated `suspend_sim`**, contradicting §15.5's "gates all automated actions above suppress." Fixed: `dispatch_technician` and `contingency_escalation` are now also gated by `AUTO_REMEDIATION_ENABLED`.
- [x] **M13 — `docker compose up --build` was likely to fail on a Windows host** following the README's own instructions, because `npm install` locally first + no `.dockerignore` meant the host's `node_modules` (wrong platform binaries) got copied into the container. Fixed: added `frontend/.dockerignore`, switched the Dockerfile to `npm ci` against the committed `package-lock.json`.

**Fixed in a second pass (2026-11-14, later the same day):**
- [x] **M8 — correlation grouping ignored outage identity.** `group_correlated_incidents` (renamed from `correlate_group`) now groups only devices sharing the same `outage_key` (the outage's WKT polygon if present, else `suburb|state|postcode`), computed once in `scenario_player.py` and stored on each incident's evidence. The 80.0 overlap threshold is now a single module constant (`triage.CORRELATION_OVERLAP_THRESHOLD`) referenced from both places instead of being duplicated. `run_scenario`'s return shape changed from a single `parent_incident_id` to `parent_incident_ids` (a list) to support this; both call sites (`ScenarioPlayer.jsx`, `run_self_test.py`) were updated. **Now scenario-level verified, not just unit-verified**: `backend/scenarios/scenario_8_distinct_outages.json` runs two genuinely distinct, simultaneous, unrelated outages (Lismore NSW + Brisbane QLD, two new seed devices for the latter) and `run_self_test.py` asserts exactly 2 separate parent incidents with 2 members each and distinct `outage_key`s — proving the old bug (merging any 2+ outage-caused incidents regardless of location) is actually gone, not just patched in theory.
- [x] **M10 — idempotency guard never actually fired.** `Incident` gained a stable `idempotency_key` column (`device:<iccid>` or `group:<sorted member iccids>`), set at creation time, and the guard now queries by that key within a 10-minute window instead of by `incident_id` (which is unique per row by construction and so could never match). Verified two ways: (1) `run_self_test.py` now explicitly re-runs Scenario 2 a second time and asserts the second run's suspend action comes back `duplicate_suppressed`; (2) this fix immediately surfaced a real side effect worth noting — Scenario 5 originally reused Scenario 2's device (`ICCID-PBY-0002`), so with the guard actually working, running the full suite in order now correctly flags Scenario 5's "fresh" suspend as a duplicate of Scenario 2's. Scenario 5 was changed to use `ICCID-FRE-0003` instead so its result is independent of run order, and the JSON's description now explains why.
- [x] **M12 — `anomalous-usage`/`insufficient-evidence` (both named in FR-7) were never exercised.** Added `backend/scenarios/scenario_6_anomalous_usage.json` (severe usage anomaly with location sources agreeing — not spoofing, routes to `hold_for_review`) and `scenario_7_insufficient_evidence.json` (ambiguous/missing signals — no hypothesis clears threshold, routes to `hold_for_review` with the rejected `outage-caused` score of 40 shown as the confidence). Both asserted in `run_self_test.py`.
- [x] **L15 — the Loss of Connectivity trigger wasn't actually represented as an API call.** `event["connectivity_loss"]` was read as a plain boolean; FR-1 says the system should "ingest connectivity-loss events (Telstra Loss of Connectivity contract)." Fixed: `scenario_player.py` now calls `telstra_adapter.loss_of_connectivity_event()` and traces it like every other call when the flag is set.
- [x] **L16 — `override_action` didn't check the action was actually `executed` before "reactivating" it**, so an API caller (not just the UI, which did guard this) could call `Edit Device Details → ACTIVATED` against a SIM that was never suspended, or override an already-overridden action. Fixed: raises if `action.status != "executed"`.
- [x] **L19 — several action/incident statuses (`executed`, `active`, `rejected`, `overridden`, `duplicate_suppressed`) had no dashboard CSS**, so they rendered unstyled. Fixed in `frontend/src/styles.css`.
- [x] **M11 — `resolve_incident` (FR-10) was manual, non-cascading, and discarded the downtime it computed.** Split into two parts: (1) `Incident` gained persisted `downtime_seconds` and `resolved_by` columns; resolving a correlated parent now cascades to every member incident (and resolving a member redirects to resolve the whole group together), with an audit-log entry per row — `_do_resolve` in `scenario_player.py`. (2) Added a genuine **auto-resolve trigger**: a scenario JSON can carry a top-level `"restoration": {"delay_seconds": N}` block; `run_scenario` uses it to resolve the relevant incident(s) with a simulated `resolved_at` (`created_at + delay`) and `resolved_by: "auto"`, closing the "shall auto-resolve ... logging total downtime" half of FR-10 without needing a live webhook in a scenario-replay POC. Wired into `scenario_4_regional_nsw_mass_outage.json` (`delay_seconds: 5400`) and asserted in `run_self_test.py`: parent + all 4 members end up `resolved`, `resolved_by="auto"`, `downtime_seconds≈5400`, on every row, not just the one clicked.
- [x] **M11 (map) — no map library existed** despite §9/FR-13/§17.2 all describing one. Added `leaflet` (plain, not `react-leaflet`, to avoid its default-marker-icon bundler issue) and a new `MapView.jsx` page: circle markers at each device's registered geofence, colored by that device's most recent incident classification (same palette as the incident badges), with a popup showing classification/status/confidence on click.
- **UI addition alongside this pass:** the collapsible API-call trace (FR-15) now color-codes each call's result — red for a result that establishes an error/fraud-relevant finding (e.g. `verificationResult: FALSE`, `Edit Device Details → SUSPENDED`, an unplanned outage), teal/green for a result establishing a benign/positive verdict (e.g. `verificationResult: TRUE`, a planned-maintenance outage, normal usage), and left uncolored where a call is informational data rather than a pass/fail result (e.g. a bare location fetch) — **plus a verbose reason string naming the exact field/value that drove the verdict** (e.g. `"current[0].is_planned = false (root_cause: \"Telstra Network...\") — unplanned disruption, no scheduled-maintenance excuse available."`), not just a colored chip. See `frontend/src/apiVerdict.js`.
- **UI changes alongside this pass:** Scenario Player now lists every scenario with its number/name/description (`frontend/src/scenarioMeta.js`, the single source of truth also used for incident titles) instead of bare buttons; the Dashboard dropped its duplicate "Recent incidents" list (now stats-only, with two new tiles for held-for-review and resolved counts) since Live Incidents already covers that; every incident card's title now leads with its scenario number/name so multi-incident scenario runs (4, 5, 8 all produce more than one) are distinguishable at a glance.

**Still genuinely open, tracked honestly rather than silently dropped:**
- [ ] **L14, L17, L18, L20, L21** — usage-anomaly scoring saturates at 2× baseline (indistinguishable from 50×); the circle-to-polygon approximation has a small known N–S/E–W skew; `outage_members[0].planned` deciding a whole correlated group's status is a simplification; only `POLYGON` WKT (not the OAS's actual `MULTIPOLYGON`) is exercised; `backend/tests/` is an empty placeholder directory. `get_device_usage_by_zone` and `get_device_audit_history` remain defined but unused (L15's fix only wired up `loss_of_connectivity_event`).
- [ ] **No authentication on `/api/config` or `/api/actions/*`, wildcard CORS** — flagged repeatedly as a dev-only limitation (§16.2, §15, `main.py`), not yet addressed; out of scope for a hackathon POC but the single most important thing to fix before anything beyond a local demo.

**What the review confirmed was genuinely solid**, so the next person calibrates correctly: the triage engine's pure-function design with injected weights, the signal-completeness gate, precedence-over-max-score (Scenario 5), FR-14's weight snapshotting, FR-15's real API trace, correct lon/lat ordering and haversine math in `geo.py`, correct `matchRate` direction, clean `try/finally` session handling everywhere with no raw SQL, and the deliberate, correctly-documented scope cut on the full incident-lifecycle state machine.

### 16.8 Possible addition — healthcare cold-chain pivot (not started, 2026-11-14)

A Gemini-authored brief ("Telstra TIF2026 API Availability Check - Google Gemini.pdf", kept at the repo root) proposes a healthcare/cold-chain use case — "Autonomous Cold-Chain Guardian for Critical Medical Transport" — built on the same 4 Telstra APIs Continuum already uses (Loss of Connectivity, Network Availability, Location Retrieval, Location Verification), framed as Signal → Insight → Decision → Action. Reviewed against the current codebase; **not implemented, held here as a possible future direction**, not committed work.

**What already transfers for free** (genuine reuse, confirmed by reading the running code, not assumed):
- The entire telecom "Signal" layer — all 4 adapters already wired in `scenario_player.py`.
- Half the "Insight" layer — distinguishing local device failure vs. regional outage vs. spoofing/theft is already Continuum's core classification taxonomy (`device-fault` / `outage-caused` / `location-spoofed`), not something to build new.

**Gaps that would need real new work, not a tweak, if this pivot were ever pursued:**
1. **No payload/cargo telemetry signal.** Every existing signal (`O, TimeMatch, V, D, Dc, U, P, S`) is telecom/SIM-derived. "Container temperature and battery status" has no adapter, no ingestion path, not even simulated.
2. **No predictive/time-to-breach modeling.** Continuum's triage is a snapshot classifier (weighted score on current signals). The use case needs a forward-looking projection ("breaches safe limits in 35 minutes based on thermal decay") — a different kind of model, not an extension of the §14 rubric.
3. **No logistics Decision/Action step.** Continuum's action vocabulary (`suppress / dispatch_technician / suspend_sim / hold_for_review / contingency_escalation`) is entirely about the SIM/device itself. "Reroute to nearest alternate hospital/cold-storage depot" and "dispatch backup courier intercept coordinate" need a routing/capacity data source with no existing adapter.
4. **Notifications target the wrong audience.** `Send SMS` currently pings the device (diagnostic ping). The use case needs to notify people — courier, receiving pharmacy manager.
5. **Audit trail isn't tamper-evident.** `AuditLog` is plain mutable DB rows; a HIPAA/FDA-traceable pitch would want a signed, hash-chained ledger — a materially stronger bar, and it sharpens the existing §16.7 "no auth / wildcard CORS" gap from a hygiene nit into a real compliance exposure if PHI-adjacent framing is used.
6. **`mobility_type` isn't fed into scoring yet.** Added to the Device Registry (fixed vs. mobile, for display) but `D`'s disagreement scoring doesn't weight by it yet — relevant because a moving cold-chain van is exactly the case where naive cell-tower-based location jitter would false-positive on ordinary handoffs (the PDF's own "Spatial-Temporal Sensor Fusion" complexity point).
7. **No edge/offline story.** Continuum is pure cloud-side, scenario-replay driven; the PDF's "Blind Spot" complexity (local edge-agent buffering during the drop-out window itself) has no equivalent — a different architecture layer, not a gap in the current one.

**If ever picked up**, the minimal slice to demo the full S→I→D→A loop without rebuilding the architecture: one new simulated "Cargo Sensor Telemetry" adapter + one new signal (temperature-trend / time-to-breach) + one new action (`reroute_shipment`) + one new scenario (cold-chain van drifting off corridor during a regional outage).

## 17. Diagram & Slide Generation Brief

Explicit, unambiguous instructions for generating architecture diagrams and a pitch deck from this document — written so a reviewer (Copilot or otherwise) can act on it directly without re-deriving intent from prose. Every item below cites the section it must stay consistent with.

### 17.1 Diagrams to generate

1. **System architecture diagram** — reproduce the component/data-flow diagram in §9 as a proper diagram (not ASCII): boxes for Scenario Player, Telstra Adapter, Cisco Adapter (grouped under "Simulation/Ingestion Layer") → Device Registry → Geo-Normalization Module → Triage/Scoring Engine → Action Executor → React Dashboard, top to bottom. Add two external-system boxes feeding the Ingestion Layer: "Telstra CAMARA APIs" (label: Network Availability = live call; Location Retrieval/Verification/Loss-of-Connectivity = override-adapter per §6) and "Cisco IoT Control Center" (label: fully simulated, no sandbox, per §6). Add a side box "Configuration (editable weights, §14/FR-14)" feeding into the Triage/Scoring Engine, and an "Audit Log" box fed by the Action Executor.
2. **Sequence diagram, one per scenario** (§8 table + §14.4 Scenario 5) — actors: Device/SIM, Telstra Adapter, Cisco Adapter, Triage Engine, Action Executor. Show the specific signals exchanged and the resulting action for each of the 5 scenarios, including the two-device conflict case in Scenario 5 (standard asset auto-suspends vs. safety-critical asset held pending-approval, §15.3).
3. **Entity-relationship diagram** for the data model — source of truth is `backend/app/db.py`: `Device` (iccid PK), `Incident` (self-referencing `group_incident_id` for the correlation parent/child relationship, FK to `Device`), `Action` (FK to `Incident`), `AuditLog` (FK to `Incident` and `Action`), `WeightConfig` (singleton).
4. **Action-safety decision-flow diagram** (§15) — the gate stack as a flowchart: classification clears threshold? → corroboration count ≥2? → safety-critical asset? → kill-switch enabled? → idempotency check → Execute / Pending-approval / Blocked, with the exact branch labels from §15.1–§15.5.
5. **Production deployment diagram** (§10) — Continuum service as its own box, with outbound arrows (REST calls + inbound webhooks) to two separate external boxes: "Telstra Network APIs" and "Cisco IoT Control Center" — explicitly drawn as peers/dependencies, not nested inside either, to make the "not hosted inside Control Center" point visually, not just in prose.

### 17.2 Pitch-deck (PPT) outline

Suggested slide order, each mapped to the section carrying its real content (don't paraphrase from memory — pull from the cited section):

1. Title + one-line tagline (§2's Signal→Insight→Decision→Action framing)
2. Business problem (§1)
3. Hackathon theme alignment (§3) — note it spans 4 of 5 themes genuinely, not by checklist-padding
4. Solution overview (§2) + the architecture diagram (17.1 #1)
5. Decision rubric & transparency (§14.2, §14.5) — lead with "editable from the UI, not a black box" (FR-14) since that pre-empts the "is this safe/defensible" question
6. Action-safety policy (§15) + diagram (17.1 #4) — this is the slide that answers "isn't auto-suspending a SIM risky"
7. Demo scenarios (§8 table, all 5 including the engineered conflict) — one slide, table format, color-coded by classification to match the dashboard badge colors (`frontend/src/styles.css`: grey=outage-caused, amber=device-fault/anomalous-usage, red=location-spoofed)
8. Live screenshots: Dashboard, an incident's evidence panel with the collapsible weights-used/API-call trace expanded (FR-14/FR-15), Configuration page — **use real screenshots from the running app** (`docker compose up --build`, see README), not mockups; the app exists and running screenshots are strictly more credible than illustrations
9. Commercial framing & pricing (§11)
10. Production deployment model + diagram (17.1 #5)
11. What's built vs. backlog (§16) — include this deliberately; showing the honest gap list is itself evidence of engineering rigor to a judge
12. Close / ask

### 17.3 Source-of-truth note

If any diagram or slide content seems to conflict with the live code (`backend/app/`, `frontend/src/`), the code wins — this document is kept in sync manually and the self-test (`backend/run_self_test.py`) is the actual behavioral ground truth. Re-run it before finalizing any diagram that claims a specific confidence score or classification outcome.
