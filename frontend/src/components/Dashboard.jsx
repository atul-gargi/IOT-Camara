import { useEffect, useMemo, useState } from "react";
import MapView from "./MapView.jsx";
import FilterBar, { uniqueValues } from "./FilterBar.jsx";
import DashboardTileGrid from "./dashboardTiles/DashboardTileGrid.jsx";
import ChartTileBody from "./dashboardTiles/ChartTileBody.jsx";
import StatsTileBody from "./dashboardTiles/StatsTileBody.jsx";
import { GROUPINGS } from "./dashboardTiles/groupings.js";
import { CATEGORIES } from "./dashboardTiles/statCategories.js";

// Overview Stats is deliberately NOT in here (2026-11-25 feedback: "Do not allow Overview to
// be removed. It should be fixed and does not need to be a moveable tile") -- only the Map
// and breakdown charts are part of the movable/resizable/removable grid.
const DEFAULT_TILES = [
  { id: "map", kind: "map", title: "Live Fleet Map", x: 0, y: 0, w: 64, h: 560 },
  { id: "chart-industry", kind: "chart", x: 65, y: 0, w: 34, h: 270, groupBy: "industry", chartType: "pie" },
  { id: "chart-criticality", kind: "chart", x: 65, y: 286, w: 34, h: 274, groupBy: "criticality_tier", chartType: "bar" },
];

// Chart tiles' header previously showed the literal word "Breakdown" for every tile
// (2026-11-25 feedback: "Dont need to see 'Breakdown' as title of the tile") -- title is now
// derived from whatever the tile is actually showing, and updates live as the user changes
// its groupBy/chart-type pickers rather than staying a static label.
function titleForTile(tile) {
  if (tile.kind === "map") return tile.title || "Live Fleet Map";
  const label = GROUPINGS[tile.groupBy]?.label || tile.groupBy;
  return `${label} (${tile.chartType === "bar" ? "bar" : "pie"})`;
}

export default function Dashboard({ incidents, devices, onSelectIncident, onViewActionRegister, isAdmin, tenant, username, focusDevice, focusOutage, onViewDeviceRegistry }) {
  const [filters, setFilters] = useState({});
  // "Option to search for a suburb as well" (user feedback, 2026-11-21) -- the dropdown
  // filters are all exact-match dimensions (industry/vendor/asset type/customer), which is
  // no help for "where is everything near Lismore" since suburb has way too many distinct
  // values across 100 devices to offer as a dropdown. Free-text instead, matching the
  // suburb/state/postcode together so a postcode or state abbreviation works too.
  const [search, setSearch] = useState("");
  // Which of the 7 Overview Stats categories (if any) the user clicked on, narrowing the
  // Map/chart tiles below it (2026-11-25 feature request: "it should apply as filter for all
  // tiles below including map") -- Overview Stats itself always keeps counting against the
  // full `filtered` list regardless, so its own 7 numbers never change because of this.
  const [selectedStatKey, setSelectedStatKey] = useState(null);

  // Jumping here from Device Register's "show on map" link: clear any active filter that
  // might be hiding the device being jumped to (2026-11-21) -- otherwise the map could
  // legitimately have nothing to pan/zoom to.
  useEffect(() => {
    if (focusDevice) {
      setFilters({});
      setSearch("");
    }
  }, [focusDevice]);

  // Same reasoning, for "Show on map" on an outage's own shape from Alerts (2026-11-28) --
  // also clears any active stat-category filter, since an outage zone's devices might not
  // all fall under whichever category was last clicked.
  useEffect(() => {
    if (focusOutage) {
      setFilters({});
      setSearch("");
      setSelectedStatKey(null);
    }
  }, [focusOutage]);

  // Filter OPTIONS come from the full device fleet, not just devices that happen to have
  // an incident right now (fix 2026-11-21: with ~100 seeded devices across 10 industries/
  // vendors but only 1-2 scenarios run, `uniqueValues(incidents, ...)` only ever offered
  // whichever single industry/vendor those incidents happened to touch -- every other
  // industry/vendor was simply missing from the dropdown, not just unmatched by it).
  const filterDefs = useMemo(() => {
    const defs = [
      { key: "industry", label: "Industry", options: uniqueValues(devices, "industry") },
      { key: "vendor", label: "Vendor", options: uniqueValues(devices, "vendor") },
      { key: "asset_type", label: "Asset type", options: uniqueValues(devices, "asset_type") },
    ];
    if (isAdmin) defs.push({ key: "customer_id", label: "Customer", options: uniqueValues(devices, "customer_id") });
    return defs;
  }, [devices, isAdmin]);

  // The device fleet is the primary thing being filtered (fix 2026-11-21: this used to
  // filter incidents first and derive the device list from THAT, so a device with no
  // incident yet -- i.e. most of the fleet, most of the time -- could never appear on the
  // map under any filter at all). industry/vendor/asset_type/customer_id are all real
  // device fields, so this filters devices directly; incidents are then narrowed to
  // whichever of the devices still in view they belong to, so the two stay in sync without
  // incidents driving the device list backwards.
  const devicesFiltered = useMemo(() => {
    const searchLower = search.trim().toLowerCase();
    return devices
      .filter((d) => Object.entries(filters).every(([k, v]) => !v || d[k] === v))
      .filter((d) => !searchLower || `${d.suburb || ""} ${d.state || ""} ${d.postcode || ""} ${d.iccid || ""}`.toLowerCase().includes(searchLower));
  }, [devices, filters, search]);

  const filtered = useMemo(() => {
    if (!Object.values(filters).some(Boolean) && !search.trim()) return incidents;
    const visibleIccids = new Set(devicesFiltered.map((d) => d.iccid));
    // A correlated parent incident has no device_iccid of its own (it represents several
    // devices at once) -- it's visible when at least one of its member incidents' devices
    // still is, not excluded outright just because the parent row itself has nothing to
    // match against directly.
    const visibleParentIds = new Set(
      incidents
        .filter((i) => i.device_iccid && visibleIccids.has(i.device_iccid) && i.group_incident_id != null)
        .map((i) => i.group_incident_id)
    );
    return incidents.filter(
      (i) => (i.device_iccid && visibleIccids.has(i.device_iccid)) || (i.device_iccid == null && visibleParentIds.has(i.id))
    );
  }, [incidents, devicesFiltered, filters]);

  // The stat-category filter narrows what the Map/chart tiles see, on top of (not instead
  // of) the industry/vendor/search filters above -- clicking "Pending approval" while also
  // filtered to one vendor shows pending-approval incidents for that vendor, not all of them.
  const selectedCategory = useMemo(() => CATEGORIES.find((c) => c.key === selectedStatKey) || null, [selectedStatKey]);
  const tilesIncidents = useMemo(
    () => (selectedCategory ? filtered.filter(selectedCategory.match) : filtered),
    [filtered, selectedCategory]
  );
  const tilesDevices = useMemo(() => {
    if (!selectedCategory) return devicesFiltered;
    const iccids = new Set(tilesIncidents.filter((i) => i.device_iccid).map((i) => i.device_iccid));
    return devicesFiltered.filter((d) => iccids.has(d.iccid));
  }, [devicesFiltered, selectedCategory, tilesIncidents]);

  // Fix 2026-11-21: the filter bar used to be gated on `incidents.length > 0`, so with no
  // scenario run yet (or everything filtered down to none) there was no way to filter the
  // map at all even though the full device fleet is always there to filter -- filtering is
  // a device/map-level feature first, incident stats are secondary and simply narrow along
  // with it when they apply.
  return (
    <div>
      {devices.length > 0 && (
        <FilterBar
          filters={filterDefs}
          values={filters}
          onChange={(key, value) => setFilters((f) => ({ ...f, [key]: value }))}
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search suburb, state, postcode, device ID…"
          onClear={() => { setFilters({}); setSearch(""); }}
        />
      )}

      {incidents.length > 0 && filtered.length === 0 && devicesFiltered.length > 0 && (
        <p style={{ color: "#6b7280" }}>No incidents yet for the devices matching these filters.</p>
      )}
      {devices.length > 0 && devicesFiltered.length === 0 && (
        <p style={{ color: "#6b7280" }}>No devices match these filters.</p>
      )}

      {/* Overview Stats: fixed, not part of the movable grid (2026-11-25 feedback). */}
      <StatsTileBody
        devices={devicesFiltered}
        incidents={filtered}
        onSelectIncident={onSelectIncident}
        onViewActionRegister={onViewActionRegister}
        onViewDeviceRegistry={onViewDeviceRegistry}
        isAdmin={isAdmin}
        selectedStatKey={selectedStatKey}
        onSelectStat={setSelectedStatKey}
      />

      {selectedCategory && (
        <div style={{ margin: "4px 0 10px", fontSize: 12, color: "#6b7280" }}>
          Map and tiles below are filtered to <strong>{selectedCategory.label}</strong> ({tilesIncidents.length} incidents).{" "}
          <button className="btn" style={{ fontSize: 11, padding: "2px 6px" }} onClick={() => setSelectedStatKey(null)}>
            Clear filter
          </button>
        </div>
      )}

      {/* Movable/resizable tiles (2026-11-25 feature request): the map and any breakdown
          tiles the user adds (pie/bar by industry/state/criticality/priority/vendor/asset
          type/customer) can be dragged, resized, added, removed, and saved. Layout is
          per-login (admin vs. a given tenant each get their own saved arrangement) since
          what's useful to look at differs -- a tenant has no "Customer" dimension worth
          splitting by, for one. */}
      <DashboardTileGrid
        // Keyed by the actual login identity, not tenant (2026-11-25 feedback: "the tiles
        // layouts ... should be independent of other users") -- `tenant` alone would put
        // every self-serve dNNN login (and the literal Admin) on the exact same "admin"
        // key, since they all share tenant=null (full device visibility). `username` is
        // always unique per login (Admin, NationalFreight, d1, d2, ...).
        storageKey={`continuum:dashboardLayout:v1:${username || tenant || "admin"}`}
        defaultTiles={DEFAULT_TILES}
        titleFor={titleForTile}
        renderBody={(tile, onConfigChange) => {
          if (tile.kind === "map") {
            return <MapView devices={tilesDevices} incidents={tilesIncidents} focusDevice={focusDevice} focusOutage={focusOutage} height="100%" onViewDeviceRegistry={onViewDeviceRegistry} active />;
          }
          return (
            <ChartTileBody
              tile={tile}
              devices={tilesDevices}
              incidents={tilesIncidents}
              onConfigChange={onConfigChange}
              isAdmin={isAdmin}
            />
          );
        }}
      />
    </div>
  );
}
