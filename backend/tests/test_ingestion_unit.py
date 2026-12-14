"""Unit tests for validation and the ML privacy boundary."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.api.v1.schemas import EndTripRequest, IngestPingsRequest, StartTripRequest
from app.ml.adapter import build_ml_payload, trim_trip_edges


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
