import { useEffect, useMemo, useState } from "react";
import IncidentCard from "./IncidentCard.jsx";
import { scenarioLabel } from "../scenarioMeta.js";
import { priorityScore, priorityColor, priorityLabel } from "../priority.js";
import FilterBar, { uniqueValues } from "./FilterBar.jsx";

// Incidents were being rendered as one flat, created_at-desc list, so a scenario that
// produces several rows (a correlated parent + its member incidents, e.g. Scenario 4's
// 4 sites or Scenario 8's two separate outage groups) had its rows scattered between
// other scenarios' incidents instead of being readable together. Group by scenario --
// every scenario type gets its own collapsible section, even a single-incident one, so
// the page's shape is consistent regardless of how many incidents a given scenario produced
// -- and within a scenario, nest each parent's member incidents under it as well.
function groupByScenario(incidents) {
  const order = [];
  const byScenario = new Map();
  for (const inc of incidents) {
    const key = inc.scenario || "unknown";
    if (!byScenario.has(key)) {
      byScenario.set(key, []);
      order.push(key);
    }
    byScenario.get(key).push(inc);
  }
  // Scenario groups ordered by their most recent incident (groups already come in
  // created_at-desc order from the API, so the first incident seen per group suffices).
  return order.map((key) => ({ scenario: key, incidents: byScenario.get(key) }));
}

function nestByParent(incidents) {
  const byId = new Map(incidents.map((i) => [i.id, i]));
  const roots = [];
  const childrenByParent = new Map();
  for (const inc of incidents) {
    if (inc.group_incident_id != null && byId.has(inc.group_incident_id)) {
      if (!childrenByParent.has(inc.group_incident_id)) childrenByParent.set(inc.group_incident_id, []);
      childrenByParent.get(inc.group_incident_id).push(inc);
    } else {
      roots.push(inc);
    }
  }
  return { roots, childrenByParent };
}

// Diagnostics is the full evidence/scoring/API-call drill-down for EVERY incident --
// including ones still waiting on a human decision (fix 2026-11-21: this used to exclude
// those, on the idea that they "belonged" to Action Register instead, but a pending
// incident needs its diagnostic record the moment it's created, not only once someone
// gets around to deciding it). Action Register is a separate, simplified queue layered on
// top of the same data -- showing up there doesn't mean an incident is absent from here.
export default function DiagnosticsPage({ incidents, onChanged, focusIncident, isAdmin, backTo, onBack, onViewMap, onViewActionRegister, onViewDeviceRegistry }) {
  const [filters, setFilters] = useState({});
  const [search, setSearch] = useState("");

  const diagnosticIncidents = incidents;

  const filterDefs = useMemo(() => {
    const defs = [
      // Fix 2026-11-21: no way to filter down to one specific device by ICCID -- only
      // the device-level dimensions (industry/vendor/asset_type) existed, which is no
      // help once you already know which device you're looking for.
      { key: "device_iccid", label: "Device ID", options: uniqueValues(diagnosticIncidents, "device_iccid") },
      { key: "classification", label: "Classification", options: uniqueValues(diagnosticIncidents, "classification") },
      { key: "status", label: "Status", options: uniqueValues(diagnosticIncidents, "status") },
      { key: "industry", label: "Industry", options: uniqueValues(diagnosticIncidents, "industry") },
      { key: "vendor", label: "Vendor", options: uniqueValues(diagnosticIncidents, "vendor") },
      { key: "asset_type", label: "Asset type", options: uniqueValues(diagnosticIncidents, "asset_type") },
    ];
    if (isAdmin) defs.push({ key: "customer_id", label: "Customer", options: uniqueValues(diagnosticIncidents, "customer_id") });
    return defs;
  }, [diagnosticIncidents, isAdmin]);

  const filtered = useMemo(() => {
    const searchLower = search.trim().toLowerCase();
    return diagnosticIncidents
      .filter((i) => Object.entries(filters).every(([k, v]) => !v || i[k] === v))
      .filter((i) => !searchLower || `${i.classification} ${i.asset_name || ""} ${i.scenario || ""} ${i.device_iccid || ""}`.toLowerCase().includes(searchLower));
  }, [diagnosticIncidents, filters, search]);

  const groups = groupByScenario(filtered);

  // Jumping here from a Dashboard stat-tile popup: scroll the picked incident into view and
  // highlight it, re-running on every pick (even the same id twice) via `token`. A brief
  // delay lets the just-rendered cards exist in the DOM before we try to find one.
  useEffect(() => {
    if (!focusIncident) return;
    const t = setTimeout(() => {
      document.getElementById(`incident-${focusIncident.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
    return () => clearTimeout(t);
  }, [focusIncident]);

  return (
    <div>
      {/* Fix 2026-11-21: arriving here via "View Diagnostics" from Action Register/Audit
          Log/Dashboard had no way back except manually re-picking the sidebar tab -- the
          whole point of those links is "look at this, then return to the queue you were
          working through". `backTo`/`onBack` are only set by App.jsx when that's actually
          how this page was reached (not when arrived at directly from the sidebar). */}
      {backTo && (
        <button className="btn" style={{ fontSize: 12, padding: "2px 8px", marginBottom: 10 }} onClick={onBack}>
          ← Back to {backTo.label}
        </button>
      )}
      {diagnosticIncidents.length === 0 && <p style={{ color: "#6b7280" }}>Nothing here yet.</p>}
      {diagnosticIncidents.length > 0 && (
        <FilterBar
          filters={filterDefs}
          values={filters}
          onChange={(key, value) => setFilters((f) => ({ ...f, [key]: value }))}
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search classification, asset, scenario…"
          onClear={() => { setFilters({}); setSearch(""); }}
        />
      )}
      {diagnosticIncidents.length > 0 && filtered.length === 0 && (
        <p style={{ color: "#6b7280" }}>No incidents match these filters.</p>
      )}
      {groups.map(({ scenario, incidents: scenarioIncidents }) => {
        const { roots, childrenByParent } = nestByParent(scenarioIncidents);
        const sortedRoots = [...roots].sort((a, b) => priorityScore(b) - priorityScore(a));
        const runTimes = scenarioIncidents.map((i) => i.created_at).filter(Boolean).sort();
        const runAt = runTimes.length
          ? new Date(runTimes[0]).toLocaleString([], { dateStyle: "medium", timeStyle: "medium" })
          : null;
        const body = sortedRoots.map((root) => {
          const children = childrenByParent.get(root.id) || [];
          const label = priorityLabel(root);
          const needsAttention = priorityScore(root) >= 1;
          return (
            <div
              key={root.id}
              style={{
                marginBottom: 12,
                borderLeft: needsAttention ? `3px solid ${priorityColor(root)}` : "3px solid transparent",
                paddingLeft: 8,
              }}
            >
              {label && (
                <div style={{ fontSize: 11, fontWeight: 700, color: priorityColor(root), marginBottom: 2, textTransform: "uppercase" }}>
                  {label}
                </div>
              )}
              <IncidentCard
                incident={root}
                onChanged={onChanged}
                highlighted={focusIncident?.id === root.id}
                readOnly
                onViewMap={root.device_iccid && onViewMap ? () => onViewMap(root.device_iccid) : null}
                onViewActionRegister={onViewActionRegister ? () => onViewActionRegister(root.id) : null}
                onViewDeviceRegistry={root.device_iccid && onViewDeviceRegistry ? () => onViewDeviceRegistry(root.device_iccid) : null}
              />
              {children.length > 0 && (
                <details style={{ marginLeft: 16 }} open>
                  <summary style={{ cursor: "pointer", color: "#6b7280", fontSize: 13 }}>
                    {children.length} correlated member incident{children.length > 1 ? "s" : ""}
                  </summary>
                  <div style={{ marginTop: 8 }}>
                    {children.map((child) => (
                      <IncidentCard
                        key={child.id}
                        incident={child}
                        onChanged={onChanged}
                        compact
                        highlighted={focusIncident?.id === child.id}
                        readOnly
                        onViewMap={child.device_iccid && onViewMap ? () => onViewMap(child.device_iccid) : null}
                        onViewActionRegister={onViewActionRegister ? () => onViewActionRegister(child.id) : null}
                        onViewDeviceRegistry={child.device_iccid && onViewDeviceRegistry ? () => onViewDeviceRegistry(child.device_iccid) : null}
                      />
                    ))}
                  </div>
                </details>
              )}
            </div>
          );
        });

        return (
          <details key={scenario} style={{ marginBottom: 16 }} open>
            <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 15, marginBottom: 8 }}>
              {scenarioLabel(scenario)} ({scenarioIncidents.length} incident{scenarioIncidents.length === 1 ? "" : "s"})
              {runAt && (
                <span style={{ fontWeight: 400, color: "#6b7280", fontSize: 12, marginLeft: 8 }}>
                  run at {runAt}
                </span>
              )}
            </summary>
            <div style={{ marginTop: 8 }}>{body}</div>
          </details>
        );
      })}
    </div>
  );
}
