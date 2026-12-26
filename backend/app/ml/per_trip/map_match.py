"""Stage 3 - map matching. mode 'off' passes points through unchanged.
mode 'osrm' snaps them to roads using an OSRM /match server (100 points per call)."""
import numpy as np


def map_match(df, cfg):
    df = df.copy()
    df["matched"] = False
    if cfg.map_match_mode != "osrm" or len(df) < 2:
        return df
    import requests

    lat, lon = df["lat"].to_numpy().copy(), df["lon"].to_numpy().copy()
    matched = np.zeros(len(df), bool)
    for s in range(0, len(df), 100):
        e = min(s + 100, len(df))
        if e - s < 2:
            continue
        coords = ";".join(f"{lon[k]:.6f},{lat[k]:.6f}" for k in range(s, e))
        try:
            r = requests.get(
                f"{cfg.osrm_url}/match/v1/driving/{coords}",
                params={"overview": "false", "gaps": "ignore",
                        "radiuses": ";".join(["35"] * (e - s))},
                timeout=15)
            js = r.json()
        except Exception:
            continue
        if js.get("code") != "Ok":
            continue
        for k, tp in enumerate(js.get("tracepoints", [])):
            if tp:
                lon[s + k], lat[s + k] = tp["location"]
                matched[s + k] = True
    df["lat"], df["lon"], df["matched"] = lat, lon, matched
    return df
