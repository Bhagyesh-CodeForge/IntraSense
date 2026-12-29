"""Version 1 API routes."""

from fastapi import APIRouter

from app.api.v1.health import router as health_router
from app.api.v1.ml import router as ml_router
from app.api.v1.network import router as network_router
from app.api.v1.overview import router as overview_router
from app.api.v1.trips import router as trips_router

router = APIRouter()
router.include_router(health_router, tags=["health"])
router.include_router(ml_router)
router.include_router(network_router)
router.include_router(overview_router)
router.include_router(trips_router)
