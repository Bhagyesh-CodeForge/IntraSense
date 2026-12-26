"""Read-only API for persisted per-trip ML outputs."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import get_authenticated_device
from app.db.session import get_db
from app.models.device import Device
from app.models.ml_trip_output import MLTripOutput
from app.models.trip import Trip


router = APIRouter(prefix="/ml", tags=["ml"])


@router.get("/trips/{trip_id}")
async def get_ml_trip_output(
    trip_id: UUID,
    device: Device = Depends(get_authenticated_device),
    session: AsyncSession = Depends(get_db),
) -> dict:
    row = (
        await session.execute(
            select(MLTripOutput, Trip.provenance)
            .join(Trip, MLTripOutput.trip_id == Trip.trip_id)
            .where(
                MLTripOutput.trip_id == trip_id,
                Trip.anon_id == device.anon_id,
            )
        )
    ).one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="ML trip output not found")

    output, provenance = row
    return {
        "trip_id": str(output.trip_id),
        "provenance": provenance,
        "processed_at": output.processed_at.isoformat(),
        "path": output.path,
        "stop_events": output.stop_events,
        "harsh_events": output.harsh_events,
        "spatiotemporal_cells": output.spatiotemporal_cells,
    }
