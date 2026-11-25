"""Geo-normalization module (spec §9 / §14.1).

Converts the location formats used across the APIs into a common
representation and computes overlap scores:
  - Telstra CAMARA circle/polygon (Location Retrieval/Verification)
  - Telstra WKT MULTIPOLYGON (Network Availability affected_area)

All comparisons are area-overlap based (the same (R ∩ N) / N * 100 CAMARA
matchRate formula everywhere), not raw point-distance -- a point-distance-based
3-way comparison against a Cisco "session location" and device-reported GPS used
to live here, removed because neither of those two inputs has any real API
backing (Cisco Control Center's documented Get Session Details response has no
location field at all; device-reported GPS had no ingestion path of its own) --
see triage.py's score_spoof docstring.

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


def area_overlap_percent(area_a: dict, area_b: dict) -> float:
    """Overlap between two {lat, lon, radius_m} circular readings -- e.g. a device's newly
    retrieved position vs. its last-known one -- using the same (R ∩ N) / N * 100 matchRate
    formula as everywhere else in this module, rather than comparing raw center distance.
    `area_b` is the reference/denominator (N): "what fraction of the reference area does the
    new reading still cover". This correctly treats a reading that simply got MORE precise
    (smaller radius, same true position) as still overlapping, instead of registering as
    "moved" purely because the circle shrank."""
    poly_a = circle_to_polygon(area_a["lat"], area_a["lon"], area_a["radius_m"])
    poly_b = circle_to_polygon(area_b["lat"], area_b["lon"], area_b["radius_m"])
    return matchrate_overlap_percent(poly_a, poly_b)
