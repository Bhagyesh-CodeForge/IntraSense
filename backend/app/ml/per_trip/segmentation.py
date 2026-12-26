"""Stage 2 - trip segmentation, stop events and harsh-driving events."""
import numpy as np
import pandas as pd


def longest_leg(df, gap_s):
    """Split on time gaps > gap_s and keep the leg with the most pings."""
    leg = (df["t_s"].diff().fillna(0) > gap_s).cumsum()
    best = leg.value_counts().idxmax()
    out = df[leg == best].reset_index(drop=True).copy()
    out["dist_m"] = out["dist_m"] - out["dist_m"].iloc[0]
    return out


def detect_stop_events(df, cfg):
    """A stop event = consecutive pings below stop_speed_kmh lasting >= stop_min_s.
    kind='stop' (<= stop_max_s: boarding/alighting, traffic light)
    kind='idle' (longer: parked, breakdown, or standstill traffic)."""
    n = len(df)
    low = (df["speed_kmh"] < cfg.stop_speed_kmh).to_numpy()
    step = float(np.median(np.diff(df["t_s"]))) if n > 1 else 5.0
    t, occ = df["t_s"].to_numpy(), df["occupancy"].to_numpy()
    rows, i = [], 0
    while i < n:
        if not low[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and low[j + 1]:
            j += 1
        dwell = t[j] - t[i] + step
        if dwell >= cfg.stop_min_s:
            ob = occ[max(i - 1, 0)]
            oa = occ[min(j + 3, n - 1)]
            if np.isnan(ob) or np.isnan(oa):
                pick, drop = 0.5, 0.5          # occupancy unknown: split evenly
            else:
                pick, drop = max(oa - ob, 0.0), max(ob - oa, 0.0)
            rows.append({
                "i0": i, "i1": j,
                "ts_start": df["ts"].iloc[i], "ts_end": df["ts"].iloc[j],
                "lat": float(np.median(df["lat"].iloc[i:j + 1])),
                "lon": float(np.median(df["lon"].iloc[i:j + 1])),
                "dwell_s": float(dwell),
                "kind": "stop" if dwell <= cfg.stop_max_s else "idle",
                "pickups": float(pick), "dropoffs": float(drop),
                "dist_m": float(df["dist_m"].iloc[i]),
            })
        i = j + 1
    return pd.DataFrame(rows)


def detect_harsh(df, cfg):
    """Harsh acceleration / braking from the smoothed speed series."""
    v = df["speed_kmh"].to_numpy() / 3.6
    dt = np.maximum(np.diff(df["t_s"].to_numpy()), 1e-3)
    a = np.diff(v) / dt
    idx = np.where((np.abs(a) > cfg.harsh_acc_ms2) & (np.maximum(v[1:], v[:-1]) > 2.8))[0] + 1
    return pd.DataFrame({
        "ts": df["ts"].iloc[idx].to_numpy(),
        "lat": df["lat"].iloc[idx].to_numpy(),
        "lon": df["lon"].iloc[idx].to_numpy(),
        "dist_m": df["dist_m"].iloc[idx].to_numpy(),
        "kind": np.where(a[idx - 1] > 0, "harsh_accel", "harsh_brake"),
        "magnitude": np.abs(a[idx - 1]),
    })
