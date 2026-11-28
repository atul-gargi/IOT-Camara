import { useEffect, useMemo, useState } from "react";
import { computeAlerts } from "../alerts.js";
import DeviceLinks from "./DeviceLinks.jsx";
import SortableTh from "./SortableTh.jsx";
import { useTable } from "../useTable.js";

// A device that just got worse -- impacted by an outage, or otherwise degraded -- but has
// NO action currently awaiting a decision has nothing else surfacing it: Action Register
// only ever shows pending-approval items, and the Dashboard's stats are aggregate numbers a
// user could easily never click (2026-11-28 feature request: "needed where any device is
// impacted by Outage or status has changed from healthy to worse but no action is
// pending"). `dismissedIds`/`onDismiss` are owned by App.jsx, not this page -- the sidebar
// badge needs the same dismissed set even when this page isn't mounted, so there's exactly
// one source of truth for it (see App.jsx's `refresh`/`dismissedAlertIds`).
export default function AlertsPage({ devices, incidents, dismissedIds, onDismiss, onViewMap, onViewOutage, onViewDiagnostics, onViewActionRegister, onViewDeviceRegistry }) {
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(false);

  const allAlerts = useMemo(() => computeAlerts(devices, incidents), [devices, incidents]);

  const activeAlerts = useMemo(
    () => allAlerts.filter((a) => !dismissedIds.has(a.incident.id)),
    [allAlerts, dismissedIds]
  );

  const distinct = (values) => [...new Set(values.filter((v) => v != null && v !== ""))].sort();
  const statusOptions = useMemo(
    () => distinct(activeAlerts.map((a) => a.status.label)).map((v) => ({ value: v, label: v })),
    [activeAlerts]
  );
  const vendorOptions = useMemo(
    () => distinct(activeAlerts.map((a) => a.device.vendor)).map((v) => ({ value: v, label: v })),
    [activeAlerts]
  );
  const assetTypeOptions = useMemo(
    () => distinct(activeAlerts.map((a) => a.device.asset_type)).map((v) => ({ value: v, label: v })),
    [activeAlerts]
  );
  const mobilityOptions = useMemo(
    () => distinct(activeAlerts.map((a) => a.device.mobility_type)).map((v) => ({
      value: v, label: v === "mobile" ? "Mobile" : "Fixed / geo-fenced",
    })),
    [activeAlerts]
  );
  const criticalityOptions = useMemo(
    () => distinct(activeAlerts.map((a) => a.device.criticality_tier)).map((v) => ({ value: v, label: v })),
    [activeAlerts]
  );

  const accessors = useMemo(() => ({
    iccid: (r) => r.device.iccid,
    asset_name: (r) => r.device.asset_name,
    asset_type: (r) => r.device.asset_type,
    vendor: (r) => r.device.vendor,
    mobility_type: (r) => r.device.mobility_type,
    criticality_tier: (r) => r.device.criticality_tier,
    status: (r) => r.status.label,
    classification: (r) => r.incident.classification,
    created_at: (r) => r.incident.created_at,
  }), []);

  const table = useTable(activeAlerts, {
    accessors,
    exactColumns: ["status", "vendor", "asset_type", "mobility_type", "criticality_tier"],
  });
  const rows = table.rows;

  // Selection is by incident id, same key dismissal uses -- cleared whenever the visible
  // (filtered) row set changes so a stale checkbox can't linger selected for a row that
  // just got filtered out of view.
  useEffect(() => {
    const visibleIds = new Set(rows.map((r) => r.incident.id));
    setSelected((prev) => new Set([...prev].filter((id) => visibleIds.has(id))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table.columnFilters]);

  function toggleOne(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllVisible() {
    const visibleIds = rows.map((r) => r.incident.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
    setSelected(allSelected ? new Set() : new Set(visibleIds));
  }

  async function clearIds(ids) {
    if (!ids.length) return;
    setBusy(true);
    try {
      await onDismiss(ids);
      setSelected((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
    } finally {
      setBusy(false);
    }
  }

  const allVisibleSelected = rows.length > 0 && rows.every((r) => selected.has(r.incident.id));

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <button
          className="btn"
          disabled={busy || selected.size === 0}
          onClick={() => clearIds([...selected])}
        >
          Clear selected ({selected.size})
        </button>
        <button
          className="btn"
          disabled={busy || rows.length === 0}
          onClick={() => clearIds(rows.map((r) => r.incident.id))}
        >
          Clear all ({rows.length})
        </button>
        {table.activeColumnFilterCount > 0 && (
          <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} onClick={table.clearColumnFilters}>
            Clear column filters ({table.activeColumnFilterCount})
          </button>
        )}
      </div>
      {activeAlerts.length === 0 ? (
        <p style={{ color: "#6b7280" }}>No alerts right now -- every device is either healthy or already has a decision pending elsewhere.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>
                <input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible} />
              </th>
              <SortableTh label="ICCID" sortKeyName="iccid" table={table} />
              <SortableTh label="Asset" sortKeyName="asset_name" table={table} />
              <SortableTh label="Type" sortKeyName="asset_type" table={table} filterOptions={assetTypeOptions} />
              <SortableTh label="Vendor" sortKeyName="vendor" table={table} filterOptions={vendorOptions} />
              <SortableTh label="Mobility" sortKeyName="mobility_type" table={table} filterOptions={mobilityOptions} />
              <SortableTh label="Criticality" sortKeyName="criticality_tier" table={table} filterOptions={criticalityOptions} />
              <SortableTh label="Status" sortKeyName="status" table={table} filterOptions={statusOptions} />
              <th>Outage ID</th>
              <SortableTh label="Since" sortKeyName="created_at" table={table} />
              <th>Links</th>
              <th>Clear</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.incident.id}>
                <td>
                  <input
                    type="checkbox"
                    checked={selected.has(r.incident.id)}
                    onChange={() => toggleOne(r.incident.id)}
                  />
                </td>
                <td>{r.device.iccid}</td>
                <td>{r.device.asset_name}</td>
                <td>{r.device.asset_type}</td>
                <td>{r.device.vendor || "—"}</td>
                <td>{r.device.mobility_type === "mobile" ? "Mobile" : "Fixed / geo-fenced"}</td>
                <td>{r.device.criticality_tier}</td>
                <td style={{ color: r.status.color, fontWeight: 600 }}>{r.status.label}</td>
                <td>
                  {r.incident.outage_key ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <code style={{ fontSize: 11 }} title={r.incident.outage_key}>
                        {r.incident.outage_key.length > 24 ? `${r.incident.outage_key.slice(0, 24)}…` : r.incident.outage_key}
                      </code>
                      {onViewOutage && (r.incident.outage_area_wkt || r.incident.outage_geofence) && (
                        <button
                          className="btn"
                          style={{ fontSize: 11, padding: "1px 6px" }}
                          title="Show this outage's area on the map"
                          onClick={() => onViewOutage(r.incident.outage_key)}
                        >
                          🗺
                        </button>
                      )}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td>{r.incident.created_at ? new Date(r.incident.created_at).toLocaleString() : "—"}</td>
                <td>
                  <DeviceLinks
                    incident={r.incident}
                    onViewMap={onViewMap ? () => onViewMap(r.device.iccid) : null}
                    onViewActionRegister={onViewActionRegister ? () => onViewActionRegister(r.incident.id) : null}
                    onViewDeviceRegistry={onViewDeviceRegistry ? () => onViewDeviceRegistry(r.device.iccid) : null}
                    onViewDiagnostics={onViewDiagnostics ? () => onViewDiagnostics(r.incident.id) : null}
                  />
                </td>
                <td>
                  <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} disabled={busy} onClick={() => clearIds([r.incident.id])}>
                    Clear
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
