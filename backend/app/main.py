from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.db import init_db
from app.seed_data import seed_devices
from app.routers import scenarios, incidents, devices, audit, actions, config, device_continuity_risk, journeys, tenants, alerts

app = FastAPI(title="Continuum", description="Network-Intelligence Resilience & Fraud Response")

# DEV-ONLY: wildcard CORS and no authentication on any route, including /api/config and
# /api/actions/*. Acceptable for a local hackathon demo; would need auth + a locked-down
# origin list before any real deployment (see README, spec §16.4, Opus review finding C2).
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(scenarios.router)
app.include_router(incidents.router)
app.include_router(devices.router)
app.include_router(audit.router)
app.include_router(actions.router)
app.include_router(config.router)
app.include_router(device_continuity_risk.router)
app.include_router(journeys.router)
app.include_router(tenants.router)
app.include_router(alerts.router)


@app.on_event("startup")
def on_startup():
    init_db()
    seed_devices()


@app.get("/api/health")
def health():
    return {"status": "ok"}
