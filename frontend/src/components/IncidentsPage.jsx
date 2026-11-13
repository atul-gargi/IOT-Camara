import IncidentCard from "./IncidentCard.jsx";
import { scenarioLabel } from "../scenarioMeta.js";

// Incidents were being rendered as one flat, created_at-desc list, so a scenario that
// produces several rows (a correlated parent + its member incidents, e.g. Scenario 4's
// 4 sites or Scenario 8's two separate outage groups) had its rows scattered between
// other scenarios' incidents instead of being readable together. Group by scenario, and
// within a scenario nest each parent's member incidents under it (collapsed by default)
// instead of listing them as siblings.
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

export default function IncidentsPage({ incidents, onChanged }) {
  const groups = groupByScenario(incidents);

  return (
    <div>
      <h2>Live Incidents</h2>
      {incidents.length === 0 && <p style={{ color: "#6b7280" }}>No incidents yet.</p>}
      {groups.map(({ scenario, incidents: scenarioIncidents }) => {
        const { roots, childrenByParent } = nestByParent(scenarioIncidents);
        const runTimes = scenarioIncidents.map((i) => i.created_at).filter(Boolean).sort();
        const runAt = runTimes.length
          ? new Date(runTimes[0]).toLocaleString([], { dateStyle: "medium", timeStyle: "medium" })
          : null;
        const body = roots.map((root) => {
          const children = childrenByParent.get(root.id) || [];
          return (
            <div key={root.id} style={{ marginBottom: 12 }}>
              <IncidentCard incident={root} onChanged={onChanged} />
              {children.length > 0 && (
                <details style={{ marginLeft: 16 }} open>
                  <summary style={{ cursor: "pointer", color: "#6b7280", fontSize: 13 }}>
                    {children.length} correlated member incident{children.length > 1 ? "s" : ""}
                  </summary>
                  <div style={{ marginTop: 8 }}>
                    {children.map((child) => (
                      <IncidentCard key={child.id} incident={child} onChanged={onChanged} compact />
                    ))}
                  </div>
                </details>
              )}
            </div>
          );
        });

        if (scenarioIncidents.length <= 1) {
          return <div key={scenario}>{body}</div>;
        }

        return (
          <details key={scenario} style={{ marginBottom: 16 }} open>
            <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 15, marginBottom: 8 }}>
              {scenarioLabel(scenario)} ({scenarioIncidents.length} incidents)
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
