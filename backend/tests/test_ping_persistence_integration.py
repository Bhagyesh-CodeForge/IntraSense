"""Database integration test for durable raw ping persistence."""

import asyncio
import ipaddress
import os
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import app.api.v1.trips as trips
from app.api.v1.schemas import EndTripRequest, IngestPingsRequest
from app.api.v1.trips import ingest_pings
from app.core.config import settings
from app.models.device import Device
from app.models.ping import Ping
from app.models.trip import Trip
from starlette.requests import Request


def _database_identity(database_url: str) -> tuple[str, int, str, str]:
    try:
        url = make_url(database_url)
        host = url.host
        port = url.port
        database = url.database
        username = url.username
    except Exception:
        pytest.fail("Database URL could not be parsed safely")

    if not host or not database or not username:
        pytest.fail("Database URL must identify host, database, and username")

    normalized_host = host.strip().lower().rstrip(".")
    try:
        address = ipaddress.ip_address(normalized_host)
        if address in {
            ipaddress.ip_address("127.0.0.1"),
            ipaddress.ip_address("::1"),
        }:
            normalized_host = "loopback"
        else:
            normalized_host = address.compressed
    except ValueError:
        pass

    if normalized_host == "localhost":
        normalized_host = "loopback"

    return (
        normalized_host,
        port or 5432,
        database,
        username,
    )


def _assert_isolated_test_database(test_database_url: str) -> None:
    test_identity = _database_identity(test_database_url)
    development_identity = _database_identity(settings.database_url)

    if test_identity == development_identity:
        pytest.fail("INTRASENSE_TEST_DATABASE_URL must be a separate database")
    if test_identity[0] != development_identity[0]:
        pytest.fail(
            "Cannot establish safely that test and development database hosts differ"
        )


@pytest.mark.integration
def test_ping_persists_and_is_retrievable_in_a_new_session(
    monkeypatch,
) -> None:
    test_database_url = os.getenv("INTRASENSE_TEST_DATABASE_URL")
    if not test_database_url:
        pytest.skip("INTRASENSE_TEST_DATABASE_URL is not configured")
    _assert_isolated_test_database(test_database_url)

    engine = create_async_engine(test_database_url)
    session_factory = async_sessionmaker(
        engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    ping_id = uuid4()
    trip_id = uuid4()
    anon_id = f"anon-test-{uuid4().hex}"
    started_at = datetime.now(timezone.utc)
    timestamp = started_at + timedelta(seconds=5)

    async def run_test() -> None:
        try:
            async with session_factory() as session:
                session.add_all([
                    Device(
                        anon_id=anon_id,
                        vehicle_type="shared_auto",
                        created_at=started_at,
                        expires_at=started_at + timedelta(hours=1),
                        token_hash=uuid4().hex,
                        revoked_at=None,
                    ),
                    Trip(
                        trip_id=trip_id,
                        anon_id=anon_id,
                        started_at=started_at,
                        ended_at=None,
                        status="active",
                        provenance="real",
                    ),
                ])
                await session.commit()

            request = IngestPingsRequest(
                trip_id=trip_id,
                pings=[{
                    "ping_id": str(ping_id),
                    "timestamp": timestamp.isoformat(),
                    "lat": 18.5204,
                    "lon": 73.8567,
                    "speed_kmh": 24.5,
                }],
            )
            http_request = Request({
                "type": "http",
                "method": "POST",
                "path": "/api/v1/ingest/pings",
                "headers": [],
                "client": ("127.0.0.1", 1234),
                "scheme": "http",
                "server": ("test", 80),
                "query_string": b"",
            })

            async with session_factory() as session:
                result = await ingest_pings(
                    request=request,
                    http_request=http_request,
                    device=SimpleNamespace(anon_id=anon_id),
                    session=session,
                )
                assert result == {"accepted": 1, "duplicates": 0}

            def failing_delay(_trip_id: str) -> None:
                raise RuntimeError("broker unavailable")

            monkeypatch.setattr(
                trips,
                "process_completed_trip",
                SimpleNamespace(delay=failing_delay),
            )
            async with session_factory() as session:
                with pytest.raises(RuntimeError, match="broker unavailable"):
                    await trips.end_trip(
                        request=EndTripRequest(
                            trip_id=trip_id,
                            ended_at=(timestamp + timedelta(minutes=1)).isoformat(),
                        ),
                        http_request=http_request,
                        device=SimpleNamespace(anon_id=anon_id),
                        session=session,
                    )

            async with session_factory() as session:
                persisted = (
                    await session.execute(
                        select(Ping).where(Ping.ping_id == ping_id)
                    )
                ).scalar_one()
                assert persisted.trip_id == trip_id
                assert persisted.timestamp == timestamp
                assert persisted.lat == 18.5204
                assert persisted.lon == 73.8567

            invalid_ping_id = uuid4()
            with pytest.raises(ValidationError):
                IngestPingsRequest(
                    trip_id=trip_id,
                    pings=[{
                        "ping_id": str(invalid_ping_id),
                        "timestamp": timestamp.isoformat(),
                        "lat": 91,
                        "lon": 73.8567,
                        "speed_kmh": 24.5,
                    }],
                )

            async with session_factory() as session:
                invalid = (
                    await session.execute(
                        select(Ping).where(Ping.ping_id == invalid_ping_id)
                    )
                ).scalar_one_or_none()
                assert invalid is None
        finally:
            await engine.dispose()

    asyncio.run(run_test())
