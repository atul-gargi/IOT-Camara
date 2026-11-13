"""Geo-normalization module (spec §9 / §14.1).

Converts the three location formats used across the APIs into a common
representation and computes overlap/disagreement scores:
  - Telstra CAMARA circle/polygon (Location Retrieval/Verification)
  - Telstra WKT MULTIPOLYGON (Network Availability affected_area)
  - Cisco session/cell context (approximated as a point)

Uses a local equirectangular projection (meters per degree at the relevant
latitude) rather than a full geodesic library -- sufficient accuracy for the
regional/suburb-scale distances in this POC.
"""
import math

from shapely.geometry import Point
from shapely import wkt as shapely_wkt

METERS_PER_DEG_LAT = 111320.0


def _meters_per_deg_lon(lat: float) -> float:
    return METERS_PER_DEG_LAT * math.cos(math.radians(lat))


def circle_to_polygon(lat: float, lon: float, radius_m: float, resolution: int = 32):
    """Approximate a lat/lon circle as a shapely polygon in degree-space."""
    deg_radius_lat = radius_m / METERS_PER_DEG_LAT
    deg_radius_lon = radius_m / max(_meters_per_deg_lon(lat), 1e-6)
    scale = (deg_radius_lat + deg_radius_lon) / 2.0
    return Point(lon, lat).buffer(scale, resolution=resolution)


def matchrate_overlap_percent(reported_poly, requested_poly) -> float:
    """Telstra matchRate formula: (R ∩ N) / N * 100."""
    if requested_poly.area == 0:
        return 0.0
    inter = reported_poly.intersection(requested_poly).area
    return max(0.0, min(100.0, (inter / requested_poly.area) * 100.0))


def outage_overlap_percent(device_geofence: dict, outage_affected_area_wkt: str | None,
                            suburb_match: bool) -> float:
    """Overlap between a device's expected geofence and an outage's affected area.

    Falls back to a binary suburb/postcode match when no WKT polygon is
    present on the outage event (Network Availability doesn't always include
    affected_area).
    """
    device_poly = circle_to_polygon(device_geofence["lat"], device_geofence["lon"],
                                     device_geofence["radius_m"])
    if outage_affected_area_wkt:
        outage_poly = shapely_wkt.loads(outage_affected_area_wkt)
        return matchrate_overlap_percent(outage_poly, device_poly)
    return 100.0 if suburb_match else 0.0


def haversine_km(lat1, lon1, lat2, lon2) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlambda / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def pairwise_disagreement_km_scaled(p1: tuple[float, float] | None, p2: tuple[float, float] | None,
                                     threshold_km: float = 5.0) -> float | None:
    """Scaled distance between exactly two points, same 0-100 scale as
    three_way_disagreement. Used for corroboration source C (§15.1), which
    needs a Cisco-session-vs-device-GPS distance that is NOT the same
    figure as the 3-way `D` used in the location-spoofed score formula --
    see triage.py's corroboration_count docstring for why conflating them
    was a bug (Opus review finding C1)."""
    if p1 is None or p2 is None:
        return None
    d = haversine_km(p1[0], p1[1], p2[0], p2[1])
    return max(0.0, min(100.0, (d / threshold_km) * 100.0))


def three_way_disagreement(points: list[tuple[float, float] | None],
                            threshold_km: float = 5.0) -> float:
    """`D` in §14.1: 0 = all sources agree, 100 = max pairwise distance >= threshold_km.

    `points` is a list of (lat, lon) tuples from each available source
    (Telstra network location, Cisco session location, device-reported GPS);
    entries that are None (signal unavailable) are skipped.
    """
    pts = [p for p in points if p is not None]
    if len(pts) < 2:
        return 0.0
    max_dist = 0.0
    for i in range(len(pts)):
        for j in range(i + 1, len(pts)):
            d = haversine_km(pts[i][0], pts[i][1], pts[j][0], pts[j][1])
            max_dist = max(max_dist, d)
    return max(0.0, min(100.0, (max_dist / threshold_km) * 100.0))
