"""Configuration for the InTraSense prototype ML engine."""
from dataclasses import dataclass
import os

@dataclass(frozen=True)
class Settings:
    # DBSCAN radius in metres for stop clustering.
    stop_cluster_eps_m: float = float(os.getenv("STOP_CLUSTER_EPS_M", "100"))
    stop_min_samples: int = int(os.getenv("STOP_MIN_SAMPLES", "2"))
    # A stationary observation is one with speed <= this value.
    stationary_speed_kmh: float = float(os.getenv("STATIONARY_SPEED_KMH", "3"))
    min_stop_dwell_seconds: int = int(os.getenv("MIN_STOP_DWELL_SECONDS", "120"))
    # Grid size used for prototype demand aggregation.
    demand_grid_size_deg: float = float(os.getenv("DEMAND_GRID_SIZE_DEG", "0.002"))
    # A trajectory is represented by this many resampled points for route clustering.
    route_signature_points: int = int(os.getenv("ROUTE_SIGNATURE_POINTS", "12"))
    route_cluster_eps: float = float(os.getenv("ROUTE_CLUSTER_EPS", "0.004"))
    route_min_samples: int = int(os.getenv("ROUTE_MIN_SAMPLES", "2"))
    # GPS sanity limits. These are prototype defaults, not universal thresholds.
    max_speed_kmh: float = float(os.getenv("MAX_SPEED_KMH", "100"))
    max_accuracy_m: float = float(os.getenv("MAX_ACCURACY_M", "100"))
    # Congestion ratio = observed speed / baseline speed.
    congestion_slow_ratio: float = float(os.getenv("CONGESTION_SLOW_RATIO", "0.50"))

SETTINGS = Settings()
