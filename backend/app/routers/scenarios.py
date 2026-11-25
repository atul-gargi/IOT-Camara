from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import scenario_player
from app.tenant_scope import current_tenant, current_owner

router = APIRouter(prefix="/api/scenarios", tags=["scenarios"])


class CustomOutageRequest(BaseModel):
    suburb: str
    state: str | None = None


@router.get("")
def list_scenarios():
    return {"scenarios": scenario_player.list_scenarios()}


@router.post("/custom-outage")
def run_custom_outage(payload: CustomOutageRequest, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    """Generic simulation (2026-11-24 feature request): declares an unplanned outage in
    any suburb the user types, rather than one of the 8 fixed scenario JSONs -- see
    scenario_player.run_custom_outage's docstring for how affected devices are matched
    (and, 2026-11-25, how a tenant login is restricted to only its own matching devices)."""
    suburb = payload.suburb.strip()
    if not suburb:
        raise HTTPException(status_code=400, detail="suburb is required")
    return scenario_player.run_custom_outage(suburb, payload.state, tenant, owner)


@router.get("/{scenario_name}")
def get_scenario(scenario_name: str):
    """Preview a scenario's devices WITHOUT running it (2026-11-24 feature request):
    clicking a scenario in Simulators selects/previews it on the map first -- actually
    running it is a separate, explicit Submit action."""
    try:
        return {"name": scenario_name, "device_iccids": scenario_player.scenario_device_iccids(scenario_name)}
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="scenario not found")


@router.post("/{scenario_name}/run")
def run_scenario(scenario_name: str, tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    try:
        return scenario_player.run_scenario(scenario_name, tenant, owner)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="scenario not found")
    except scenario_player.TenantScenarioError as e:
        # 2026-11-25 fix: belt-and-suspenders with the frontend disabling these buttons
        # for a tenant login (SimulatorsPage.jsx) -- the API itself refuses a crafted
        # request that would create/execute actions against another tenant's device.
        raise HTTPException(status_code=403, detail=str(e))


@router.post("/reset")
def reset_demo_data(tenant: str | None = Depends(current_tenant), owner: str | None = Depends(current_owner)):
    """Demo/testing-only: wipes incidents/actions/audit log and clears each device's
    last-known-location memory, so Live Incidents/Dashboard start empty again. Devices,
    the Device Register fields, and the weights config are untouched.

    Admin-only for a FULL reset (2026-11-25 fix): this wipes EVERY tenant's incidents/
    actions/audit log unconditionally -- there is no per-tenant version of "reset demo
    data" to offer a real tenant login, since this inherently affects the whole shared
    demo dataset, not just its own fleet. A tenant login no longer sees this gap purely by
    coincidence (the button happened not to be wired for it); it's now an explicit 403.

    A self-serve dNNN login (2026-11-25, `owner` set, `tenant` None) gets a narrower,
    allowed version instead: it can reset, but only ITS OWN incidents/actions/audit
    entries -- see scenario_player.reset_demo_data's owner-scoped path."""
    if tenant is not None:
        raise HTTPException(status_code=403, detail="only Telstra (admin) can reset demo data")
    return scenario_player.reset_demo_data(owner)
