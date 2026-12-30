"""Tests for replay path generation."""

from scripts.replay_trip import (
    _build_pings,
    _load_corridors,
    _past_started_at,
    _sample_path,
    _vary_path,
)


def test_vary_path_creates_distinct_trips_without_changing_endpoints() -> None:
    path = [(18.52, 73.85), (18.53, 73.86), (18.54, 73.87)]

    first = _vary_path(path, 0, 42)
    second = _vary_path(path, 1, 42)

    assert first != second
    assert first[0] == path[0]
    assert first[-1] == path[-1]
    assert second[0] == path[0]
    assert second[-1] == path[-1]


def test_sample_path_returns_requested_count_and_endpoints() -> None:
    path = [(18.52, 73.85), (18.53, 73.86), (18.54, 73.87)]

    sampled = _sample_path(path, 10)

    assert len(sampled) == 10
    assert sampled[0] == path[0]
    assert sampled[-1] == path[-1]


def test_build_pings_has_two_minute_stops_and_events() -> None:
    from datetime import datetime, timezone

    sampled = [(18.52, 73.85), (18.53, 73.86), (18.54, 73.87)]
    pings = _build_pings(sampled, datetime.now(timezone.utc), 5, True)
    stop_pings = [ping for ping in pings if ping["speed_kmh"] == 0]
    events = [
        ping["event_type"]
        for ping in pings
        if ping.get("event_type")
    ]

    assert len(stop_pings) == 62
    assert events == ["pickup", "dropoff", "pickup", "dropoff"]


def test_load_corridors_requires_three_or_more() -> None:
    import json
    from pathlib import Path
    from tempfile import TemporaryDirectory

    with TemporaryDirectory() as directory:
        file = Path(directory) / "corridors.json"
        file.write_text(json.dumps({"corridors": [
            {"name": "A", "path": [[1, 2], [3, 4]]},
            {"name": "B", "path": [[1, 2], [3, 4]]},
        ]}), encoding="utf-8")
        try:
            _load_corridors(str(file))
        except ValueError:
            pass
        else:
            raise AssertionError("Two corridors should be rejected")


def test_past_started_at_moves_future_hour_to_previous_day() -> None:
    from datetime import datetime, timezone

    now = datetime(2026, 12, 30, 5, 58, tzinfo=timezone.utc)
    started_at = _past_started_at(now, 0, 8, 0)

    assert started_at == datetime(2026, 12, 29, 8, 0, tzinfo=timezone.utc)
