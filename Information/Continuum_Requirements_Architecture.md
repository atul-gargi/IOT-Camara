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

### In scope (10-day POC; extended post-hackathon, see §18-§20)
- Four (now eight, plus one live journey — §8/§18) demo scenarios, each exercising a distinct branch of the triage engine.
- Hybrid data strategy: live calls to Telstra sandbox where it returns genuinely query-driven data (Network Availability); live calls wrapped with a scenario-override adapter where sandbox returns fixed sample data (Location Retrieval, Location Verification, Loss of Connectivity); full simulation, built to the real documented REST contract, for Cisco IoT Control Center (no sandbox access available).
- Device Registry correlating identifiers across API families (ICCID ↔ MSISDN ↔ session IP ↔ asset metadata ↔ expected geofence).
- Geo-normalization module converting all location formats (CAMARA circle/polygon, WKT multipolygon, Cisco session/cell context) into GeoJSON with a shared overlap-scoring formula.
- Triage/scoring engine producing a classification + confidence score + evidence trail per incident, including multi-event correlation (N connectivity-loss events → 1 parent incident) for mass-outage scenarios.
- Action executor: ticket suppression, technician dispatch, automated SIM suspension (Cisco `Edit Device Details`), reroute (§18), audit logging (`Get Device Audit History`).
- React dashboard: white background, left-hand navigation, simulators page, live incident timeline (Action Register + Diagnostics, split §9), customizable/movable tile grid with a fixed Overview Stats block and cross-tile stat filtering (§20), device registry view, audit log, Live Journey page (§18).
- A simulated login screen distinguishing Admin (full visibility) from a tenant login (own fleet only) from a self-serve `dNNN` owner-isolated identity (§19) — explicitly not real authentication (see §19's own caveat).
- A day-by-day build plan and a credible production deployment narrative for the pitch.

### Out of scope (explicitly)
- Live production device fleets or real customer data.
- Full Cisco Control Center integration (no sandbox access — simulated only, see §6).
- **Real** multi-tenant auth/billing — a simulated tenant/owner identity layer now exists (§19) purely as a demo convenience (an `X-Tenant`/`X-Owner` header any client could set to anything), not actual authentication; no password is ever verified beyond the two hardcoded demo accounts.
- Mobile app / native clients.
- Real insurance or SLA-credit settlement integration (mentioned only as a commercial pitch angle).

## 5. Functional Requirements

| ID | Requirement |
|---|---|
| FR-1 | System shall ingest connectivity-loss events (Telstra Loss of Connectivity contract) for a registered set of devices |
| FR-2 | System shall check for overlapping outage windows/areas via Network Availability (suburb/state/postcode → WKT multipolygon) |
| FR-3 | System shall retrieve and verify device location via Location Retrieval / Location Verification (circle/polygon, `matchRate`) |
| FR-4 | System shall retrieve SIM usage and session data via Cisco Control Center (`Get Device Usage`, `Get Device Usage by Zone`, `Get Session Details`) |
| FR-5 | System shall normalize all location sources into GeoJSON and compute location-overlap scores (outage overlap, position-overlap stationarity, Location Verification matchRate) using one shared formula (§9/§14.1 -- superseded a planned 3-way location-agreement score across Telstra/Cisco/device-GPS, removed per §16.9 once 2 of those 3 sources were found to have no real API backing) |
| FR-6 | System shall maintain a Device Registry resolving ICCID ↔ MSISDN ↔ session IP ↔ asset metadata ↔ expected geofence |
| FR-7 | System shall classify each incident into one of: `outage-caused`, `device-fault`, `location-identity-inconsistency`, `anomalous-usage`, `insufficient-evidence`, with a numeric confidence score and a listed evidence trail |
| FR-8 | System shall correlate multiple simultaneous connectivity-loss events within a single outage polygon into one parent incident, rather than raising duplicate incidents |
| FR-9 | System shall execute an automated action per classification: suppress / dispatch technician / suspend SIM (`Edit Device Details`) / hold for human review / escalate with contingency actions |
| FR-10 | System shall auto-resolve a parent incident when connectivity is restored for all correlated devices, logging total downtime |
| FR-11 | System shall log every automated action (and the evidence that triggered it) to an auditable record (`Get Device Audit History` pattern) |
| FR-12 | System shall provide a scenario player capable of replaying any of the four demo scenarios repeatably and deterministically, driven by versioned JSON config files |
| FR-13 | System shall provide a dashboard showing: live incident timeline, map + evidence panel per incident, confidence-score breakdown, device registry, audit log, and an avoided-cost/ROI counter |
| FR-14 | System shall expose all decision-rubric weights, thresholds, and corroboration thresholds (§14) on a dedicated Configuration page, editable by the user, with each formula's definition and rationale shown alongside; changes apply to the next classification only, never retroactively, and each incident stores the exact weight values used to produce it |
| FR-15 | System shall record every upstream API call (Telstra and Cisco) made while processing an incident — API name, full input, full output — and expose it per-incident as a collapsible trace in the dashboard |
| FR-16 | System shall support a scripted, multi-leg "Live Journey" for a moving asset, predicting transit-time-vs-tolerance breaches ahead of a scheduled/unplanned outage and proposing a reroute action gated by the same approval policy as §15, independently of the static per-device scenario engine (§18) |
| FR-17 | System shall let any user sign in with a self-chosen identity (`dNNN`) that sees the full device fleet (same visibility as Admin) while keeping that identity's own incidents, actions, audit entries, decision-rubric configuration, and dashboard layout isolated from every other concurrent identity (§19) |
| FR-18 | System shall let a user rearrange, resize, add, and remove dashboard chart tiles (grouped by any of industry/state/criticality/vendor/asset type/customer), persist that layout per login identity, and apply a click on any fixed Overview Stat as a shared filter across every tile including the map (§20) |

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
| 2 | Possible cargo theft / SIM-asset separation | Port Botany, NSW 2036 | Truck's app claims it's inside the depot; Location Verification returns `FALSE` against the registered geofence; Cisco usage shows a data spike plus a roaming change | `location-identity-inconsistency` (100.0% confidence, corroboration 2 — see §14.4) | SIM suspension recommended, always held `pending-approval` (§15.1) — never auto-executed |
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
│  - Classification: outage-caused | device-fault |                   │
│    location-identity-inconsistency | anomalous-usage |              │
│    insufficient-evidence                                            │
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
│  White background, left-hand nav (Dashboard / Action Register /      │
│  Diagnostics / Device Register / Audit Log / Simulators /            │
│  Configuration) behind a simulated login gate (§19), movable/         │
│  resizable tile grid + fixed Overview Stats with cross-tile stat      │
│  filtering (§20), map + evidence panel (incl. collapsible weights-    │
│  used and API-call trace per incident, FR-14/FR-15), Live Journey     │
│  page (§18) reached via Simulators, confidence breakdown, ROI counter │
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
| Location verification mismatch | `V` | Location Verification, checked against the device's own registered `expected_geofence` | 0–100 | `TRUE`→0, `PARTIAL`→`100 − matchRate`, `FALSE`→100 |
| Usage anomaly severity | `U` | Cisco `Get Device Usage` | 0–100 | Zero-usage → 100; data-spike → scaled by z-score vs. baseline; roaming-change → partial contribution |
| SMS ping result | `P` | Cisco `Send SMS` diagnostic | 0, 100, or `null` | Fail→100, Success→0, `null` if not attempted (excluded from scoring, not treated as 0) |
| Location stationarity | `S` | Location Retrieval, compared against Continuum's own record of the device's last reading | 0–100 | 100 = network-measured location unchanged since last lookup; only meaningful for `mobility_type="fixed"` assets, `null` for mobile ones — a moving truck isn't "stationary" by failing to overlap, that's it doing its job |
| Device GPS mismatch | `G` | Device/app's own self-reported GPS vs. Telstra's network-measured location (2026-11-24, reinstated as the IoT customer's own telemetry, not a Telstra/Cisco API — §19's access-boundary distinction) | 0–100, or `null` | 0 = agrees with the network reading, 100 = disagrees; `null` (excluded, not zero) when no GPS reading is available for this incident |
| Zone-usage concentration | `Z` | Cisco `Get Device Usage by Zone` (2026-11-26 — wired up for real; see §16.7's new entry) | 0–100, or `null` | % of the SIM's total usage sitting in a zone it is NOT registered to be in; `null` (excluded, not zero) when no per-zone breakdown is checked |

**§16.9/§16.10 note:** an earlier revision of this table also carried a "3-way location disagreement" signal `D` (CAMARA location vs. a Cisco "session location" vs. device-self-reported GPS) and a derived pairwise distance `Dc`, used as a third corroboration source. Both were removed (2026-11-19/20): Cisco Control Center's real, documented `Get Session Details` response has no location field at all, and device-reported GPS had no real ingestion path in this architecture either — both were simulation-only inputs with zero adapter backing. `V` already performs the real version of that check (network-measured location vs. the device's own registered geofence), so nothing was lost by removing the fabricated signal. `G` and `Z` were added back later (2026-11-24/26 respectively) as genuinely optional, drop-out-when-absent inputs — not a reversal of this fix, since neither pretends to be something it isn't: `G` is explicitly labeled as customer telemetry rather than a Telstra/Cisco reading, and `Z` is a real, now-actually-called Cisco API.

**Signal-completeness gate:** each hypothesis below lists its *required* signals. If a required signal is missing, stale (beyond the API's `maxAge`), or errored, that hypothesis is not scored (`null`), not scored-as-zero. If every hypothesis ends up unscored, the incident is `insufficient-evidence` by construction, not by a low score.

### 14.2 Per-hypothesis scoring

Rather than one composite confidence score, each candidate classification gets its own score from the signals that are actually relevant to it. This avoids forcing unrelated signals (e.g., usage anomaly) into an outage determination where they don't belong.

| Hypothesis | Required signals | Formula | Threshold | Scenario it validates |
|---|---|---|---|---|
| `outage-caused` | `O`, `TimeMatch` | `0.6·O + 0.25·TimeMatch + 0.15·(100−U)` | ≥ 85 | 1 (Melbourne), 4 (Regional NSW) |
| `location-identity-inconsistency` | `V` | `0.45·V + 0.15·U + 0.20·G + 0.20·Z` (`G`, `Z` optional — see §14.1; weights rescale to whichever subset of the four is present) | ≥ 90 | 2 (Port Botany, actual 98.9% with all four signals present — see §14.4) |
| `device-fault` | `P`, `O` | `0.4·P + 0.3·(100−O) + 0.3·S`, **and** `P ≥ 70` **and** `O ≤ 20` each individually (not just the weighted average — see the finding #2 note below) | ≥ 80 | 3 (Fremantle) |
| `anomalous-usage` | `U`, `V` | `0.7·U + 0.3·(100−V)` | ≥ 75, **and only evaluated if `location-identity-inconsistency` < 90** | 6 (anomalous usage) |

**Renamed from `location-spoofed` (Copilot review 2026-11-19, finding #1):** a network-measured location mismatch does not, by itself, prove GPS spoofing, fraud, or theft — it is equally consistent with legitimate asset movement, a stale `expected_geofence` registry entry, or a benign SIM/device pairing change. `location-identity-inconsistency` names what the evidence actually shows (a mismatch between where the network says a device is and where it's registered to be); `triage.derive_sub_reason()` attaches a heuristic, clearly-labeled best guess (`possible_asset_movement` / `possible_tampering` / `unexpected_location`) for the evidence panel, never presented as a separately-proven fact. See §15 for why this classification alone never auto-executes an action regardless of score.

**`device-fault`'s added floor (Copilot review 2026-11-19, finding #2):** a failed SMS diagnostic ping has several benign causes of its own (SMS barring, roaming restrictions, delayed delivery, device configuration) and is not decisive by itself. The weighted formula alone could theoretically clear threshold through some other combination without a genuinely failed ping or a genuinely absent outage both being true; the explicit `P ≥ 70 AND O ≤ 20` floor closes that gap by requiring both to independently hold, on top of the weighted score still having to clear 80.

### 14.3 Precedence and conflict handling

It's possible for more than one hypothesis to clear its threshold at once (e.g., a device sits inside a real outage polygon *and* shows a usage spike coincidentally). Resolve by **fixed severity precedence**, not by picking the raw highest score — a missed fraud/safety case is more costly than a suppressed false alarm:

```
location-identity-inconsistency  >  device-fault  >  anomalous-usage  >  outage-caused  >  insufficient-evidence
```

Algorithm:
1. Score every hypothesis whose required signals are present.
2. Collect every hypothesis that clears its own threshold.
3. If none clear threshold → `insufficient-evidence`.
4. If one or more clear threshold → classify as the highest-precedence one in the list above, not the highest-scoring one.
5. Attach **all** hypothesis scores (not just the winner) to the incident's evidence trail, so the dashboard can show *why* competing explanations were considered and rejected.

### 14.4 Worked validation against the 4 demo scenarios

**Regenerated 2026-11-20** directly from `run_self_test.py`'s actual output, after the `D`/`Dc`/device-GPS removal and the Copilot review rename (§16.9/§16.10) — the table below reflects the current 2-signal rubric, not the earlier 3-way-disagreement version.

| # | Scenario | `O` | `V` | `U` | `P` | `S` | Confidence (actual, self-test) | Classification | Action driver |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Melbourne (planned) | 100 | — | ~5 | — | — | `outage-caused` **99.5** | `outage-caused` | `Planned=true` → suppress |
| 2 | Port Botany | 0 | 100 (`FALSE`) | 100 | — | — | `location-identity-inconsistency` **98.9** (`G`=100, `Z`=94.4 also present, 2026-11-26) | `location-identity-inconsistency` | → suspend SIM recommended, always `pending-approval` (§15) — corroboration 4 |
| 3 | Fremantle (fault) | 0 | — | 0 | 100 | 100 | `device-fault` **100.0** | `device-fault` | → dispatch technician |
| 4 | Regional NSW (mass, unplanned) | 100 (per site) | — | 0 | — | — | `outage-caused` **100.0** (per site & parent) | `outage-caused`, correlated into 1 parent incident | `Planned=false` → escalate + contingency, not suppress |

This confirms the rubric reproduces every scenario's expected classification from §8 without hand-tuning per scenario, and gives §14.3's precedence rule something concrete to arbitrate if a scenario deliberately engineers a conflict (e.g., outage + location-identity-inconsistency signals both present).

**Scenario 5 (engineered conflict — `backend/scenarios/scenario_5_conflicting_signals.json`):** forces `outage-caused` (score 92.4) to beat `location-identity-inconsistency` (score 90.4) on raw score while both clear their own threshold. The engine still selects `location-identity-inconsistency`, proving §14.3's precedence rule overrides naive max-score selection, not just exists on paper. Run on two devices with identical signals — a standard asset and a safety-critical one — both land on `pending-approval` identically (§15.3's suspend-always-approval-gated policy, updated 2026-11-19), with the safety-critical asset additionally carrying the explicit §15.3 exception called out in its reason string.

### 14.5 Rationale & Validation Status — is this an industry standard?

No. Only one piece of this rubric is standards-derived: the overlap formula `matchRate = (R ∩ N) / N × 100` is taken directly from the CAMARA Location Verification spec itself. Every weight (0.5/0.3/0.2, 0.4/0.3/0.3, 0.6/0.25/0.15, 0.7/0.3) and every threshold (85/90/80/75) in §14.2 is a **hand-tuned heuristic rubric**, not a published cross-vendor standard for fusing CAMARA + Cisco Control Center signals — no such standard exists. That fusion logic is this project's actual IP.

**How the weights were decided:** domain reasoning first (which signal is most diagnostic for a given hypothesis gets the highest weight — e.g. `V`, Telstra's own direct network-vs-expected-location check, leads `location-identity-inconsistency` because it's the most authoritative first-party signal; `U`, usage anomaly, gets the lower weight in that same formula because a data spike alone has too many innocent explanations), then calibrated by hand until all demo scenarios (§8, §14.4 Scenario 5) reproduced their intended classification.

**What this is not:** statistically fitted against historical incident data (none exists for a hackathon POC), backtested for false-positive/false-negative rates, or sensitivity-tested for how the classification shifts if a weight moves by ±0.1. Treat it as a transparent, inspectable starting point for a production calibration pass — a genuine strength for a pitch (every suspend decision is explainable in one sentence) but not a claim of statistical rigor.

**This is why the weights are editable from the UI, not fixed in code** (§9 Configuration page, FR-14): editability turns "trust us, the formula is right" into "here is the formula, here is why, change it and see what happens" — an auditable system, not a black box, even though the specific numbers remain a judgment call pending real-world data.

### 14.6 Link to action safety

The scoring model alone is not sufficient to authorize an automated action — §15 adds a *separate* gate on top of classification. Classification answers "what happened"; the action-safety policy answers "are we allowed to act on it automatically," and for `suspend_sim` specifically, the answer is now unconditionally no (§15.1).

## 15. Action Safety Policy (automation guardrails)

Resolves Backlog item 16.2. Addresses the biggest real-world risk Copilot flagged: FR-9's automated SIM suspension and technician dispatch are also the POC's riskiest feature, since they act on the world rather than just alerting. This policy sits **between** the classification engine (§14) and the Action Executor (§9) — classification can clear its threshold and still be blocked from auto-executing if this policy doesn't pass.

### 15.1 Suspend SIM is always approval-gated (§15.3 policy update, Copilot review 2026-11-19, finding #3)

`suspend_sim` **never auto-executes, under any circumstances** — regardless of classification score, corroboration count, or asset criticality tier. It is always created as `pending-approval` and requires an explicit human **Approve** click in the dashboard before the Action Executor calls Cisco's `Edit Device Details`.

Rationale (from the review): a `location-identity-inconsistency` classification, even with both real signals (`V`, `U`) firing, is corroborating evidence that something is worth a human looking at — not proof of a compromised SIM. Legitimate causes that produce the identical signal pattern include asset reassignment, firmware deployment, a mobile asset crossing a boundary, a replacement SIM/device pairing, temporary roaming, or a stale asset registry. Auto-suspending on evidence that strong but still ambiguous was "probably the riskiest part of the proposal."

*Implementation history:* an earlier version auto-executed `suspend_sim` once a **corroboration-count rule** was satisfied — ≥2 of a small set of evidence sources (originally 3, including a `V`/Cisco-session/device-GPS 3-way comparison; later 2, `V` and `U`, after that 3rd source was found to be fabricated — see §16.9) — on a non-safety-critical asset, with safety-critical assets routed to `pending-approval` instead. The Copilot review's finding #3 argued this threshold, even fixed, was still not a safe bar for an irreversible real-world action on ambiguous evidence; the policy was changed to approval-gate every tier, not just safety-critical assets. The corroboration count is still computed and shown in the evidence panel and the action's reason string, for transparency and operator context — it's just no longer a gate on its own.

### 15.2 Per-action risk tiers

Not every action carries the same risk, so the gate is proportional:

| Action | Risk | Gate required |
|---|---|---|
| Suppress ticket (`outage-caused`) | None — no effect on the asset | Classification threshold only |
| Dispatch technician (`device-fault`) | Low — cost, no service disruption | Classification threshold (+ the §14.2 individual-floor requirement) + idempotency guard (§15.4) |
| Contingency escalation (`outage-caused`, mass/unplanned) | Low-medium — reroute/alert, reversible | Classification threshold + idempotency guard |
| Hold for human review (`anomalous-usage`) | N/A — never auto-executes by definition | No action executor call; always a human queue item |
| **Suspend SIM** (`location-identity-inconsistency`) | **High — cuts real connectivity to a real asset** | **Always `pending-approval` (§15.1)** + kill-switch enabled once approved (§15.5) + idempotency guard (§15.4) |

### 15.3 Safety-critical asset exception

If the Device Registry's `criticality_tier = safety-critical` (§7) for the affected asset, the `pending-approval` reason string explicitly calls out the safety-critical exception, on top of the §15.1 blanket approval-gate that already applies to every asset tier. Rationale: a false-positive suspend on a safety-critical asset (e.g. a cold-chain sensor keeping pharma compliant, or a utility's remote cutoff) can itself cause the harm the system exists to prevent, so the reason it's held is surfaced explicitly rather than folded into the same generic message every other asset gets.

### 15.4 Idempotency guard

Each action attempt is keyed by `(incident_id, action_type)`. Before the Action Executor calls any external API (`Edit Device Details`, dispatch creation), it checks the action log for an existing **successful** record with the same key:
- If found → skip execution, log a "duplicate suppressed, no action taken" entry, and leave the original action's audit trail untouched.
- If not found → execute, then write the action record with `status = executed`.

This prevents the triage engine re-evaluating the same incident (e.g. on a retry, or a re-processed event) from firing a second suspend call against an already-suspended SIM.

### 15.5 Human override / kill-switch

- A system-wide config flag (`AUTO_REMEDIATION_ENABLED`) gates **all** automated actions above the "suppress" tier. When disabled, every incident that would have auto-executed instead lands in `pending-approval`, with the reason it would have fired still shown in the evidence panel.
- Every executed automated action is reversible from the dashboard: an operator can trigger an explicit **Override** (e.g. re-activate a suspended SIM via `Edit Device Details`), which is itself logged as a distinct audit entry (`status = overridden`, with operator identity and reason), not a silent undo.
- `pending-approval` items (every `suspend_sim`, per §15.1, plus anything the kill-switch blocked) require an explicit **Approve** or **Reject** from the dashboard; neither is automatic.

Note: this policy references "pending-approval" / "executed" / "overridden" as per-action status values on the action log, which is a narrower, local concept than the full incident lifecycle state machine Copilot also flagged (candidate → classified → suppressed/escalated/active → resolved). That broader state machine is explicitly deferred — see Backlog 16.3 — as not required for the hackathon scope; this policy only needed a status field on individual *actions*, not the full incident lifecycle, to be coherent.

### 15.6 Two audit layers (Copilot review 2026-11-19, finding #5)

An earlier description said every automated action is "logged against Cisco's `Get Device Audit History` pattern" — that's imprecise. `Get Device Audit History` is Cisco's own record of device/SIM state changes; it independently confirms that a status change actually happened on the SIM, but it carries none of Continuum's own decision context. Two distinct audit layers exist, and should be described as such:

| Layer | Holds | Where |
|---|---|---|
| **Continuum decision audit** | Event ID, raw API evidence, signal values, hypothesis scores, thresholds, the exact `weights_used` snapshot (FR-14), operator identity, approval/rejection, action status | `Incident.evidence_json` + the `audit_log` table (`AuditLog` rows per action: `action.pending_approval`, `action.approved`, `action.rejected`, `action.overridden`, `action.executed`, `action.duplicate_suppressed`) |
| **CCC device audit** | Independent confirmation that the SIM/device status change actually occurred | Cisco's own `Get Device Audit History`; in this POC, `edit_device_details`'s response is captured into the `action.approved` audit-log entry's `ccc_device_audit` field as a stand-in, since no live Cisco audit endpoint is reachable |

The distinction matters because the two can disagree (e.g. Continuum believes it suspended a SIM but the Cisco call silently failed) — a single merged "audit trail" claim would hide that possibility.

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

**L15's two remaining unused functions — now wired up for real (2026-11-26):** `get_device_usage_by_zone` and `get_device_audit_history` sat defined-but-never-called from the original review (2026-11-19) until now, flagged as open in every doc revision since. Both are genuinely used as of this pass:
- `get_device_usage_by_zone` feeds a new optional signal, **`Z`** — what share of a SIM's total usage (from the existing `get_device_usage` call) is concentrated in a zone the device is NOT registered to be in. It joins `location-identity-inconsistency`'s formula the same way `G` already does (§14.1): optional, scenario-supplied, dropping out of the weighted average entirely (not counted as zero) when no `zone_check` block is present, so every incident that never configures it scores exactly as it always did. `score_identity_inconsistency`/`corroboration_count` (`triage.py`) were generalized from a fixed V/U/G shape to an arbitrary present-subset-of-{V,U,G,Z} shape to support this cleanly. Demonstrated live in Scenario 2 (`ICCID-PBY-0002` now also carries a `zone_check` block — 850 of 900 total usage-MB sitting in an unregistered zone), which moved its confidence from 100.0 (corroboration 3) to 98.9 (corroboration 4) — still clears the 90 threshold and the demo's intended outcome, just with one more genuinely corroborating, previously-unused API call now actually driving the number.
- `get_device_audit_history` is queried immediately after every `edit_device_details` call in `approve_pending()` and `override_action()` (`action_executor.py`), rather than relying solely on `edit_device_details`'s own immediate response as the stand-in for Cisco's independent confirmation (§15.6's prior approach). The adapter now keeps a simple in-process `_device_audit_history` dict per ICCID, appended to by every `edit_device_details` call, so this query has a genuine (if process-lifetime-only) trail to return — standing in for Cisco's own separate, persisted audit store, which this project never owned or needed to simulate persistently. The result lands in the audit-log entry as `ccc_device_audit_history`, alongside the existing single-call `ccc_device_audit`, closing the literal gap §15.6 described ("the two can disagree ... a single merged claim would hide that possibility") rather than just naming it.

**Still genuinely open, tracked honestly rather than silently dropped:**
- [ ] **L14, L17, L18, L20, L21** — usage-anomaly scoring saturates at 2× baseline (indistinguishable from 50×); the circle-to-polygon approximation has a small known N–S/E–W skew; `outage_members[0].planned` deciding a whole correlated group's status is a simplification; only `POLYGON` WKT (not the OAS's actual `MULTIPOLYGON`) is exercised; `backend/tests/` is an empty placeholder directory.
- [ ] **No authentication on `/api/config` or `/api/actions/*`, wildcard CORS** — flagged repeatedly as a dev-only limitation (§16.2, §15, `main.py`), not yet addressed; out of scope for a hackathon POC but the single most important thing to fix before anything beyond a local demo.

**What the review confirmed was genuinely solid**, so the next person calibrates correctly: the triage engine's pure-function design with injected weights, the signal-completeness gate, precedence-over-max-score (Scenario 5), FR-14's weight snapshotting, FR-15's real API trace, correct lon/lat ordering and haversine math in `geo.py`, correct `matchRate` direction, clean `try/finally` session handling everywhere with no raw SQL, and the deliberate, correctly-documented scope cut on the full incident-lifecycle state machine.

### 16.8 Possible addition — healthcare cold-chain pivot (not started, 2026-11-14)

A Gemini-authored brief ("Telstra TIF2026 API Availability Check - Google Gemini.pdf", kept at the repo root) proposes a healthcare/cold-chain use case — "Autonomous Cold-Chain Guardian for Critical Medical Transport" — built on the same 4 Telstra APIs Continuum already uses (Loss of Connectivity, Network Availability, Location Retrieval, Location Verification), framed as Signal → Insight → Decision → Action. Reviewed against the current codebase; **not implemented, held here as a possible future direction**, not committed work.

**What already transfers for free** (genuine reuse, confirmed by reading the running code, not assumed):
- The entire telecom "Signal" layer — all 4 adapters already wired in `scenario_player.py`.
- Half the "Insight" layer — distinguishing local device failure vs. regional outage vs. a location/identity mismatch is already Continuum's core classification taxonomy (`device-fault` / `outage-caused` / `location-identity-inconsistency`), not something to build new.

**Gaps that would need real new work, not a tweak, if this pivot were ever pursued:**
1. **No payload/cargo telemetry signal.** Every existing signal (`O, TimeMatch, V, D, Dc, U, P, S`) is telecom/SIM-derived. "Container temperature and battery status" has no adapter, no ingestion path, not even simulated.
2. **No predictive/time-to-breach modeling.** Continuum's triage is a snapshot classifier (weighted score on current signals). The use case needs a forward-looking projection ("breaches safe limits in 35 minutes based on thermal decay") — a different kind of model, not an extension of the §14 rubric.
3. **No logistics Decision/Action step.** Continuum's action vocabulary (`suppress / dispatch_technician / suspend_sim / hold_for_review / contingency_escalation`) is entirely about the SIM/device itself. "Reroute to nearest alternate hospital/cold-storage depot" and "dispatch backup courier intercept coordinate" need a routing/capacity data source with no existing adapter.
4. **Notifications target the wrong audience.** `Send SMS` currently pings the device (diagnostic ping). The use case needs to notify people — courier, receiving pharmacy manager.
5. **Audit trail isn't tamper-evident.** `AuditLog` is plain mutable DB rows; a HIPAA/FDA-traceable pitch would want a signed, hash-chained ledger — a materially stronger bar, and it sharpens the existing §16.7 "no auth / wildcard CORS" gap from a hygiene nit into a real compliance exposure if PHI-adjacent framing is used.
6. **`mobility_type` isn't fed into scoring yet.** Added to the Device Registry (fixed vs. mobile, for display) but `D`'s disagreement scoring doesn't weight by it yet — relevant because a moving cold-chain van is exactly the case where naive cell-tower-based location jitter would false-positive on ordinary handoffs (the PDF's own "Spatial-Temporal Sensor Fusion" complexity point).
7. **No edge/offline story.** Continuum is pure cloud-side, scenario-replay driven; the PDF's "Blind Spot" complexity (local edge-agent buffering during the drop-out window itself) has no equivalent — a different architecture layer, not a gap in the current one.

**If ever picked up**, the minimal slice to demo the full S→I→D→A loop without rebuilding the architecture: one new simulated "Cargo Sensor Telemetry" adapter + one new signal (temperature-trend / time-to-breach) + one new action (`reroute_shipment`) + one new scenario (cold-chain van drifting off corridor during a regional outage).

### 16.9 Location-signal honesty pass: real `S`, removed fabricated `D`/`Dc` (2026-11-19/20)

Two related fixes, found by questioning where location evidence actually comes from rather than trusting field names:

**`S` (stationary) was pure scripted input with zero API backing** -- `scenario_player.py` read `event.get("stationary")` directly, no adapter call at all. Fixed: `S` is now derived from a real position-overlap check -- `Device` gained `last_known_lat/lon/radius_m/at` (Continuum's own memory of each device's last Telstra Location Retrieval reading; CAMARA's API is a single snapshot with no history of its own), compared via `geo.area_overlap_percent()` (the same `(R∩N)/N*100` matchRate formula used everywhere else, not raw center-distance, so a reading that simply got more precise doesn't register as "moved"). Bootstrapped from the device's registered `expected_geofence` on a first-ever reading. Critically, **`S` is only computed for `mobility_type="fixed"` devices** -- a mobile asset (truck) is expected to be somewhere different each reading, so "it moved" isn't fault corroboration for one; `S` stays `None` (excluded from the formula, never guessed) for mobile devices. Also fixed `D`'s (location-spoofed's 3-way disagreement, before it was removed entirely -- see below) center-distance math to account for Telstra's stated radius while it still existed. Scenario 3 was split into two devices (`ICCID-FRE-0003`, fixed; `ICCID-FRE-0010`, mobile, new) with identical fault symptoms -- the mobile device's score lands at 70 (below the 80 threshold, since `S` can't corroborate it), correctly resolving to `insufficient-evidence`/`hold_for_review` instead of an automatic dispatch. This is the intended, honest outcome of having one less usable signal, not a bug.

**`D`/`Dc` (3-way location disagreement, used in location-spoofed and anomalous-usage) were removed entirely.** They compared Telstra's network point against a "Cisco session location" and a device-self-reported GPS point. Checked against Cisco's actual documented API (developer.cisco.com/docs/control-center/get-session-details/): **Get Session Details returns only `iccid`, `dateSessionStarted`, `dateSessionEnded`, `ipAddress`, `ipv6Address` -- no location field exists on this API at all.** `cisco_adapter.get_session_details()`'s `sessionLocation` field was fabricated, not a simulation of anything Cisco's real API does. Separately, device-reported GPS had no ingestion path of its own either (read straight off scenario config, no adapter, no trace) -- in a real deployment it would need a third-party integration (whatever platform the device/app itself reports GPS to) entirely outside Telstra CAMARA + Cisco Control Center's scope.

The fix is not a patch, it's a removal: `V` (CAMARA Location Verification, checked against the device's own registered `expected_geofence`) already answers "is this device where it should be" natively and correctly, with **no external GPS dependency at all** -- it was redundant scaffolding re-deriving, worse, a check `V` already did. `score_spoof` is now `V*V_w + U*U_w` (weights rebalanced 0.75/0.25, from 0.50/0.30/0.20 with `D` dropped); `score_usage` (anomalous-usage) now uses `(100-V)` where it used `(100-D)`; `corroboration_count` now requires **both** `V` and `U` to fire (2 of 2, not 2 of 3 -- a stricter bar, honestly grounded in only 2 real signals existing). `geo.three_way_disagreement`, `geo.pairwise_disagreement_km_scaled`, and the frontend's `LocationDisagreementDiagram.jsx` were deleted as dead code rather than left unused. `cisco_adapter.get_session_details()` now returns only the real, documented fields. Scenario 5 (the engineered precedence-vs-raw-score test) needed its weights/usage numbers re-derived from scratch, since removing `D` changed where the outage-vs-spoof score crossover sits -- re-verified via `run_self_test.py` to still demonstrate the same thing (outage's raw score higher, location-spoofed still wins on precedence).

**Still open, not addressed by this pass:** a stale `WeightConfig` DB row saved before this change (via the Configuration UI) would be missing the new `anomalous-usage.V_inv` key and still carry the old `location-spoofed.D`/`corroboration_thresholds.D` keys -- `weights_config.get_weights()` doesn't validate on read, only on write, so a pre-existing custom config could 500 at classification time. No migration was written for this (hackathon POC, no real user base yet) -- delete `continuum.db` / reset Configuration to defaults after pulling this change. **This same caveat now also applies to §16.10's `location-spoofed` → `location-identity-inconsistency` rename** -- a stale config saved between these two passes would carry neither the old `D` keys nor the new hypothesis name; the same reset-to-defaults remedy applies.

### 16.10 Copilot review response: rename the fraud hypothesis, gate suspend on approval always, tighten device-fault, label evidence sources (2026-11-19)

A second external review (Copilot, reviewing `Use_Case_Writeup.md` against Telstra IoT Fest guidance) flagged two overstated technical claims and three secondary issues, all addressed in this pass:

1. **`location-spoofed` renamed to `location-identity-inconsistency`** throughout `triage.py`, `weights_config.py`, `action_executor.py`, `scenario_player.py`, `device_continuity_risk.py`, every scenario JSON, the frontend (badges, map colors, status labels, scenario descriptions), `run_self_test.py`, and §14/§15/§8 above. Rationale: Location Verification proves a network-measured location mismatch against the device's own registered `expected_geofence` -- it does not, by itself, distinguish tampering/theft from legitimate asset movement, a stale registry entry, roaming/handover effects, or a benign SIM/device pairing change. `triage.derive_sub_reason()` is new: a heuristic, explicitly-labeled "possible explanation" (`possible_asset_movement` for mobile assets, `possible_tampering` when both signals are strong, `unexpected_location` otherwise) shown in the evidence panel alongside the raw scores, never in place of them.
2. **`suspend_sim` now always requires human approval** (`action_executor.py`'s `execute_action`), for every asset tier, at any score or corroboration count -- removing the prior auto-suspend-on-corroboration-2 path for non-safety-critical assets entirely. The corroboration count is still computed, stored, and shown (it's useful operator context), it's just no longer a gate that can authorize the action on its own. See §15.1 (rewritten).
3. **`device-fault` gained an explicit evidence floor**: `P >= 70 AND O <= 20` must each individually hold (`triage.DEVICE_FAULT_PING_FLOOR` / `DEVICE_FAULT_NO_OUTAGE_CEILING`), on top of the existing weighted score clearing 80 -- closing the gap where a failed SMS ping (which has several benign causes of its own: barring, roaming restriction, delayed delivery) could theoretically contribute to a qualifying score without the two most load-bearing facts (no outage, ping actually failed) both being true.
4. **Corroboration language corrected**: `V` and `U` are described everywhere as "cross-domain corroborating evidence," not "independent sources" -- both ultimately observe behaviour tied to the same mobile service/network context, and a legitimate device swap or roaming event could move both signals at once. The count is evidence strength, not a statistical-independence guarantee.
5. **Two-layer audit trail made explicit** (§15.6, new): a Continuum decision audit (evidence/scores/thresholds/weights snapshot/operator/approval, in `evidence_json` + `audit_log`) is now distinguished in the docs and in `approve_pending()`'s log entry from the separate CCC device audit (independent confirmation the SIM/device status change occurred) -- they're related but not the same claim.
6. **Live-vs-simulated evidence made visible per API call**, not just described in prose: every adapter response now carries a `_source` tag (`live-sandbox` / `simulated` / `scenario-override` / `cisco-contract-simulation`), popped out of the traced `output` (so the UI never implies the real API returns a field it doesn't) into its own `source` key, rendered as a labeled chip on every evidence-panel API call in `IncidentCard.jsx`. This also surfaced and corrected an inaccurate docstring claim in `telstra_adapter.py` that a live call was "attempted for contract proof" on Location Retrieval/Verification/Loss-of-Connectivity -- it wasn't; those three are pure scenario-override functions with no live-call attempt at all, since a closed-beta endpoint that ignores its input would prove nothing by calling it.

Not pursued in this pass (noted, not implemented): the review's recommendation to narrow the pitch to one primary scenario (refrigerated transport) rather than five asset types, and to add a visible "asset-policy registry" UI panel -- both are narrative/demo-content decisions, not correctness fixes, left for whoever builds the pitch deck.

### 16.11 Backlog — TAC/handset device-estate data analysis (Copilot, "Join Handset Details by TAC.docx", 2026-11-20)

A third external review analyzed Telstra's real Jasper/IoT device estate (13.9M device/IMEI records, 12,708 TACs, 13,309 distinct customer/use-case names) and proposed an "IoT Service Impact and Criticality Engine" -- fuse TAC/handset capability + Jasper/Cisco Control Center state + Telstra CAMARA network context + customer/industry profile + outage intersection + a criticality policy into a prioritized business-impact severity, instead of a bare connected/disconnected count. Reviewed against the current architecture (not implemented, held here as backlog):

**Validates the existing design, doesn't redirect it:** the proposed signal fusion is architecturally the same shape as `triage.py` + the Device Registry (§7) already implement -- network state + device/customer context + criticality → classification + action. No pivot indicated.

**Gaps identified, not yet addressed:**
1. **TAC/handset capability as an enrichment signal.** `asset_type`/`mobility_type` are hand-set per demo device today; real deployments would derive these (module manufacturer, LTE/5G/2G-only, modem/wearable/M2M category) from a one-time TAC lookup at device-registration time -- same static-enrichment pattern the Device Registry already uses, not a new live API call.
2. **A 3-tier criticality scheme**, not the current binary `standard`/`safety-critical` -- the review's data supports a middle "operationally critical" tier (fleet, mining equipment, payment terminals: faster response warranted, but not the full approval-only exception §15.3 reserves for safety-critical).
3. **An explicit `industry`/use-case field** on Device, distinct from `asset_type`, so incident rollups can report "8,400 utility devices, 3,100 fleet, 75 wearables impacted" instead of a bare count -- the correlation/grouping logic (§14.4/FR-8) already produces this shape of rollup for outages, just not grouped by industry/customer yet.
4. **A personal-safety-wearable demo archetype — currently entirely missing.** Every seeded device is a truck/sensor/pump/generator; the review flags a disconnected aged-care alarm or lone-worker wearable as the single most judge-legible severity-differentiation case, and Continuum has zero coverage of it.
5. **Staleness and movement-relative-to-outage** as richer signals than the current scripted binary connectivity-loss trigger -- "how long has this been dark" and "is this mobile asset moving toward or away from the outage area."

**Explicit caution carried over from the source review:** its own industry/criticality figures are inferred from customer names, not authoritative CRM data, and are heavily caveated (69.4% of names unclassifiable). Consistent with how Continuum already treats its own weak signals (`triage.derive_sub_reason` is a labeled heuristic, never proof) -- any future ingestion of this kind of data should land the same way: a hint that nudges severity, not a new ground-truth field.

**Recommended next steps, if picked up:** add the personal-safety-wearable scenario first (reuses the existing engine untouched, closes the biggest narrative gap) and an `industry` field + dashboard rollup-by-industry second (cheap, directly answers "what kind of devices are actually affected"). The 3-tier criticality and TAC-capability enrichment are reasonable but lower-priority -- they extend the data model without changing the pitch. None of this is scheduled; captured here for whoever picks it up next.

### 16.12 Physical/business-process telemetry + time-to-impact + resilience factor (Telstra IoT SharePoint analysis brief, 2026-11-20) — backlog, not started

A fourth external review (a Telstra-internal IoT SharePoint/product-capability brief, not a code review) assessed Continuum against what Telstra's own platforms already do -- Jasper/Cisco Control Center, the 4 CAMARA network APIs, Connected Supply Chain fleet partners, Telstra Infrastructure Monitoring (T-IM) -- and concluded Continuum's actual differentiation is correlating evidence *across* those platforms into a business-impact decision, not reproducing any one of them (asset tracking, geofencing, SIM diagnostics, remote monitoring all already exist elsewhere in Telstra's portfolio).

**Strong convergent validation, addressed immediately (2026-11-20), not a new gap:** nearly every "required change" this brief lists was already independently arrived at by the two Copilot reviews above (§16.9/§16.10) before this brief was read: not claiming GPS spoofing/theft (`location-identity-inconsistency`), not treating a failed SMS ping as fault proof (the `P`/`O` floor), SIM suspension being approval-based (§15.1), provenance labeling of live/sandbox/simulated evidence (the `_source` badges), and keeping the decision audit separate from Jasper's device-change audit (§15.6). The brief's own guardrail list reads almost like a checklist of fixes already in place. A lighter pitch-language pass was done the same day: `Demo_Script.md`'s opening hook now leads with "Continuum sits above both platforms and correlates them" rather than framing the network/SIM visibility gap itself as the novelty, and `Use_Case_Writeup.md`'s problem statement reframed "GPS spoofing / location fraud" to "a location/identity inconsistency" with the innocent explanations stated up front -- matching this brief's own §9 guardrail wording closely.

**One genuine, unaddressed gap:** every signal Continuum scores today (§14.1) is network/SIM evidence only -- `O`, `V`, `U`, `P`, `S`. Nothing represents the physical/business-process condition of the asset itself (refrigeration state, temperature trend, door/pressure/battery state), and nothing calculates a **time-to-impact** against a business/shipment policy, or weighs a **resilience factor** (local buffering, backup connectivity, redundant coverage) the way the brief's `Priority = Consequence × Urgency × Evidence Confidence / Resilience` model does. This is not a signal tweak -- it needs a new evidence class (a simulated "customer IoT platform" adapter), new Device/asset-policy fields (`maximum_unobserved_minutes`, `permitted_temperature_range`, `local_data_buffering`, `backup_connectivity`, `manual_approval_required` list), and a new scoring dimension layered on top of (not replacing) the existing per-hypothesis engine.

**Natural fit, not a parallel effort:** the Live Journey feature (§8-adjacent, `journey_engine.py`) is already a cold-chain truck on a Melbourne→Sydney run with its own `tolerance_minutes` concept (currently network-transit tolerance, not cargo-thermal tolerance, but structurally the same "ETA-vs-tolerance" shape §16.9's predictive legs already use). Adding a simulated refrigeration/temperature signal and an intervention-deadline calculation to that same journey -- rather than building a third demo from scratch -- is the recommended way to pick this up, matching the brief's own primary recommended scenario (§7 of the source brief: cold-chain recovery, "Continuum distinguished a business-critical combined visibility and refrigeration-risk event," not "Continuum detected a faulty IoT device").

**Explicitly not pursued in this pass, by the user's own call (2026-11-20):** this is deliberately deferred as a backlog item, not implemented now -- comparable in size to the Live Journey feature itself, not a quick add-on.

## 17. Diagram & Slide Generation Brief

Explicit, unambiguous instructions for generating architecture diagrams and a pitch deck from this document — written so a reviewer (Copilot or otherwise) can act on it directly without re-deriving intent from prose. Every item below cites the section it must stay consistent with.

### 17.1 Diagrams to generate

1. **System architecture diagram** — reproduce the component/data-flow diagram in §9 as a proper diagram (not ASCII): boxes for Scenario Player, Telstra Adapter, Cisco Adapter (grouped under "Simulation/Ingestion Layer") → Device Registry → Geo-Normalization Module → Triage/Scoring Engine → Action Executor → React Dashboard, top to bottom. Add two external-system boxes feeding the Ingestion Layer: "Telstra CAMARA APIs" (label: Network Availability = live call; Location Retrieval/Verification/Loss-of-Connectivity = override-adapter per §6) and "Cisco IoT Control Center" (label: fully simulated, no sandbox, per §6). Add a side box "Configuration (editable weights, §14/FR-14)" feeding into the Triage/Scoring Engine, and an "Audit Log" box fed by the Action Executor.
2. **Sequence diagram, one per scenario** (§8 table + §14.4 Scenario 5) — actors: Device/SIM, Telstra Adapter, Cisco Adapter, Triage Engine, Action Executor. Show the specific signals exchanged and the resulting action for each of the 5 scenarios, including the two-device conflict case in Scenario 5 (standard asset auto-suspends vs. safety-critical asset held pending-approval, §15.3).
3. **Entity-relationship diagram** for the data model — source of truth is `backend/app/db.py`: `Device` (iccid PK, incl. `last_known_lat/lon/radius_m/at` — Continuum's own memory of last-seen position, §16.9), `Incident` (self-referencing `group_incident_id` for the correlation parent/child relationship, FK to `Device`, `owner` column for per-login isolation — §19), `Action` (FK to `Incident`), `AuditLog` (FK to `Incident` and `Action`), `WeightConfig` (owner-keyed row per login identity, not a singleton — §19).
4. **Action-safety decision-flow diagram** (§15) — the gate stack as a flowchart: classification clears threshold? → corroboration count ≥2? → safety-critical asset? → kill-switch enabled? → idempotency check → Execute / Pending-approval / Blocked, with the exact branch labels from §15.1–§15.5.
5. **Production deployment diagram** (§10) — Continuum service as its own box, with outbound arrows (REST calls + inbound webhooks) to two separate external boxes: "Telstra Network APIs" and "Cisco IoT Control Center" — explicitly drawn as peers/dependencies, not nested inside either, to make the "not hosted inside Control Center" point visually, not just in prose.

### 17.2 Pitch-deck (PPT) outline

Suggested slide order, each mapped to the section carrying its real content (don't paraphrase from memory — pull from the cited section):

1. Title + one-line tagline (§2's Signal→Insight→Decision→Action framing)
2. Business problem (§1)
3. Hackathon theme alignment (§3) — note it spans 4 of 5 themes genuinely, not by checklist-padding
4. Solution overview (§2) + the architecture diagram (17.1 #1)
5. Decision rubric & transparency (§14.2, §14.5) — lead with "editable from the UI, not a black box" (FR-14) since that pre-empts the "is this safe/defensible" question
6. Action-safety policy (§15) + diagram (17.1 #4) — this is the slide that answers "isn't auto-suspending a SIM risky" (answer: it doesn't, it's always approval-gated — §15.1)
7. Demo scenarios (§8 table, all 5 including the engineered conflict) — one slide, table format, color-coded by classification to match the dashboard badge colors (`frontend/src/styles.css`: grey=outage-caused, amber=device-fault/anomalous-usage, red=location-identity-inconsistency)
8. Live screenshots: Dashboard, an incident's evidence panel with the collapsible weights-used/API-call trace expanded (FR-14/FR-15), Configuration page — **use real screenshots from the running app** (`docker compose up --build`, see README), not mockups; the app exists and running screenshots are strictly more credible than illustrations
9. Commercial framing & pricing (§11)
10. Production deployment model + diagram (17.1 #5)
11. What's built vs. backlog (§16) — include this deliberately; showing the honest gap list is itself evidence of engineering rigor to a judge
12. Close / ask

### 17.3 Source-of-truth note

If any diagram or slide content seems to conflict with the live code (`backend/app/`, `frontend/src/`), the code wins — this document is kept in sync manually and the self-test (`backend/run_self_test.py`) is the actual behavioral ground truth. Re-run it before finalizing any diagram that claims a specific confidence score or classification outcome.

## 18. Live Journey — Melbourne→Sydney Cold-Chain Truck (implemented, 2026-11-20/21)

What §16.12 flagged as "a natural fit, not a parallel effort" was built as its own feature, separate from the static per-device scenario engine (§8/§12): a single mobile asset (`ICCID-MELSYD-0011`, `mobility_type="mobile"`, `criticality_tier="safety-critical"`, National Freight's tenant) driving a scripted Melbourne→Sydney route, walking through four legs in sequence rather than one static trigger. Reached from Simulators → "Fleet Pulse" (`JourneyPage.jsx`), not its own sidebar item.

**Design principle, carried through the whole implementation:** reuse the existing triage/action engine everywhere it legitimately applies, and only add genuinely new machinery for the two things with no existing analog — predictive ETA-vs-tolerance math, and the `reroute` action type.

### 18.1 The four legs

| Leg | Type | Mechanism | Classification / outcome |
|---|---|---|---|
| 1 | `unplanned_outage_transit` | **New**: predicted transit time through an outage zone (`distance_km / speed_kmh`) vs. a cold-chain `tolerance_minutes`, scored directly against the outage's own Expected-Time-to-Restore (read from the real Network Availability response, not re-derived from config) | `outage-transit-amber` (within tolerance) or `outage-transit-red` (exceeds it) — both can go to a human: amber is scripted as "Ignore" in the demo, red still routes through the same `reroute` action type as leg 2 |
| 2 | `planned_outage_ahead` | Same ETA-vs-tolerance math, against a scheduled maintenance window further down the route | `outage-transit-red` (the demo's scripted case) → `reroute` action, **always `pending-approval`** (§15.1's unconditional approval gate, extended to this new action type) |
| 3 | `connectivity_loss_no_outage` | **Reused unchanged**: a real connectivity-loss event fed through `scenario_player._process_device_event()`, the exact reactive engine every other scenario uses | `device-fault` → dispatch technician |
| 4 | `route_deviation` | **Reused unchanged**: same reactive pipeline, with a `location_verification: FALSE` reading against the route corridor | `location-identity-inconsistency` → suspend-SIM recommendation, always `pending-approval` (§15.1) — scripted demo choice is "Don't suspend," since this truck carries safety-critical cargo and cutting its own connectivity on suspicion is its own risk |

Legs 1/2's Incident rows are constructed **directly** by `journey_engine.py`, bypassing `triage.classify()` on purpose — this is ETA-vs-tolerance math, not evidence-fusion scoring, the same way a correlated parent incident already bypasses it (§14.4). Legs 3/4 are two more events through the unmodified reactive engine; no new classification logic was added for them.

### 18.2 Lazy, order-enforced leg creation

Every leg's Incident is created **on demand** (`trigger_leg`), not batch-created the moment an earlier gate clears — a frontend-driven call fires once the truck's simulated position actually reaches that leg's point on the route. A backend invariant (`_REQUIRES_LEG_FIRST`, and a check that leg 2's `reroute` action is already `executed` before either reactive leg can be triggered) enforces the logical ordering independently of frontend timing, so the truck can't be shown deciding about a connectivity-loss event it hasn't physically reached yet. `trigger_leg` is idempotent: calling it again once a leg's incident exists just returns that same incident.

### 18.3 What's genuinely new vs. reused

- **New:** the ETA-vs-tolerance prediction (`_predict`), the `reroute` action type (added to `action_executor.py`'s `_INCIDENT_STATUS_ON_EXECUTE` / `_KILL_SWITCH_GATED`, always-approval-gated like `suspend_sim` per §15.1), the route/leg JSON format (`backend/journeys/journey_melbourne_sydney.json` — route polyline, `detour_route`, `speed_kmh`, `tolerance_minutes`, per-leg outage/event config), and `Device.last_known_lat/lon` being driven by the truck's live simulated position (`update_position`, called every animation frame by `JourneyPage.jsx`) rather than only at leg-creation points.
- **Reused, unchanged:** the full reactive pipeline (`scenario_player._process_device_event`), the entire action-safety policy (§15 — kill-switch, idempotency guard, safety-critical exception, two-layer audit), the real `IncidentCard` component and its actual Approve/Reject/Request-dispatch buttons (clicking them on the Journey page is a real action, visible in Action Register/Audit Log too, not a page-local fake), and the `_source`-tagged API-call trace convention (§16.10 item 6).

### 18.4 Known, accepted limitation

`update_position` is **not owner-scoped** (§19): `Device.last_known_lat/lon` is one shared row per device, not one per login. Two self-serve `dNNN` logins both running the same shared Fleet Pulse truck concurrently will each see the *other's* position updates on the map, even though their own incidents/actions/journey progress stay correctly isolated (`_incidents_by_leg` is owner-scoped). Documented in `journey_engine.py`'s own docstring as a known limitation of this demo's single shared device table, not an oversight — fixing it would require a per-owner shadow copy of device position, not attempted here.

### 18.5 Backlog this closes / leaves open

Closes the "natural fit" recommendation in §16.12 for the *network-transit* ETA-vs-tolerance shape. §16.12's one genuine unaddressed gap — a physical/business-process signal (refrigeration state, temperature trend) and a *cargo-thermal* time-to-impact, as opposed to this feature's current *network-transit* tolerance — remains open and is still the recommended next slice if that backlog item is ever picked up, reusing this same journey rather than building a third demo.

## 19. Multi-User Access Model — Tenant vs. Owner Scoping (implemented, 2026-11-24/25)

A simulated login screen (`Login.jsx`) gates the whole app. As with every other "auth" claim in this document (§6.2's dev-only auth gap, §16.7 C2), this is explicitly **not real authentication** — no password is ever checked beyond matching two hardcoded demo strings, and nothing stops a client from setting either header directly. It exists to make two different, orthogonal kinds of scoping demonstrable, not to secure anything.

### 19.1 Two separate, orthogonal dimensions

| Dimension | Header | Scopes | Set by |
|---|---|---|---|
| **Tenant** | `X-Tenant` | Which **devices** are visible (`Device.customer_id`) | `Admin`/no header → `None` (sees every tenant's fleet); `NationalFreight`/National123 → `CUST-LOGISTICS-07` (its own fleet only) |
| **Owner** | `X-Owner` | Which **incidents/actions/audit entries/decision-rubric config/dashboard layout** are visible or editable (`Incident.owner`, `WeightConfig.owner`, localStorage key suffix) | A self-serve `dNNN` login → that typed string; `Admin`/`NationalFreight` → `None` (no extra restriction, same as today) |

These were deliberately kept separate rather than merged into one "tenant" concept, because the actual requirement (user's own words) was: *"It should be able to see all devices just like Admin. However, the tiles layouts, configuration settings, incidents raised etc. should be independent of other users."* A self-serve login needed full device visibility (tenant dimension = unrestricted) **and** isolated incident/config/layout state (owner dimension = restricted to itself) — two different axes, not one stricter tenant.

### 19.2 Three login identities

1. **Admin / Telstra123** — `tenant=None`, `owner=None`. Sees everything, no isolation. Credentials not shown on screen (demo-hygiene choice), but still work.
2. **NationalFreight / National123** — `tenant=CUST-LOGISTICS-07`, `owner=None`. Scoped to its own device fleet, same as any other tenant-restricted login; shares the one global "no owner" incident/config pool with Admin (unchanged from the pre-owner-scoping behavior).
3. **Self-serve `dNNN` (any digits, any password)** — `tenant=None` (full fleet visibility, same as Admin), `owner=<the typed string>` (its own isolated incidents/actions/audit entries/decision-rubric config/dashboard layout). Exists so multiple people can try the app concurrently without colliding — see §19.3.

### 19.3 What stays isolated per owner, and how

- **Incidents/Actions/AuditLog**: every relevant router (`incidents.py`, `actions.py`, `audit.py`, `scenarios.py`, `journeys.py`) depends on `current_owner` and applies `incident_visible_to_owner` alongside the pre-existing `incident_visible_to_tenant` check (§19.1's tenant-visibility helper, which already covered the per-device-id ACTION-endpoint gap found in a 2026-11-25 pass — see `tenant_scope.py`'s own docstring).
- **Idempotency guard (§15.4)**: `action_executor._existing_executed()` now also filters by `Incident.owner == incident.owner` — without this, two owners independently running the identical scenario would have the second one's suspend action incorrectly skipped as a "duplicate" of the first owner's already-executed one.
- **Decision-rubric config (FR-14)**: `WeightConfig` changed from a singleton row to one row per owner (`weights_config.get_weights`/`save_weights(..., owner=...)`); editing thresholds under one owner never affects another's or Admin's.
- **Reset demo data**: an owner-scoped `/api/scenarios/reset` call only deletes that owner's own incidents/actions/audit entries, leaving every other owner's and Admin's data untouched (`scenario_player.reset_demo_data(owner=...)`).
- **Dashboard tile layout**: `DashboardTileGrid`'s `localStorage` key is suffixed by the actual login `username` (unique per identity: `Admin`, `NationalFreight`, `d1`, `d2`, ...), not by `tenant` alone — `tenant` alone would put the literal Admin and every self-serve login on the identical key, since they all share `tenant=None`.
- **Shared Fleet Pulse journey concurrency**: `journey_engine._incidents_by_leg` is owner-scoped, so two owners independently starting/advancing the one shared journey (`journey_melbourne_sydney`) get fully separate incident tracks with no state collision — verified directly (two concurrent `d1`/`d2` runs produced incident ids 1 and 2, not a shared/overwritten set).

### 19.4 Known, accepted limitation

Device state itself (`Device.last_known_lat/lon`, the map marker position) is **not** owner-scoped — there is no per-owner shadow copy of a device's position, since a device is one shared row regardless of how many owners happen to be looking at it right now. This surfaces concretely in the Live Journey feature (§18.4): two owners driving the same shared truck will see each other's position updates on the map even though their incidents/decisions stay isolated. Accepted as out of scope for this pass — fixing it would mean either per-owner device shadow rows or treating "which owner is currently driving this specific device" as its own lockable resource, both bigger changes than the isolation guarantee actually being asked for (incidents/actions/audit/config/layout, not device telemetry itself).

## 20. Customizable Dashboard — Movable Tile Grid + Fixed Overview Stats (implemented, 2026-11-25)

The Dashboard (`Dashboard.jsx`) now has two layers: a **fixed** Overview Stats block (not removable, not part of the movable grid) and a **movable/resizable/removable** tile grid underneath it (`DashboardTileGrid.jsx`) holding the live fleet map and any number of breakdown charts.

### 20.1 Fixed Overview Stats

Seven stats (`statCategories.js`'s `CATEGORIES`), each a plain count by default, with a shared **Distribution** dropdown that re-renders every stat as a breakdown by the user's choice of industry / state / criticality tier / device priority / vendor / asset type / customer, rather than a bare number — addressing "allow user to see the numbers against distribution" without turning each stat into its own separately-configured tile (an earlier design that was tried and reverted per direct feedback: "Need the same fixed stats as before. Just allow user to see the numbers against distribution.").

Clicking a stat sets `selectedStatKey` (lifted to `Dashboard.jsx`), which narrows every tile below it — map included — on top of (not instead of) the existing industry/vendor/search filters; a "Clear filter" affordance appears alongside the active filter's label. Clicking a listed incident under a stat routes to Action Register if it's still awaiting a decision, or to Device Register if the action already resolved — never to Diagnostics for either case, since those are the pages that actually answer "what do I do about this" / "what's this device's status," and Diagnostics is reserved for the evidence drill-down from those pages, not a landing page in its own right.

Accuracy pass on stat labels (direct feedback, 2026-11-25): "SIMs auto-suspended (fraud)" was corrected to reflect that SIMs are *never* auto-suspended (§15.1 — always approval-gated); "Held for review" became "Recommended for review" (nothing is literally "on hold" waiting for this engine specifically); "Pending Human Approval" became "Pending Approval."

### 20.2 Movable tile grid

Percent-based x/w and pixel-based y/h per tile, drag/resize/add/remove, persisted to `localStorage` per login identity (§19.3). Each non-map tile picks a `groupBy` (industry / state / criticality tier / device priority / vendor / asset type / customer) and a chart type (pie/bar); the map tile reuses the exact `MapView.jsx` component the old dedicated Map page used. A tile's title is derived live from its current `groupBy`/chart-type selection, not a static "Breakdown" label, so it updates the instant the user changes either picker.

### 20.3 Known, accepted limitation

Tile layout and Overview Stats' own 7 numbers are two different "always visible" things with different filtering rules by design: Overview Stats always counts against the full filtered set (industry/vendor/search filters only), so clicking one of its own 7 numbers never changes the other 6 — only the tiles below respond to a stat click. This is intentional (the stats are meant to stay a stable reference point while the user explores a slice below them), not an oversight that the stats "don't filter themselves."

## 21. Final Addendum (2026-11-28/30) — Project Closed

Five more changes shipped after §20 was written, not folded back into §9/§16/the README's "What's implemented" list until now. Captured here as the closing record rather than reopening those sections, since no further work is planned (closed 2026-12-13).

### 21.1 Alerts page (2026-11-28)

Action Register only ever shows `pending-approval` items, so a degradation that was auto-handled or auto-resolved had nothing surfacing it anywhere in the UI. New **Alerts page** (`frontend/src/components/Alerts.jsx`, `backend/app/routers/alerts.py`) lists devices that got worse (outage impact or otherwise flagged) with nothing currently pending elsewhere, backed by a new per-owner `AlertDismissal` table (`/api/alerts/dismissed`, `/api/alerts/dismiss`, wiped on demo reset like every other owner-scoped table per §19.3) with per-row and bulk clear, and the same dropdown-filter columns §21.4 added to Device Registry. The sidebar gained two live dot indicators (a plain dot, not a count — each page's own list already shows the real number): Action Register lights up whenever any incident has an action at `pending-approval`; Alerts lights up for a genuinely new, not-yet-dismissed alert and clears itself the moment the Alerts page is opened.

### 21.2 Outage ID + map polygon/circle visualization (2026-11-28)

Every incident's `outage_key` (§16.7 M8) plus any real WKT polygon or geofence-derived circle now renders on the Dashboard/Simulators map and the new Alerts page (`backend/app/routers/incidents.py`, `frontend/src/App.jsx`), with a "show on map" link that pans/zooms to it. Scripted auto-restorations (`resolved_by="auto"`, §16.7 M11) keep their zone visible but muted ("— resolved") so Scenario 4's real polygon stays inspectable after it clears; manual Clear outage (§21.3)/Reset removes the shape as before. The correlated-incident nesting helper shared by Diagnostics and Simulators was extracted into `incidentGrouping.js` as part of this pass.

### 21.3 Real post-run device status + Clear outage in Simulators (2026-11-28)

The Simulators Submit caption previously just said "status shown is whatever it currently is" — a static disclaimer that never actually told the presenter what happened and never updated after a run. It now shows each affected device's real outcome (name + live status/color, same source as Device Registry/Dashboard), computed from incidents so it updates the instant a scenario runs. Separately, the custom-outage path (any user-typed suburb) has no scripted `restoration` block (§16.7 M11) the way a fixed scenario JSON can, so a declared custom outage sat `escalated` forever with no way to clear it in a demo. A **Clear outage** button next to **Declare outage** now resolves it — appears only once an outage is actually active, and resolves every top-level incident for it (a correlated multi-device outage's shared parent cascades to its members on its own, §16.7 M11, so only the parent needs resolving directly).

### 21.4 Dropdown filters for Device Registry (2026-11-28)

Status/Vendor/Type/Mobility/Criticality each only ever take one of a small set of real values, so free-text filtering meant guessing and retyping exact strings. `SortableTh` (`frontend/src/components/DeviceRegistry.jsx`) now accepts an optional `filterOptions` list rendering a `<select>` of exactly the values present in the data; `useTable`'s filter matching does an **exact** match for these dropdown columns rather than substring `includes`, since a status label can be a prefix of another (e.g. a correlated-outage suffix) and substring matching would silently also match the longer one. Free-text columns (ICCID, Asset, Industry, Location) are unchanged.

### 21.5 Other fixes in this window

- Fleet Pulse crash fixed for weight-config rows saved before the `Z` signal (§16.7, 2026-11-26) existed.
- Fleet Pulse demo-video timing: calibrated alignment + leg-3 card delay.
- Architecture diagrams (`Continuum_E2E_Architecture.mmd/.png/.svg`, `Continuum_Developer_Architecture.pptx`) regenerated; the stale hackathon pitch deck/PDF (§16.8's Gemini brief PDF, `Continuum_Hackathon_Pitch.pptx`) dropped from the repo.
- `docker-compose.yml` gained `restart: unless-stopped` on both services.

### 21.6 Closing note

Project closed 2026-12-13, no further work planned. §16's backlog items (16.3–16.6, 16.8, 16.11, 16.12, and the still-open items under 16.7/16.9) remain genuinely open and un-pursued — left here as the honest final-state record rather than retroactively marked done or removed.
