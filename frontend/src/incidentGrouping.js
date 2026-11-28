// Shared by DiagnosticsPage.jsx and SimulatorsPage.jsx: a correlated parent incident
// (Scenario 4's 4 sites, Scenario 8's two separate outage groups) and its member incidents
// should always render nested together, not as flat, unrelated-looking sibling cards --
// losing that nesting once already regressed readability for exactly these two scenarios
// when the old standalone IncidentsPage.jsx was folded into SimulatorsPage.jsx.
export function nestByParent(incidents) {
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
