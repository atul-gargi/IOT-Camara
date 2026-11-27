// Defaults to a relative path, proxied to the backend by Vite dev / nginx in Docker. A
// static build served with no proxy in front of it at all (2026-11-26 request: running on
// a PC with no Node/npm to build a dev server, no Docker Desktop either -- just `npm run
// build`'s plain output served by any static file server, e.g. Python's own
// `http.server`) has nothing to proxy `/api` for it, so that case bakes the backend's full
// origin in at build time instead via `VITE_API_BASE` (see README's "Run without Node").
const BASE = import.meta.env.VITE_API_BASE || "/api";

// Partner-account tenant switcher (2026-11-21) -- see backend/app/tenants.py's module
// docstring for the honest caveat: this is a demo "acting as" identity, not real auth.
// `null`/unset means Telstra/admin (sees everything); every other value is a customer_id
// from GET /api/tenants, and every list endpoint below scopes its response to it.
const TENANT_STORAGE_KEY = "continuum:tenant";
let currentTenant = null;
try {
  currentTenant = localStorage.getItem(TENANT_STORAGE_KEY) || null;
} catch {
  // private-browsing/blocked storage -- fall back to admin, not worth surfacing
}

function setTenant(tenantId) {
  currentTenant = tenantId || null;
  try {
    if (currentTenant) localStorage.setItem(TENANT_STORAGE_KEY, currentTenant);
    else localStorage.removeItem(TENANT_STORAGE_KEY);
  } catch {
    // ignore -- see above
  }
}

function getTenant() {
  return currentTenant;
}

// Owner (2026-11-25 feature request: "Allow any user to login as their own user-id dxxxxx
// ... It should be able to see all devices just like Admin. However, ... incidents raised
// etc. should be independent of other users") -- a SEPARATE dimension from tenant. Tenant
// scopes which DEVICES are visible (a self-serve login sends none, full Admin-style
// visibility); owner scopes which INCIDENTS/ACTIONS/AUDIT ENTRIES/CONFIG are visible, so two
// people trying the app at once don't see or act on each other's clicks. Persisted the same
// way as tenant -- its own localStorage key, read synchronously at module load, so a page
// refresh sends the right header from the very first request, not just after re-logging in.
const OWNER_STORAGE_KEY = "continuum:owner";
let currentOwner = null;
try {
  currentOwner = localStorage.getItem(OWNER_STORAGE_KEY) || null;
} catch {
  // private-browsing/blocked storage -- fall back to no owner scoping, not worth surfacing
}

function setOwner(ownerId) {
  currentOwner = ownerId || null;
  try {
    if (currentOwner) localStorage.setItem(OWNER_STORAGE_KEY, currentOwner);
    else localStorage.removeItem(OWNER_STORAGE_KEY);
  } catch {
    // ignore -- see above
  }
}

function getOwner() {
  return currentOwner;
}

async function handle(res) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

// All requests go through this so the current tenant header is never forgotten on a new
// call site -- endpoints that don't care about it (scenarios, config, actions) just ignore
// the header, so this is safe to send unconditionally rather than threading a tenant
// param through every single api.js function.
function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (currentTenant) headers["X-Tenant"] = currentTenant;
  if (currentOwner) headers["X-Owner"] = currentOwner;
  return fetch(`${BASE}${path}`, { ...options, headers }).then(handle);
}

function postJson(path, body) {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export const api = {
  setTenant,
  getTenant,
  setOwner,
  getOwner,
  listTenants: () => request("/tenants"),
  listScenarios: () => request("/scenarios"),
  getScenario: (name) => request(`/scenarios/${name}`),
  runScenario: (name) => request(`/scenarios/${name}/run`, { method: "POST" }),
  runCustomOutage: (suburb, state) => postJson("/scenarios/custom-outage", { suburb, state: state || null }),
  resetDemoData: () => request("/scenarios/reset", { method: "POST" }),
  listJourneys: () => request("/journeys"),
  getJourneyStatus: (name) => request(`/journeys/${name}/status`),
  startJourney: (name) => request(`/journeys/${name}/start`, { method: "POST" }),
  continueJourney: (name) => request(`/journeys/${name}/continue`, { method: "POST" }),
  triggerJourneyLeg: (name, legType) => request(`/journeys/${name}/legs/${legType}/trigger`, { method: "POST" }),
  updateJourneyPosition: (name, lat, lon) => postJson(`/journeys/${name}/position`, { lat, lon }),
  listIncidents: () => request("/incidents"),
  getIncident: (id) => request(`/incidents/${id}`),
  resolveIncident: (id) => request(`/incidents/${id}/resolve`, { method: "POST" }),
  requestTechnicianDispatch: (id, operator) => postJson(`/incidents/${id}/request-technician-dispatch`, { operator }),
  listDevices: () => request("/devices"),
  listAuditLog: () => request("/audit"),
  getConfig: () => request("/config"),
  updateConfig: (weights) => request("/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ weights }),
  }),
  resetConfig: () => request("/config/reset", { method: "POST" }),
  approveAction: (id, operator, reason) => postJson(`/actions/${id}/approve`, { operator, reason }),
  rejectAction: (id, operator, reason) => postJson(`/actions/${id}/reject`, { operator, reason }),
  overrideAction: (id, operator, reason) => postJson(`/actions/${id}/override`, { operator, reason }),
  listDismissedAlerts: () => request("/alerts/dismissed"),
  dismissAlerts: (incidentIds) => postJson("/alerts/dismiss", { incident_ids: incidentIds }),
};
