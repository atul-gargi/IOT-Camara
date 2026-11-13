# Continuum

Network-Intelligence Resilience & Fraud Response — hackathon POC. Full design rationale, DVF study, decision rubric, and action-safety policy: [Continuum_Requirements_Architecture.md](Continuum_Requirements_Architecture.md).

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

Self-test (no server needed — runs all 5 scenarios and asserts per-device classification/action outcomes):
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

## Run with Docker Compose

```bash
docker compose up --build
```
Frontend on http://localhost:5173 (nginx-proxies `/api` to the backend container), backend on http://localhost:8000. SQLite data persists in the `continuum_data` volume across restarts.

Copy `.env.example` to `.env` to set `USE_LIVE_TELSTRA`, `AUTO_REMEDIATION_ENABLED`, and Telstra sandbox credentials. Verified working previously on this machine; `frontend/.dockerignore` and `npm ci` were added afterward to fix a Windows-host `node_modules`-copy bug an independent review caught (§16.7) — **re-run `docker compose up --build` once after pulling these fixes** before relying on it for a demo.

**Security note (dev-only, by design for a hackathon POC):** no authentication on any route, wildcard CORS. Do not expose this past localhost/a private demo network.

## What's implemented

- **Telstra adapter** (`backend/app/adapters/telstra_adapter.py`): live-call attempt for Network Availability when `USE_LIVE_TELSTRA=true`, with a scenario-override layer for Location Retrieval/Verification/Loss-of-Connectivity (closed-beta, fixed sandbox data) — spec §6.
- **Cisco adapter** (`backend/app/adapters/cisco_adapter.py`): fully simulated to the documented REST contract (no sandbox access) — spec §6.
- **Device Registry** (`backend/app/db.py`, `seed_data.py`): ICCID ↔ MSISDN ↔ session IP ↔ asset metadata ↔ geofence — spec §7.
- **Geo-normalization** (`backend/app/geo.py`): circle/polygon/WKT → common representation, matchRate overlap formula, 3-way location disagreement — spec §9/§14.1.
- **Triage/scoring engine** (`backend/app/triage.py`): per-hypothesis weighted formulas, signal-completeness gating, severity precedence for conflicts, event correlation for mass-outage grouping — spec §14.
- **Action Executor + Action Safety Policy** (`backend/app/action_executor.py`): risk-tiered gating, corroboration-count rule, safety-critical exception, idempotency guard, kill-switch, human approve/reject/override — spec §9/§15.
- **Scenario Player** (`backend/app/scenario_player.py`, `backend/scenarios/*.json`): all 7 scenarios (4 core + 3 engineered edge cases), deterministic and re-runnable — spec §8/§12/§16.7.
- **React dashboard** (`frontend/`): white background, left-hand nav, scenario player, incident timeline with evidence panel and severity color-coding, device registry, audit log, **Configuration page (editable weights/thresholds, FR-14)** — spec §9.
- **Configurable decision rubric** (`backend/app/weights_config.py`): weights/thresholds persisted in a `weight_config` table, editable via `/api/config`, with each incident snapshotting the exact weights used — spec §14.5/FR-14.
- **Per-incident API-call trace** (`backend/app/scenario_player.py`): every Telstra/Cisco call's input and output recorded and exposed as a collapsible panel per incident — spec FR-15.
- **Docker packaging**: `docker-compose.yml` + per-service Dockerfiles for portability to another machine — spec §9/§12 Day 10.

## Verified

`backend/run_self_test.py` runs all 7 scenarios end-to-end through the real pipeline (adapters → geo → triage → action executor) and asserts per-device-ICCID classification, corroboration count, and action type/status — plus a dedicated idempotency re-run check (re-running Scenario 2 confirms the second suspend attempt is correctly caught as `duplicate_suppressed`, not re-executed). Current actual confidence scores: Scenario 1 = 99.5, Scenario 2 = 100.0 (corroboration 3), Scenario 3 = 100.0, Scenario 4 = 100.0 (per-site and parent), Scenario 5 = 92.4 vs. 90.1 (precedence beats raw score; same classification auto-suspends on a standard asset but is held `pending-approval` on a safety-critical one), Scenario 6 = 99.9 (`anomalous-usage`), Scenario 7 = 40.0 (`insufficient-evidence`).

## Independent review

An independent, skeptical review (Opus, 2026-11-14 — read the doc and all code, ran the self-test and `npm run build` itself, checked the Telstra adapter against the real OAS files in this repo) found 21 issues. All Critical and High findings, plus M8/M10/M12/L15/L16/L19, were fixed the same day. Full list of fixed and still-open items: spec §16.7.

## Not yet done (see spec §16 Backlog)

- §16.4 NFRs (security/privacy, resilience/retries, latency targets, observability beyond the audit log)
- §16.5 Production ownership narrative tightening
- §16.3 Full incident-lifecycle state machine — explicitly deferred, out of scope for the hackathon
- §16.7 **M11** (incident auto-resolve persistence + map library), a scenario JSON for two genuinely distinct simultaneous outages (M8's fix is unit-verified but not yet scenario-level tested), and smaller L14/L17/L18/L20/L21 findings — see the doc for the full list
