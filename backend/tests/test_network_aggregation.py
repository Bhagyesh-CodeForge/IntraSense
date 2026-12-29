"""Tests for stable route IDs and network aggregation helpers."""

from app.core.tasks import _stable_route_rows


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
