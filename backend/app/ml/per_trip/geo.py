"""Small geometry helpers (no GIS dependency needed)."""
import math

import numpy as np

R_EARTH = 6371008.8

# Reference points used to give routes/stops/hotspots human names.
# Add or edit freely (lat, lon).
LANDMARKS = {
    "Swargate": (18.5018, 73.8636),
    "Katraj": (18.4575, 73.8677),
    "Hinjewadi": (18.5912, 73.7389),
    "Baner": (18.5590, 73.7868),
    "Pune University": (18.5530, 73.8250),
    "Shivajinagar": (18.5308, 73.8475),
    "Kothrud": (18.5074, 73.8077),
    "Deccan": (18.5167, 73.8409),
    "Hadapsar": (18.5009, 73.9260),
    "Magarpatta": (18.5146, 73.9290),
    "Kharadi": (18.5511, 73.9400),
}


def haversine_m(lat1, lon1, lat2, lon2):
    lat1, lon1, lat2, lon2 = (np.radians(np.asarray(v, dtype=float))
                              for v in (lat1, lon1, lat2, lon2))
    a = (np.sin((lat2 - lat1) / 2) ** 2
         + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2)
    return 2 * R_EARTH * np.arcsin(np.sqrt(a))


def to_xy(lat, lon, lat0, lon0):
    """Local equirectangular projection to metres around (lat0, lon0)."""
    x = np.radians(np.asarray(lon, dtype=float) - lon0) * R_EARTH * math.cos(math.radians(lat0))
    y = np.radians(np.asarray(lat, dtype=float) - lat0) * R_EARTH
    return x, y


def path_length_m(lat, lon):
    lat, lon = np.asarray(lat, float), np.asarray(lon, float)
    if len(lat) < 2:
        return 0.0
    return float(np.sum(haversine_m(lat[:-1], lon[:-1], lat[1:], lon[1:])))


def resample(lat, lon, n):
    """Resample a polyline to n points evenly spaced by distance."""
    lat, lon = np.asarray(lat, float), np.asarray(lon, float)
    d = np.r_[0.0, np.cumsum(haversine_m(lat[:-1], lon[:-1], lat[1:], lon[1:]))]
    if d[-1] == 0:
        return np.full(n, lat[0]), np.full(n, lon[0])
    t = np.linspace(0, d[-1], n)
    return np.interp(t, d, lat), np.interp(t, d, lon)


def nearest_landmark(lat, lon, max_m=1500.0):
    """Name of the closest landmark within max_m, else None."""
    best, best_d = None, max_m
    for name, (la, lo) in LANDMARKS.items():
        d = float(haversine_m(lat, lon, la, lo))
        if d <= best_d:
            best, best_d = name, d
    return best
