"""Unit tests for validation and the ML privacy boundary."""

import asyncio
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
import pandas as pd
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from starlette.requests import Request

import app.api.v1.trips as trips
import app.api.v1.ml as ml_api
import app.ml.engine as engine
from app.api.v1.trips import ingest_pings
from app.api.v1.schemas import EndTripRequest, IngestPingsRequest, StartTripRequest
from app.ml.engine import congestion_analysis, estimate_demand, run_pipeline
from app.ml.adapter import build_ml_payload, build_per_trip_payload, trim_trip_edges
import app.core.tasks as tasks


def _http_request() -> Request:
    return Request({
        "type": "http",
        "method": "POST",
        "path": "/api/v1/trips/end",
        "headers": [],
        "client": ("127.0.0.1", 1234),
        "scheme": "http",
        "server": ("test", 80),
        "query_string": b"",
    })


class FakeTripResult:
    def __init__(self, trip: object) -> None:
        self.trip = trip

    def scalar_one_or_none(self) -> object:
        return self.trip


class FakeUpdateResult:
    def __init__(self, rowcount: int) -> None:
        self.rowcount = rowcount


class FakeTripSession:
    def __init__(
        self,
        trip: object,
        *,
        claim_rowcount: int = 1,
        commit_errors: list[Exception | None] | None = None,
        execute_errors: list[Exception | None] | None = None,
    ) -> None:
        self.trip = trip
        self.claim_rowcount = claim_rowcount
        self.commit_errors = commit_errors or []
        self.execute_errors = execute_errors or []
        self.commit_count = 0
        self.rollback_count = 0
        self.statement = None
        self.statements = []
        self.committed_states = []
        self.update_rowcounts = []
        self.database_status = trip.processing_status
        self.execute_count = 0

    async def execute(self, statement: object) -> FakeTripResult:
        execute_index = self.execute_count
        self.execute_count += 1
        if execute_index < len(self.execute_errors):
            error = self.execute_errors[execute_index]
            if error is not None:
                raise error
        self.statement = statement
        self.statements.append(statement)
        if getattr(statement, "is_update", False):
            rowcount = (
                self.update_rowcounts.pop(0)
                if self.update_rowcounts
                else self.claim_rowcount
            )
            return FakeUpdateResult(rowcount)
        return FakeTripResult(self.trip)

    async def commit(self) -> None:
        self.committed_states.append(
            (self.trip.status, self.trip.processing_status)
        )
        commit_index = self.commit_count
        self.commit_count += 1
        if commit_index < len(self.commit_errors):
            error = self.commit_errors[commit_index]
            if error is not None:
                raise error

    async def rollback(self) -> None:
        self.rollback_count += 1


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


def test_trip_end_enqueues_after_committing_completion(monkeypatch) -> None:
    trip_id = uuid4()
    started_at = datetime.now(timezone.utc)
    trip = SimpleNamespace(
        trip_id=trip_id,
        anon_id="anon-test",
        started_at=started_at,
        ended_at=None,
        status="active",
        processing_status="not_required",
    )
    session = FakeTripSession(trip)
    enqueued = []

    def fake_delay(trip_arg: str) -> None:
        assert session.commit_count == 2
        assert session.committed_states[0] == ("completed", "pending")
        assert trip.processing_status == "enqueueing"
        enqueued.append(trip_arg)

    monkeypatch.setattr(
        trips,
        "process_completed_trip",
        SimpleNamespace(delay=fake_delay),
    )

    result = asyncio.run(
        trips.end_trip(
            request=EndTripRequest(
                trip_id=trip_id,
                ended_at=(started_at + timedelta(minutes=1)).isoformat(),
            ),
            http_request=_http_request(),
            device=SimpleNamespace(anon_id="anon-test"),
            session=session,
        )
    )

    assert result["processing_status"] == "queued"
    assert trip.status == "completed"
    assert trip.processing_status == "queued"
    assert session.commit_count == 3
    assert session.rollback_count == 0
    assert enqueued == [str(trip_id)]
    assert session.statements[0]._for_update_arg is not None


def test_trip_end_keeps_completion_when_enqueue_fails(monkeypatch) -> None:
    trip_id = uuid4()
    started_at = datetime.now(timezone.utc)
    trip = SimpleNamespace(
        trip_id=trip_id,
        anon_id="anon-test",
        started_at=started_at,
        ended_at=None,
        status="active",
        processing_status="not_required",
    )
    session = FakeTripSession(trip)

    def failing_delay(_trip_arg: str) -> None:
        raise RuntimeError("broker unavailable")

    monkeypatch.setattr(
        trips,
        "process_completed_trip",
        SimpleNamespace(delay=failing_delay),
    )

    with pytest.raises(RuntimeError, match="broker unavailable"):
        asyncio.run(
            trips.end_trip(
                request=EndTripRequest(
                    trip_id=trip_id,
                    ended_at=(started_at + timedelta(minutes=1)).isoformat(),
                ),
                http_request=_http_request(),
                device=SimpleNamespace(anon_id="anon-test"),
                session=session,
            )
        )

    assert trip.status == "completed"
    assert trip.processing_status == "pending"
    assert session.commit_count == 3
    assert session.rollback_count == 0


def test_trip_end_initial_completion_commit_failure_prevents_enqueue(
    monkeypatch,
) -> None:
    trip_id = uuid4()
    started_at = datetime.now(timezone.utc)
    trip = SimpleNamespace(
        trip_id=trip_id,
        anon_id="anon-test",
        started_at=started_at,
        ended_at=None,
        status="active",
        processing_status="not_required",
    )
    session = FakeTripSession(
        trip,
        commit_errors=[SQLAlchemyError("completion commit failed")],
    )

    def unexpected_delay(_trip_arg: str) -> None:
        raise AssertionError("enqueue must not run")

    monkeypatch.setattr(
        trips,
        "process_completed_trip",
        SimpleNamespace(delay=unexpected_delay),
    )

    with pytest.raises(SQLAlchemyError, match="completion commit failed"):
        asyncio.run(
            trips.end_trip(
                request=EndTripRequest(
                    trip_id=trip_id,
                    ended_at=(started_at + timedelta(minutes=1)).isoformat(),
                ),
                http_request=_http_request(),
                device=SimpleNamespace(anon_id="anon-test"),
                session=session,
            )
        )

    assert trip.status == "completed"
    assert trip.processing_status == "pending"
    assert session.commit_count == 1


def test_trip_end_retries_pending_processing(monkeypatch) -> None:
    trip_id = uuid4()
    started_at = datetime.now(timezone.utc)
    trip = SimpleNamespace(
        trip_id=trip_id,
        anon_id="anon-test",
        started_at=started_at,
        ended_at=started_at + timedelta(minutes=1),
        status="completed",
        processing_status="pending",
    )
    session = FakeTripSession(trip)
    enqueued = []

    def fake_delay(trip_arg: str) -> None:
        enqueued.append(trip_arg)

    monkeypatch.setattr(
        trips,
        "process_completed_trip",
        SimpleNamespace(delay=fake_delay),
    )

    result = asyncio.run(
        trips.end_trip(
            request=EndTripRequest(
                trip_id=trip_id,
                ended_at=trip.ended_at.isoformat(),
            ),
            http_request=_http_request(),
            device=SimpleNamespace(anon_id="anon-test"),
            session=session,
        )
    )

    assert result["processing_status"] == "queued"
    assert trip.processing_status == "queued"
    assert session.commit_count == 2
    assert enqueued == [str(trip_id)]


def test_trip_end_does_not_reenqueue_queued_processing(monkeypatch) -> None:
    trip_id = uuid4()
    started_at = datetime.now(timezone.utc)
    trip = SimpleNamespace(
        trip_id=trip_id,
        anon_id="anon-test",
        started_at=started_at,
        ended_at=started_at + timedelta(minutes=1),
        status="completed",
        processing_status="queued",
    )
    session = FakeTripSession(trip)

    def unexpected_delay(_trip_arg: str) -> None:
        raise AssertionError("queued processing must not be enqueued again")

    monkeypatch.setattr(
        trips,
        "process_completed_trip",
        SimpleNamespace(delay=unexpected_delay),
    )

    result = asyncio.run(
        trips.end_trip(
            request=EndTripRequest(
                trip_id=trip_id,
                ended_at=trip.ended_at.isoformat(),
            ),
            http_request=_http_request(),
            device=SimpleNamespace(anon_id="anon-test"),
            session=session,
        )
    )

    assert result["processing_status"] == "already_queued"
    assert session.commit_count == 0


def test_worker_completion_is_not_overwritten_with_queued(monkeypatch) -> None:
    trip_id = uuid4()
    started_at = datetime.now(timezone.utc)
    trip = SimpleNamespace(
        trip_id=trip_id,
        anon_id="anon-test",
        started_at=started_at,
        ended_at=started_at + timedelta(minutes=1),
        status="completed",
        processing_status="pending",
    )
    session = FakeTripSession(trip)
    session.update_rowcounts = [1, 0]

    def worker_delay(_trip_arg: str) -> None:
        session.database_status = "completed"

    monkeypatch.setattr(
        trips,
        "process_completed_trip",
        SimpleNamespace(delay=worker_delay),
    )

    result = asyncio.run(
        trips.end_trip(
            request=EndTripRequest(
                trip_id=trip_id,
                ended_at=trip.ended_at.isoformat(),
            ),
            http_request=_http_request(),
            device=SimpleNamespace(anon_id="anon-test"),
            session=session,
        )
    )

    assert result["processing_status"] == "already_queued"
    assert session.database_status == "completed"
    assert session.commit_count == 2


def test_worker_completion_is_not_overwritten_by_failed_queued_commit(
    monkeypatch,
) -> None:
    trip_id = uuid4()
    started_at = datetime.now(timezone.utc)
    trip = SimpleNamespace(
        trip_id=trip_id,
        anon_id="anon-test",
        started_at=started_at,
        ended_at=started_at + timedelta(minutes=1),
        status="completed",
        processing_status="pending",
    )
    session = FakeTripSession(
        trip,
        commit_errors=[None, SQLAlchemyError("queued commit failed")],
    )
    session.update_rowcounts = [1, 1, 0]

    def worker_delay(_trip_arg: str) -> None:
        session.database_status = "completed"

    monkeypatch.setattr(
        trips,
        "process_completed_trip",
        SimpleNamespace(delay=worker_delay),
    )

    with pytest.raises(SQLAlchemyError, match="queued commit failed"):
        asyncio.run(
            trips.end_trip(
                request=EndTripRequest(
                    trip_id=trip_id,
                    ended_at=trip.ended_at.isoformat(),
                ),
                http_request=_http_request(),
                device=SimpleNamespace(anon_id="anon-test"),
                session=session,
            )
        )

    assert session.database_status == "completed"
    assert session.commit_count == 3
    assert session.rollback_count == 1


def test_failed_queued_commit_remains_primary_when_recovery_fails(
    monkeypatch,
) -> None:
    trip_id = uuid4()
    started_at = datetime.now(timezone.utc)
    trip = SimpleNamespace(
        trip_id=trip_id,
        anon_id="anon-test",
        started_at=started_at,
        ended_at=started_at + timedelta(minutes=1),
        status="completed",
        processing_status="pending",
    )
    recovery_error = SQLAlchemyError("recovery failed")
    session = FakeTripSession(
        trip,
        commit_errors=[None, SQLAlchemyError("queued commit failed")],
        execute_errors=[None, None, None, recovery_error],
    )
    session.update_rowcounts = [1, 1]

    monkeypatch.setattr(
        trips,
        "process_completed_trip",
        SimpleNamespace(delay=lambda _trip_arg: None),
    )

    with pytest.raises(SQLAlchemyError) as exc_info:
        asyncio.run(
            trips.end_trip(
                request=EndTripRequest(
                    trip_id=trip_id,
                    ended_at=trip.ended_at.isoformat(),
                ),
                http_request=_http_request(),
                device=SimpleNamespace(anon_id="anon-test"),
                session=session,
            )
        )

    assert str(exc_info.value) == "queued commit failed"
    assert exc_info.value.__cause__ is recovery_error
    assert session.rollback_count == 2


def test_trip_end_does_not_reenqueue_when_concurrent_claim_lost(
    monkeypatch,
) -> None:
    trip_id = uuid4()
    started_at = datetime.now(timezone.utc)
    trip = SimpleNamespace(
        trip_id=trip_id,
        anon_id="anon-test",
        started_at=started_at,
        ended_at=started_at + timedelta(minutes=1),
        status="completed",
        processing_status="pending",
    )
    session = FakeTripSession(trip, claim_rowcount=0)

    def unexpected_delay(_trip_arg: str) -> None:
        raise AssertionError("the concurrent claim winner must enqueue")

    monkeypatch.setattr(
        trips,
        "process_completed_trip",
        SimpleNamespace(delay=unexpected_delay),
    )

    result = asyncio.run(
        trips.end_trip(
            request=EndTripRequest(
                trip_id=trip_id,
                ended_at=trip.ended_at.isoformat(),
            ),
            http_request=_http_request(),
            device=SimpleNamespace(anon_id="anon-test"),
            session=session,
        )
    )

    assert result["processing_status"] == "already_queued"
    assert session.commit_count == 0
    assert session.rollback_count == 1


def test_first_and_last_200_metres_are_trimmed() -> None:
    start = datetime.now(timezone.utc)
    pings = [
        {"timestamp": start + timedelta(seconds=i * 10), "lat": 18.5 + i * 0.001,
         "lon": 73.85, "speed_kmh": 20}
        for i in range(6)
    ]
    trimmed = trim_trip_edges(pings, 200)
    assert trimmed == pings[2:4]


def test_short_trip_does_not_return_untrimmed_endpoints() -> None:
    start = datetime.now(timezone.utc)
    pings = [
        {"timestamp": start + timedelta(seconds=i * 10), "lat": 18.5 + i * 0.0001,
         "lon": 73.85, "speed_kmh": 20}
        for i in range(3)
    ]

    assert trim_trip_edges(pings, 200) == []


def test_one_retained_ping_is_not_processed() -> None:
    start = datetime.now(timezone.utc)
    pings = [
        {"timestamp": start + timedelta(seconds=i * 10), "lat": 18.5 + i * 0.0018,
         "lon": 73.85, "speed_kmh": 20}
        for i in range(3)
    ]

    assert trim_trip_edges(pings, 200) == []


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
    }
    assert payload[0]["timestamp"].endswith("+00:00")


def test_ml_payload_preserves_valid_optional_values() -> None:
    timestamp = datetime.now(timezone.utc)
    payload = build_ml_payload(
        "anon-test",
        str(uuid4()),
        "shared_auto",
        [{
            "timestamp": timestamp,
            "lat": 18.5,
            "lon": 73.85,
            "speed_kmh": 24.5,
            "heading": 180,
            "accuracy_m": 8,
            "passenger_load": "half",
            "road_segment_id": "SEG-1",
            "free_flow_speed_kmh": 35,
            "event_type": "pickup",
        }],
    )

    assert payload[0]["heading"] == 180
    assert payload[0]["accuracy_m"] == 8
    assert payload[0]["passenger_load"] == "half"
    assert payload[0]["road_segment_id"] == "SEG-1"
    assert payload[0]["free_flow_speed_kmh"] == 35
    assert payload[0]["event_type"] == "pickup"


def test_per_trip_payload_converts_units_and_preserves_uuid() -> None:
    timestamp = datetime.now(timezone.utc)
    trip_id = uuid4()
    payload = build_per_trip_payload(
        str(trip_id),
        [{
            "timestamp": timestamp,
            "lat": 18.5,
            "lon": 73.85,
            "speed_kmh": 36,
            "accuracy_m": 8,
            "passenger_load": "full",
        }],
    )

    assert payload == [{
        "trip_id": str(trip_id),
        "ts": timestamp.isoformat(),
        "lat": 18.5,
        "lon": 73.85,
        "speed": 10,
        "accuracy": 8,
        "occupancy": 2,
    }]


def test_per_trip_payload_handles_timezone_and_nullable_fields() -> None:
    timestamp = datetime(
        2026,
        12,
        14,
        15,
        30,
        tzinfo=timezone(timedelta(hours=5, minutes=30)),
    )
    payload = build_per_trip_payload(
        str(uuid4()),
        [{
            "timestamp": timestamp,
            "lat": 18.5,
            "lon": 73.85,
            "speed_kmh": 36,
            "accuracy_m": None,
            "passenger_load": None,
        }],
    )

    assert payload[0]["ts"].endswith("+00:00")
    assert "accuracy" not in payload[0]
    assert "occupancy" not in payload[0]


def test_per_trip_pipeline_processes_sufficient_trajectory() -> None:
    start = datetime.now(timezone.utc)
    pings = build_per_trip_payload(
        str(uuid4()),
        [
            {
                "timestamp": start + timedelta(seconds=i * 5),
                "lat": 18.5 + i * 0.0002,
                "lon": 73.85,
                "speed_kmh": 36,
                "accuracy_m": 8,
                "passenger_load": "half",
            }
            for i in range(80)
        ],
    )

    result = tasks.run_per_trip_pipeline(
        pd.DataFrame(pings),
        "shared_auto",
        "real",
    )

    assert result["status"] == "ok"
    assert result["provenance"] == "real"
    assert len(result["outputs"]["path"]) == 1
    assert result["outputs"]["path"][0]["n_pings"] >= 10


def test_per_trip_pipeline_skips_insufficient_trajectory() -> None:
    start = datetime.now(timezone.utc)
    pings = build_per_trip_payload(
        str(uuid4()),
        [
            {
                "timestamp": start + timedelta(seconds=i * 5),
                "lat": 18.5 + i * 0.0002,
                "lon": 73.85,
                "speed_kmh": 36,
                "accuracy_m": 8,
            }
            for i in range(3)
        ],
    )

    result = tasks.run_per_trip_pipeline(
        pd.DataFrame(pings),
        "shared_auto",
        "synthetic",
    )

    assert result == {"status": "skipped", "provenance": "synthetic"}


def test_payload_without_road_segment_uses_engine_fallback() -> None:
    payload = build_ml_payload(
        "anon-test",
        str(uuid4()),
        "shared_auto",
        [{
            "timestamp": datetime.now(timezone.utc),
            "lat": 18.5,
            "lon": 73.85,
            "speed_kmh": 24.5,
            "road_segment_id": None,
            "free_flow_speed_kmh": None,
        }],
    )

    assert "road_segment_id" not in payload[0]
    assert "free_flow_speed_kmh" not in payload[0]
    congestion = congestion_analysis(pd.DataFrame(payload))
    assert congestion["road_segment_id"].notna().all()


def test_demand_distinguishes_labels_from_dwell_proxy() -> None:
    timestamp = datetime.now(timezone.utc)
    clean = pd.DataFrame([{
        "lat": 18.5,
        "lon": 73.85,
        "timestamp": timestamp,
        "event_type": "pickup",
        "vehicle_type": "shared_auto",
    }])
    stop_events = pd.DataFrame([{
        "lat": 18.5,
        "lon": 73.85,
        "arrival_time": timestamp.isoformat(),
        "vehicle_type": "shared_auto",
    }])

    labelled = estimate_demand(clean, stop_events)
    assert set(labelled["event_kind"]) == {"pickup"}

    clean["event_type"] = None
    proxy = estimate_demand(clean, stop_events)
    assert set(proxy["event_kind"]) == {"dwell_proxy"}

    clean["event_type"] = "unsupported"
    unsupported = estimate_demand(clean, stop_events)
    assert set(unsupported["event_kind"]) == {"dwell_proxy"}


def test_pipeline_metadata_identifies_mixed_demand(monkeypatch) -> None:
    timestamp = datetime.now(timezone.utc)
    pings = pd.DataFrame([
        {
            "anon_id": "anon-test",
            "trip_id": "trip-test",
            "vehicle_type": "shared_auto",
            "timestamp": timestamp,
            "lat": 18.5,
            "lon": 73.85,
            "speed_kmh": 20,
        }
    ])
    mixed_demand = pd.DataFrame([
        {
            "hour": timestamp.isoformat(),
            "grid_lat": 18.5,
            "grid_lon": 73.85,
            "event_kind": "pickup",
            "vehicle_type": "shared_auto",
            "event_count": 1,
        },
        {
            "hour": timestamp.isoformat(),
            "grid_lat": 18.5,
            "grid_lon": 73.85,
            "event_kind": "dwell_proxy",
            "vehicle_type": "shared_auto",
            "event_count": 1,
        },
    ])

    monkeypatch.setattr(engine, "estimate_demand", lambda *_args: mixed_demand)
    result = run_pipeline(pings, train_model=False)

    assert result["metadata"]["demand_estimation"] == "mixed"
    assert "pickup/dropoff labels" in result["metadata"]["demand_semantics"]
    assert "estimated stop activity" in result["metadata"]["demand_semantics"]


def test_pipeline_metadata_distinguishes_provenance_and_demand_proxy() -> None:
    start = datetime.now(timezone.utc)
    pings = pd.DataFrame([
        {
            "anon_id": "anon-test",
            "trip_id": "trip-test",
            "vehicle_type": "shared_auto",
            "timestamp": start + timedelta(seconds=i * 10),
            "lat": 18.5,
            "lon": 73.85,
            "speed_kmh": 0,
        }
        for i in range(14)
    ])

    synthetic = run_pipeline(pings, train_model=False)
    real_gps = run_pipeline(pings, train_model=False, provenance="real")

    assert synthetic["metadata"]["synthetic_prototype"] is True
    assert synthetic["metadata"]["input_provenance"] == "synthetic"
    assert real_gps["metadata"]["synthetic_prototype"] is False
    assert real_gps["metadata"]["input_provenance"] == "real"
    assert real_gps["metadata"]["algorithm_type"] == "prototype"
    assert real_gps["metadata"]["demand_estimation"] == "dwell_proxy"
    assert "estimated stop activity" in real_gps["metadata"]["demand_semantics"]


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
                          train_model=True, provenance="synthetic"):
        captured["columns"] = set(pings.columns)
        captured["train_model"] = train_model
        captured["row_count"] = len(pings)
        captured["provenance"] = provenance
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

    def fake_per_trip_pipeline(pings, vehicle_type, provenance):
        captured["per_trip_row_count"] = len(pings)
        captured["per_trip_speed"] = pings.iloc[0]["speed"]
        captured["per_trip_provenance"] = provenance
        return {"status": "skipped", "provenance": provenance}

    monkeypatch.setattr(tasks, "run_pipeline", fake_run_pipeline)
    monkeypatch.setattr(tasks, "run_per_trip_pipeline", fake_per_trip_pipeline)
    summary = tasks._execute_ml_pipeline(
        str(uuid4()),
        "anon-test",
        "shared_auto",
        rows,
    )

    assert captured["train_model"] is False
    assert captured["row_count"] > 0
    assert captured["row_count"] == 2
    assert captured["provenance"] == "synthetic"
    assert captured["per_trip_row_count"] == len(rows)
    assert captured["per_trip_speed"] == 20 / 3.6
    assert captured["per_trip_provenance"] == "synthetic"
    assert {"anon_id", "trip_id", "vehicle_type", "timestamp",
            "lat", "lon", "speed_kmh"} <= captured["columns"]
    assert summary["processing_status"] == "completed"
    assert summary["metadata"]["synthetic_prototype"] is True
    assert summary["output_collection_counts"]["clean_pings"] == 6
    assert summary["output_collection_counts"]["routes"] == 0
    assert summary["per_trip_processing_status"] == "skipped"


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


def test_existing_pipeline_skip_does_not_suppress_per_trip_output(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.ml.adapter.trim_trip_edges",
        lambda *_args: [],
    )

    def fake_per_trip_pipeline(pings, vehicle_type, provenance):
        assert len(pings) == 1
        return {
            "status": "ok",
            "provenance": provenance,
            "outputs": {
                "path": [{"n_pings": 10}],
                "events": [],
                "harsh": [],
                "cells": [{"segment_id": "892..."}],
            },
        }

    monkeypatch.setattr(tasks, "run_per_trip_pipeline", fake_per_trip_pipeline)
    summary = tasks._execute_ml_pipeline(
        str(uuid4()),
        "anon-test",
        "shared_auto",
        [{
            "timestamp": datetime.now(timezone.utc),
            "lat": 18.5,
            "lon": 73.85,
            "speed_kmh": 20,
        }],
    )

    assert summary["processing_status"] == "skipped"
    assert summary["per_trip_processing_status"] == "ok"
    assert summary["per_trip_output"]["cells"][0]["segment_id"] == "892..."


def test_completed_trip_task_skips_short_trip(monkeypatch) -> None:
    def unexpected_run_pipeline(*args, **kwargs):
        raise AssertionError("run_pipeline must not run")

    monkeypatch.setattr(tasks, "run_pipeline", unexpected_run_pipeline)
    start = datetime.now(timezone.utc)
    summary = tasks._execute_ml_pipeline(
        str(uuid4()),
        "anon-test",
        "shared_auto",
        [
            {
                "timestamp": start + timedelta(seconds=i * 10),
                "lat": 18.5 + i * 0.0001,
                "lon": 73.85,
                "speed_kmh": 20,
            }
            for i in range(3)
        ],
    )

    assert summary["processing_status"] == "skipped"
    assert summary["reason"] == "insufficient_ping_data_after_privacy_trimming"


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


def test_authenticated_owner_can_retrieve_ml_trip_output() -> None:
    trip_id = uuid4()
    processed_at = datetime.now(timezone.utc)

    class FakeResult:
        def one_or_none(self) -> tuple:
            return (
                SimpleNamespace(
                    trip_id=trip_id,
                    processed_at=processed_at,
                    path=[{"n_pings": 10}],
                    stop_events=[],
                    harsh_events=[],
                    spatiotemporal_cells=[],
                ),
                "real",
            )

    class FakeSession:
        async def execute(self, _statement):
            return FakeResult()

    result = asyncio.run(
        ml_api.get_ml_trip_output(
            trip_id,
            SimpleNamespace(anon_id="anon-owner"),
            FakeSession(),
        )
    )

    assert result == {
        "trip_id": str(trip_id),
        "provenance": "real",
        "processed_at": processed_at.isoformat(),
        "path": [{"n_pings": 10}],
        "stop_events": [],
        "harsh_events": [],
        "spatiotemporal_cells": [],
    }


def test_missing_ml_trip_output_returns_404() -> None:
    class FakeResult:
        def one_or_none(self):
            return None

    class FakeSession:
        async def execute(self, _statement):
            return FakeResult()

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(
            ml_api.get_ml_trip_output(
                uuid4(),
                SimpleNamespace(anon_id="anon-owner"),
                FakeSession(),
            )
        )

    assert exc_info.value.status_code == 404


def test_other_device_cannot_retrieve_ml_trip_output() -> None:
    class FakeResult:
        def one_or_none(self):
            return None

    class FakeSession:
        async def execute(self, statement):
            params = statement.compile().params
            assert params["anon_id_1"] == "anon-other"
            return FakeResult()

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(
            ml_api.get_ml_trip_output(
                uuid4(),
                SimpleNamespace(anon_id="anon-other"),
                FakeSession(),
            )
        )

    assert exc_info.value.status_code == 404


def test_persist_ml_trip_output_adds_uuid_keyed_record(monkeypatch) -> None:
    trip_id = uuid4()
    added = []

    class FakeScalarResult:
        def scalar_one_or_none(self):
            return None

    class FakeSession:
        async def execute(self, _statement):
            return FakeScalarResult()

        def add(self, value) -> None:
            added.append(value)

        async def commit(self) -> None:
            return None

    session = FakeSession()

    class FakeSessionContext:
        async def __aenter__(self) -> FakeSession:
            return session

        async def __aexit__(self, *_args: object) -> None:
            return None

    monkeypatch.setattr(tasks, "SessionFactory", lambda: FakeSessionContext())
    asyncio.run(
        tasks._persist_ml_trip_output(
            str(trip_id),
            {
                "path": [{"n_pings": 10}],
                "events": [],
                "harsh": [],
                "cells": [],
            },
        )
    )

    assert len(added) == 1
    assert added[0].trip_id == trip_id
    assert added[0].path == [{"n_pings": 10}]


def test_persist_ml_trip_output_updates_existing_record(monkeypatch) -> None:
    trip_id = uuid4()
    existing = SimpleNamespace(
        path=[{"n_pings": 1}],
        stop_events=[],
        harsh_events=[],
        spatiotemporal_cells=[],
    )

    class FakeScalarResult:
        def scalar_one_or_none(self):
            return existing

    class FakeSession:
        async def execute(self, _statement):
            return FakeScalarResult()

        async def commit(self) -> None:
            return None

    session = FakeSession()

    class FakeSessionContext:
        async def __aenter__(self) -> FakeSession:
            return session

        async def __aexit__(self, *_args: object) -> None:
            return None

    monkeypatch.setattr(tasks, "SessionFactory", lambda: FakeSessionContext())
    asyncio.run(
        tasks._persist_ml_trip_output(
            str(trip_id),
            {
                "path": [{"n_pings": 10}],
                "events": [{"kind": "stop"}],
                "harsh": [{"kind": "harsh_brake"}],
                "cells": [{"segment_id": "892..."}],
            },
        )
    )

    assert existing.path == [{"n_pings": 10}]
    assert existing.stop_events == [{"kind": "stop"}]
    assert existing.harsh_events == [{"kind": "harsh_brake"}]
    assert existing.spatiotemporal_cells == [{"segment_id": "892..."}]


def test_completed_trip_celery_retry_configuration() -> None:
    task = tasks.process_completed_trip

    assert task.name == "intrasense.process_completed_trip"
    assert task.max_retries == 3
    assert task.retry_backoff is True
    assert task.retry_backoff_max == 60
    assert task.retry_jitter is True
    assert tasks.MLProcessingError in task.autoretry_for


def test_completed_trip_task_marks_processing_completed(monkeypatch) -> None:
    trip = SimpleNamespace(
        trip_id=uuid4(),
        status="completed",
        processing_status="queued",
    )
    session = FakeTripSession(trip)

    class FakeSessionContext:
        async def __aenter__(self) -> FakeTripSession:
            return session

        async def __aexit__(self, *_args: object) -> None:
            return None

    monkeypatch.setattr(
        tasks,
        "SessionFactory",
        lambda: FakeSessionContext(),
    )

    asyncio.run(tasks._mark_trip_processing_completed(str(trip.trip_id)))

    assert trip.processing_status == "completed"
    assert session.commit_count == 1


def test_completed_trip_retry_exhaustion_is_celery_failure(monkeypatch) -> None:
    async def failing_async_task(trip_id: str) -> dict:
        raise tasks.MLProcessingError(trip_id, RuntimeError("pipeline failed"))

    monkeypatch.setattr(tasks, "_process_completed_trip", failing_async_task)
    trip_id = str(uuid4())

    result = tasks.process_completed_trip.apply(args=[trip_id])

    assert result.failed()
    assert isinstance(result.result, RuntimeError)
    assert trip_id in str(result.result)


def test_completed_trip_two_consecutive_tasks_dispose_engine(monkeypatch) -> None:
    processed: list[str] = []
    disposed: list[str] = []

    async def fake_process(trip_id: str) -> dict:
        processed.append(trip_id)
        return {"trip_id": trip_id, "processing_status": "completed"}

    async def fake_dispose() -> None:
        disposed.append("disposed")

    monkeypatch.setattr(tasks, "_process_completed_trip", fake_process)
    monkeypatch.setattr(tasks, "engine", SimpleNamespace(dispose=fake_dispose))

    first = tasks.process_completed_trip.run("trip-1")
    second = tasks.process_completed_trip.run("trip-2")

    assert first["trip_id"] == "trip-1"
    assert second["trip_id"] == "trip-2"
    assert processed == ["trip-1", "trip-2"]
    assert disposed == ["disposed", "disposed"]
