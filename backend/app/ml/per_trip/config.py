"""Central settings. Every value can be overridden with an environment variable
named ML_<UPPERCASE_FIELD> (infrastructure values use the plain names below)."""
import os
from dataclasses import dataclass


def _e(name, default):
    raw = os.getenv(name)
    return default if raw is None else type(default)(raw)


@dataclass(frozen=True)
class Settings:
    # ---- infrastructure -------------------------------------------------
    database_url: str
    model_dir: str            # where joblib models + eval report are saved
    tz: str                   # local timezone used for hour-of-day / weekday
    map_match_mode: str       # "off" or "osrm"
    osrm_url: str
    ground_truth_path: str    # produced by the simulator, used by evaluate
    penetration_rate: float   # share of real vehicles running the app (1.0 = all)
    # ---- cleaning / segmentation ---------------------------------------
    max_accuracy_m: float
    max_speed_kmh: float
    gap_split_s: float
    stop_speed_kmh: float
    stop_min_s: float
    stop_max_s: float
    trim_m: float             # privacy: first/last metres of every trip are dropped
    min_trip_pings: int
    # ---- spatial grids --------------------------------------------------
    seg_h3_res: int           # "road segment" proxy = H3 cell (res 9, ~350 m wide)
    demand_h3_res: int        # demand zones (res 8, ~900 m wide)
    forecast_h3_res: int      # forecast zones (res 7, ~2.4 km wide: denser counts)
    # ---- stops / routes -------------------------------------------------
    stop_eps_m: float
    stop_min_events: int
    stop_min_activity: float  # min (boardings+alightings)/event to call it a passenger stop
    resample_n: int
    min_route_km: float
    route_min_cluster: int
    route_eps_m: float
    # ---- analytics ------------------------------------------------------
    hotspot_ratio: float      # hotspot if speed <= ratio * free-flow speed
    hotspot_min_obs: int
    peak_frac: float          # peak window = hours >= frac * max hourly volume
    gap_radius_m: float
    forecast_top_zones: int
    anomaly_contamination: float
    harsh_acc_ms2: float


def get_settings() -> Settings:
    return Settings(
        database_url=_e("DATABASE_URL",
                        "postgresql+psycopg2://intrasense:intrasense@db:5432/intrasense"),
        model_dir=_e("ML_MODEL_DIR", "/models"),
        tz=_e("ML_TZ", "Asia/Kolkata"),
        map_match_mode=_e("MAP_MATCH_MODE", "off"),
        osrm_url=_e("OSRM_URL", "http://osrm:5000"),
        ground_truth_path=_e("GROUND_TRUTH_PATH", "/data/ground_truth.json"),
        penetration_rate=_e("ML_PENETRATION_RATE", 1.0),
        max_accuracy_m=_e("ML_MAX_ACCURACY_M", 50.0),
        max_speed_kmh=_e("ML_MAX_SPEED_KMH", 80.0),
        gap_split_s=_e("ML_GAP_SPLIT_S", 600.0),
        stop_speed_kmh=_e("ML_STOP_SPEED_KMH", 3.0),
        stop_min_s=_e("ML_STOP_MIN_S", 12.0),
        stop_max_s=_e("ML_STOP_MAX_S", 120.0),
        trim_m=_e("ML_TRIM_M", 200.0),
        min_trip_pings=_e("ML_MIN_TRIP_PINGS", 30),
        seg_h3_res=_e("ML_SEG_H3_RES", 9),
        demand_h3_res=_e("ML_DEMAND_H3_RES", 8),
        forecast_h3_res=_e("ML_FORECAST_H3_RES", 7),
        stop_eps_m=_e("ML_STOP_EPS_M", 35.0),
        stop_min_events=_e("ML_STOP_MIN_EVENTS", 5),
        stop_min_activity=_e("ML_STOP_MIN_ACTIVITY", 0.15),
        resample_n=_e("ML_RESAMPLE_N", 60),
        min_route_km=_e("ML_MIN_ROUTE_KM", 1.5),
        route_min_cluster=_e("ML_ROUTE_MIN_CLUSTER", 5),
        route_eps_m=_e("ML_ROUTE_EPS_M", 250.0),
        hotspot_ratio=_e("ML_HOTSPOT_RATIO", 0.6),
        hotspot_min_obs=_e("ML_HOTSPOT_MIN_OBS", 10),
        peak_frac=_e("ML_PEAK_FRAC", 0.75),
        gap_radius_m=_e("ML_GAP_RADIUS_M", 500.0),
        forecast_top_zones=_e("ML_FORECAST_TOP_ZONES", 60),
        anomaly_contamination=_e("ML_ANOMALY_CONTAMINATION", 0.05),
        harsh_acc_ms2=_e("ML_HARSH_ACC_MS2", 2.4),
    )
