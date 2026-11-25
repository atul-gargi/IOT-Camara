import { useEffect, useMemo } from "react";
import { deviceStatus, latestIncidentForDevice } from "../deviceStatus.js";
import { priorityScore } from "../priority.js";
import DeviceLinks from "./DeviceLinks.jsx";
import SortableTh from "./SortableTh.jsx";
import { useTable } from "../useTable.js";

const PRIORITY_ROW_COLOR = { 3: "#b91c1c", 2: "#b45309", 1: "#9ca3af" };
const PRIORITY_ROW_LABEL = { 3: "Needs approval", 2: "Escalated", 1: "Needs review" };

export default function DeviceRegistry({ devices, incidents, isAdmin, onSelectDevice, onViewDiagnostics, onViewActionRegister, focusDevice }) {
  // Per-column sort/filter in the header itself (2026-11-24 feature request: "columns
  // should be sortable and search should be available from column header itself") -- a
  // separate free-text box at the top was removed as redundant once every column already
  // has its own filter (2026-11-24 follow-up feedback).

  // Scroll/highlight the row this page was navigated to for (2026-11-21, DeviceLinks.jsx
  // "Registry" link) -- same pattern Diagnostics/Action Register already use.
  useEffect(() => {
    if (!focusDevice) return;
    const t = setTimeout(() => {
      document.getElementById(`device-${focusDevice.iccid}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
    return () => clearTimeout(t);
  }, [focusDevice]);

  const searched = useMemo(() => {
    return devices.map((d) => {
      const incident = latestIncidentForDevice(d.iccid, incidents || []);
      const status = deviceStatus(incident, incidents);
      return { device: d, incident, status, priority: incident ? priorityScore(incident) : 0 };
    });
  }, [devices, incidents]);

  const accessors = useMemo(() => ({
    iccid: (r) => r.device.iccid,
    msisdn: (r) => r.device.msisdn,
    asset_name: (r) => r.device.asset_name,
    asset_type: (r) => r.device.asset_type,
    customer_id: (r) => r.device.customer_id,
    industry: (r) => r.device.industry,
    vendor: (r) => r.device.vendor,
    location: (r) => `${r.device.suburb || ""} ${r.device.state || ""} ${r.device.postcode || ""}`,
    mobility_type: (r) => r.device.mobility_type,
    criticality_tier: (r) => r.device.criticality_tier,
    status: (r) => r.status.label,
    priority: (r) => r.priority,
  }), []);

  const table = useTable(searched, { accessors });
  // Highest-priority (needs-action) devices first, then alphabetical, as the default
  // (unsorted) order -- "what would an admin need to act on" (user feedback, 2026-11-21) --
  // any explicit column sort the user picks above overrides this.
  const rows = table.sortKey
    ? table.rows
    : [...table.rows].sort((a, b) => b.priority - a.priority || a.device.asset_name.localeCompare(b.device.asset_name));

  return (
    <div>
      {table.activeColumnFilterCount > 0 && (
        <div style={{ margin: "0 0 12px" }}>
          <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} onClick={table.clearColumnFilters}>
            Clear column filters ({table.activeColumnFilterCount})
          </button>
        </div>
      )}
      <table>
        <thead>
          <tr>
            <th></th>
            <th></th>
            <SortableTh label="ICCID" sortKeyName="iccid" table={table} />
            <SortableTh label="MSISDN" sortKeyName="msisdn" table={table} />
            <SortableTh label="Asset" sortKeyName="asset_name" table={table} />
            <SortableTh label="Type" sortKeyName="asset_type" table={table} />
            {isAdmin && <SortableTh label="Customer" sortKeyName="customer_id" table={table} />}
            <SortableTh label="Industry" sortKeyName="industry" table={table} />
            <SortableTh label="Vendor" sortKeyName="vendor" table={table} />
            <SortableTh label="Location" sortKeyName="location" table={table} />
            <SortableTh label="Mobility" sortKeyName="mobility_type" table={table} />
            <SortableTh label="Criticality" sortKeyName="criticality_tier" table={table} />
            <SortableTh label="Status" sortKeyName="status" table={table} />
            <th>Links</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ device: d, incident, status, priority }) => (
            <tr
              key={d.iccid}
              id={`device-${d.iccid}`}
              style={focusDevice?.iccid === d.iccid ? { outline: "3px solid var(--accent)", outlineOffset: -2 } : undefined}
            >
              <td style={{ borderLeft: `3px solid ${PRIORITY_ROW_COLOR[priority] || "transparent"}`, padding: 0, width: 0 }}
                  title={PRIORITY_ROW_LABEL[priority] || undefined} />
              <td>
                {onSelectDevice && d.expected_geofence?.lat != null && (
                  <button
                    className="btn"
                    style={{ fontSize: 12, padding: "2px 6px" }}
                    title="Show on map"
                    onClick={() => onSelectDevice(d.iccid)}
                  >
                    📍
                  </button>
                )}
              </td>
              <td>{d.iccid}</td>
              <td>{d.msisdn}</td>
              <td>{d.asset_name}</td>
              <td>{d.asset_type}</td>
              {isAdmin && <td>{d.customer_id}</td>}
              <td>{d.industry || "—"}</td>
              <td>{d.vendor || "—"}</td>
              <td>{d.suburb}, {d.state} {d.postcode}</td>
              <td title={
                d.mobility_type === "mobile"
                  ? "Mobile — expected_geofence is only its registered home depot/route radius, not a live position"
                  : "Fixed — permanently geo-fenced at this one location"
              }>
                {d.mobility_type === "mobile" ? "Mobile" : "Fixed / geo-fenced"}
              </td>
              <td className={d.criticality_tier === "safety-critical" ? "tier-safety-critical" : ""}>
                {d.criticality_tier}
              </td>
              <td style={{ color: status.color, fontWeight: 600 }}>{status.label}</td>
              <td>
                <DeviceLinks
                  incident={incident}
                  onViewActionRegister={onViewActionRegister && incident ? () => onViewActionRegister(incident.id) : null}
                  onViewDiagnostics={onViewDiagnostics && incident ? () => onViewDiagnostics(incident.id) : null}
                />
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={isAdmin ? 13 : 12} style={{ color: "#6b7280", textAlign: "center", padding: 16 }}>No devices match these filters.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
