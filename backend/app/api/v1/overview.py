"""Aggregate Overview read API."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.demo_auth import require_demo_key
from app.db.session import get_db
from app.models.trip import Trip


router = APIRouter(prefix="/overview", tags=["overview"])


@router.get("", dependencies=[Depends(require_demo_key)])
async def get_overview(session: AsyncSession = Depends(get_db)) -> dict:
    completed = await session.execute(
        select(func.count(Trip.trip_id)).where(Trip.status == "completed")
    )
    today = await session.execute(
        select(func.count(Trip.trip_id)).where(
            Trip.status == "completed",
            Trip.ended_at >= datetime.now(timezone.utc).replace(
                hour=0,
                minute=0,
                second=0,
                microsecond=0,
            ),
        )
    )
    last = await session.execute(
        select(func.max(Trip.ended_at)).where(Trip.status == "completed")
    )
    last_ended_at = last.scalar_one()
    return {
        "total_completed_trips": completed.scalar_one(),
        "completed_today": today.scalar_one(),
        "last_completed_trip_at": (
            last_ended_at.isoformat() if last_ended_at is not None else None
        ),
    }
