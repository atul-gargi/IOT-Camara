import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import { deviceStatus } from "../deviceStatus.js";
import { CLASSIFICATION_COLOR, DEFAULT_COLOR, deviceDivIcon, clusterDivIcon, fmtDateTime, addBaseTileLayer } from "../mapIcons.js";

export default function MapView({ devices, incidents, focusDevice, height = 420, onViewDeviceRegistry, active }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersLayerRef = useRef(null);
  const groupLinesLayerRef = useRef(null);
  const markersByIccidRef = useRef({});
  // Tracks WHICH devices were last plotted (not just that `devices` changed identity --
  // a plain data refresh with the exact same device set shouldn't yank the user's own
  // pan/zoom back every poll) so the map only auto-fits when the actual set of devices
  // being shown changes -- e.g. selecting a different scenario on Simulators (2026-11-24
  // feature request: "Map should adjust automatically ... if devices for selected scenario
  // are out of view").
  const lastDeviceSetKeyRef = useRef(null);
  // Read inside the map-setup effect below (which only runs once, on mount) via a ref
  // rather than a dependency, so a new `onViewDeviceRegistry` identity on every render
  // doesn't force the whole map to be torn down and recreated.
  const onViewDeviceRegistryRef = useRef(onViewDeviceRegistry);
  useEffect(() => {
    onViewDeviceRegistryRef.current = onViewDeviceRegistry;
  }, [onViewDeviceRegistry]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    mapRef.current = L.map(containerRef.current, { scrollWheelZoom: true }).setView([-28, 148], 5);
    addBaseTileLayer(mapRef.current);
    groupLinesLayerRef.current = L.layerGroup().addTo(mapRef.current);
    // "Link from Map pop-up for a Device, for user to click Device ID and it takes to
    // corresponding entry in Device Register" (2026-11-24 feature request) -- the popup's
    // content is plain HTML (bindPopup below), not React, so the click has to be wired up
    // imperatively here once Leaflet actually inserts that HTML into the DOM.
    mapRef.current.on("popupopen", (e) => {
      const el = e.popup.getElement?.();
      const link = el?.querySelector(".device-popup-link");
      if (link) {
        link.onclick = (evt) => {
          evt.preventDefault();
          onViewDeviceRegistryRef.current?.(link.dataset.iccid);
        };
      }
    });
    // Clustered (not a plain layerGroup) so that overlapping markers at a zoomed-out
    // level collapse into a single badge showing how many devices are under it, instead
    // of silently stacking markers on top of each other. Custom iconCreateFunction (fix
    // 2026-11-21): the stock one colors a cluster purely by device COUNT, always some
    // shade of amber/orange regardless of severity -- see clusterDivIcon's docstring for
    // the real red/amber/grey/teal-by-worst-member logic this replaces it with.
    markersLayerRef.current = L.markerClusterGroup({
      maxClusterRadius: 40,
      iconCreateFunction: (cluster) => {
        const children = cluster.getAllChildMarkers();
        const anyBreach = children.some((m) => m.deviceMeta?.isBreach);
        const anyPending = children.some((m) => m.deviceMeta?.hasPendingAction);
        const anyUnhealthy = children.some((m) => m.deviceMeta?.isUnhealthy);
        const anyCritical = children.some((m) => m.deviceMeta?.isCritical);
        const severity = anyBreach ? "red" : anyPending ? "amber" : anyUnhealthy ? "grey" : "teal";
        return clusterDivIcon(children.length, severity, anyCritical);
      },
    }).addTo(mapRef.current);
    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!markersLayerRef.current) return;
    markersLayerRef.current.clearLayers();
    groupLinesLayerRef.current.clearLayers();
    markersByIccidRef.current = {};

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

    const fitPoints = [];
    for (const d of devices) {
      const geofence = d.expected_geofence;
      if (!geofence || geofence.lat == null) continue;
      const incident = latestByDevice[d.iccid];
      const color = incident ? (CLASSIFICATION_COLOR[incident.classification] || DEFAULT_COLOR) : DEFAULT_COLOR;

      const status = deviceStatus(incident, incidents);

      // "Last location" prefers Continuum's own last Location Retrieval reading
      // (last_known_lat/lon/at -- see Device model docstring: CAMARA has no location
      // history of its own) over the registered expected_geofence, since the geofence
      // is where the asset is *supposed* to be, not necessarily the last place it was
      // actually observed. Fix 2026-11-21: this preference was only applied to the popup
      // TEXT -- the marker itself was still always planted at geofence.lat/lon, so a
      // device that had moved (e.g. the Fleet Pulse truck) showed its popup correctly but
      // its pin stayed stuck at the home depot.
      const hasLiveReading = d.last_known_lat != null && d.last_known_lon != null;
      const lastLat = hasLiveReading ? d.last_known_lat : geofence.lat;
      const lastLon = hasLiveReading ? d.last_known_lon : geofence.lon;
      const lastUpdate = fmtDateTime(d.last_known_at);
      fitPoints.push([lastLat, lastLon]);

      const marker = L.marker([lastLat, lastLon], {
        icon: deviceDivIcon(d.asset_type, color, status.kind),
      });
      // Read by the cluster's iconCreateFunction (map-setup effect above) to color a
      // collapsed cluster by the worst thing actually inside it, not just its device count.
      marker.deviceMeta = {
        isBreach: status.kind === "suspended" || status.kind === "flagged",
        hasPendingAction: incident?.actions?.some((a) => a.status === "pending-approval") ?? false,
        isUnhealthy: status.kind !== "healthy" && status.kind !== "resolved",
        isCritical: d.criticality_tier === "safety-critical",
      };

      const popupLines = [
        `<div style="font-size:13px;line-height:1.5;min-width:220px;">`,
        `<div style="font-weight:700;margin-bottom:2px;">${d.asset_name}</div>`,
        `<div>Device ID (ICCID): <a href="#" class="device-popup-link" data-iccid="${d.iccid}" style="color:var(--accent);text-decoration:underline;cursor:pointer;" title="Open in Device Register"><code>${d.iccid}</code></a></div>`,
        `<div>Customer: ${d.customer_id || "—"}</div>`,
        `<div>Type: ${d.asset_type}${d.mobility_type === "mobile" ? " (mobile)" : " (fixed)"}</div>`,
        `<div>Last location: ${lastLat.toFixed(4)}, ${lastLon.toFixed(4)}${hasLiveReading ? "" : " (registered geofence — no live reading yet)"}</div>`,
        `<div>Last update: ${lastUpdate || "no reading yet"}</div>`,
        d.criticality_tier === "safety-critical"
          ? `<div style="color:#b91c1c">safety-critical asset</div>`
          : `<div>standard asset</div>`,
        `<div style="margin-top:4px;">Status: <strong style="color:${status.color}">${status.label}</strong></div>`,
      ];
      if (incident) {
        popupLines.push(`<div>Classification: ${incident.classification} (confidence ${incident.confidence_score?.toFixed(1)}%)</div>`);
        if (incident.group_incident_id) {
          const siblings = (membersByGroup[incident.group_incident_id] || [])
            .filter((m) => m.iccid !== d.iccid)
            .map((m) => deviceByIccid[m.iccid]?.asset_name || m.iccid);
          popupLines.push(
            `<div><em>part of correlated incident #${incident.group_incident_id}</em>` +
            (siblings.length ? ` with: ${siblings.join(", ")}` : "") + `</div>`
          );
        }
      } else {
        popupLines.push(`<div>no incidents yet</div>`);
      }
      popupLines.push(`</div>`);
      // Default Leaflet popup behavior: click the marker to open, click anywhere else
      // on the map (or another marker) to close -- no extra wiring needed for that.
      marker.bindPopup(popupLines.join(""));
      marker.addTo(markersLayerRef.current);
      markersByIccidRef.current[d.iccid] = marker;
    }

    // Auto-fit to whichever devices are actually being shown, but only when that SET
    // changed (not on every incident-status refresh of the same devices) -- e.g.
    // Simulators switching which scenario is selected, or Dashboard's filters narrowing
    // the fleet. `focusDevice` (below) already handles "zoom to this one specific
    // device" and takes priority when both would otherwise fire from the same update.
    const deviceSetKey = devices.map((d) => d.iccid).sort().join(",");
    if (deviceSetKey !== lastDeviceSetKeyRef.current) {
      lastDeviceSetKeyRef.current = deviceSetKey;
      if (fitPoints.length === 1) {
        mapRef.current.setView(fitPoints[0], 12);
      } else if (fitPoints.length > 1) {
        mapRef.current.fitBounds(L.latLngBounds(fitPoints), { padding: [40, 40], maxZoom: 14 });
      }
    }
  }, [devices, incidents]);

  // Re-fits Leaflet's internal size tracking when this map becomes visible again after
  // being hidden via `display:none` (2026-11-24: Simulators keeps its own state -- and
  // this map -- mounted-but-hidden across tab switches, the same pattern Fleet Pulse
  // already uses, rather than losing the current selection on every navigate-away).
  // Leaflet sizes itself against the container's dimensions at creation/update time, which
  // are zero while hidden, so coming back needs an explicit nudge -- same fix Fleet Pulse
  // already applies to its own map for the same reason. A caller that's never hidden (e.g.
  // Dashboard, which unmounts/remounts this component fresh each time) just never passes
  // `active`, so this never fires there -- harmless either way.
  useEffect(() => {
    if (!active || !mapRef.current) return;
    mapRef.current.invalidateSize();
  }, [active]);

  // Dashboard tiles (2026-11-25) can be resized by the user by dragging a corner handle --
  // Leaflet has no way to know its container changed size unless told, so without this a
  // resized map tile keeps rendering at its old size/pan until some unrelated prop change
  // happens to also trigger the `active` effect above.
  useEffect(() => {
    if (!containerRef.current || !mapRef.current) return;
    const ro = new ResizeObserver(() => mapRef.current?.invalidateSize());
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  // "Show on map" from Device Register (2026-11-21): zoom/pan to a specific device's
  // marker and open its popup, even if it's currently collapsed inside a cluster --
  // `zoomToShowLayer` is markercluster's own way of doing that (plain `openPopup()` doesn't
  // work until the marker is actually un-clustered and visible).
  useEffect(() => {
    if (!focusDevice || !markersLayerRef.current) return;
    const marker = markersByIccidRef.current[focusDevice.iccid];
    if (!marker) return;
    markersLayerRef.current.zoomToShowLayer(marker, () => marker.openPopup());
  }, [focusDevice]);

  // No wrapping div around the map container (fix 2026-11-25: "Nothing is showing in Live
  // fleet map") -- an outer <div> here has no explicit height of its own, so when `height`
  // is a percentage (Dashboard's resizable map tile passes height="100%") the map container
  // resolves its 100% against that height-less, auto-sized wrapper and collapses to 0px.
  // Returning the sized div directly lets it size against whatever the actual flex/fixed
  // parent provides, the same way a plain pixel `height` always worked.
  return <div ref={containerRef} style={{ height, borderRadius: 10, border: "1px solid var(--border)" }} />;
}
