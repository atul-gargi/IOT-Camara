import { useEffect, useState, useCallback } from "react";
import Sidebar from "./components/Sidebar.jsx";
import Dashboard from "./components/Dashboard.jsx";
import AlertsPage from "./components/AlertsPage.jsx";
import { computeAlerts, loadSeenAlertIds, saveSeenAlertIds } from "./alerts.js";
import ActionRegisterPage from "./components/ActionRegisterPage.jsx";
import DiagnosticsPage from "./components/DiagnosticsPage.jsx";
import JourneyPage from "./components/JourneyPage.jsx";
import SimulatorsPage from "./components/SimulatorsPage.jsx";
import DeviceRegistry from "./components/DeviceRegistry.jsx";
import AuditLog from "./components/AuditLog.jsx";
import ConfigurationPage from "./components/ConfigurationPage.jsx";
import Login from "./components/Login.jsx";
import { api } from "./api.js";

// Simulated session (2026-11-24 feature request) -- see Login.jsx's docstring for the
// honest caveat (no real backend auth sits behind this). Persisted in sessionStorage so a
// page refresh during the demo doesn't drop back to the login screen, but a fresh tab
// does -- "session", not "forever logged in".
const SESSION_KEY = "continuum:user";

function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const PAGE_TITLE = {
  dashboard: "Dashboard",
  alerts: "Alerts",
  actions: "Action Register",
  diagnostics: "Diagnostics",
  journey: "Fleet Pulse",
  devices: "Device Register",
  audit: "Audit Log",
  simulators: "Simulators",
  config: "Configuration — Decision Rubric",
};

const VALID_PAGES = new Set(Object.keys(PAGE_TITLE));

// Maps a URL path back to a page id, defaulting to Dashboard for "/" or anything
// unrecognized (e.g. a stale/typed-in path) rather than rendering a blank page.
function pageFromPath(pathname) {
  const id = pathname.replace(/^\//, "");
  return VALID_PAGES.has(id) ? id : "dashboard";
}

export default function App() {
  const [user, setUser] = useState(loadSession);
  // Browser back/forward support (2026-11-24 feature request): the current page doubles
  // as a real URL path (`/dashboard`, `/actions`, ...), kept in sync via pushState/
  // popstate below -- initialized from whatever path the tab is already on so a refresh
  // or a shared link lands on the right page, not always back at Dashboard.
  const [page, setPage] = useState(() => pageFromPath(window.location.pathname));
  const [incidents, setIncidents] = useState([]);
  const [devices, setDevices] = useState([]);
  const [scenarios, setScenarios] = useState([]);
  const [auditLog, setAuditLog] = useState([]);
  // Alerts (2026-11-28 feature request) -- which incident ids THIS login has already
  // cleared, fetched alongside everything else in `refresh()` so the sidebar badge count
  // stays accurate even when AlertsPage itself isn't the page currently mounted.
  const [dismissedAlertIds, setDismissedAlertIds] = useState(new Set());
  // Which alert ids this browser has already seen by opening the Alerts page -- see
  // alerts.js's loadSeenAlertIds docstring. Loaded synchronously at mount so the very first
  // render doesn't flash a badge for alerts already seen in an earlier session.
  const [seenAlertIds, setSeenAlertIds] = useState(loadSeenAlertIds);
  const [tenants, setTenants] = useState([]);
  const [tenant, setTenantState] = useState(api.getTenant());
  const [error, setError] = useState(null);
  // `token` forces the scroll-to-highlight effect in DiagnosticsPage/ActionRegisterPage to
  // re-fire even when the same incident is picked twice in a row (e.g. the user re-opens
  // the same stat-tile popup).
  const [focusIncident, setFocusIncident] = useState(null);
  const [focusDevice, setFocusDevice] = useState(null);
  const [focusOutage, setFocusOutage] = useState(null);
  // Bumped only on a real "Reset demo data" click (not on an ordinary scenario run) --
  // JourneyPage watches this to clear its own locally-held journey state/localStorage,
  // which `refresh()` below has no reach into (2026-11-21 fix).
  const [journeyResetToken, setJourneyResetToken] = useState(0);
  // Where "View Diagnostics" was clicked FROM (Action Register, Audit Log, a Dashboard
  // "needs attention" row) -- fix 2026-11-21: there was no way back to that page except
  // manually re-selecting it from the sidebar, even though the whole point of those links
  // is "look at this, then come back to the queue you were working through". Not touched
  // if already on Diagnostics (e.g. clicking a different incident while already there)
  // so repeat clicks don't overwrite the real origin with "diagnostics" itself.
  const [diagnosticsOrigin, setDiagnosticsOrigin] = useState(null);
  // Scroll/highlight targets for the two new "jump to this device's X" destinations
  // (2026-11-21, DeviceLinks.jsx) -- same {id/iccid, token} shape as focusIncident/
  // focusDevice above, for the same reason (token forces the scroll effect to re-fire even
  // when the same row is picked twice in a row).
  const [focusRegisterIncident, setFocusRegisterIncident] = useState(null);
  const [focusDeviceRow, setFocusDeviceRow] = useState(null);

  // Browser back/forward support (2026-11-24 feature request): every navigation goes
  // through this instead of calling `setPage` directly, so the URL and browser history
  // stay in sync with whatever page is actually showing. Skips pushing a new entry when
  // already on that exact path (e.g. clicking the same sidebar item twice), so Back
  // doesn't need two presses to leave a page that re-selected itself.
  const navigate = useCallback((pageId, { replace = false } = {}) => {
    setPage(pageId);
    const path = `/${pageId}`;
    if (replace) {
      window.history.replaceState({ page: pageId }, "", path);
    } else if (window.location.pathname !== path) {
      window.history.pushState({ page: pageId }, "", path);
    }
  }, []);

  // Normalizes the very first history entry (so the initial load has the same
  // `{page}` state shape every `navigate()` call sets, for popstate below to read) and
  // wires up Back/Forward: the browser moving us to a previous entry just needs `page`
  // (and whatever `diagnosticsOrigin` depends on it) synced to match -- no new history
  // entry should be pushed for that, unlike an in-app link click.
  useEffect(() => {
    window.history.replaceState({ page }, "", `/${page}`);
    function handlePopState(e) {
      const nextPage = e.state?.page || pageFromPath(window.location.pathname);
      setDiagnosticsOrigin(null);
      setPage(nextPage);
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Diagnostics holds every incident (2026-11-21: no longer excludes still-pending ones),
  // so it's always the right landing page for "show me the full evidence behind this".
  // Recreated whenever `page` changes (the dependency below) purely so this closure always
  // captures the CURRENT page as the "came from" value -- calling setDiagnosticsOrigin from
  // inside setPage's own updater would be a side effect during a state update, which React
  // doesn't guarantee runs cleanly (e.g. under strict-mode double-invoking).
  const goToIncident = useCallback((incidentId) => {
    if (page !== "diagnostics") setDiagnosticsOrigin(page);
    navigate("diagnostics");
    setFocusIncident({ id: incidentId, token: Date.now() });
  }, [page, navigate]);

  const goToDevice = useCallback((iccid) => {
    navigate("dashboard");
    setFocusDevice({ iccid, token: Date.now() });
  }, [navigate]);

  // "Show Outage ID on Alerts ... with link to its drawn polygon/circle on map"
  // (2026-11-28) -- same pattern as goToDevice above, just focusing an outage zone's
  // shape (MapView's new focusOutage prop) instead of a device marker.
  const goToOutage = useCallback((outageKey) => {
    navigate("dashboard");
    setFocusOutage({ key: outageKey, token: Date.now() });
  }, [navigate]);

  const goToJourney = useCallback(() => navigate("journey"), [navigate]);

  // "Option to go to Action Register from Diagnostics if there is a pending action" + the
  // same device-id quick-nav everywhere else (2026-11-21, DeviceLinks.jsx). Scrolls/
  // highlights the specific incident row -- ActionRegisterPage already gives every row
  // `id={incident-${incident.id}}`, the same convention Diagnostics already used.
  const goToActionRegister = useCallback((incidentId) => {
    navigate("actions");
    setFocusRegisterIncident({ id: incidentId, token: Date.now() });
  }, [navigate]);

  const goToDeviceRow = useCallback((iccid) => {
    navigate("devices");
    setFocusDeviceRow({ iccid, token: Date.now() });
  }, [navigate]);

  // A direct sidebar click -- including onto "Diagnostics" itself -- isn't "came from
  // somewhere to look at one thing and go back"; it's "I'm choosing to go here now". Clears
  // whatever `diagnosticsOrigin` a PREVIOUS "View Diagnostics" visit left behind, so the
  // back button doesn't linger showing a stale destination after a direct nav away from it.
  const handleSidebarNav = useCallback((pageId) => {
    setDiagnosticsOrigin(null);
    navigate(pageId);
  }, [navigate]);

  const refresh = useCallback(async () => {
    try {
      const [inc, dev, scn, audit, dismissed] = await Promise.all([
        api.listIncidents(),
        api.listDevices(),
        api.listScenarios(),
        api.listAuditLog(),
        api.listDismissedAlerts(),
      ]);
      setIncidents(inc.incidents);
      setDevices(dev.devices);
      setScenarios(scn.scenarios);
      setAuditLog(audit.audit_log);
      setDismissedAlertIds(new Set(dismissed.incident_ids));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  // Active (not-dismissed) alerts, shared with AlertsPage.jsx's own list so the two never
  // disagree (same computeAlerts() call both places). The sidebar badge itself only counts
  // the UNSEEN subset of these (below) -- "Whenever there is a new Alert and if user has
  // not visited the page yet, indicate on Menu. Once user has visited the page, remove the
  // indicator" (2026-11-28) -- so clearing nothing but simply looking at the page already
  // makes the badge go away, and it comes back only once a genuinely NEW alert appears.
  const activeAlerts = computeAlerts(devices, incidents).filter((a) => !dismissedAlertIds.has(a.incident.id));
  const alertCount = activeAlerts.filter((a) => !seenAlertIds.has(a.incident.id)).length;

  // Marks every currently-active alert as seen the moment this login is actually looking
  // at the Alerts page -- re-running on every `incidents`/`devices` change while already on
  // that page too, so an alert that appears WHILE the page is open doesn't leave a phantom
  // badge the instant the user clicks away.
  useEffect(() => {
    if (page !== "alerts" || activeAlerts.length === 0) return;
    setSeenAlertIds((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const a of activeAlerts) {
        if (!next.has(a.incident.id)) {
          next.add(a.incident.id);
          changed = true;
        }
      }
      if (!changed) return prev;
      saveSeenAlertIds(next);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, devices, incidents, dismissedAlertIds]);

  // Sidebar dot (2026-11-28 feature request: "Whenever there is pending action, indicate
  // with a dot ... so that user is aware something is awaiting attention") -- counts every
  // action across every incident still sitting at pending-approval, the exact same
  // definition Action Register itself uses for its own queue.
  const pendingActionCount = incidents.reduce(
    (count, i) => count + (i.actions?.filter((a) => a.status === "pending-approval").length || 0),
    0
  );

  const dismissAlerts = useCallback(async (incidentIds) => {
    const result = await api.dismissAlerts(incidentIds);
    setDismissedAlertIds(new Set(result.incident_ids));
  }, []);

  useEffect(() => {
    api.listTenants().then((r) => setTenants(r.tenants)).catch(() => {});
  }, []);

  // Re-fetches on every tab switch too, not just once at initial mount (2026-11-21 fix):
  // this is the only thing that keeps a page's data current -- there's no polling and no
  // page itself re-fetches on its own, so without this, anything that changed state
  // (approving/rejecting an action, a scenario run, a resolved outage) while you were on
  // a different tab wouldn't show up until a full browser refresh.
  useEffect(() => {
    refresh();
  }, [refresh, page]);

  // Partner-account switcher (2026-11-21): "acting as" a tenant re-fetches everything
  // scoped to just that tenant's own devices/incidents/audit entries (enforced
  // server-side, app/tenant_scope.py) -- empty value means Telstra/admin, sees everything.
  // Only reachable by an Admin login below -- a NationalFreight login has no way to
  // change this, since its tenant scope IS its login, not a demo toggle.
  function handleTenantChange(value) {
    api.setTenant(value || null);
    setTenantState(value || null);
    refresh();
  }

  // Simulated login (2026-11-24): Admin gets the existing "viewing as" switcher (defaults
  // to seeing everything); NationalFreight is pinned to its own tenant immediately, with
  // no switcher at all -- "only access to its devices and events will be available".
  function handleLogin(loggedInUser) {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(loggedInUser));
    } catch {
      // private-browsing/blocked storage -- the session just won't survive a refresh
    }
    setUser(loggedInUser);
    if (loggedInUser.role === "tenant") {
      api.setTenant(loggedInUser.tenantId);
      setTenantState(loggedInUser.tenantId);
    } else {
      api.setTenant(null);
      setTenantState(null);
    }
    // Owner (2026-11-25): only a self-serve dNNN login carries `ownerId` -- Admin and
    // NationalFreight both clear it, same as before this feature existed.
    api.setOwner(loggedInUser.ownerId || null);
    // 2026-11-25 fix: logging in never used to re-fetch -- `refresh()` only re-ran on a
    // `page` change (see the effect above), and logging in doesn't change `page` (it
    // starts, and stays, on "dashboard"). So a NationalFreight login kept showing
    // whatever Telstra-admin-scoped data the very first, pre-login mount had already
    // fetched (there's no tenant/X-Tenant header before anyone's logged in) -- the exact
    // bug report: "I still see same Stats as Telstra Admin". The tenant header above is
    // now set BEFORE this fires, so this fetch is correctly scoped from the start.
    refresh();
  }

  function handleLogout() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore -- see above
    }
    api.setTenant(null);
    api.setOwner(null);
    // A full reload is the simplest way to guarantee every page's locally-held state
    // (Fleet Pulse's in-progress journey, open filters, etc.) is actually cleared, not
    // just the top-level user/tenant state -- this is a logout, not a tab switch.
    window.location.reload();
  }

  if (!user) {
    return <Login onLogin={handleLogin} />;
  }

  return (
    <div className="app-shell">
      <Sidebar page={page} setPage={handleSidebarNav} alertCount={alertCount} pendingActionCount={pendingActionCount} />
      <div className="main">
        <div className="top-bar">
          <h2 style={{ margin: 0 }}>{PAGE_TITLE[page]}</h2>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {user.role === "admin" && (
              <label style={{ fontSize: 12, color: "#6b7280", display: "flex", alignItems: "center", gap: 4 }}
                     title="Simulated partner-account identity for this demo -- a real deployment needs actual authentication in front of this same scoping (see backlog).">
                Viewing as:{" "}
                <select value={tenant || ""} onChange={(e) => handleTenantChange(e.target.value)} style={{ fontSize: 13, padding: "2px 4px" }}>
                  <option value="">Telstra (all tenants)</option>
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </label>
            )}
            <span style={{ fontSize: 12, color: "#6b7280", borderLeft: "1px solid var(--border)", paddingLeft: 12 }}>
              {user.label} ({user.username})
            </span>
            <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} onClick={handleLogout}>
              Log out
            </button>
          </div>
        </div>
        {error && (
          <div className="incident-card" style={{ borderColor: "#b91c1c" }}>
            Could not reach the backend API: {error}
          </div>
        )}
        {page === "dashboard" && (
          <Dashboard
            incidents={incidents}
            devices={devices}
            onSelectIncident={goToIncident}
            onViewActionRegister={goToActionRegister}
            isAdmin={!tenant}
            tenant={tenant}
            username={user.username}
            focusDevice={focusDevice}
            focusOutage={focusOutage}
            onViewDeviceRegistry={goToDeviceRow}
          />
        )}
        {page === "alerts" && (
          <AlertsPage
            devices={devices}
            incidents={incidents}
            dismissedIds={dismissedAlertIds}
            onDismiss={dismissAlerts}
            onViewMap={goToDevice}
            onViewOutage={goToOutage}
            onViewDiagnostics={goToIncident}
            onViewActionRegister={goToActionRegister}
            onViewDeviceRegistry={goToDeviceRow}
          />
        )}
        {page === "actions" && (
          <ActionRegisterPage
            incidents={incidents}
            onChanged={refresh}
            isAdmin={!tenant}
            onViewDiagnostics={goToIncident}
            onViewMap={goToDevice}
            onViewJourney={goToJourney}
            onViewDeviceRegistry={goToDeviceRow}
            focusIncident={focusRegisterIncident}
          />
        )}
        {page === "diagnostics" && (
          <DiagnosticsPage
            incidents={incidents}
            onChanged={refresh}
            focusIncident={focusIncident}
            isAdmin={!tenant}
            // No back link when the origin was Simulators (2026-11-25 feature request) --
            // that page's own selection/preview already survives the round trip (see
            // SimulatorsPage.jsx), so there's nothing a back link would meaningfully return
            // you "into" the way there is for Action Register/Audit Log's queues.
            backTo={diagnosticsOrigin && diagnosticsOrigin !== "simulators" && diagnosticsOrigin !== "actions" && PAGE_TITLE[diagnosticsOrigin] ? { page: diagnosticsOrigin, label: PAGE_TITLE[diagnosticsOrigin] } : null}
            onBack={() => navigate(diagnosticsOrigin || "dashboard")}
            onViewMap={goToDevice}
            onViewActionRegister={goToActionRegister}
            onViewDeviceRegistry={goToDeviceRow}
          />
        )}
        {/* Kept mounted (hidden via CSS) rather than conditionally rendered -- unmounting on
            every tab switch threw away all of the journey's in-progress state (animation
            position, triggered legs), which made events look like they'd vanished after
            following a "View full details" link elsewhere and coming back (2026-11-21 fix). */}
        <div style={{ display: page === "journey" ? "block" : "none" }}>
          <JourneyPage
            onSelectIncident={goToIncident}
            active={page === "journey"}
            resetToken={journeyResetToken}
            onBack={() => navigate("simulators")}
            onChanged={refresh}
          />
        </div>
        {/* Kept mounted (hidden via CSS) rather than conditionally rendered, same reason
            and same fix as Fleet Pulse just above -- unmounting on every tab switch threw
            away the selected scenario, its previewed devices, and the map's own zoom/pan
            state, so coming back from Diagnostics/Action Register looked like the whole
            page had reset (2026-11-24 feature request). */}
        <div style={{ display: page === "simulators" ? "block" : "none" }}>
          <SimulatorsPage
            scenarios={scenarios}
            devices={devices}
            incidents={incidents}
            onChanged={refresh}
            onReset={() => setJourneyResetToken((t) => t + 1)}
            onOpenJourney={goToJourney}
            onViewDiagnostics={goToIncident}
            onViewActionRegister={goToActionRegister}
            onViewDeviceRegistry={goToDeviceRow}
            active={page === "simulators"}
            isAdmin={!tenant}
          />
        </div>
        {page === "devices" && (
          <DeviceRegistry
            devices={devices}
            incidents={incidents}
            isAdmin={!tenant}
            onSelectDevice={goToDevice}
            onViewDiagnostics={goToIncident}
            onViewActionRegister={goToActionRegister}
            focusDevice={focusDeviceRow}
          />
        )}
        {page === "audit" && (
          <AuditLog
            auditLog={auditLog}
            incidents={incidents}
            isAdmin={!tenant}
            onViewDiagnostics={goToIncident}
            onViewMap={goToDevice}
            onViewActionRegister={goToActionRegister}
            onViewDeviceRegistry={goToDeviceRow}
          />
        )}
        {page === "config" && <ConfigurationPage />}
      </div>
    </div>
  );
}
