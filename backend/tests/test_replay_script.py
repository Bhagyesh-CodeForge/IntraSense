"""Tests for replay path generation."""

from scripts.replay_trip import _sample_path, _vary_path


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
