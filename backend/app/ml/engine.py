"""
InTraSense ML engine — prototype implementation.

Input contract:
  A pandas DataFrame with columns:
    anon_id, trip_id, vehicle_type, timestamp, lat, lon, speed_kmh
  Optional:
    heading, accuracy_m, passenger_load, road_segment_id, event_type
  event_type may be "pickup" or "dropoff". If absent, demand events are
  approximated from detected stop events and must be labelled as estimates.

The module does not connect to a database and does not own backend APIs.
The backend passes validated records in and persists the returned results.
"""
from __future__ import annotations
from dataclasses import asdict
from datetime import timezone
from pathlib import Path
from typing import Any
import json
import math
import numpy as np
import pandas as pd
import joblib

from sklearn.cluster import DBSCAN
from sklearn.ensemble import IsolationForest, RandomForestRegressor
from sklearn.metrics import mean_absolute_error
from sklearn.preprocessing import StandardScaler

try:
    from .config import SETTINGS
except ImportError:
    from app.ml.config import SETTINGS


REQUIRED = ["anon_id", "trip_id", "vehicle_type", "timestamp", "lat", "lon", "speed_kmh"]


def haversine_m(lat1, lon1, lat2, lon2):
    """Vector-friendly great-circle distance in metres."""
    r = 6371000.0
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dp = np.radians(np.asarray(lat2) - np.asarray(lat1))
    dl = np.radians(np.asarray(lon2) - np.asarray(lon1))
    a = np.sin(dp / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return 2 * r * np.arcsin(np.sqrt(np.clip(a, 0, 1)))


def validate_and_clean(pings: pd.DataFrame) -> pd.DataFrame:
    """Validate, normalize, remove impossible GPS records and sort each trip."""
    missing = [c for c in REQUIRED if c not in pings.columns]
    if missing:
        raise ValueError(f"Missing required ping columns: {missing}")
    df = pings.copy()
    df["timestamp"] = pd.to_datetime(df["timestamp"], format="ISO8601", utc=True, errors="coerce")
    for c in ["lat", "lon", "speed_kmh"]:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    if "accuracy_m" not in df:
        df["accuracy_m"] = np.nan
    df["accuracy_m"] = pd.to_numeric(df["accuracy_m"], errors="coerce")
    df = df.dropna(subset=["anon_id", "trip_id", "vehicle_type", "timestamp",
                           "lat", "lon", "speed_kmh"])
    df = df[df["lat"].between(-90, 90) & df["lon"].between(-180, 180)]
    df = df[(df["speed_kmh"] >= 0) & (df["speed_kmh"] <= SETTINGS.max_speed_kmh)]
    # Keep records with unknown accuracy; reject only known poor accuracy.
    df = df[df["accuracy_m"].isna() | (df["accuracy_m"] <= SETTINGS.max_accuracy_m)]
    df = df.sort_values(["trip_id", "timestamp"]).drop_duplicates(
        subset=["trip_id", "timestamp"], keep="last"
    ).reset_index(drop=True)
    return df


def add_trajectory_metrics(df: pd.DataFrame) -> pd.DataFrame:
    """Add step distance, time delta and derived speed for QA."""
    out = df.copy()
    out["prev_lat"] = out.groupby("trip_id")["lat"].shift()
    out["prev_lon"] = out.groupby("trip_id")["lon"].shift()
    out["prev_time"] = out.groupby("trip_id")["timestamp"].shift()
    out["step_distance_m"] = haversine_m(
        out["prev_lat"].fillna(out["lat"]), out["prev_lon"].fillna(out["lon"]),
        out["lat"], out["lon"]
    )
    out["delta_seconds"] = (
        out["timestamp"] - out["prev_time"]
    ).dt.total_seconds().fillna(0).clip(lower=0)
    out["derived_speed_kmh"] = np.where(
        out["delta_seconds"] > 0,
        out["step_distance_m"] / out["delta_seconds"] * 3.6, 0
    )
    return out.drop(columns=["prev_lat", "prev_lon", "prev_time"])


def detect_stops(clean: pd.DataFrame) -> pd.DataFrame:
    """
    Detect dwell events using consecutive low-speed pings.
    A stop is a dwell episode, not necessarily a formal transit stop.
    """
    records = []
    for trip_id, g in clean.groupby("trip_id"):
        g = g.sort_values("timestamp").copy()
        stationary = g["speed_kmh"].fillna(0) <= SETTINGS.stationary_speed_kmh
        # Split low-speed runs when a moving ping occurs or a long time gap occurs.
        run_id = (stationary.ne(stationary.shift(fill_value=False)) |
                  g["timestamp"].diff().dt.total_seconds().fillna(0).gt(180)).cumsum()
        for _, run in g[stationary].groupby(run_id[stationary]):
            if len(run) < 2:
                continue
            dwell = (run["timestamp"].iloc[-1] - run["timestamp"].iloc[0]).total_seconds()
            if dwell < SETTINGS.min_stop_dwell_seconds:
                continue
            records.append({
                "trip_id": str(trip_id),
                "vehicle_type": str(run["vehicle_type"].iloc[0]),
                "lat": float(run["lat"].median()),
                "lon": float(run["lon"].median()),
                "arrival_time": run["timestamp"].iloc[0].isoformat(),
                "departure_time": run["timestamp"].iloc[-1].isoformat(),
                "dwell_seconds": float(dwell),
                "ping_count": int(len(run))
            })
    return pd.DataFrame(records, columns=[
        "trip_id", "vehicle_type", "lat", "lon", "arrival_time",
        "departure_time", "dwell_seconds", "ping_count"
    ])


def cluster_stops(stop_events: pd.DataFrame) -> pd.DataFrame:
    """Cluster dwell events into candidate informal stops using haversine DBSCAN."""
    if stop_events.empty:
        return pd.DataFrame(columns=["stop_candidate_id", "lat", "lon",
                                     "event_count", "median_dwell_seconds"])
    coords = np.radians(stop_events[["lat", "lon"]].to_numpy())
    eps_rad = SETTINGS.stop_cluster_eps_m / 6371000.0
    labels = DBSCAN(eps=eps_rad, min_samples=SETTINGS.stop_min_samples,
                    metric="haversine").fit_predict(coords)
    temp = stop_events.copy()
    temp["cluster"] = labels
    rows = []
    for label, group in temp[temp["cluster"] >= 0].groupby("cluster"):
        rows.append({
            "stop_candidate_id": f"STOP-{int(label):04d}",
            "lat": float(group["lat"].median()),
            "lon": float(group["lon"].median()),
            "event_count": int(len(group)),
            "median_dwell_seconds": float(group["dwell_seconds"].median())
        })
    return pd.DataFrame(rows)


def _resample_signature(group: pd.DataFrame, n: int) -> np.ndarray:
    """Resample a trip path to n equally spaced points along its ping index."""
    arr = group[["lat", "lon"]].to_numpy(dtype=float)
    if len(arr) == 1:
        return np.repeat(arr, n, axis=0).flatten()
    old = np.linspace(0, 1, len(arr))
    new = np.linspace(0, 1, n)
    return np.concatenate([
        np.interp(new, old, arr[:, 0]),
        np.interp(new, old, arr[:, 1])
    ])


def discover_routes(clean: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """
    Cluster similar trip shapes. This is a prototype route-discovery baseline.
    It is not a road-network map matcher and does not guarantee direction-aware
    route identity. Validate discovered clusters against known corridor labels.
    """
    signatures, trip_meta = [], []
    for trip_id, group in clean.groupby("trip_id"):
        group = group.sort_values("timestamp")
        if len(group) < 4:
            continue
        signatures.append(_resample_signature(group, SETTINGS.route_signature_points))
        trip_meta.append({
            "trip_id": str(trip_id),
            "vehicle_type": str(group["vehicle_type"].iloc[0]),
            "start_lat": float(group["lat"].iloc[0]),
            "start_lon": float(group["lon"].iloc[0]),
            "end_lat": float(group["lat"].iloc[-1]),
            "end_lon": float(group["lon"].iloc[-1]),
            "start_time": group["timestamp"].iloc[0].isoformat()
        })
    if len(signatures) < SETTINGS.route_min_samples:
        return pd.DataFrame(), pd.DataFrame()
    X = np.asarray(signatures)
    # Scale longitude relative to the dataset's mean latitude for local geometry.
    mean_lat = np.mean(X[:, :SETTINGS.route_signature_points])
    X[:, SETTINGS.route_signature_points:] *= np.cos(np.radians(mean_lat))
    labels = DBSCAN(eps=SETTINGS.route_cluster_eps,
                    min_samples=SETTINGS.route_min_samples).fit_predict(X)
    trips = pd.DataFrame(trip_meta)
    trips["route_cluster"] = labels
    route_rows = []
    for label, members in trips[trips["route_cluster"] >= 0].groupby("route_cluster"):
        route_rows.append({
            "route_id": f"R{int(label) + 1}",
            "route_cluster": int(label),
            "trip_count": int(len(members)),
            "vehicle_types": sorted(members["vehicle_type"].unique().tolist()),
            "start_lat": float(members["start_lat"].median()),
            "start_lon": float(members["start_lon"].median()),
            "end_lat": float(members["end_lat"].median()),
            "end_lon": float(members["end_lon"].median())
        })
    return pd.DataFrame(route_rows), trips


def estimate_demand(clean: pd.DataFrame, stop_events: pd.DataFrame) -> pd.DataFrame:
    """
    Build hourly grid demand. Explicit pickup/dropoff event_type is preferred.
    Without labels, detected dwell events are counted as proxy stop activity.
    """
    rows = []
    if "event_type" in clean.columns:
        events = clean[clean["event_type"].isin(["pickup", "dropoff"])].copy()
        if not events.empty:
            events["event_time"] = events["timestamp"]
            events["event_kind"] = events["event_type"]
            rows = events[["lat", "lon", "event_time", "event_kind", "vehicle_type"]].to_dict("records")
    if not rows and not stop_events.empty:
        for r in stop_events.to_dict("records"):
            rows.append({
                "lat": r["lat"], "lon": r["lon"],
                "event_time": pd.Timestamp(r["arrival_time"]),
                "event_kind": "dwell_proxy", "vehicle_type": r["vehicle_type"]
            })
    if not rows:
        return pd.DataFrame(columns=["hour", "grid_lat", "grid_lon", "event_kind",
                                     "vehicle_type", "event_count"])
    ev = pd.DataFrame(rows)
    ev["event_time"] = pd.to_datetime(ev["event_time"], utc=True)
    size = SETTINGS.demand_grid_size_deg
    ev["grid_lat"] = (np.floor(ev["lat"] / size) * size).round(6)
    ev["grid_lon"] = (np.floor(ev["lon"] / size) * size).round(6)
    ev["hour"] = ev["event_time"].dt.floor("h").astype(str)
    return (ev.groupby(["hour", "grid_lat", "grid_lon", "event_kind", "vehicle_type"])
            .size().rename("event_count").reset_index())


def congestion_analysis(clean: pd.DataFrame) -> pd.DataFrame:
    """
    Compute segment mean speed and speed ratio against a supplied free-flow
    baseline. If no road_segment_id/free_flow_speed_kmh is supplied, group by
    coarse grid and use each grid's 85th percentile as a provisional baseline.
    """
    df = clean.copy()
    if "road_segment_id" not in df.columns:
        size = SETTINGS.demand_grid_size_deg
        df["road_segment_id"] = (
            (np.floor(df["lat"] / size) * size).round(5).astype(str) + "_" +
            (np.floor(df["lon"] / size) * size).round(5).astype(str)
        )
    if "free_flow_speed_kmh" in df.columns:
        baseline = df.groupby("road_segment_id")["free_flow_speed_kmh"].median()
    else:
        baseline = df.groupby("road_segment_id")["speed_kmh"].quantile(0.85)
    agg = df.groupby("road_segment_id").agg(
        mean_speed_kmh=("speed_kmh", "mean"),
        ping_count=("speed_kmh", "size"),
        lat=("lat", "median"), lon=("lon", "median")
    ).reset_index()
    agg["free_flow_speed_kmh"] = agg["road_segment_id"].map(baseline).clip(lower=5)
    agg["speed_ratio"] = agg["mean_speed_kmh"] / agg["free_flow_speed_kmh"]
    agg["congestion_level"] = np.select(
        [agg["speed_ratio"] < 0.3, agg["speed_ratio"] < SETTINGS.congestion_slow_ratio,
         agg["speed_ratio"] < 0.8],
        ["severe", "high", "moderate"], default="low"
    )
    return agg


def build_hourly_training_frame(demand: pd.DataFrame) -> pd.DataFrame:
    """Aggregate demand into time-series rows with calendar and lag features."""
    if demand.empty:
        return pd.DataFrame()
    d = demand.copy()
    d["dt"] = pd.to_datetime(d["hour"], utc=True)
    ts = d.groupby("dt")["event_count"].sum().sort_index().asfreq("h", fill_value=0)
    frame = pd.DataFrame({"timestamp": ts.index, "target": ts.values})
    frame["hour"] = frame["timestamp"].dt.hour
    frame["dayofweek"] = frame["timestamp"].dt.dayofweek
    frame["is_weekend"] = (frame["dayofweek"] >= 5).astype(int)
    frame["lag_1"] = frame["target"].shift(1)
    frame["lag_24"] = frame["target"].shift(24)
    frame["rolling_24"] = frame["target"].shift(1).rolling(24, min_periods=1).mean()
    return frame.dropna().reset_index(drop=True)


def train_forecaster(demand: pd.DataFrame, artifact_dir: str = "artifacts") -> dict:
    """Train and persist a simple next-hour demand model when enough history exists."""
    frame = build_hourly_training_frame(demand)
    if len(frame) < 48:
        return {"status": "skipped", "reason": "Need at least 48 hourly rows after lag creation."}
    features = ["hour", "dayofweek", "is_weekend", "lag_1", "lag_24", "rolling_24"]
    split = max(1, int(len(frame) * 0.8))
    train, test = frame.iloc[:split], frame.iloc[split:]
    model = RandomForestRegressor(n_estimators=200, max_depth=8,
                                  random_state=42, n_jobs=-1)
    model.fit(train[features], train["target"])
    metrics = {}
    if len(test):
        pred = model.predict(test[features])
        metrics["mae"] = float(mean_absolute_error(test["target"], pred))
    Path(artifact_dir).mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "features": features},
                Path(artifact_dir) / "demand_forecaster.joblib")
    return {"status": "trained", "rows": int(len(frame)), "metrics": metrics,
            "artifact": "demand_forecaster.joblib"}


def detect_anomalies(clean: pd.DataFrame) -> pd.DataFrame:
    """Flag unusual speed/acceleration observations; flags are review cues, not proof."""
    if len(clean) < 20:
        return pd.DataFrame(columns=["trip_id", "timestamp", "lat", "lon", "anomaly_score"])
    df = add_trajectory_metrics(clean)
    df["acceleration"] = (
        df.groupby("trip_id")["speed_kmh"].diff() /
        df.groupby("trip_id")["timestamp"].diff().dt.total_seconds().replace(0, np.nan)
    ).replace([np.inf, -np.inf], np.nan).fillna(0)
    X = df[["speed_kmh", "derived_speed_kmh", "acceleration"]].replace(
        [np.inf, -np.inf], 0
    ).fillna(0)
    model = IsolationForest(contamination=0.03, random_state=42)
    model.fit(X)
    df["anomaly_score"] = -model.score_samples(X)
    df["is_anomaly"] = model.predict(X) == -1
    return df.loc[df["is_anomaly"], [
        "trip_id", "timestamp", "lat", "lon", "anomaly_score"
    ]].copy()


def gap_analysis(demand: pd.DataFrame, formal_stops: pd.DataFrame,
                 radius_m: float = 500) -> pd.DataFrame:
    """
    Identify demand grid cells whose centres are farther than radius_m from
    every supplied formal transit stop. formal_stops columns: lat, lon.
    """
    if demand.empty:
        return pd.DataFrame()
    cells = demand.groupby(["grid_lat", "grid_lon"])["event_count"].sum().reset_index()
    cells["lat"] = cells["grid_lat"] + SETTINGS.demand_grid_size_deg / 2
    cells["lon"] = cells["grid_lon"] + SETTINGS.demand_grid_size_deg / 2
    if formal_stops is None or formal_stops.empty:
        cells["nearest_formal_stop_m"] = np.nan
        cells["gap_flag"] = True
        cells["gap_note"] = "No formal stops supplied; all cells are unverified candidates."
        return cells
    stop_coords = formal_stops[["lat", "lon"]].dropna().to_numpy()
    nearest = []
    for row in cells.itertuples():
        distances = haversine_m(row.lat, row.lon, stop_coords[:, 0], stop_coords[:, 1])
        nearest.append(float(np.min(distances)))
    cells["nearest_formal_stop_m"] = nearest
    cells["gap_flag"] = cells["nearest_formal_stop_m"] > radius_m
    cells["gap_note"] = np.where(cells["gap_flag"],
        "Demand cell beyond formal-stop buffer", "Formal stop within buffer")
    return cells


def make_insights(routes: pd.DataFrame, demand: pd.DataFrame,
                  congestion: pd.DataFrame) -> list[str]:
    """Generate transparent rule-based insights; do not present as an LLM output."""
    insights = []
    if not routes.empty:
        top = routes.sort_values("trip_count", ascending=False).iloc[0]
        insights.append(
            f"{top['route_id']} is the most frequently observed candidate route "
            f"({int(top['trip_count'])} trips in this dataset)."
        )
    if not demand.empty:
        hourly = demand.copy()
        hourly["hour_num"] = pd.to_datetime(hourly["hour"], utc=True).dt.hour
        peak = hourly.groupby("hour_num")["event_count"].sum().idxmax()
        insights.append(f"Observed proxy demand is highest in the {int(peak):02d}:00 hour.")
    if not congestion.empty:
        worst = congestion.sort_values("speed_ratio").iloc[0]
        insights.append(
            f"Slowest observed segment candidate is {worst['road_segment_id']} "
            f"(mean/free-flow speed ratio {worst['speed_ratio']:.2f})."
        )
    return insights


def _records(df: pd.DataFrame) -> list[dict[str, Any]]:
    if df is None or df.empty:
        return []
    out = df.copy()
    for col in out.columns:
        if pd.api.types.is_datetime64_any_dtype(out[col]):
            out[col] = out[col].astype(str)
    return json.loads(out.to_json(orient="records", date_format="iso"))


def run_pipeline(pings: pd.DataFrame, formal_stops: pd.DataFrame | None = None,
                 artifact_dir: str = "artifacts", train_model: bool = True,
                 provenance: str = "synthetic") -> dict:
    """
    Main backend entry point. Pass one completed trip or a batch of trips.
    Returns JSON-serializable results for backend persistence.
    """
    clean = validate_and_clean(pings)
    clean = add_trajectory_metrics(clean)
    stop_events = detect_stops(clean)
    stop_candidates = cluster_stops(stop_events)
    routes, trip_routes = discover_routes(clean)
    demand = estimate_demand(clean, stop_events)
    congestion = congestion_analysis(clean)
    anomalies = detect_anomalies(clean)
    gaps = gap_analysis(demand, formal_stops)
    training = train_forecaster(demand, artifact_dir) if train_model else {
        "status": "not_requested"
    }
    demand_kinds = set(demand["event_kind"]) if not demand.empty else set()
    has_labelled_demand = bool(demand_kinds.intersection({"pickup", "dropoff"}))
    has_dwell_proxy = "dwell_proxy" in demand_kinds
    if has_labelled_demand and has_dwell_proxy:
        demand_estimation = "mixed"
        demand_semantics = (
            "pickup/dropoff labels and dwell-event proxy; "
            "proxy rows are estimated stop activity, "
            "not passenger boarding counts"
        )
    elif has_labelled_demand:
        demand_estimation = "labelled"
        demand_semantics = "pickup/dropoff labels"
    elif has_dwell_proxy:
        demand_estimation = "dwell_proxy"
        demand_semantics = (
            "dwell-event proxy; estimated stop activity, "
            "not passenger boarding counts"
        )
    else:
        demand_estimation = "none"
        demand_semantics = "no demand events"

    return {
        "metadata": {
            "input_ping_count": int(len(pings)),
            "clean_ping_count": int(len(clean)),
            "trip_count": int(clean["trip_id"].nunique()),
            "input_provenance": provenance,
            "algorithm_type": "prototype",
            "synthetic_prototype": provenance == "synthetic",
            "demand_estimation": demand_estimation,
            "demand_semantics": demand_semantics,
        },
        "clean_pings": _records(clean),
        "stop_events": _records(stop_events),
        "stops": _records(stop_candidates),
        "routes": _records(routes),
        "trip_route_assignments": _records(trip_routes),
        "demand_hourly": _records(demand),
        "congestion_segments": _records(congestion),
        "anomalies": _records(anomalies),
        "gap_analysis": _records(gaps),
        "insights": make_insights(routes, demand, congestion),
        "forecast_training": training
    }


def load_forecaster(artifact_dir: str = "artifacts"):
    """Load a previously trained demand model; returns None if not trained."""
    path = Path(artifact_dir) / "demand_forecaster.joblib"
    if not path.exists():
        return None
    return joblib.load(path)


def predict_next_hour(feature_row: dict, artifact_dir: str = "artifacts") -> float:
    """Predict next-hour demand from a complete feature dictionary."""
    bundle = load_forecaster(artifact_dir)
    if bundle is None:
        raise FileNotFoundError("Demand model not trained. Run train_forecaster first.")
    X = pd.DataFrame([[feature_row[k] for k in bundle["features"]]],
                     columns=bundle["features"])
    return max(0.0, float(bundle["model"].predict(X)[0]))
