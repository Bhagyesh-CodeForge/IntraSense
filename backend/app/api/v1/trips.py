"""Trip lifecycle and GPS ping ingestion endpoints."""

import secrets
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from geoalchemy2 import WKTElement
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.schemas import (
    EndTripRequest,
    IngestPingsRequest,
    StartTripRequest,
)
from app.core.auth import get_authenticated_device, hash_bearer_token
from app.core.config import settings
from app.core.rate_limit import check_rate_limit
from app.core.tasks import process_completed_trip
from app.db.session import get_db
from app.models.consent import ConsentRecord
from app.models.device import Device
from app.models.ping import Ping
from app.models.trip import Trip

router = APIRouter(tags=["trips"])


def _demo_key_is_valid(http_request: Request) -> bool:
    provided = http_request.headers.get("x-intrasense-demo-key")
    return bool(
        settings.demo_api_key
        and provided
        and secrets.compare_digest(provided, settings.demo_api_key)
    )


async def _enqueue_completed_trip(
    trip: Trip,
    session: AsyncSession,
) -> bool:
    claim = await session.execute(
        update(Trip)
        .where(
            Trip.trip_id == trip.trip_id,
            Trip.processing_status == "pending",
        )
        .values(processing_status="enqueueing")
    )
    if claim.rowcount != 1:
        await session.rollback()
        return False

    await session.commit()
    trip.processing_status = "enqueueing"

    try:
        process_completed_trip.delay(str(trip.trip_id))
    except Exception as enqueue_error:
        trip.processing_status = "pending"
        try:
            await session.commit()
        except Exception as commit_error:
            try:
                await session.rollback()
            except Exception as rollback_error:
                raise enqueue_error from rollback_error
            raise enqueue_error from commit_error
        raise

    queued = await session.execute(
        update(Trip)
        .where(
            Trip.trip_id == trip.trip_id,
            Trip.processing_status == "enqueueing",
        )
        .values(processing_status="queued")
        .execution_options(synchronize_session=False)
    )
    if queued.rowcount == 1:
        trip.processing_status = "queued"
    try:
        await session.commit()
    except Exception as commit_error:
        try:
            await session.rollback()
        except Exception as rollback_error:
            raise commit_error from rollback_error
        try:
            recovery = await session.execute(
                update(Trip)
                .where(
                    Trip.trip_id == trip.trip_id,
                    Trip.processing_status == "enqueueing",
                )
                .values(processing_status="pending")
                .execution_options(synchronize_session=False)
            )
        except Exception as recovery_error:
            try:
                await session.rollback()
            except Exception as rollback_error:
                raise commit_error from rollback_error
            raise commit_error from recovery_error
        try:
            await session.commit()
        except Exception as pending_commit_error:
            try:
                await session.rollback()
            except Exception as rollback_error:
                raise commit_error from rollback_error
            raise commit_error from pending_commit_error
        if recovery.rowcount == 1:
            trip.processing_status = "pending"
        raise

    return queued.rowcount == 1


@router.post("/trips/start")
async def start_trip(
    request: StartTripRequest,
    http_request: Request,
    session: AsyncSession = Depends(get_db),
) -> dict:
    check_rate_limit(http_request, "lifecycle")
    now = datetime.now(timezone.utc)
    started_at = request.started_at or now
    synthetic = request.started_at is not None
    if synthetic:
        if not _demo_key_is_valid(http_request):
            raise HTTPException(status_code=401, detail="Demo key required for past trip start")
        if started_at >= now:
            raise HTTPException(status_code=422, detail="Demo trip start must be in the past")

    anon_id = f"anon-{secrets.token_urlsafe(18)}"
    access_token = secrets.token_urlsafe(32)
    expires_at = now + timedelta(hours=24)

    device = Device(
        anon_id=anon_id,
        vehicle_type=request.vehicle_type,
        created_at=now,
        expires_at=expires_at,
        token_hash=hash_bearer_token(access_token),
        revoked_at=None,
    )
    session.add(device)
    await session.flush()

    consent = ConsentRecord(
        anon_id=anon_id,
        consent_version=settings.consent_version,
        consented_at=now,
        accepted=True,
    )
    session.add(consent)

    trip = Trip(
        trip_id=uuid4(),
        anon_id=anon_id,
        started_at=started_at,
        ended_at=None,
        status="active",
        provenance="synthetic" if synthetic else "real",
    )
    session.add(trip)
    await session.commit()

    return {
        "anon_id": anon_id,
        "trip_id": str(trip.trip_id),
        "access_token": access_token,
        "token_type": "bearer",
        "status": trip.status,
        "started_at": trip.started_at.isoformat(),
        "provenance": trip.provenance,
    }


@router.post("/ingest/pings")
async def ingest_pings(
    request: IngestPingsRequest,
    http_request: Request,
    device: Device = Depends(get_authenticated_device),
    session: AsyncSession = Depends(get_db),
) -> dict:
    check_rate_limit(http_request, "ingest")
    if len(request.pings) > settings.ingestion_max_batch_size:
        raise HTTPException(
            status_code=413,
            detail=f"Batch exceeds the maximum of {settings.ingestion_max_batch_size}",
        )

    trip = (
        await session.execute(
            select(Trip).where(Trip.trip_id == request.trip_id)
        )
    ).scalar_one_or_none()
    if trip is None:
        raise HTTPException(status_code=404, detail="Trip not found")
    if trip.anon_id != device.anon_id:
        raise HTTPException(status_code=403, detail="Trip does not belong to contributor")
    if trip.status != "active":
        raise HTTPException(status_code=409, detail="Trip is not active")

    rows = []
    seen_pairs: set[tuple[str, datetime]] = set()
    for ping in request.pings:
        if ping.timestamp.tzinfo is None:
            raise HTTPException(status_code=422, detail="Ping timestamps must be timezone-aware")
        timestamp = ping.timestamp.astimezone(timezone.utc)
        if timestamp > datetime.now(timezone.utc) + timedelta(minutes=5):
            raise HTTPException(
                status_code=422,
                detail="Ping timestamp is more than 5 minutes in the future",
            )
        if timestamp < trip.started_at:
            raise HTTPException(
                status_code=422,
                detail="Ping timestamp precedes trip start",
            )
        pair = (str(ping.ping_id), timestamp)
        if pair in seen_pairs:
            raise HTTPException(status_code=422, detail="Duplicate ping_id/timestamp in batch")
        seen_pairs.add(pair)
        rows.append(
            {
                "ping_id": ping.ping_id,
                "trip_id": trip.trip_id,
                "anon_id": device.anon_id,
                "timestamp": timestamp,
                "lat": ping.lat,
                "lon": ping.lon,
                "speed_kmh": ping.speed_kmh,
                "heading": ping.heading,
                "accuracy_m": ping.accuracy_m,
                "passenger_load": ping.passenger_load,
                "event_type": ping.event_type,
                "location": WKTElement(
                    f"POINT({ping.lon} {ping.lat})",
                    srid=4326,
                ),
            }
        )

    statement = pg_insert(Ping).values(rows)
    statement = statement.on_conflict_do_nothing(
        index_elements=["ping_id", "timestamp"]
    )
    try:
        result = await session.execute(statement)
        await session.commit()
    except SQLAlchemyError as database_error:
        try:
            await session.rollback()
        except Exception as rollback_error:
            raise database_error from rollback_error
        raise

    accepted = max(0, int(result.rowcount))
    duplicates = len(rows) - accepted
    return {"accepted": accepted, "duplicates": duplicates}


@router.post("/trips/end")
async def end_trip(
    request: EndTripRequest,
    http_request: Request,
    device: Device = Depends(get_authenticated_device),
    session: AsyncSession = Depends(get_db),
) -> dict:
    check_rate_limit(http_request, "lifecycle")
    trip = (
        await session.execute(
            select(Trip)
            .where(Trip.trip_id == request.trip_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if trip is None:
        raise HTTPException(status_code=404, detail="Trip not found")
    if trip.anon_id != device.anon_id:
        raise HTTPException(status_code=403, detail="Trip does not belong to contributor")

    ended_at = request.ended_at.astimezone(timezone.utc)
    if ended_at < trip.started_at:
        raise HTTPException(status_code=422, detail="Trip end precedes trip start")

    if trip.status == "completed":
        if trip.processing_status in {"enqueueing", "queued", "completed"}:
            return {
                "trip_id": str(trip.trip_id),
                "status": trip.status,
                "ended_at": trip.ended_at.isoformat() if trip.ended_at else None,
                "processing_status": "already_queued",
            }
        enqueued = await _enqueue_completed_trip(trip, session)
        return {
            "trip_id": str(trip.trip_id),
            "status": trip.status,
            "ended_at": trip.ended_at.isoformat() if trip.ended_at else None,
            "processing_status": "queued" if enqueued else "already_queued",
        }
    if trip.status != "active":
        raise HTTPException(status_code=409, detail="Trip is not active")

    trip.ended_at = ended_at
    trip.status = "completed"
    trip.processing_status = "pending"
    await session.commit()
    enqueued = await _enqueue_completed_trip(trip, session)

    return {
        "trip_id": str(trip.trip_id),
        "status": trip.status,
        "ended_at": trip.ended_at.isoformat(),
        "processing_status": "queued" if enqueued else "already_queued",
    }
