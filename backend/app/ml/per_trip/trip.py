"""Per-trip processing (runs when a trip ends). Pure function: raw pings in,
derived tables out. Nothing here touches the database."""
import json

import h3
import numpy as np
import pandas as pd

from .cleaning import clean_pings
from .geo import haversine_m, path_length_m, resample
from .map_match import map_match
from .segmentation import detect_harsh, detect_stop_events, longest_leg


def process_trip_frame(raw, vehicle_type, cfg):
    df = clean_pings(raw, cfg)
    if len(df) < cfg.min_trip_pings:
        return None
    df = longest_leg(df, cfg.gap_split_s)
    if len(df) < cfg.min_trip_pings:
        return None
    df = map_match(df, cfg)
    total = float(df["dist_m"].iloc[-1])
    if total < 3 * cfg.trim_m + 500:
        return None                                   # too short to be useful

    events = detect_stop_events(df, cfg)
    harsh = detect_harsh(df, cfg)
    in_stop = np.zeros(len(df), bool)
    for _, e in events.iterrows():
        if e["kind"] == "stop":
            in_stop[int(e["i0"]):int(e["i1"]) + 1] = True

    # ---- privacy: drop the first and last trim_m metres of the trip -------
    lo, hi = cfg.trim_m, total - cfg.trim_m
    keep = ((df["dist_m"] >= lo) & (df["dist_m"] <= hi)).to_numpy()
    core, core_stop = df[keep].reset_index(drop=True), in_stop[keep]
    if len(core) < 10:
        return None
    if len(events):
        events = events[(events["dist_m"] >= lo) & (events["dist_m"] <= hi)]
    if len(harsh):
        harsh = harsh[(harsh["dist_m"] >= lo) & (harsh["dist_m"] <= hi)]

    start_local = core["ts"].iloc[0].tz_convert(cfg.tz)
    local_date, local_hour = str(start_local.date()), int(start_local.hour)
    is_weekend = int(start_local.dayofweek >= 5)

    # ---- derived tables ---------------------------------------------------
    ev = events.drop(columns=["i0", "i1"]).copy() if len(events) else events
    if len(ev):
        loc = pd.to_datetime(ev["ts_start"], utc=True).dt.tz_convert(cfg.tz)
        ev["vehicle_type"] = vehicle_type
        ev["local_date"] = loc.dt.strftime("%Y-%m-%d")
        ev["local_hour"] = loc.dt.hour
        ev["is_weekend"] = (loc.dt.dayofweek >= 5).astype(int)
        ev = ev.drop(columns=["dist_m"])
    hv = harsh.drop(columns=["dist_m"]) if len(harsh) else harsh

    moving = core[~core_stop]
    cells = pd.DataFrame()
    if len(moving):
        seg = [h3.latlng_to_cell(a, b, cfg.seg_h3_res)
               for a, b in zip(moving["lat"], moving["lon"])]
        hour_utc = moving["ts"].dt.floor("h").dt.tz_convert("UTC").dt.tz_localize(None)
        tmp = pd.DataFrame({"segment_id": seg, "hour_ts": hour_utc.to_numpy(),
                            "speed": moving["speed_kmh"].to_numpy()})
        cells = (tmp.groupby(["segment_id", "hour_ts"])
                 .agg(avg_speed_kmh=("speed", "mean"), n_pings=("speed", "size"))
                 .reset_index())
        cc = [h3.cell_to_latlng(c) for c in cells["segment_id"]]
        cells["lat"], cells["lon"] = [c[0] for c in cc], [c[1] for c in cc]

    rl, ro = resample(core["lat"], core["lon"], cfg.resample_n)
    coords = [[round(float(o), 6), round(float(a), 6)] for a, o in zip(rl, ro)]
    plen = path_length_m(core["lat"], core["lon"])
    straight = float(haversine_m(core["lat"].iloc[0], core["lon"].iloc[0],
                                 core["lat"].iloc[-1], core["lon"].iloc[-1]))
    mv = moving["speed_kmh"] if len(moving) else core["speed_kmh"]
    km = max(plen / 1000, 0.1)
    path = pd.DataFrame([{
        "vehicle_type": vehicle_type,
        "start_ts": core["ts"].iloc[0], "local_date": local_date,
        "local_hour": local_hour, "dow": int(start_local.dayofweek),
        "is_weekend": is_weekend,
        "length_km": plen / 1000,
        "duration_s": float(core["t_s"].iloc[-1] - core["t_s"].iloc[0]),
        "n_pings": int(len(core)), "n_stops": int((ev["kind"] == "stop").sum()) if len(ev) else 0,
        "mean_moving_speed_kmh": float(mv.mean()),
        "p95_speed_kmh": float(np.percentile(core["speed_kmh"], 95)),
        "max_speed_kmh": float(core["speed_kmh"].max()),
        "harsh_per_10km": float(len(hv) / (km / 10)),
        "detour_ratio": float(min(plen / max(straight, 1.0), 10.0)),
        "match_rate": float(df["matched"].mean()) if cfg.map_match_mode == "osrm" else None,
        "coords": json.dumps(coords),
    }])
    return {"path": path, "events": ev, "harsh": hv, "cells": cells}
