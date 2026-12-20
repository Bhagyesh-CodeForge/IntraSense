"""Unit tests for validation and the ML privacy boundary."""

import asyncio
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from starlette.requests import Request

from app.api.v1.trips import ingest_pings
from app.api.v1.schemas import EndTripRequest, IngestPingsRequest, StartTripRequest
from app.ml.adapter import build_ml_payload, trim_trip_edges
import app.core.tasks as tasks


def test_start_request_accepts_consent_and_supported_vehicle() -> None:
    request = StartTripRequest(vehicle_type="shared_auto", consent=True)
    assert request.vehicle_type == "shared_auto"


def test_start_request_rejects_missing_consent_and_bad_vehicle() -> None:
    with pytest.raises(ValidationError):
        StartTripRequest(vehicle_type="shared_auto", consent=False)
    with pytest.raises(ValidationError):
        StartTripRequest(vehicle_type="bus", consent=True)


def test_ping_request_rejects_invalid_coordinates_speed_heading() -> None:
    timestamp = datetime.now(timezone.utc)
    for fields in (
        {"lat": 91, "lon": 73},
        {"lat": 18, "lon": 181},
        {"lat": 18, "lon": 73, "speed_kmh": -1},
        {"lat": 18, "lon": 73, "speed_kmh": 10, "heading": 361},
    ):
        payload = {
            "ping_id": str(uuid4()),
            "timestamp": timestamp.isoformat(),
            "lat": 18,
            "lon": 73,
            "speed_kmh": 10,
        }
        payload.update(fields)
        with pytest.raises(ValidationError):
            IngestPingsRequest(trip_id=uuid4(), pings=[payload])


def test_naive_timestamp_is_rejected() -> None:
    with pytest.raises(ValidationError):
        EndTripRequest(trip_id=uuid4(), ended_at=datetime.now())


def test_trip_router_import_does_not_load_ml_dependencies() -> None:
    code = (
        "import sys;"
        "import app.api.v1.trips;"
        "assert 'pandas' not in sys.modules;"
        "assert 'app.ml.engine' not in sys.modules"
    )
    subprocess.run(
        [sys.executable, "-c", code],
        check=True,
        cwd=Path(__file__).resolve().parents[1],
    )


def test_ingest_rolls_back_when_commit_fails() -> None:
    timestamp = datetime.now(timezone.utc)
    trip_id = uuid4()
    request = IngestPingsRequest(
        trip_id=trip_id,
        pings=[{
            "ping_id": str(uuid4()),
            "timestamp": timestamp.isoformat(),
            "lat": 18.5204,
            "lon": 73.8567,
            "speed_kmh": 24.5,
        }],
    )
    trip = SimpleNamespace(
        trip_id=trip_id,
        anon_id="anon-test",
        started_at=timestamp - timedelta(minutes=1),
        status="active",
    )

    class FakeResult:
        def scalar_one_or_none(self) -> object:
            return trip

    class FakeSession:
        def __init__(self) -> None:
            self.execute_count = 0
            self.rollback_called = False
            self.commit_error = SQLAlchemyError("commit failed")
            self.rollback_error = SQLAlchemyError("rollback failed")

        async def execute(self, _statement: object) -> object:
            self.execute_count += 1
            if self.execute_count == 1:
                return FakeResult()
            return SimpleNamespace(rowcount=1)

        async def commit(self) -> None:
            raise self.commit_error

        async def rollback(self) -> None:
            self.rollback_called = True
            raise self.rollback_error

    session = FakeSession()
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

    with pytest.raises(SQLAlchemyError) as exc_info:
        asyncio.run(
            ingest_pings(
                request=request,
                http_request=http_request,
                device=SimpleNamespace(anon_id="anon-test"),
                session=session,
            )
        )

    assert exc_info.value is session.commit_error
    assert exc_info.value.__cause__ is session.rollback_error
    assert session.rollback_called


def test_first_and_last_200_metres_are_trimmed() -> None:
    start = datetime.now(timezone.utc)
    pings = [
        {"timestamp": start + timedelta(seconds=i * 10), "lat": 18.5 + i * 0.001,
         "lon": 73.85, "speed_kmh": 20}
        for i in range(6)
    ]
    trimmed = trim_trip_edges(pings, 200)
    assert pings[0] not in trimmed
    assert pings[-1] not in trimmed


def test_ml_payload_uses_contract_field_names_and_utc() -> None:
    timestamp = datetime(2026, 12, 14, 15, 30, tzinfo=timezone(timedelta(hours=5, minutes=30)))
    payload = build_ml_payload(
        "anon-test",
        str(uuid4()),
        "shared_auto",
        [{"timestamp": timestamp, "lat": 18.5, "lon": 73.85,
          "speed_kmh": 24.5, "heading": 180, "accuracy_m": 8,
          "passenger_load": "half", "event_type": None}],
    )
    assert set(payload[0]) == {
        "anon_id", "trip_id", "vehicle_type", "timestamp", "lat", "lon",
        "speed_kmh", "heading", "accuracy_m", "passenger_load",
        "road_segment_id", "free_flow_speed_kmh", "event_type",
    }
    assert payload[0]["timestamp"].endswith("+00:00")


def test_completed_trip_task_invokes_run_pipeline_with_synthetic_metadata(
    monkeypatch,
) -> None:
    start = datetime.now(timezone.utc)
    rows = [
        {
            "timestamp": start + timedelta(seconds=i * 10),
            "lat": 18.5 + i * 0.001,
            "lon": 73.85,
            "speed_kmh": 20,
            "heading": 180,
            "accuracy_m": 8,
            "passenger_load": None,
            "road_segment_id": None,
            "free_flow_speed_kmh": None,
            "event_type": None,
        }
        for i in range(6)
    ]
    captured = {}

    def fake_run_pipeline(pings, formal_stops=None, artifact_dir="artifacts",
                          train_model=True):
        captured["columns"] = set(pings.columns)
        captured["train_model"] = train_model
        captured["row_count"] = len(pings)
        return {
            "metadata": {
                "synthetic_prototype": True,
                "trip_count": 1,
            },
            "clean_pings": [{}] * 6,
            "stop_events": [],
            "stops": [],
            "routes": [],
            "trip_route_assignments": [],
            "demand_hourly": [],
            "congestion_segments": [],
            "anomalies": [],
            "gap_analysis": [],
            "insights": [],
            "forecast_training": {"status": "not_requested"},
        }

    monkeypatch.setattr(tasks, "run_pipeline", fake_run_pipeline)
    summary = tasks._execute_ml_pipeline(
        str(uuid4()),
        "anon-test",
        "shared_auto",
        rows,
    )

    assert captured["train_model"] is False
    assert captured["row_count"] > 0
    assert {"anon_id", "trip_id", "vehicle_type", "timestamp",
            "lat", "lon", "speed_kmh"} <= captured["columns"]
    assert summary["processing_status"] == "completed"
    assert summary["metadata"]["synthetic_prototype"] is True
    assert summary["output_collection_counts"]["clean_pings"] == 6
    assert summary["output_collection_counts"]["routes"] == 0


def test_completed_trip_task_skips_empty_trimmed_payload(monkeypatch) -> None:
    def unexpected_run_pipeline(*args, **kwargs):
        raise AssertionError("run_pipeline must not run")

    monkeypatch.setattr(tasks, "run_pipeline", unexpected_run_pipeline)
    summary = tasks._execute_ml_pipeline(
        str(uuid4()),
        "anon-test",
        "shared_auto",
        [],
    )

    assert summary["processing_status"] == "skipped"
    assert summary["ml_ping_count"] == 0
    assert summary["output_collection_counts"] == {}


def test_completed_trip_task_reports_pipeline_failure(monkeypatch, caplog) -> None:
    start = datetime.now(timezone.utc)
    rows = [
        {
            "timestamp": start + timedelta(seconds=i * 10),
            "lat": 18.5 + i * 0.001,
            "lon": 73.85,
            "speed_kmh": 20,
            "heading": None,
            "accuracy_m": None,
            "passenger_load": None,
            "road_segment_id": None,
            "free_flow_speed_kmh": None,
            "event_type": None,
        }
        for i in range(6)
    ]

    def failing_run_pipeline(*args, **kwargs):
        raise RuntimeError("pipeline test failure")

    monkeypatch.setattr(tasks, "run_pipeline", failing_run_pipeline)
    trip_id = str(uuid4())
    with pytest.raises(tasks.MLProcessingError) as exc_info:
        tasks._execute_ml_pipeline(
            trip_id,
            "anon-test",
            "shared_auto",
            rows,
        )

    assert exc_info.value.trip_id == trip_id
    assert exc_info.value.original_type == "RuntimeError"
    assert trip_id in caplog.text


def test_completed_trip_celery_retry_configuration() -> None:
    task = tasks.process_completed_trip

    assert task.max_retries == 3
    assert task.retry_backoff is True
    assert task.retry_backoff_max == 60
    assert task.retry_jitter is True
    assert tasks.MLProcessingError in task.autoretry_for


def test_completed_trip_retry_exhaustion_is_celery_failure(monkeypatch) -> None:
    async def failing_async_task(trip_id: str) -> dict:
        raise tasks.MLProcessingError(trip_id, RuntimeError("pipeline failed"))

    monkeypatch.setattr(tasks, "_process_completed_trip", failing_async_task)
    trip_id = str(uuid4())

    result = tasks.process_completed_trip.apply(args=[trip_id])

    assert result.failed()
    assert isinstance(result.result, RuntimeError)
    assert trip_id in str(result.result)
