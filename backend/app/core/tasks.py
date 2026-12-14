"""Celery task boundary for completed-trip processing."""

import asyncio
from uuid import UUID

from celery import Celery
from sqlalchemy import select

from app.core.config import settings
from app.db.session import SessionFactory
from app.models.device import Device
from app.models.ping import Ping
from app.models.trip import Trip
from app.ml.adapter import build_ml_payload, trim_trip_edges

celery_app = Celery(
    "intrasense",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
)
celery_app.conf.task_always_eager = False
celery_app.conf.task_eager_propagates = False


async def _process_completed_trip(trip_id: str) -> dict:
    trip_uuid = UUID(trip_id)
    async with SessionFactory() as session:
        trip = (
            await session.execute(
                select(Trip).where(Trip.trip_id == trip_uuid)
            )
        ).scalar_one_or_none()
        if trip is None:
            return {"status": "missing"}

        device = (
            await session.execute(
                select(Device).where(Device.anon_id == trip.anon_id)
            )
        ).scalar_one()
        pings = (
            await session.execute(
                select(Ping)
                .where(Ping.trip_id == trip.trip_id)
                .order_by(Ping.timestamp)
            )
        ).scalars().all()

        rows = [
            {
                "timestamp": ping.timestamp,
                "lat": ping.lat,
                "lon": ping.lon,
                "speed_kmh": ping.speed_kmh,
                "heading": ping.heading,
                "accuracy_m": ping.accuracy_m,
                "passenger_load": ping.passenger_load,
                "road_segment_id": ping.road_segment_id,
                "free_flow_speed_kmh": ping.free_flow_speed_kmh,
                "event_type": ping.event_type,
            }
            for ping in pings
        ]
        trimmed = trim_trip_edges(rows, settings.trip_trim_distance_m)
        payload = build_ml_payload(
            trip.anon_id,
            str(trip.trip_id),
            device.vehicle_type,
            trimmed,
        )
    return {
        "status": "ready",
        "trip_id": str(trip_id),
        "ml_ping_count": len(payload),
    }


@celery_app.task(name="intrasense.process_completed_trip")
def process_completed_trip(trip_id: str) -> dict:
    return asyncio.run(_process_completed_trip(trip_id))
