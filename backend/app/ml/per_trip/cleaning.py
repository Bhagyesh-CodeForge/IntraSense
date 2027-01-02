"""Stage 1 - cleaning: drop bad GPS fixes, smooth, compute speed and distance."""
import numpy as np
import pandas as pd

from .geo import haversine_m


def _drop_jumps(df, vmax_kmh, reset_after=5):
    """Sequential filter: keep a point only if it is reachable from the last
    kept point at <= vmax. After `reset_after` rejections in a row the anchor
    is reset (handles a bad first fix)."""
    lat, lon, t = df["lat"].to_numpy(), df["lon"].to_numpy(), df["t_s"].to_numpy()
    keep, bad_run = [0], 0
    for i in range(1, len(df)):
        j = keep[-1]
        d = float(haversine_m(lat[j], lon[j], lat[i], lon[i]))
        v = d / max(t[i] - t[j], 1e-3) * 3.6
        if v <= vmax_kmh or bad_run >= reset_after:
            keep.append(i)
            bad_run = 0
        else:
            bad_run += 1
    return df.iloc[keep]


def clean_pings(raw, cfg):
    """raw columns: ts, lat, lon, speed (m/s, optional), accuracy (m, optional),
    occupancy (0 empty / 1 half / 2 full, optional)."""
    df = raw.copy()
    df["ts"] = pd.to_datetime(df["ts"], format="ISO8601", utc=True)
    df = df.dropna(subset=["ts", "lat", "lon"]).sort_values("ts")
    df = df.drop_duplicates("ts")
    if "accuracy" in df.columns:
        df = df[df["accuracy"].isna() | (df["accuracy"] <= cfg.max_accuracy_m)]
    df = df.reset_index(drop=True)
    if len(df) < 3:
        return df.iloc[0:0]
    df["t_s"] = (df["ts"] - df["ts"].iloc[0]).dt.total_seconds()
    df = _drop_jumps(df, cfg.max_speed_kmh).reset_index(drop=True)
    if len(df) < 3:
        return df.iloc[0:0]

    # median smoothing of the position (kills single-point jitter)
    for c in ("lat", "lon"):
        df[c] = df[c].rolling(3, center=True, min_periods=1).median()

    lat, lon, t = df["lat"].to_numpy(), df["lon"].to_numpy(), df["t_s"].to_numpy()
    d = haversine_m(lat[:-1], lon[:-1], lat[1:], lon[1:])
    dt = np.maximum(np.diff(t), 1e-3)
    v_calc = np.r_[d[0] / dt[0], d / dt] * 3.6

    # phone-reported Doppler speed (m/s) is more reliable than position
    # differences, especially when standing still. Fall back to computed.
    if "speed" in df.columns:
        v_rep = pd.to_numeric(df["speed"], errors="coerce").to_numpy() * 3.6
        v = np.where(np.isnan(v_rep), v_calc, np.clip(v_rep, 0, None))
    else:
        v = v_calc
    df["speed_kmh"] = pd.Series(v).rolling(3, center=True, min_periods=1).median().to_numpy()

    # distance accumulates only while moving (GPS drift at standstill is ignored)
    moving = df["speed_kmh"].to_numpy()[1:] >= cfg.stop_speed_kmh
    df["dist_m"] = np.r_[0.0, np.cumsum(d * moving)]

    if "occupancy" in df.columns:
        df["occupancy"] = pd.to_numeric(df["occupancy"], errors="coerce").ffill()
    else:
        df["occupancy"] = np.nan
    return df[["ts", "t_s", "lat", "lon", "speed_kmh", "dist_m", "occupancy"]]
