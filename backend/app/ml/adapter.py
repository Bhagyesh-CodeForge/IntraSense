"""Prepare completed-trip data for the external ML package."""

import math
import json
from datetime import timezone
from typing import Iterable


def _distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_radius_m = 6_371_000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    delta_phi = phi2 - phi1
    delta_lambda = math.radians(lon2 - lon1)
    a = (
        math.sin(delta_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2) ** 2
    )
    return 2 * earth_radius_m * math.asin(min(1.0, math.sqrt(a)))


def trim_trip_edges(
    pings: list[dict],
    trim_distance_m: float = 200.0,
) -> list[dict]:
    """Remove the first and last 200 metres of an ordered trajectory.

    A trajectory that cannot reach the trim distance from both ends is too
    short to retain a useful middle section and returns an empty list.
    """
    ordered = sorted(pings, key=lambda ping: ping["timestamp"])
    if len(ordered) < 2:
        return []

    start_index = None
    cumulative = 0.0
    for index in range(1, len(ordered)):
        cumulative += _distance_m(
            ordered[index - 1]["lat"],
            ordered[index - 1]["lon"],
            ordered[index]["lat"],
            ordered[index]["lon"],
        )
        if cumulative >= trim_distance_m:
            start_index = index
            break

    end_index = None
    cumulative = 0.0
    for index in range(len(ordered) - 1, 0, -1):
        cumulative += _distance_m(
            ordered[index]["lat"],
            ordered[index]["lon"],
            ordered[index - 1]["lat"],
            ordered[index - 1]["lon"],
        )
        if cumulative >= trim_distance_m:
            end_index = index - 1
            break

    if start_index is None or end_index is None or start_index > end_index:
        return []
    retained = ordered[start_index : end_index + 1]
    if len(retained) < 2:
        return []
    return retained


def build_ml_payload(
    anon_id: str,
    trip_id: str,
    vehicle_type: str,
    pings: Iterable[dict],
) -> list[dict]:
    """Map stored rows to the ML integration contract."""
    payload = []
    for ping in pings:
        timestamp = ping["timestamp"]
        if timestamp.tzinfo is not None:
            timestamp = timestamp.astimezone(timezone.utc)
        row = {
            "anon_id": anon_id,
            "trip_id": trip_id,
            "vehicle_type": vehicle_type,
            "timestamp": timestamp.isoformat(),
            "lat": ping["lat"],
            "lon": ping["lon"],
            "speed_kmh": ping["speed_kmh"],
        }
        for field in (
            "heading",
            "accuracy_m",
            "passenger_load",
            "road_segment_id",
            "free_flow_speed_kmh",
            "event_type",
        ):
            value = ping.get(field)
            if value is not None:
                row[field] = value
        payload.append(row)
    return payload


def build_per_trip_payload(
    trip_id: str,
    pings: Iterable[dict],
) -> list[dict]:
    """Map stored rows to the per-trip ML contract."""
    occupancy = {"empty": 0, "half": 1, "full": 2}
    payload = []
    for ping in pings:
        timestamp = ping["timestamp"]
        if timestamp.tzinfo is not None:
            timestamp = timestamp.astimezone(timezone.utc)
        row = {
            "trip_id": str(trip_id),
            "ts": timestamp.isoformat(),
            "lat": ping["lat"],
            "lon": ping["lon"],
            "speed": ping["speed_kmh"] / 3.6,
        }
        if ping.get("accuracy_m") is not None:
            row["accuracy"] = ping["accuracy_m"]
        passenger_load = ping.get("passenger_load")
        if passenger_load in occupancy:
            row["occupancy"] = occupancy[passenger_load]
        payload.append(row)
    return payload


def serialize_per_trip_output(result: dict) -> dict:
    """Convert per-trip ML DataFrames to JSON-serializable records."""
    serialized = {}
    for name in ("path", "events", "harsh", "cells"):
        frame = result[name]
        serialized[name] = json.loads(
            frame.to_json(orient="records", date_format="iso")
        )
    return serialized
