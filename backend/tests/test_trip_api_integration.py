"""Database-backed tests for anonymous trip and ping APIs."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.config import settings
from app.db.session import engine
from app.main import app


@pytest.mark.integration
def test_trip_start_ingest_duplicate_and_end_flow() -> None:
    ping_id = str(uuid4())

    with TestClient(app) as client:
        start = client.post(
            "/api/v1/trips/start",
            json={"vehicle_type": "shared_auto", "consent": True},
        )
        assert start.status_code == 200
        started = start.json()
        token = started["access_token"]
        trip_id = started["trip_id"]
        now = datetime.now(timezone.utc)
        headers = {"Authorization": f"Bearer {token}"}

        ingested = client.post(
            "/api/v1/ingest/pings",
            headers=headers,
            json={
                "trip_id": trip_id,
                "pings": [{
                    "ping_id": ping_id,
                    "timestamp": now.isoformat(),
                    "lat": 18.5204,
                    "lon": 73.8567,
                    "speed_kmh": 24.5,
                    "heading": 180,
                    "accuracy_m": 8,
                    "passenger_load": "half",
                }],
            },
        )
        assert ingested.status_code == 200
        assert ingested.json() == {"accepted": 1, "duplicates": 0}

        duplicate = client.post(
            "/api/v1/ingest/pings",
            headers=headers,
            json={
                "trip_id": trip_id,
                "pings": [{
                    "ping_id": ping_id,
                    "timestamp": now.isoformat(),
                    "lat": 18.5204,
                    "lon": 73.8567,
                    "speed_kmh": 24.5,
                }],
            },
        )
        assert duplicate.status_code == 200
        assert duplicate.json() == {"accepted": 0, "duplicates": 1}

        ended = client.post(
            "/api/v1/trips/end",
            headers=headers,
            json={
                "trip_id": trip_id,
                "ended_at": (now + timedelta(minutes=30)).isoformat(),
            },
        )
        assert ended.status_code == 200
        assert ended.json()["status"] == "completed"

        repeated = client.post(
            "/api/v1/trips/end",
            headers=headers,
            json={
                "trip_id": trip_id,
                "ended_at": (now + timedelta(minutes=31)).isoformat(),
            },
        )
        assert repeated.status_code == 200
        assert repeated.json()["processing_status"] == "already_queued"

        rejected = client.post(
            "/api/v1/ingest/pings",
            headers=headers,
            json={
                "trip_id": trip_id,
                "pings": [{
                    "ping_id": str(uuid4()),
                    "timestamp": (now + timedelta(minutes=40)).isoformat(),
                    "lat": 18.5204,
                    "lon": 73.8567,
                    "speed_kmh": 20,
                }],
            },
        )
        assert rejected.status_code == 409


@pytest.mark.integration
def test_missing_invalid_and_expired_tokens_are_rejected() -> None:
    with TestClient(app) as client:
        missing = client.post(
            "/api/v1/trips/end",
            json={"trip_id": str(uuid4()), "ended_at": datetime.now(timezone.utc).isoformat()},
        )
        assert missing.status_code == 401

        invalid = client.post(
            "/api/v1/trips/end",
            headers={"Authorization": "Bearer definitely-invalid"},
            json={"trip_id": str(uuid4()), "ended_at": datetime.now(timezone.utc).isoformat()},
        )
        assert invalid.status_code == 401

        started = client.post(
            "/api/v1/trips/start",
            json={"vehicle_type": "e_rickshaw", "consent": True},
        ).json()

    async def expire_identity() -> None:
        try:
            async with engine.begin() as connection:
                now = datetime.now(timezone.utc)
                await connection.execute(
                    text(
                        "UPDATE devices "
                        "SET created_at = :created_at, expires_at = :expired "
                        "WHERE anon_id = :anon_id"
                    ),
                    {
                        "created_at": now - timedelta(hours=25),
                        "expired": now - timedelta(minutes=1),
                        "anon_id": started["anon_id"],
                    },
                )
        finally:
            await engine.dispose()

    import asyncio
    asyncio.run(expire_identity())

    with TestClient(app) as client:
        expired = client.post(
            "/api/v1/trips/end",
            headers={"Authorization": f"Bearer {started['access_token']}"},
            json={
                "trip_id": started["trip_id"],
                "ended_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        assert expired.status_code == 401


@pytest.mark.integration
def test_past_start_requires_demo_key_and_marks_synthetic(monkeypatch) -> None:
    monkeypatch.setattr(settings, "demo_api_key", "test-demo-key")
    past = datetime.now(timezone.utc) - timedelta(hours=1)

    with TestClient(app) as client:
        missing_key = client.post(
            "/api/v1/trips/start",
            json={
                "vehicle_type": "shared_auto",
                "consent": True,
                "started_at": past.isoformat(),
            },
        )
        assert missing_key.status_code == 401

        future = client.post(
            "/api/v1/trips/start",
            headers={"X-InTraSense-Demo-Key": "test-demo-key"},
            json={
                "vehicle_type": "shared_auto",
                "consent": True,
                "started_at": (datetime.now(timezone.utc) + timedelta(minutes=1)).isoformat(),
            },
        )
        assert future.status_code == 422

        started = client.post(
            "/api/v1/trips/start",
            headers={"X-InTraSense-Demo-Key": "test-demo-key"},
            json={
                "vehicle_type": "shared_auto",
                "consent": True,
                "started_at": past.isoformat(),
            },
        )
        assert started.status_code == 200
        assert started.json()["provenance"] == "synthetic"
        assert datetime.fromisoformat(started.json()["started_at"]) == past


@pytest.mark.integration
def test_future_ping_allows_five_minute_clock_skew() -> None:
    with TestClient(app) as client:
        start = client.post(
            "/api/v1/trips/start",
            json={"vehicle_type": "shared_auto", "consent": True},
        )
        assert start.status_code == 200
        started = start.json()
        headers = {"Authorization": f"Bearer {started['access_token']}"}
        now = datetime.now(timezone.utc)

        within_skew = client.post(
            "/api/v1/ingest/pings",
            headers=headers,
            json={
                "trip_id": started["trip_id"],
                "pings": [{
                    "ping_id": str(uuid4()),
                    "timestamp": (now + timedelta(minutes=4)).isoformat(),
                    "lat": 18.5204,
                    "lon": 73.8567,
                    "speed_kmh": 20,
                }],
            },
        )
        assert within_skew.status_code == 200

        beyond_skew = client.post(
            "/api/v1/ingest/pings",
            headers=headers,
            json={
                "trip_id": started["trip_id"],
                "pings": [{
                    "ping_id": str(uuid4()),
                    "timestamp": (now + timedelta(minutes=6)).isoformat(),
                    "lat": 18.5204,
                    "lon": 73.8567,
                    "speed_kmh": 20,
                }],
            },
        )
        assert beyond_skew.status_code == 422


@pytest.mark.integration
def test_overview_completed_trip_count(monkeypatch) -> None:
    monkeypatch.setattr(settings, "demo_api_key", "test-demo-key")
    with TestClient(app) as client:
        start = client.post(
            "/api/v1/trips/start",
            json={"vehicle_type": "shared_auto", "consent": True},
        )
        assert start.status_code == 200
        started = start.json()
        now = datetime.now(timezone.utc)
        ended = client.post(
            "/api/v1/trips/end",
            headers={"Authorization": f"Bearer {started['access_token']}"},
            json={
                "trip_id": started["trip_id"],
                "ended_at": (now + timedelta(minutes=1)).isoformat(),
            },
        )
        assert ended.status_code == 200
        overview = client.get(
            "/api/v1/overview",
            headers={"X-InTraSense-Demo-Key": "test-demo-key"},
        )
        assert overview.status_code == 200
        assert overview.json()["total_completed_trips"] >= 1
        assert overview.json()["completed_today"] >= 1
