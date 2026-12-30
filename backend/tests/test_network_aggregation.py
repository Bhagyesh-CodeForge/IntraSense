"""Tests for stable route IDs and network aggregation helpers."""

import asyncio

from app.core.tasks import _acquire_network_lock, _stable_route_rows


def test_stable_route_rows_reuses_previous_route_id() -> None:
    result = {
        "routes": [{
            "route_id": "R1",
            "route_cluster": 0,
            "trip_count": 5,
        }],
        "trip_route_assignments": [
            {"trip_id": "trip-1", "route_cluster": 0},
            {"trip_id": "trip-2", "route_cluster": 0},
        ],
        "clean_pings": [
            {"trip_id": "trip-1", "lat": 18.5200, "lon": 73.8500},
            {"trip_id": "trip-1", "lat": 18.5300, "lon": 73.8600},
            {"trip_id": "trip-2", "lat": 18.5201, "lon": 73.8501},
            {"trip_id": "trip-2", "lat": 18.5301, "lon": 73.8601},
        ],
    }
    previous = [{
        "route_id": "R42",
        "centerline": [[18.5200, 73.8500], [18.5300, 73.8600]],
    }]

    routes, assignments = _stable_route_rows(result, previous)

    assert routes[0]["route_id"] == "R42"
    assert assignments[0]["route_id"] == "R42"


def test_stable_route_rows_assigns_new_id_for_unmatched_cluster() -> None:
    result = {
        "routes": [{
            "route_id": "R1",
            "route_cluster": 0,
            "trip_count": 5,
        }],
        "trip_route_assignments": [{"trip_id": "trip-1", "route_cluster": 0}],
        "clean_pings": [
            {"trip_id": "trip-1", "lat": 18.6200, "lon": 73.9500},
            {"trip_id": "trip-1", "lat": 18.6300, "lon": 73.9600},
        ],
    }
    previous = [{
        "route_id": "R42",
        "centerline": [[18.5200, 73.8500], [18.5300, 73.8600]],
    }]

    routes, _ = _stable_route_rows(result, previous)

    assert routes[0]["route_id"] == "R43"


class FakeLockResult:
    def __init__(self, acquired: bool) -> None:
        self.acquired = acquired

    def scalar_one(self) -> bool:
        return self.acquired


class FakeLockSession:
    def __init__(self, outcomes: list[bool]) -> None:
        self.outcomes = outcomes
        self.calls = 0

    async def execute(self, _statement, _params):
        outcome = self.outcomes[self.calls]
        self.calls += 1
        return FakeLockResult(outcome)


def test_acquire_network_lock_retries_busy_lock(monkeypatch) -> None:
    sleeps: list[float] = []

    async def fake_sleep(delay: float) -> None:
        sleeps.append(delay)

    monkeypatch.setattr("app.core.tasks.asyncio.sleep", fake_sleep)
    session = FakeLockSession([False, False, True])

    acquired = asyncio.run(
        _acquire_network_lock(
            session,
            "test-lock",
            attempts=3,
            retry_delay_seconds=0.25,
        )
    )

    assert acquired is True
    assert session.calls == 3
    assert sleeps == [0.25, 0.25]


def test_acquire_network_lock_exhausts_retries() -> None:
    session = FakeLockSession([False, False])

    acquired = asyncio.run(
        _acquire_network_lock(
            session,
            "test-lock",
            attempts=2,
            retry_delay_seconds=0,
        )
    )

    assert acquired is False
    assert session.calls == 2
