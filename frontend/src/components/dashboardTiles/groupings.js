import { registerPriority } from "../../priority.js";

// Every dimension a Dashboard chart tile can split its counts by (2026-11-25 feature
// request: "split across user's choice of industry, state, criticality of incident,
// priority of device, vendor, asset type or customer"). `entity` says which array the
// tile counts rows from -- most of these are static device attributes, but "criticality"
// and "priority" are read from the INCIDENT (an incident carries its device's
// criticality_tier at the time it was raised, and priority is itself derived from a mix of
// device criticality + action type -- see priority.js's own docstring -- there's no
// standalone per-device priority field to count instead).
export const GROUPINGS = {
  industry: { label: "Industry", entity: "device", getValue: (d) => d.industry },
  state: { label: "State", entity: "device", getValue: (d) => d.state },
  vendor: { label: "Vendor", entity: "device", getValue: (d) => d.vendor },
  asset_type: { label: "Asset type", entity: "device", getValue: (d) => d.asset_type },
  customer_id: { label: "Customer", entity: "device", getValue: (d) => d.customer_id },
  criticality_tier: { label: "Criticality (incident)", entity: "incident", getValue: (i) => i.criticality_tier },
  priority: { label: "Priority (incident)", entity: "incident", getValue: (i) => registerPriority(i).label },
};

export const GROUPING_KEYS = Object.keys(GROUPINGS);

// Counts `rows` (devices or incidents, whichever the grouping's `entity` expects) by the
// grouping's value, sorted largest-first so a pie/bar's biggest slice always reads first.
export function countBy(groupByKey, devices, incidents) {
  const g = GROUPINGS[groupByKey];
  if (!g) return [];
  const rows = g.entity === "incident" ? incidents : devices;
  const counts = new Map();
  for (const row of rows) {
    const value = g.getValue(row) ?? "(none)";
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);
}

// Breaks down an already-filtered SUBSET of incidents (e.g. just the ones counted by one
// fixed Overview Stats category, like "Pending human approval") by a chosen dimension
// (2026-11-25: "allow user to see the numbers against distribution") -- unlike `countBy`,
// this never re-derives the subset from the full device/incident list, it only groups the
// rows it's handed. Device-level dimensions still need the full `devices` list to look up
// each incident's device attributes, since an incident row itself doesn't carry them.
export function countIncidentsBy(groupByKey, incidentsSubset, devices) {
  const g = GROUPINGS[groupByKey];
  if (!g) return [];
  const deviceByIccid = new Map(devices.map((d) => [d.iccid, d]));
  const counts = new Map();
  for (const inc of incidentsSubset) {
    const value = g.entity === "incident"
      ? g.getValue(inc)
      : (inc.device_iccid ? g.getValue(deviceByIccid.get(inc.device_iccid) || {}) : null);
    const key = value ?? "(none)";
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);
}
