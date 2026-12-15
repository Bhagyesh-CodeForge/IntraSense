"""Generate deterministic synthetic GPS trips for a local smoke test."""
import numpy as np
import pandas as pd


def make_synthetic_pings(trips: int = 12, points_per_trip: int = 80) -> pd.DataFrame:
    rng = np.random.default_rng(7)
    rows = []
    # Illustrative Pune-like corridor coordinates only; not verified route geometry.
    origin = np.array([18.5018, 73.8636])
    destination = np.array([18.4529, 73.8570])
    base = pd.Timestamp("2026-11-01T07:00:00Z")
    for t in range(trips):
        trip_id = f"TRIP-{t+1:03d}"
        vehicle = ["shared_auto", "e_rickshaw", "minibus"][t % 3]
        offset = rng.normal(0, 0.001, size=2)
        for i, alpha in enumerate(np.linspace(0, 1, points_per_trip)):
            pos = origin * (1-alpha) + destination * alpha + offset
            # Add a short dwell around the middle to make stop detection testable.
            if 0.48 <= alpha <= 0.58:
                speed = float(rng.uniform(0, 1.5))
            else:
                speed = float(rng.uniform(12, 28))
            rows.append({
                "anon_id": f"anon-{t%4}",
                "trip_id": trip_id,
                "vehicle_type": vehicle,
                "timestamp": base + pd.Timedelta(hours=t % 4, seconds=i * 20),
                "lat": float(pos[0] + rng.normal(0, 0.00008)),
                "lon": float(pos[1] + rng.normal(0, 0.00008)),
                "speed_kmh": speed,
                "heading": 160.0,
                "accuracy_m": float(rng.uniform(5, 20))
            })
    return pd.DataFrame(rows)


if __name__ == "__main__":
    try:
        from .engine import run_pipeline
    except ImportError:
        from app.ml.engine import run_pipeline
    data = make_synthetic_pings()
    result = run_pipeline(data, train_model=False)
    print("Pipeline completed.")
    print(result["metadata"])
    print("Route candidates:", len(result["routes"]))
    print("Stop candidates:", len(result["stops"]))
