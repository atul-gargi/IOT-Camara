import { useMemo } from "react";
import DeviceLinks from "./DeviceLinks.jsx";
import SortableTh from "./SortableTh.jsx";
import { useTable } from "../useTable.js";

export default function AuditLog({ auditLog, incidents, isAdmin, onViewDiagnostics, onViewMap, onViewActionRegister, onViewDeviceRegistry }) {
  // Sortable/filterable column headers (2026-11-24 feature request, same pattern as
  // Device Register / Action Register) -- replaces the old dropdown-based FilterBar
  // (Event/Customer dropdowns) entirely. A separate free-text box at the top was removed
  // as redundant once every relevant column already has its own filter (2026-11-24
  // follow-up feedback).

  // Audit entries don't carry classification/customer themselves -- joined in here from
  // the matching incident (already tenant-scoped server-side, so a tenant's audit view
  // only ever joins against incidents it's allowed to see anyway).
  const incidentById = useMemo(() => new Map((incidents || []).map((i) => [i.id, i])), [incidents]);

  const accessors = useMemo(() => ({
    time: (r) => (r.timestamp ? new Date(r.timestamp).getTime() : 0),
    device: (r) => {
      const incident = incidentById.get(r.incident_id);
      return incident?.asset_name || incident?.device_iccid || "";
    },
    event_type: (r) => r.event_type,
    customer_id: (r) => incidentById.get(r.incident_id)?.customer_id || "",
  }), [incidentById]);

  const table = useTable(auditLog, { accessors });
  const rows = table.rows;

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
            <SortableTh label="Time" sortKeyName="time" table={table} />
            <SortableTh label="Device" sortKeyName="device" table={table} />
            <th>Incident</th>
            <th>Action</th>
            <SortableTh label="Event" sortKeyName="event_type" table={table} />
            <th>Detail</th>
            <th>View</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const incident = incidentById.get(r.incident_id);
            // A correlated parent incident (e.g. a mass outage) has no device_iccid of its
            // own -- it represents several devices at once, so there's no single device to
            // show here (fix 2026-11-21: "not enough to analyse" -- device id was missing
            // from every row, with no way to tell which asset an entry was even about).
            const deviceLabel = incident?.device_iccid
              ? `${incident.asset_name || incident.device_iccid} (${incident.device_iccid})`
              : incident
                ? "— (correlated parent, multiple devices)"
                : "—";
            return (
              <tr key={r.id}>
                <td>{r.timestamp ? new Date(r.timestamp).toLocaleString() : "—"}</td>
                <td style={{ fontSize: 12 }}>{deviceLabel}</td>
                <td>{r.incident_id ?? "—"}</td>
                <td>{r.action_id ?? "—"}</td>
                <td>{r.event_type}</td>
                <td style={{ fontFamily: "monospace", fontSize: 11 }}>
                  {JSON.stringify(r.detail)}
                </td>
                <td>
                  <DeviceLinks
                    incident={incident}
                    onViewMap={incident?.device_iccid && onViewMap ? () => onViewMap(incident.device_iccid) : null}
                    onViewActionRegister={r.incident_id != null && onViewActionRegister ? () => onViewActionRegister(r.incident_id) : null}
                    onViewDeviceRegistry={incident?.device_iccid && onViewDeviceRegistry ? () => onViewDeviceRegistry(incident.device_iccid) : null}
                    onViewDiagnostics={r.incident_id != null && onViewDiagnostics ? () => onViewDiagnostics(r.incident_id) : null}
                  />
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr><td colSpan={7} style={{ color: "#6b7280", textAlign: "center", padding: 16 }}>No audit entries match these filters.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
