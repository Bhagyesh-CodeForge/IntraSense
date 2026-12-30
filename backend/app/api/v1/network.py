"""Read-only network aggregate API."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.demo_auth import require_demo_key
from app.db.session import get_db
from app.models.network_aggregate import NetworkAggregate


router = APIRouter(prefix="/network", tags=["network"])


@router.get("/aggregate", dependencies=[Depends(require_demo_key)])
async def get_network_aggregate(
    session: AsyncSession = Depends(get_db),
) -> dict:
    row = (
        await session.execute(
            select(NetworkAggregate).where(NetworkAggregate.id == 1)
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Network aggregate not found")
    return {
        "run_id": str(row.run_id),
        "completed_trip_count": row.completed_trip_count,
        "routes": row.routes,
        "stops": row.stops,
        "trip_route_assignments": row.trip_route_assignments,
        "demand_hourly": row.demand_hourly,
        "congestion_segments": row.congestion_segments,
        "gap_analysis": row.gap_analysis,
        "insights": row.insights,
        "updated_at": row.updated_at.isoformat(),
    }
