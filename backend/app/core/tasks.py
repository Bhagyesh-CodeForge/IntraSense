"""Celery task boundary for completed-trip processing."""

import asyncio
import logging
import math
from dataclasses import replace
from datetime import datetime, timezone
from uuid import UUID, uuid4

from celery import Celery
import numpy as np
from sqlalchemy import select, text

from app.core.config import settings
from app.db.session import SessionFactory, engine
from app.models.device import Device
from app.models.network_aggregate import NetworkAggregate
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


def _haversine_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lon1 = map(math.radians, a)
    lat2, lon2 = map(math.radians, b)
    d_lat = lat2 - lat1
    d_lon = lon2 - lon1
    value = (
        math.sin(d_lat / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin(d_lon / 2) ** 2
    )
    return 6_371_000 * 2 * math.asin(min(1.0, math.sqrt(value)))


def _resample_points(
    points: list[tuple[float, float]],
    count: int = 20,
) -> list[tuple[float, float]]:
    if len(points) == 1:
        return [points[0]] * count
    old = [index / (len(points) - 1) for index in range(len(points))]
    new = [index / (count - 1) for index in range(count)]
    lat = [point[0] for point in points]
    lon = [point[1] for point in points]
    return [
        (
            float(np.interp(value, old, lat)),
            float(np.interp(value, old, lon)),
        )
        for value in new
    ]


def _centerline_distance(
    a: list[list[float]],
    b: list[list[float]],
) -> float:
    if not a or not b:
        return float("inf")
    a_points = _resample_points([(point[0], point[1]) for point in a])
    b_points = _resample_points([(point[0], point[1]) for point in b])
    return sum(
        min(_haversine_m(point, candidate) for candidate in b_points)
        for point in a_points
    ) / len(a_points)


def _derive_centerlines(result: dict) -> dict[int, list[list[float]]]:
    assignments = result.get("trip_route_assignments", [])
    clean = result.get("clean_pings", [])
    cluster_trips: dict[int, list[str]] = {}
    for assignment in assignments:
        cluster = assignment.get("route_cluster")
        trip_id = assignment.get("trip_id")
        if isinstance(cluster, int) and isinstance(trip_id, str):
            cluster_trips.setdefault(cluster, []).append(trip_id)
    trip_points: dict[str, list[tuple[float, float]]] = {}
    for ping in clean:
        trip_id = ping.get("trip_id")
        if isinstance(trip_id, str):
            trip_points.setdefault(trip_id, []).append((ping["lat"], ping["lon"]))
    centerlines = {}
    for cluster, trip_ids in cluster_trips.items():
        trip_resampled = []
        for trip_id in trip_ids:
            points = trip_points.get(trip_id, [])
            if len(points) >= 2:
                trip_resampled.append(_resample_points(points))
        if trip_resampled:
            centerlines[cluster] = [
                [
                    sum(points[index][0] for points in trip_resampled) / len(trip_resampled),
                    sum(points[index][1] for points in trip_resampled) / len(trip_resampled),
                ]
                for index in range(20)
            ]
    return centerlines


def _stable_route_rows(
    result: dict,
    previous_routes: list[dict],
) -> tuple[list[dict], list[dict]]:
    routes = result.get("routes", [])
    assignments = result.get("trip_route_assignments", [])
    centerlines = _derive_centerlines(result)
    previous = [
        route for route in previous_routes
        if isinstance(route.get("centerline"), list)
    ]
    used_ids: set[str] = set()
    existing_numbers = [
        int(route_id[1:])
        for route in previous
        if isinstance((route_id := route.get("route_id")), str)
        and route_id.startswith("R")
        and route_id[1:].isdigit()
    ]
    next_number = max(existing_numbers, default=0) + 1
    cluster_ids: dict[int, str] = {}
    stable_routes = []
    for route in routes:
        cluster = route.get("route_cluster")
        centerline = centerlines.get(cluster, [])
        match = None
        if centerline:
            match = min(
                (
                    route
                    for route in previous
                    if route.get("route_id") not in used_ids
                ),
                key=lambda route: _centerline_distance(
                    centerline,
                    route["centerline"],
                ),
                default=None,
            )
        if (
            match is not None
            and _centerline_distance(centerline, match["centerline"]) <= 500
        ):
            route_id = match["route_id"]
        else:
            route_id = f"R{next_number}"
            next_number += 1
        used_ids.add(route_id)
        cluster_ids[cluster] = route_id
        stable_routes.append({
            **route,
            "route_id": route_id,
            "centerline": centerline,
        })
    stable_assignments = []
    for assignment in assignments:
        cluster = assignment.get("route_cluster")
        stable_assignments.append({
            **assignment,
            "route_id": cluster_ids.get(cluster),
        })
    return stable_routes, stable_assignments


async def _load_network_payload(
    session,
) -> tuple[list[dict], int]:
    from app.ml.adapter import build_ml_payload, trim_trip_edges

    trips = (
        await session.execute(
            select(Trip)
            .where(Trip.status == "completed")
            .order_by(Trip.started_at)
        )
    ).scalars().all()
    payload = []
    for trip in trips:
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
        payload.extend(
            build_ml_payload(
                trip.anon_id,
                str(trip.trip_id),
                device.vehicle_type,
                trimmed,
            )
        )
    return payload, len(trips)


def _empty_pipeline_result(completed_trip_count: int) -> dict:
    return {
        "metadata": {
            "input_ping_count": 0,
            "clean_ping_count": 0,
            "trip_count": 0,
            "input_provenance": "mixed",
            "algorithm_type": "prototype",
            "synthetic_prototype": False,
            "demand_estimation": "none",
            "demand_semantics": "no demand events",
            "completed_trip_count": completed_trip_count,
        },
        "clean_pings": [],
        "routes": [],
        "stops": [],
        "trip_route_assignments": [],
        "demand_hourly": [],
        "congestion_segments": [],
        "gap_analysis": [],
        "insights": [],
    }


async def _replace_network_aggregate(
    session,
    result: dict,
    completed_trip_count: int,
    previous_routes: list[dict],
) -> dict:
    stable_routes, stable_assignments = _stable_route_rows(
        result,
        previous_routes,
    )
    existing = (
        await session.execute(
            select(NetworkAggregate).where(NetworkAggregate.id == 1)
        )
    ).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    run_id = uuid4()
    values = {
        "run_id": run_id,
        "completed_trip_count": completed_trip_count,
        "routes": stable_routes,
        "stops": result.get("stops", []),
        "trip_route_assignments": stable_assignments,
        "demand_hourly": result.get("demand_hourly", []),
        "congestion_segments": result.get("congestion_segments", []),
        "gap_analysis": result.get("gap_analysis", []),
        "insights": result.get("insights", []),
        "updated_at": now,
    }
    if existing is None:
        session.add(NetworkAggregate(id=1, created_at=now, **values))
    else:
        for name, value in values.items():
            setattr(existing, name, value)
    await session.commit()
    return {
        "run_id": str(run_id),
        "completed_trip_count": completed_trip_count,
        "route_count": len(stable_routes),
    }


async def _aggregate_network() -> dict:
    import pandas as pd
    from app.ml.formal_stops import FORMAL_STOPS

    lock_key = "intrasense-network-aggregation"
    async with SessionFactory() as session:
        acquired = await _acquire_network_lock(session, lock_key)
        if not acquired:
            raise RuntimeError(
                "Network aggregation lock remained busy for 60 seconds"
            )
        try:
            payload, completed_trip_count = await _load_network_payload(session)
            previous = (
                await session.execute(
                    select(NetworkAggregate).where(NetworkAggregate.id == 1)
                )
            ).scalar_one_or_none()
            previous_routes = previous.routes if previous is not None else []
            if payload:
                result = run_pipeline(
                    pd.DataFrame(payload),
                    formal_stops=pd.DataFrame(FORMAL_STOPS)[["lat", "lon"]],
                    train_model=False,
                    provenance="mixed",
                )
            else:
                result = _empty_pipeline_result(completed_trip_count)
            return await _replace_network_aggregate(
                session,
                result,
                completed_trip_count,
                previous_routes,
            )
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.execute(
                text(
                    "SELECT pg_advisory_unlock("
                    "hashtext(:key)::bigint)"
                ),
                {"key": lock_key},
            )
            await session.commit()


async def _acquire_network_lock(
    session,
    lock_key: str,
    attempts: int = 60,
    retry_delay_seconds: float = 1.0,
) -> bool:
    for attempt in range(attempts):
        lock = (
            await session.execute(
                text(
                    "SELECT pg_try_advisory_lock("
                    "hashtext(:key)::bigint)"
                ),
                {"key": lock_key},
            )
        ).scalar_one()
        if lock:
            return True
        if attempt + 1 < attempts:
            await asyncio.sleep(retry_delay_seconds)
    return False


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
    try:
        aggregation = await _aggregate_network()
        result["network_aggregation"] = aggregation
    except Exception as exc:
        logger.exception(
            "Network aggregation failed after completed trip %s",
            trip.trip_id,
        )
        raise MLProcessingError(str(trip.trip_id), exc) from exc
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
