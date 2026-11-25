from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import weights_config
from app.db import get_session
from app.tenant_scope import current_owner

router = APIRouter(prefix="/api/config", tags=["config"])


class WeightsUpdate(BaseModel):
    weights: dict


@router.get("")
def get_config(owner: str | None = Depends(current_owner)):
    session = get_session()
    try:
        return {
            "weights": weights_config.get_weights(session, owner),
            "metadata": weights_config.METADATA,
            "defaults": weights_config.DEFAULT_WEIGHTS,
        }
    finally:
        session.close()


@router.put("")
def update_config(body: WeightsUpdate, owner: str | None = Depends(current_owner)):
    session = get_session()
    try:
        saved = weights_config.save_weights(session, body.weights, owner)
        return {"weights": saved}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    finally:
        session.close()


@router.post("/reset")
def reset_config(owner: str | None = Depends(current_owner)):
    session = get_session()
    try:
        saved = weights_config.save_weights(session, weights_config.DEFAULT_WEIGHTS, owner)
        return {"weights": saved}
    finally:
        session.close()
