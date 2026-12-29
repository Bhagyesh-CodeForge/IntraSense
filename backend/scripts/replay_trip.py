"""Replay varied past trips along an input path using normal trip endpoints."""

from __future__ import annotations

import argparse
import json
import math
import os
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import httpx


def _distance(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lon1 = map(math.radians, a)
    lat2, lon2 = map(math.radians, b)
    d_lat = lat2 - lat1
    d_lon = lon2 - lon1
    value = (
        math.sin(d_lat / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin(d_lon / 2) ** 2
    )
    return 6_371_000 * 2 * math.asin(min(1.0, math.sqrt(value)))


def _sample_path(path: list[tuple[float, float]], count: int) -> list[tuple[float, float]]:
    if len(path) < 2:
        raise ValueError("Path must contain at least two coordinates")
    if count < 2:
        raise ValueError("Count must be at least two")
    lengths = [_distance(a, b) for a, b in zip(path, path[1:])]
    total = sum(lengths)
    if total <= 0:
        raise ValueError("Path has zero length")
    targets = [total * index / (count - 1) for index in range(count)]
    sampled = []
    segment = 0
    traveled = 0.0
    for target in targets:
        while segment < len(lengths) - 1 and target > traveled + lengths[segment]:
            traveled += lengths[segment]
            segment += 1
        segment_length = lengths[segment]
        fraction = 0.0 if segment_length == 0 else (target - traveled) / segment_length
        a = path[segment]
        b = path[segment + 1]
        sampled.append((
            a[0] + (b[0] - a[0]) * fraction,
            a[1] + (b[1] - a[1]) * fraction,
        ))
    return sampled


def _vary_path(
    path: list[tuple[float, float]],
    trip_index: int,
    seed: int,
) -> list[tuple[float, float]]:
    randomizer = random.Random(seed + trip_index * 10_003)
    varied = []
    for index, (lat, lon) in enumerate(path):
        if index in {0, len(path) - 1}:
            varied.append((lat, lon))
            continue
        varied.append((
            lat + randomizer.uniform(-0.00018, 0.00018),
            lon + randomizer.uniform(-0.00018, 0.00018),
        ))
    return varied


def _load_path(path_json: str | None, path_file: str | None) -> list[tuple[float, float]]:
    raw = path_file and Path(path_file).read_text(encoding="utf-8") or path_json
    if not raw:
        raise ValueError("Provide --path-json or --path-file")
    parsed = json.loads(raw)
    if not isinstance(parsed, list) or len(parsed) < 2:
        raise ValueError("Path JSON must be a list of at least two [lat, lon] coordinates")
    path = []
    for coordinate in parsed:
        if (
            not isinstance(coordinate, list)
            or len(coordinate) != 2
            or not all(isinstance(value, (int, float)) for value in coordinate)
        ):
            raise ValueError("Each coordinate must be a two-number [lat, lon] list")
        path.append((float(coordinate[0]), float(coordinate[1])))
    return path


def _request(client: httpx.Client, method: str, url: str, **kwargs) -> dict:
    response = client.request(method, url, **kwargs)
    try:
        response.raise_for_status()
    except httpx.HTTPStatusError as error:
        raise RuntimeError(f"{method} {url} failed: {response.text}") from error
    return response.json()


def replay(
    api_base: str,
    demo_key: str,
    path: list[tuple[float, float]],
    trip_count: int,
    duration_minutes: float,
    interval_seconds: float,
    seed: int,
) -> list[dict]:
    if trip_count < 5:
        raise ValueError("Replay requires at least 5 completed trips")
    ping_count = int(duration_minutes * 60 / interval_seconds) + 1
    if ping_count > 500:
        raise ValueError("Replay ping count exceeds the normal 500-ping batch limit")
    if ping_count < 2:
        raise ValueError("Replay duration and interval produce fewer than two pings")

    results = []
    with httpx.Client(base_url=api_base, timeout=30.0) as client:
        for trip_index in range(trip_count):
            started_at = (
                datetime.now(timezone.utc)
                - timedelta(hours=2 + trip_index)
                - timedelta(minutes=trip_index * 7)
            )
            varied = _vary_path(path, trip_index, seed)
            sampled = _sample_path(varied, ping_count)
            start = _request(
                client,
                "POST",
                "/api/v1/trips/start",
                headers={"X-InTraSense-Demo-Key": demo_key},
                json={
                    "vehicle_type": "shared_auto",
                    "consent": True,
                    "started_at": started_at.isoformat(),
                },
            )
            pings = []
            for ping_index, (lat, lon) in enumerate(sampled):
                timestamp = started_at + timedelta(seconds=ping_index * interval_seconds)
                pings.append({
                    "ping_id": str(uuid4()),
                    "timestamp": timestamp.isoformat(),
                    "lat": lat,
                    "lon": lon,
                    "speed_kmh": 20 + (ping_index % 5),
                    "heading": 0,
                    "accuracy_m": 8,
                })
            auth = {"Authorization": f"Bearer {start['access_token']}"}
            ingested = _request(
                client,
                "POST",
                "/api/v1/ingest/pings",
                headers=auth,
                json={"trip_id": start["trip_id"], "pings": pings},
            )
            ended_at = pings[-1]["timestamp"]
            ended = _request(
                client,
                "POST",
                "/api/v1/trips/end",
                headers=auth,
                json={"trip_id": start["trip_id"], "ended_at": ended_at},
            )
            results.append({
                "trip_id": start["trip_id"],
                "started_at": started_at.isoformat(),
                "accepted": ingested["accepted"],
                "processing_status": ended["processing_status"],
            })
    return results


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--api-base", default="http://127.0.0.1:8000")
    parser.add_argument("--demo-key", default=os.environ.get("DEMO_API_KEY"))
    parser.add_argument("--path-json")
    parser.add_argument("--path-file")
    parser.add_argument("--trips", type=int, default=5)
    parser.add_argument("--duration-minutes", type=float, default=15)
    parser.add_argument("--interval-seconds", type=float, default=5)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    if not args.demo_key:
        raise SystemExit("Set --demo-key or DEMO_API_KEY")
    path = _load_path(args.path_json, args.path_file)
    results = replay(
        args.api_base,
        args.demo_key,
        path,
        args.trips,
        args.duration_minutes,
        args.interval_seconds,
        args.seed,
    )
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
