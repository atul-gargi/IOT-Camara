import L from "leaflet";

// Mirrors the badge colors in styles.css so a device's marker matches its
// incident-card color everywhere else in the dashboard (spec §9's severity
// color-coding, extended to the map -- Opus review M11b). Shared between MapView.jsx
// and JourneyPage.jsx so both render the exact same truck/status icon, not two
// independently-drifting copies.
export const CLASSIFICATION_COLOR = {
  "outage-caused": "#6b7280",
  "device-fault": "#b45309",
  "anomalous-usage": "#b45309",
  "insufficient-evidence": "#b45309",
  "location-identity-inconsistency": "#b91c1c",
  "outage-transit-amber": "#b45309",
  "outage-transit-red": "#b91c1c",
};
export const DEFAULT_COLOR = "#0d9488"; // teal -- no incident yet, device assumed healthy

// Parses the one WKT shape the backend actually hands the frontend -- a flat
// "POLYGON((lon lat, lon lat, ...))" string (geo.py/scenario JSONs, e.g. Scenario 4's
// authored outage area) -- into Leaflet's [lat, lon] point order. No WKT library pulled in
// for just this one shape; returns null for anything else (multi-ring, MULTIPOLYGON, etc.)
// rather than guessing, since none of the current scenarios produce those.
export function parseWktPolygon(wkt) {
  if (!wkt) return null;
  const match = /^POLYGON\s*\(\(([^)]+)\)\)$/i.exec(wkt.trim());
  if (!match) return null;
  const points = match[1].split(",").map((pair) => {
    const [lon, lat] = pair.trim().split(/\s+/).map(Number);
    return [lat, lon];
  });
  return points.some((p) => p.some((n) => Number.isNaN(n))) ? null : points;
}

// Base glyph per asset type -- a mobile asset (truck) gets a vehicle icon, a fixed
// sensor/pump/generator gets something that reads as "stationary equipment", so the
// marker itself communicates what kind of thing this is, not just where it is.
const ASSET_ICON = {
  truck: "🚚",
  "depot-sensor": "📡",
  pump: "🚰",
  generator: "⚡",
};
const DEFAULT_ASSET_ICON = "📍";

// Small corner badge per `deviceStatus().kind` -- communicates the CURRENT decision/
// action state at a glance (waiting on a human, dispatched, suspended, etc.) without
// having to open the popup first.
const STATUS_BADGE = {
  healthy: "✓",
  "awaiting-decision": "❔",
  suppressed: "⦸",
  escalated: "⚠",
  "pending-approval": "⏳",
  suspended: "⛔",
  flagged: "❗",
  dispatched: "🔧",
  "held-for-review": "👁",
  resolved: "✓",
  monitoring: "⚠",
  rerouted: "↪",
};

export function deviceDivIcon(assetType, color, statusKind) {
  const glyph = ASSET_ICON[assetType] || DEFAULT_ASSET_ICON;
  const badge = STATUS_BADGE[statusKind] || "";
  return L.divIcon({
    className: "device-marker-icon",
    html: `
      <div style="position:relative;width:32px;height:32px;">
        <div style="width:32px;height:32px;border-radius:50%;background:${color};
                    display:flex;align-items:center;justify-content:center;
                    font-size:16px;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,0.45);">
          ${glyph}
        </div>
        ${badge ? `
        <div style="position:absolute;bottom:-3px;right:-3px;width:16px;height:16px;border-radius:50%;
                    background:#fff;border:1.5px solid ${color};display:flex;align-items:center;
                    justify-content:center;font-size:10px;line-height:1;">
          ${badge}
        </div>` : ""}
      </div>
    `,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -16],
  });
}

// Cluster badge color (fix 2026-11-21): leaflet.markercluster's DEFAULT iconCreateFunction
// colors a cluster purely by how many markers are inside it (small/medium/large count
// bands, always the same stock yellow/orange/red regardless of what's actually wrong with
// those devices) -- so zooming out always painted clusters amber no matter their real
// severity. MapView now passes its own iconCreateFunction that reads each child marker's
// `deviceMeta` (set when the marker is created) and colors the whole cluster by the WORST
// status actually inside it: red if any member has a real breach (SIM suspended, or an
// unresolved location/identity mismatch or exceeded-tolerance reroute), amber if any member
// has an action genuinely pending human approval (even with no breach yet), grey/teal
// otherwise -- plus a small corner badge if any member is a safety-critical asset, so a
// collapsed cluster doesn't hide that a critical-cargo/essential-service device is inside.
const CLUSTER_COLOR = { red: "#b91c1c", amber: "#b45309", grey: "#6b7280", teal: "#0d9488" };

export function clusterDivIcon(count, severity, hasCritical) {
  const color = CLUSTER_COLOR[severity] || CLUSTER_COLOR.teal;
  return L.divIcon({
    className: "device-cluster-icon",
    html: `
      <div style="position:relative;width:40px;height:40px;">
        <div style="width:40px;height:40px;border-radius:50%;background:${color};
                    display:flex;align-items:center;justify-content:center;
                    font-size:14px;font-weight:700;color:#fff;border:2px solid #fff;
                    box-shadow:0 1px 3px rgba(0,0,0,0.45);">
          ${count}
        </div>
        ${hasCritical ? `
        <div style="position:absolute;bottom:-3px;right:-3px;width:16px;height:16px;border-radius:50%;
                    background:#fff;border:1.5px solid ${color};display:flex;align-items:center;
                    justify-content:center;font-size:10px;line-height:1;" title="includes a safety-critical asset">
          🛡
        </div>` : ""}
      </div>
    `,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}

export function fmtDateTime(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

// Base tile layer shared by MapView.jsx and JourneyPage.jsx.
//
// History (2026-11-21): started as tile.openstreetmap.org directly -- OSM's own tile
// servers return a hard "access blocked" page to traffic their usage policy doesn't like,
// which includes requests that look like they're coming through a datacenter/proxy IP
// rather than a real end-user browser, exactly what VS Code's port-forwarding tunnel
// looks like to them. Switched to CARTO's basemaps.cartocdn.com as the drop-in
// replacement -- but that now hard-requires a CARTO API key even for the free light/dark
// basemaps (confirmed live: "API KEY REQUIRED", carto.com/basemaps/apikey), so it 403s
// unconfigured just the same, including on localhost.
//
// Esri's World Street Map tile service doesn't require a key for this kind of attributed,
// non-commercial use and is a long-standing stable default in Leaflet demos -- no account,
// no key, same raster {z}/{x}/{y} contract.
export function addBaseTileLayer(map) {
  return L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    {
      attribution:
        "Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ, USGS, Intermap, iPC, NRCAN, Esri Japan, METI, Esri China (Hong Kong), Esri (Thailand), TomTom",
      maxZoom: 19,
    }
  ).addTo(map);
}
