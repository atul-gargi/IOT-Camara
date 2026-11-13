const BASE = "/api";

async function handle(res) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  listScenarios: () => fetch(`${BASE}/scenarios`).then(handle),
  runScenario: (name) =>
    fetch(`${BASE}/scenarios/${name}/run`, { method: "POST" }).then(handle),
  listIncidents: () => fetch(`${BASE}/incidents`).then(handle),
  getIncident: (id) => fetch(`${BASE}/incidents/${id}`).then(handle),
  resolveIncident: (id) =>
    fetch(`${BASE}/incidents/${id}/resolve`, { method: "POST" }).then(handle),
  listDevices: () => fetch(`${BASE}/devices`).then(handle),
  listAuditLog: () => fetch(`${BASE}/audit`).then(handle),
  getConfig: () => fetch(`${BASE}/config`).then(handle),
  updateConfig: (weights) =>
    fetch(`${BASE}/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ weights }),
    }).then(handle),
  resetConfig: () => fetch(`${BASE}/config/reset`, { method: "POST" }).then(handle),
  approveAction: (id, operator, reason) =>
    fetch(`${BASE}/actions/${id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operator, reason }),
    }).then(handle),
  rejectAction: (id, operator, reason) =>
    fetch(`${BASE}/actions/${id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operator, reason }),
    }).then(handle),
  overrideAction: (id, operator, reason) =>
    fetch(`${BASE}/actions/${id}/override`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operator, reason }),
    }).then(handle),
};
