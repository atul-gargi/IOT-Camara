import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import { deviceStatus } from "../deviceStatus.js";
import { CLASSIFICATION_COLOR, DEFAULT_COLOR, deviceDivIcon, clusterDivIcon, fmtDateTime, addBaseTileLayer, parseWktPolygon } from "../mapIcons.js";

export default function MapView({ devices, incidents, focusDevice, focusOutage, height = 420, onViewDeviceRegistry, active }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersLayerRef = useRef(null);
  const groupLinesLayerRef = useRef(null);
  // Outage zones (2026-11-28 feature request: "is there an Outage ID ... and can outage be
  // shown on map by plotting a circle or polygon?") -- a real authored WKT polygon when a
  // scenario provides one (Scenario 4), else a demo-radius circle around the matched
  // suburb (Scenario 8 and every suburb-only match, which has no real polygon at all).
  // Keyed by outage_key so "Show on map" (focusOutage) can find the right shape to pan to.
  const outageZonesLayerRef = useRef(null);
  const outageShapesByKeyRef = useRef({});
  const markersByIccidRef = useRef({});
  // Per-device {lat, lon, icon, popupHtml} snapshot + a dedicated non-clustered "spotlight"
  // marker for "Show on map" -- see the focusDevice effect below for why this doesn't just
  // reuse the cluster-managed marker in markersByIccidRef.
  const focusDataByIccidRef = useRef({});
  const focusMarkerRef = useRef(null);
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
    outageZonesLayerRef.current = L.layerGroup().addTo(mapRef.current);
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
    outageZonesLayerRef.current.clearLayers();
    markersByIccidRef.current = {};
    focusDataByIccidRef.current = {};
    outageShapesByKeyRef.current = {};

    // One zone per distinct outage_key, drawn from whichever device-level incident first
    // carries it -- a correlated parent has no api_calls/geometry of its own (synthesized,
    // not run through the real pipeline), so only member/standalone incidents ever supply
    // outage_area_wkt/outage_geofence (see incidents.py's _outage_geometry).
    //
    // 2026-11-28 fix: a resolved incident used to be skipped entirely, on the reasoning
    // that a cleared outage (Simulators "Clear outage") or a full "Reset demo data" should
    // remove its shape too -- but Scenario 4's SCRIPTED restoration (`restoration` in its
    // own JSON) resolves the incident the INSTANT it's created (the delay_seconds only
    // backdates the recorded downtime, it doesn't delay the status flip in real time), so
    // its real authored WKT polygon -- the whole reason polygon support was added -- could
    // never actually be seen on the map. `resolved_by` distinguishes the two cases: a
    // scripted auto-restoration sets it to "auto" (scenario_player.py's run_scenario); a
    // manual Clear outage/Mark resolved always goes through resolve_incident_fn's default
    // operator="operator". A full Reset deletes the incident rows outright, so there's
    // nothing left to filter either way. Only the manually-cleared case still disappears;
    // a scripted resolution stays visible, just muted, so the real geometry is reachable.
    const outageZonesByKey = new Map();
    for (const inc of incidents) {
      if (!inc.device_iccid || !inc.outage_key) continue;
      if (inc.status === "resolved" && inc.resolved_by !== "auto") continue;
      if (outageZonesByKey.has(inc.outage_key)) continue;
      if (!inc.outage_area_wkt && !inc.outage_geofence) continue;
      outageZonesByKey.set(inc.outage_key, inc);
    }
    for (const [key, inc] of outageZonesByKey) {
      const resolved = inc.status === "resolved";
      const color = resolved ? "#9ca3af" : (CLASSIFICATION_COLOR[inc.classification] || DEFAULT_COLOR);
      const polygonPoints = parseWktPolygon(inc.outage_area_wkt);
      let shape;
      if (polygonPoints) {
        shape = L.polygon(polygonPoints, { color, weight: 2, fillColor: color, fillOpacity: resolved ? 0.05 : 0.12, dashArray: "4 6" });
      } else if (inc.outage_geofence) {
        // No real polygon -- a suburb/state/postcode match only. A device's OWN geofence
        // radius (often ~200m) is too small to read as "the outage", so this uses a fixed,
        // clearly-approximate demo radius around the same point instead of that real one.
        shape = L.circle([inc.outage_geofence.lat, inc.outage_geofence.lon], {
          radius: 2000, color, weight: 2, fillColor: color, fillOpacity: resolved ? 0.04 : 0.1, dashArray: "4 6",
        });
      } else {
        continue;
      }
      const suffix = `${polygonPoints ? "" : " (approximate area — suburb match only)"}${resolved ? " — resolved" : ""}`;
      shape.bindTooltip(`Outage ${key}${suffix}`, { sticky: true });
      shape.addTo(outageZonesLayerRef.current);
      outageShapesByKeyRef.current[key] = shape;
    }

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

    // Two devices registered at the EXACT same lat/lon (e.g. a shared depot/site) crash
    // leaflet.markercluster's own internal split/merge animation -- confirmed directly:
    // clicking "Show on map" for one of a coincident pair threw "Cannot use '_leaflet_id'
    // in undefined" deep inside the library's _mergeSplitClusters, and the cluster was
    // left permanently un-expandable (no popup, no spiderfy, no way to reach the specific
    // device) -- 2026-11-28 bug report: "if the count of devices is more than 1, it is not
    // expandable ... for user to reach to its device." Zooming in can never separate two
    // points at zero pixel distance from each other, which is exactly the case the
    // library doesn't handle cleanly. Fix: nudge every repeat of an already-seen point a
    // few meters away in a small spiral (golden-angle, so repeats fan out legibly rather
    // than stacking in a line) -- enough to always give the cluster a real, non-zero
    // distance to resolve at full zoom, invisible at any zoom level a user would actually
    // look at. Only the MARKER's plotted position is nudged; `lastLat`/`lastLon` below
    // (used in the popup's own "Last location" text) stay the true, unnudged reading.
    const seenPointCounts = new Map();
    function jitteredMarkerPosition(lat, lon) {
      const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
      const n = seenPointCounts.get(key) || 0;
      seenPointCounts.set(key, n + 1);
      if (n === 0) return [lat, lon];
      const angle = n * 137.50776; // golden angle, degrees -- spreads repeats apart evenly
      const radiusDeg = 0.00015 * Math.sqrt(n); // ~15-20m at this latitude scale
      const rad = (angle * Math.PI) / 180;
      const latOffset = radiusDeg * Math.cos(rad);
      const lonOffset = (radiusDeg * Math.sin(rad)) / Math.cos((lat * Math.PI) / 180);
      return [lat + latOffset, lon + lonOffset];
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

      const [markerLat, markerLon] = jitteredMarkerPosition(lastLat, lastLon);
      const marker = L.marker([markerLat, markerLon], {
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
      const popupHtml = popupLines.join("");
      // Default Leaflet popup behavior: click the marker to open, click anywhere else
      // on the map (or another marker) to close -- no extra wiring needed for that.
      marker.bindPopup(popupHtml);
      marker.addTo(markersLayerRef.current);
      markersByIccidRef.current[d.iccid] = marker;
      // True (unjittered) position + icon + popup HTML, kept separately from the
      // cluster-managed marker above for "Show on map" to use (see the focusDevice effect
      // below) -- deliberately NOT the same object as `marker`, since that one lives
      // inside the cluster group and its visibility depends on clustering state this app
      // has no reliable control over.
      focusDataByIccidRef.current[d.iccid] = { lat: lastLat, lon: lastLon, icon: deviceDivIcon(d.asset_type, color, status.kind), popupHtml };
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

  // "Show on map" from Device Register/Action Register/Dashboard stats (2026-11-21,
  // extended 2026-11-28): zoom/pan to a specific device and open its popup, guaranteed,
  // regardless of clustering state.
  //
  // Previously used markercluster's own `zoomToShowLayer` (zoom + `getVisibleParent` +
  // `spiderfy` against the cluster-managed marker). That turned out unreliable two
  // different ways, both confirmed directly against this app's own data: (1) it threw a
  // real exception from inside the library's own `_mergeSplitClusters` for two devices
  // registered at the identical lat/lon ("not expandable ... for user to reach to its
  // device", then "Show on map from Action Register and then clicking any number stats,
  // the Dashboard does not load" -- the SAME uncaught exception firing again on the very
  // next re-render once the library's internal state was left inconsistent); (2) even
  // after removing the exact-duplicate-point case (the jitter fix above) and swapping to
  // a hand-rolled, try/catch-wrapped zoom+spiderfy, it STILL silently failed to resolve a
  // popup, because Dashboard clears its own filters whenever `focusDevice` changes, which
  // hands this component a new `devices` array reference even though the underlying fleet
  // is unchanged -- that alone makes the `[devices, incidents]` effect above rebuild the
  // ENTIRE cluster-managed marker layer (clearLayers + re-add) right around the same time,
  // leaving `getVisibleParent` looking at a stale, already-detached marker object.
  //
  // Rather than keep chasing the cluster library's own internal timing, this now sidesteps
  // it completely: a small dedicated marker, added directly to the map (never to the
  // cluster group), positioned at the device's TRUE (unjittered) location and given the
  // same icon/popup content a normal marker for it would have. Its visibility never
  // depends on clustering, spiderfying, or the cluster layer's rebuild timing at all --
  // there is nothing left to race.
  useEffect(() => {
    if (!focusDevice || !mapRef.current) return;
    const data = focusDataByIccidRef.current[focusDevice.iccid];
    if (!data) return;
    try {
      if (focusMarkerRef.current) {
        mapRef.current.removeLayer(focusMarkerRef.current);
        focusMarkerRef.current = null;
      }
      const marker = L.marker([data.lat, data.lon], { icon: data.icon, zIndexOffset: 1000 });
      marker.bindPopup(data.popupHtml);
      marker.addTo(mapRef.current);
      focusMarkerRef.current = marker;
      mapRef.current.setView([data.lat, data.lon], Math.max(mapRef.current.getZoom(), 15));
      marker.openPopup();
    } catch {
      // Never let a map-library quirk break the rest of the page -- worst case, the
      // device simply doesn't get spotlighted this time.
    }
  }, [focusDevice, devices]);

  // "Show on map" for an outage itself, not a device (2026-11-28 feature request: Alerts
  // page linking to "its drawn polygon/circle on map") -- same convention as the
  // focusDevice effect above, just panning to a shape's bounds instead of a marker's point.
  useEffect(() => {
    if (!focusOutage || !mapRef.current) return;
    const shape = outageShapesByKeyRef.current[focusOutage.key];
    if (!shape) return;
    try {
      mapRef.current.fitBounds(shape.getBounds(), { maxZoom: 13, padding: [40, 40] });
      shape.openTooltip();
    } catch {
      // Never let a map-library quirk break the rest of the page.
    }
  }, [focusOutage, incidents]);

  // No wrapping div around the map container (fix 2026-11-25: "Nothing is showing in Live
  // fleet map") -- an outer <div> here has no explicit height of its own, so when `height`
  // is a percentage (Dashboard's resizable map tile passes height="100%") the map container
  // resolves its 100% against that height-less, auto-sized wrapper and collapses to 0px.
  // Returning the sized div directly lets it size against whatever the actual flex/fixed
  // parent provides, the same way a plain pixel `height` always worked.
  return <div ref={containerRef} style={{ height, borderRadius: 10, border: "1px solid var(--border)" }} />;
}
