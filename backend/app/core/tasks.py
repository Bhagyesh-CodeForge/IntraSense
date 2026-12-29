"""Celery task boundary for completed-trip processing."""

import asyncio
import logging
from dataclasses import replace
from uuid import UUID

from celery import Celery
from sqlalchemy import select

from app.core.config import settings
from app.db.session import SessionFactory, engine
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


def run_per_trip_pipeline(
    raw,
    vehicle_type: str,
    provenance: str,
) -> dict:
    from app.ml.adapter import serialize_per_trip_output
    from app.ml.per_trip.config import get_settings
    from app.ml.per_trip.trip import process_trip_frame

    cfg = replace(get_settings(), trim_m=settings.trip_trim_distance_m)
    result = process_trip_frame(raw, vehicle_type, cfg)
    if result is None:
        return {"status": "skipped", "provenance": provenance}
    return {
        "status": "ok",
        "provenance": provenance,
        "outputs": serialize_per_trip_output(result),
    }


def _execute_ml_pipeline(
    trip_id: str,
    anon_id: str,
    vehicle_type: str,
    rows: list[dict],
    provenance: str = "synthetic",
) -> dict:
    import pandas as pd

    from app.ml.adapter import build_ml_payload, build_per_trip_payload, trim_trip_edges

    trimmed = trim_trip_edges(rows, settings.trip_trim_distance_m)
    payload = build_ml_payload(anon_id, trip_id, vehicle_type, trimmed)
    per_trip_payload = build_per_trip_payload(trip_id, rows)

    per_trip_result = None
    if per_trip_payload:
        try:
            per_trip_result = run_per_trip_pipeline(
                pd.DataFrame(per_trip_payload),
                vehicle_type,
                provenance,
            )
        except Exception as exc:
            logger.exception(
                "Per-trip ML pipeline failed for completed trip %s",
                trip_id,
            )
            raise MLProcessingError(trip_id, exc) from exc

    if not payload:
        summary = {
            "trip_id": trip_id,
            "processing_status": "skipped",
            "reason": "insufficient_ping_data_after_privacy_trimming",
            "metadata": {},
            "ml_ping_count": 0,
            "output_collection_counts": {},
        }
        if per_trip_result is not None:
            summary["per_trip_processing_status"] = per_trip_result["status"]
            summary["per_trip_provenance"] = per_trip_result["provenance"]
            if per_trip_result["status"] == "ok":
                summary["per_trip_output"] = per_trip_result["outputs"]
        return summary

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
    summary = {
        "trip_id": trip_id,
        "processing_status": "completed",
        "metadata": result.get("metadata", {}),
        "ml_ping_count": len(payload),
        "output_collection_counts": counts,
    }
    if per_trip_result is not None:
        summary["per_trip_processing_status"] = per_trip_result["status"]
        summary["per_trip_provenance"] = per_trip_result["provenance"]
        if per_trip_result["status"] == "ok":
            summary["per_trip_output"] = per_trip_result["outputs"]
    return summary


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
    if "per_trip_output" in result:
        try:
            await _persist_ml_trip_output(
                str(trip.trip_id),
                result["per_trip_output"],
            )
        except Exception as exc:
            logger.exception(
                "Failed to persist updated ML output for completed trip %s",
                trip.trip_id,
            )
            raise MLProcessingError(str(trip.trip_id), exc) from exc
    if result["processing_status"] in {"completed", "skipped"}:
        await _mark_trip_processing_completed(str(trip.trip_id))
    return result


async def _persist_ml_trip_output(trip_id: str, output: dict) -> None:
    from app.models.ml_trip_output import MLTripOutput

    trip_uuid = UUID(trip_id)
    async with SessionFactory() as session:
        existing = (
            await session.execute(
                select(MLTripOutput).where(MLTripOutput.trip_id == trip_uuid)
            )
        ).scalar_one_or_none()
        if existing is None:
            session.add(
                MLTripOutput(
                    trip_id=trip_uuid,
                    path=output["path"],
                    stop_events=output["events"],
                    harsh_events=output["harsh"],
                    spatiotemporal_cells=output["cells"],
                )
            )
        else:
            existing.path = output["path"]
            existing.stop_events = output["events"]
            existing.harsh_events = output["harsh"]
            existing.spatiotemporal_cells = output["cells"]
        await session.commit()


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
    async def execute() -> dict:
        try:
            return await _process_completed_trip(trip_id)
        finally:
            await engine.dispose()

    return asyncio.run(execute())
