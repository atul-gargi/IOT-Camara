from fastapi import APIRouter, HTTPException

from app import scenario_player

router = APIRouter(prefix="/api/scenarios", tags=["scenarios"])


@router.get("")
def list_scenarios():
    return {"scenarios": scenario_player.list_scenarios()}


@router.post("/{scenario_name}/run")
def run_scenario(scenario_name: str):
    try:
        return scenario_player.run_scenario(scenario_name)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="scenario not found")
