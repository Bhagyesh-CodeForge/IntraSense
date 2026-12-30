"""Tests for the network aggregate read API."""

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

from fastapi import HTTPException

from app.api.v1.network import get_network_aggregate


class FakeResult:
    def __init__(self, row):
        self.row = row

    def scalar_one_or_none(self):
        return self.row


class FakeSession:
    def __init__(self, row):
        self.row = row

    async def execute(self, _statement):
        return FakeResult(self.row)


def test_network_aggregate_returns_persisted_row() -> None:
    row = SimpleNamespace(
        run_id=uuid4(),
        completed_trip_count=18,
        routes=[{"route_id": "R1", "centerline": []}],
        stops=[{"stop_candidate_id": "STOP-0001"}],
        trip_route_assignments=[],
        demand_hourly=[],
        congestion_segments=[],
        gap_analysis=[{"gap_flag": True}],
        insights=["route insight"],
        updated_at=datetime.now(timezone.utc),
    )

    result = asyncio.run(get_network_aggregate(FakeSession(row)))

    assert result["completed_trip_count"] == 18
    assert result["routes"][0]["route_id"] == "R1"
    assert result["stops"][0]["stop_candidate_id"] == "STOP-0001"
    assert result["gap_analysis"][0]["gap_flag"] is True
    assert result["insights"] == ["route insight"]


def test_network_aggregate_returns_404_when_missing() -> None:
    try:
        asyncio.run(get_network_aggregate(FakeSession(None)))
    except HTTPException as error:
        assert error.status_code == 404
    else:
        raise AssertionError("Missing aggregate should return 404")
