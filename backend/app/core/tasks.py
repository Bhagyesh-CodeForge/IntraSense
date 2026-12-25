"""Celery task boundary for completed-trip processing."""

import asyncio
import logging
from uuid import UUID

from celery import Celery
from sqlalchemy import select

from app.core.config import settings
from app.db.session import SessionFactory
from app.models.device import Device
from app.models.ping import Ping
from app.models.trip import Trip

logger = logging.getLogger(__name__)


class MLProcessingError(RuntimeError):
    """A retryable failure raised by the synthetic ML pipeline."""

    def __init__(self, trip_id: str, original: Exception) -> None:
        super().__init__(f"ML pipeline failed for trip {trip_id}: {original}")
        self.trip_id = trip_id
        self.original_type = type(original).__name__

celery_app = Celery(
    "intrasense",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
)
celery_app.conf.task_always_eager = False
celery_app.conf.task_eager_propagates = False


ML_OUTPUT_COLLECTIONS = (
    "clean_pings",
    "stop_events",
    "stops",
    "routes",
    "trip_route_assignments",
    "demand_hourly",
    "congestion_segments",
    "anomalies",
    "gap_analysis",
    "insights",
    "forecast_training",
)


def run_pipeline(*args, **kwargs):
    from app.ml.engine import run_pipeline as execute_pipeline

    return execute_pipeline(*args, **kwargs)


def _execute_ml_pipeline(
    trip_id: str,
    anon_id: str,
    vehicle_type: str,
    rows: list[dict],
    provenance: str = "synthetic",
) -> dict:
    import pandas as pd

    from app.ml.adapter import build_ml_payload, trim_trip_edges

    trimmed = trim_trip_edges(rows, settings.trip_trim_distance_m)
    payload = build_ml_payload(anon_id, trip_id, vehicle_type, trimmed)

    if not payload:
        return {
            "trip_id": trip_id,
            "processing_status": "skipped",
            "reason": "insufficient_ping_data_after_privacy_trimming",
            "metadata": {},
            "ml_ping_count": 0,
            "output_collection_counts": {},
        }

    try:
        result = run_pipeline(
            pd.DataFrame(payload),
            formal_stops=None,
            train_model=False,
            provenance=provenance,
        )
    except Exception as exc:
        logger.exception("ML pipeline failed for completed trip %s", trip_id)
        raise MLProcessingError(trip_id, exc) from exc

    counts = {
        name: len(result[name]) if hasattr(result[name], "__len__") else 1
        for name in ML_OUTPUT_COLLECTIONS
        if name in result
    }
    return {
        "trip_id": trip_id,
        "processing_status": "completed",
        "metadata": result.get("metadata", {}),
        "ml_ping_count": len(payload),
        "output_collection_counts": counts,
    }


async def _process_completed_trip(trip_id: str) -> dict:
    trip_uuid = UUID(trip_id)
    async with SessionFactory() as session:
        trip = (
            await session.execute(
                select(Trip).where(Trip.trip_id == trip_uuid)
            )
        ).scalar_one_or_none()
        if trip is None:
            return {
                "trip_id": str(trip_id),
                "processing_status": "missing",
                "metadata": {},
                "output_collection_counts": {},
            }
        if trip.status != "completed":
            return {
                "trip_id": str(trip_id),
                "processing_status": "skipped",
                "reason": "trip_not_completed",
                "metadata": {},
                "output_collection_counts": {},
            }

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
    result = _execute_ml_pipeline(
        str(trip.trip_id),
        trip.anon_id,
        device.vehicle_type,
        rows,
        provenance=trip.provenance,
    )
    if result["processing_status"] in {"completed", "skipped"}:
        await _mark_trip_processing_completed(str(trip.trip_id))
    return result


async def _mark_trip_processing_completed(trip_id: str) -> None:
    trip_uuid = UUID(trip_id)
    async with SessionFactory() as session:
        trip = (
            await session.execute(
                select(Trip).where(Trip.trip_id == trip_uuid)
            )
        ).scalar_one_or_none()
        if trip is None or trip.status != "completed":
            return
        trip.processing_status = "completed"
        await session.commit()


@celery_app.task(
    name="intrasense.process_completed_trip",
    autoretry_for=(MLProcessingError,),
    retry_kwargs={"max_retries": 3},
    retry_backoff=True,
    retry_backoff_max=60,
    retry_jitter=True,
)
def process_completed_trip(trip_id: str) -> dict:
    return asyncio.run(_process_completed_trip(trip_id))
