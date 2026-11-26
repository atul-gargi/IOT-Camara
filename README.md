# Continuum

Continuum is a cross-platform IoT incident commander that correlates network, SIM, device, and business-impact evidence, calculates each asset's time-to-impact, and prioritises incidents across a fleet to orchestrate the safest recovery action — hackathon POC.

## Run locally (no Docker)

Backend:
```bash
cd backend
python -m venv .venv
.venv/Scripts/activate        # Windows; use `source .venv/bin/activate` on macOS/Linux
pip install -r requirements.txt
set SCENARIOS_DIR=scenarios   # Windows cmd; `export SCENARIOS_DIR=scenarios` on bash
uvicorn app.main:app --reload --port 8000
```

Self-test (no server needed — runs all 8 scenarios plus the Fleet Pulse journey and asserts per-device classification/action outcomes):
```bash
cd backend
.venv/Scripts/python.exe run_self_test.py
```

Frontend:
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:5173 — Vite proxies `/api` to the backend on port 8000.

## Run without Node/npm on the target machine (no Docker either)

For a PC that has Python but not Node.js, and where Docker Desktop isn't allowed: build the
frontend once on **any** machine that does have Node, then copy the plain static output
over — the target machine only needs Python (already required for the backend) to serve it.

1. On a machine with Node/npm, build with the backend's full origin baked in (since there's
   no dev-server proxy and no nginx on the target machine to rewrite `/api` for it):
   ```bash
   cd frontend
   VITE_API_BASE=http://localhost:8000/api npm run build   # bash; on PowerShell: $env:VITE_API_BASE="http://localhost:8000/api"; npm run build
   ```
   This produces `frontend/dist/` — plain HTML/CSS/JS, no Node required to serve it.
2. Copy `backend/` and `frontend/dist/` to the target PC (not `frontend/src/` or
   `node_modules/` — not needed to just run it).
3. On the target PC, start the backend as in "Run locally" above (`uvicorn app.main:app
   --port 8000`), then serve the static build with anything, e.g. Python's own server —
   no npm, no separate web server install needed:
   ```bash
   cd frontend/dist
   python -m http.server 5173
   ```
4. Open http://localhost:5173. `VITE_API_BASE` makes every API call go straight to
   `http://localhost:8000/api`, which works because CORS is wildcard (see the security note
   below) — if the backend runs on a different host/port on the target machine, rebuild with
   that address instead.

## Run with Docker Compose

```bash
docker compose up --build
```
Frontend on http://localhost:5173 (nginx-proxies `/api` to the backend container), backend on http://localhost:8000. SQLite data persists in the `continuum_data` volume across restarts.

Copy `.env.example` to `.env` to set `USE_LIVE_TELSTRA`, `AUTO_REMEDIATION_ENABLED`, and Telstra sandbox credentials. Verified working previously on this machine; `frontend/.dockerignore` and `npm ci` were added afterward to fix a Windows-host `node_modules`-copy bug an independent review caught — **re-run `docker compose up --build` once after pulling these fixes** before relying on it for a demo.

**Security note (dev-only, by design for a hackathon POC):** no authentication on any route, wildcard CORS. Do not expose this past localhost/a private demo network.

## What's implemented

- **Telstra adapter** (`backend/app/adapters/telstra_adapter.py`): live-call attempt for Network Availability when `USE_LIVE_TELSTRA=true`, with a scenario-override layer for Location Retrieval/Verification/Loss-of-Connectivity (closed-beta, fixed sandbox data).
- **Cisco adapter** (`backend/app/adapters/cisco_adapter.py`): fully simulated to the documented REST contract (no sandbox access). All 6 documented functions are now actually wired into the engine (2026-11-26): `get_device_usage_by_zone` feeds a new `Z` signal (zone-usage concentration, corroborating `location-identity-inconsistency`) and `get_device_audit_history` is queried back after every `edit_device_details` state change to independently confirm it (§15.6's two-audit-layer distinction) — previously both were defined but never called.
- **Device Registry** (`backend/app/db.py`, `seed_data.py`): ICCID ↔ MSISDN ↔ session IP ↔ asset metadata ↔ geofence.
- **Geo-normalization** (`backend/app/geo.py`): circle/polygon/WKT → common representation, matchRate overlap formula, 3-way location disagreement.
- **Triage/scoring engine** (`backend/app/triage.py`): per-hypothesis weighted formulas, signal-completeness gating, severity precedence for conflicts, event correlation for mass-outage grouping.
- **Action Executor + Action Safety Policy** (`backend/app/action_executor.py`): risk-tiered gating, corroboration-count rule, safety-critical exception, idempotency guard, kill-switch, human approve/reject/override.
- **Scenario Player** (`backend/app/scenario_player.py`, `backend/scenarios/*.json`): all 8 scenarios (4 core + 4 engineered edge cases), deterministic and re-runnable.
- **Fleet Pulse / Journey Engine** (`backend/app/journey_engine.py`, `backend/journeys/*.json`, `frontend/src/components/JourneyPage.jsx`): a single moving asset (Melbourne→Sydney cold-chain truck) walking through 4 legs over one continuous trip — predictive ETA-vs-cold-chain-tolerance math for an outage ahead (new `outage-transit-amber/red` classification, new `reroute`/`monitor` action types), reusing the exact same reactive engine as every other scenario for the two genuine reactive legs (device-fault, location-identity-inconsistency). Scripted replay (play/pause/4x speed), not a live feed — see Demo_Script.md's "Fleet Pulse" section.
- **Multi-tenant partner-account view** (`backend/app/tenants.py`, `tenant_scope.py`, `routers/tenants.py`; frontend tenant switcher): every list endpoint scopes to the active tenant's `customer_id`; Telstra (admin) sees everything unscoped. Identification only, not authentication — see "Not yet done" below.
- **Device Continuity Risk API** (`backend/app/routers/device_continuity_risk.py`): a derived "is this device okay right now, and if not, why" snapshot per device, packaging the same classification/confidence/signals/action data triage already computes, in an externally-callable shape.
- **React UI** (`frontend/`): Dashboard (map + fleet-wide filters + suburb/state/postcode search + cluster severity coloring), **Action Register** (the short "what needs a decision right now" queue) and **Diagnostics** (full evidence/scoring/API-trace drill-down for everything, resolved or not) as two separate pages, Fleet Pulse, Device Registry, Audit Log, Configuration — with a shared `DeviceLinks` quick-nav (Map / Action Register / Device Registry / Diagnostics) wired into every page that shows a device ID, and a priority-weighting matrix (`frontend/src/priority.js`) combining action-type stakes and device criticality into one Critical/High/Medium/Low tier.
- **Configurable decision rubric** (`backend/app/weights_config.py`): weights/thresholds persisted in a `weight_config` table, editable via `/api/config`, with each incident snapshotting the exact weights used.
- **Per-incident API-call trace** (`backend/app/scenario_player.py`): every Telstra/Cisco call's input and output recorded and exposed as a collapsible panel per incident.
- **Docker packaging**: `docker-compose.yml` + per-service Dockerfiles for portability to another machine.

## Verified

`backend/run_self_test.py` runs all 8 scenarios end-to-end through the real pipeline (adapters → geo → triage → action executor) and asserts per-device-ICCID classification, corroboration count, and action type/status — plus a dedicated idempotency re-run check (re-running Scenario 2 confirms the second suspend attempt is correctly caught as `duplicate_suppressed`, not re-executed) and a Fleet Pulse journey smoke test (start → predictive amber/red legs → reroute approval → both reactive legs → final classification/action per leg). Current actual confidence scores: Scenario 1 = 99.5, Scenario 2 = 98.9 (corroboration 4 — V/U/G/Z all firing, since 2026-11-26's `Z` zone-usage signal), Scenario 3 = 100.0, Scenario 4 = 100.0 (per-site and parent), Scenario 5 = 92.4 vs. 90.4 (precedence beats raw score; same classification auto-suspends on a standard asset but is held `pending-approval` on a safety-critical one), Scenario 6 = 100.0 (`anomalous-usage`), Scenario 7 = 40.0 (`insufficient-evidence`), Scenario 8 = two distinct parent incidents, confirmed not merged.

## Independent review

An independent, skeptical review (Opus, 2026-11-14 — read the doc and all code, ran the self-test and `npm run build` itself, checked the Telstra adapter against the real OAS files in this repo) found 21 issues. All Critical and High findings were fixed the same day, along with most of the Medium ones.

## Not yet done

- Real partner-account authentication in front of the tenant scoping — today's `X-Tenant` header identifies a tenant, it doesn't authenticate one (anyone can set it to anything)
- Formal non-functional requirements: security/privacy hardening, resilience/retries, latency targets, observability beyond the audit log
- Production ownership narrative tightening
- Full incident-lifecycle state machine — explicitly deferred, out of scope for the hackathon
- Incident auto-resolve persistence + a dedicated map library, a scenario for two genuinely distinct simultaneous outages (the underlying fix is unit-verified but not yet scenario-level tested), and a handful of smaller lower-priority findings from the review above

## Northstar: from hand-tuned weights to a learned model

The decision rubric (`weights_config.py`) is a hand-tuned, transparent heuristic today, deliberately not an ML model — there's no real labeled outcome data to train on yet (confirmed true/false positives at scale), which doesn't exist for a hackathon POC. But the mechanism that builds trust on day 1 — every `approve`/`reject`/`override` logged with an operator and timestamp — is also what manufactures those labels on day 2: run against Telstra's real device base over time, that audit trail becomes a large, cross-vertical training corpus for free, without adding any new data-collection machinery. The Northstar is a learned, continuously-recalibrated rubric fed by that history, replacing hand-tuned weights once enough of it exists — with one non-negotiable constraint carried forward regardless of what drives the score: the evidence/confidence/reasons-blocked panel stays fully inspectable, so "why did it decide this" is never answered with "the model said so."
