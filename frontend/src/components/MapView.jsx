import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";

// Mirrors the badge colors in styles.css so a device's marker matches its
// incident-card color everywhere else in the dashboard (spec §9's severity
// color-coding, extended to the map -- Opus review M11b, no map existed
// before despite §9/FR-13/§17.2 all describing one).
const CLASSIFICATION_COLOR = {
  "outage-caused": "#6b7280",
  "device-fault": "#b45309",
  "anomalous-usage": "#b45309",
  "insufficient-evidence": "#b45309",
  "location-spoofed": "#b91c1c",
};
const DEFAULT_COLOR = "#0d9488"; // teal -- no incident yet, device assumed healthy

export default function MapView({ devices, incidents }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersLayerRef = useRef(null);
  const groupLinesLayerRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    mapRef.current = L.map(containerRef.current, { scrollWheelZoom: true }).setView([-28, 148], 5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(mapRef.current);
    groupLinesLayerRef.current = L.layerGroup().addTo(mapRef.current);
    // Clustered (not a plain layerGroup) so that overlapping markers at a zoomed-out
    // level collapse into a single badge showing how many devices are under it, instead
    // of silently stacking markers on top of each other.
    markersLayerRef.current = L.markerClusterGroup({ maxClusterRadius: 40 }).addTo(mapRef.current);
    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!markersLayerRef.current) return;
    markersLayerRef.current.clearLayers();
    groupLinesLayerRef.current.clearLayers();

    const deviceByIccid = {};
    for (const d of devices) deviceByIccid[d.iccid] = d;

    // Most recent incident per device, since a device can have several across scenario re-runs.
    const latestByDevice = {};
    for (const inc of incidents) {
      if (!inc.device_iccid) continue;
      const existing = latestByDevice[inc.device_iccid];
      if (!existing || new Date(inc.created_at) > new Date(existing.created_at)) {
        latestByDevice[inc.device_iccid] = inc;
      }
    }

    // A map marker is necessarily per-DEVICE (only a device has a lat/lon; a correlated
    // parent incident is an abstraction over several devices and has no location of its
    // own). But when 2+ of these device markers share the same group_incident_id, that
    // grouping needs to be VISIBLE on the map, not just inferrable from matching colors --
    // two unrelated same-classification outages (e.g. Scenario 8's Lismore vs. Brisbane)
    // would otherwise look identical. Drawing a dashed connector between a group's members
    // and naming the group explicitly in each popup makes "these are one incident" visible
    // without having to click through every marker.
    const membersByGroup = {};
    for (const [iccid, inc] of Object.entries(latestByDevice)) {
      if (inc.group_incident_id) {
        (membersByGroup[inc.group_incident_id] ||= []).push({ iccid, incident: inc });
      }
    }

    for (const [groupId, members] of Object.entries(membersByGroup)) {
      if (members.length < 2) continue;
      const points = members
        .map((m) => deviceByIccid[m.iccid]?.expected_geofence)
        .filter((g) => g && g.lat != null)
        .map((g) => [g.lat, g.lon]);
      if (points.length < 2) continue;
      const color = CLASSIFICATION_COLOR[members[0].incident.classification] || DEFAULT_COLOR;
      const shape = points.length === 2
        ? L.polyline(points, { color, weight: 2, dashArray: "6 6", opacity: 0.8 })
        : L.polygon(points, { color, weight: 2, dashArray: "6 6", fill: false, opacity: 0.8 });
      shape.bindTooltip(`Correlated incident #${groupId} — ${members.length} sites`, { sticky: true });
      shape.addTo(groupLinesLayerRef.current);
    }

    for (const d of devices) {
      const geofence = d.expected_geofence;
      if (!geofence || geofence.lat == null) continue;
      const incident = latestByDevice[d.iccid];
      const color = incident ? (CLASSIFICATION_COLOR[incident.classification] || DEFAULT_COLOR) : DEFAULT_COLOR;

      const marker = L.circleMarker([geofence.lat, geofence.lon], {
        radius: 10,
        color,
        fillColor: color,
        fillOpacity: 0.6,
        weight: 2,
      });

      const popupLines = [
        `<strong>${d.asset_name}</strong>`,
        `${d.suburb}, ${d.state} ${d.postcode}`,
        d.criticality_tier === "safety-critical" ? `<span style="color:#b91c1c">safety-critical</span>` : "standard",
      ];
      if (incident) {
        popupLines.push(`classification: <strong>${incident.classification}</strong>`);
        popupLines.push(`status: ${incident.status}`);
        popupLines.push(`confidence: ${incident.confidence_score?.toFixed(1)}%`);
        if (incident.group_incident_id) {
          const siblings = (membersByGroup[incident.group_incident_id] || [])
            .filter((m) => m.iccid !== d.iccid)
            .map((m) => deviceByIccid[m.iccid]?.asset_name || m.iccid);
          popupLines.push(
            `<em>part of correlated incident #${incident.group_incident_id}</em>` +
            (siblings.length ? ` with: ${siblings.join(", ")}` : "")
          );
        }
      } else {
        popupLines.push("no incidents yet");
      }
      marker.bindPopup(popupLines.join("<br/>"));
      marker.addTo(markersLayerRef.current);
    }
  }, [devices, incidents]);

  return (
    <div>
      <h2>Map</h2>
      <p style={{ color: "#6b7280" }}>
        One marker per device (only a device has a location — a correlated parent incident is
        an abstraction over several devices and has no location of its own). Color = most recent
        incident classification (grey = outage-caused, amber = device-fault/anomalous-usage/
        insufficient-evidence, red = location-spoofed, teal = no incident yet). A dashed line/outline
        connects devices sharing the same correlated parent incident, so e.g. Scenario 4's 4 sites
        or Scenario 8's 2 separate outage groups are visibly distinct rather than just
        coincidentally same-colored. When zoomed out far enough that nearby devices would
        overlap, they collapse into a single numbered cluster badge — zoom in or click the
        badge to split them apart. Click a marker for details.
      </p>
      <div ref={containerRef} style={{ height: 480, borderRadius: 10, border: "1px solid var(--border)" }} />
    </div>
  );
}
