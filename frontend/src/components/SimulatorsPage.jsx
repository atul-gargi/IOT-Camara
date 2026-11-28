import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { SCENARIO_META } from "../scenarioMeta.js";
import MapView from "./MapView.jsx";
import IncidentSummaryCard from "./IncidentSummaryCard.jsx";
import { deviceStatus, latestIncidentForDevice } from "../deviceStatus.js";
import { nestByParent } from "../incidentGrouping.js";

// Replaces the old top-bar "Simulate incoming signal" dropdown with a real page
// (2026-11-24 feature request) -- a device owner doesn't normally need this (signals
// arrive from the network/SIM estate on their own), but it's a primary enough demo/testing
// tool to earn its own place in the sidebar rather than a small control tucked in a
// corner. Fleet Pulse is listed here too, as the animated-journey simulation it actually
// is, alongside the 8 one-shot scenarios -- clicking it hands off to the existing Fleet
// Pulse page (`onOpenJourney`) rather than trying to replicate its own play/pause/map
// animation inline here.
//
// Clicking a fixed scenario SELECTS/previews it (its devices, with their current
// status, on the map) rather than running it immediately -- a separate Submit button
// actually executes it (2026-11-24 follow-up: "should show the devices on Map with
// latest status and not just execute scenario again ... additional Submit button to
// trigger the scenario"). Selection is kept by scenario NAME, not a local snapshot of
// what just ran: this page is now kept mounted (hidden via CSS) across tab switches,
// same as Fleet Pulse already does, and both the selected devices and the event cards
// below are derived live from the global `incidents`/`devices` props filtered by that
// name -- so navigating to Diagnostics/Action Register and back leaves the exact same
// selection and events in place, and a scenario that was run in an EARLIER session
// still shows its past events the moment it's selected again ("if there was a last run,
// show events from that run as well").
export default function SimulatorsPage({ scenarios, devices, incidents, onChanged, onReset, onOpenJourney, onViewDiagnostics, onViewActionRegister, onViewDeviceRegistry, active, isAdmin = true }) {
  const [selectedScenario, setSelectedScenario] = useState(null); // scenario name (fixed or custom_outage_*)
  const [previewDeviceIccids, setPreviewDeviceIccids] = useState([]); // fixed-scenario preview only
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [focusDevice, setFocusDevice] = useState(null);
  const [outageSuburb, setOutageSuburb] = useState("");
  const [outageState, setOutageState] = useState("");
  const [outageMessage, setOutageMessage] = useState(null);
  const [declaringOutage, setDeclaringOutage] = useState(false);
  const [clearingOutage, setClearingOutage] = useState(false);
  // Which devices each FIXED scenario would touch, fetched once up front (only 8 of
  // them) so every button can be disabled/enabled immediately on render rather than only
  // after it's clicked (2026-11-25 feature request: "disable Simulator scenarios which
  // are outside national freight IOT devices" -- a scenario touching a device outside
  // the current tenant's own fleet is unusable, not merely unrunnable after the fact).
  const [scenarioDeviceIccids, setScenarioDeviceIccids] = useState({});

  const ordered = useMemo(
    () => [...scenarios].sort((a, b) => (SCENARIO_META[a]?.number ?? 99) - (SCENARIO_META[b]?.number ?? 99)),
    [scenarios]
  );
  const isFixedScenario = selectedScenario != null && scenarios.includes(selectedScenario);

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      scenarios.map((name) => api.getScenario(name).then((d) => [name, d.device_iccids || []]).catch(() => [name, []]))
    ).then((pairs) => {
      if (!cancelled) setScenarioDeviceIccids(Object.fromEntries(pairs));
    });
    return () => { cancelled = true; };
  }, [scenarios]);

  // `devices` is already scoped to the logged-in tenant's own fleet server-side (see
  // tenant_scope.py) -- a scenario is only runnable by this login if every device it
  // touches is already somewhere in that list. True for an admin login automatically
  // (its `devices` is the whole fleet), so no separate admin/tenant branch is needed here.
  const ownDeviceIccids = useMemo(() => new Set(devices.map((d) => d.iccid)), [devices]);
  function scenarioAllowed(name) {
    const iccids = scenarioDeviceIccids[name];
    if (!iccids || iccids.length === 0) return true; // not loaded yet -- the API itself still enforces this on Submit
    return iccids.every((i) => ownDeviceIccids.has(i));
  }

  // Known suburbs/states (from the real seeded fleet) offered as autocomplete for the
  // custom-outage form below -- "any suburb of the user's choice" still benefits from a
  // hint about which ones actually have devices registered to them.
  const knownSuburbs = useMemo(
    () => [...new Set(devices.map((d) => d.suburb).filter(Boolean))].sort(),
    [devices]
  );
  const knownStates = useMemo(
    () => [...new Set(devices.map((d) => d.state).filter(Boolean))].sort(),
    [devices]
  );

  // Every incident this scenario has ever produced, device-level AND correlated-parent
  // alike (both carry a `scenario` field) -- read live from the global incidents list,
  // not a locally-remembered run result, so this survives a tab switch or even a fresh
  // page load.
  const scenarioIncidents = useMemo(() => {
    if (!selectedScenario) return [];
    return incidents.filter((i) => i.scenario === selectedScenario);
  }, [incidents, selectedScenario]);

  // 2026-11-28 fix: a correlated outage's member incidents (Scenario 4's 4 sites, Scenario
  // 8's two groups) used to render as flat, unrelated-looking sibling cards once this
  // page's own flat .map() replaced the old standalone IncidentsPage.jsx's nesting.
  const { roots: nestedScenarioRoots, childrenByParent } = useMemo(
    () => nestByParent(scenarioIncidents),
    [scenarioIncidents]
  );

  // "Clear outage" (2026-11-28 feature request): the custom-outage path has no
  // `restoration` config the way a fixed scenario JSON can (it's a live, user-typed
  // suburb, not a pre-authored script), so a custom outage otherwise sits "escalated"
  // forever with no way to simulate it actually clearing. Only TOP-LEVEL incidents
  // (group_incident_id == null -- either a standalone device incident, or a correlated
  // parent) are resolved directly; resolving a parent cascades to its members itself
  // (scenario_player.py's `_do_resolve`), so a member is never resolved a second time here.
  const unresolvedCustomOutageIncidents = useMemo(() => {
    if (!selectedScenario?.startsWith("custom_outage_")) return [];
    return scenarioIncidents.filter((i) => i.group_incident_id == null && i.status !== "resolved");
  }, [selectedScenario, scenarioIncidents]);

  // Devices to show on the map: the scenario's own fixed device list (previewed before
  // ever running it) PLUS whichever devices its past incidents actually touched (covers
  // the custom-outage case, which has no fixed device list to preview -- its matched
  // devices are only known once it's actually run).
  const mapDeviceIccids = useMemo(() => {
    const fromIncidents = scenarioIncidents.map((i) => i.device_iccid).filter(Boolean);
    return [...new Set([...previewDeviceIccids, ...fromIncidents])];
  }, [previewDeviceIccids, scenarioIncidents]);
  const mapDevices = useMemo(
    () => devices.filter((d) => mapDeviceIccids.includes(d.iccid)),
    [devices, mapDeviceIccids]
  );

  // Real per-device outcome, read the same way Device Register/Dashboard/Map already do
  // (2026-11-28 bug report: the Submit caption used to just say "status shown is whatever
  // it currently is" -- a static disclaimer that never actually told the user what
  // happened -- instead of the scenario's actual result, and never updated after a run).
  const mapDeviceStatuses = useMemo(
    () => mapDevices.map((d) => ({
      name: d.asset_name,
      ...deviceStatus(latestIncidentForDevice(d.iccid, incidents), incidents),
    })),
    [mapDevices, incidents]
  );

  // Selecting a FIXED scenario just previews it -- fetches its device list so the map can
  // show them (with their current/latest status, from the full `incidents` prop below)
  // without running anything.
  async function selectScenario(name) {
    setSelectedScenario(name);
    setOutageMessage(null);
    setPreviewLoading(true);
    try {
      const detail = await api.getScenario(name);
      setPreviewDeviceIccids(detail.device_iccids || []);
    } catch {
      setPreviewDeviceIccids([]);
    } finally {
      setPreviewLoading(false);
    }
  }

  // Zooms/pops the map straight to the first device a run actually affected, fetched
  // directly (not read back from the `incidents` prop, which won't reflect this run's
  // result until the next render, after `onChanged` resolves).
  async function focusFirstAffectedDevice(result) {
    const deviceIds = result.device_incident_ids || [];
    if (!deviceIds.length) {
      setFocusDevice(null);
      return;
    }
    const first = await api.getIncident(deviceIds[0]);
    setFocusDevice(first?.device_iccid ? { iccid: first.device_iccid, token: Date.now() } : null);
  }

  async function submitScenario() {
    if (!selectedScenario) return;
    setSubmitting(true);
    try {
      const result = await api.runScenario(selectedScenario);
      await onChanged();
      await focusFirstAffectedDevice(result);
    } finally {
      setSubmitting(false);
    }
  }

  async function declareOutage(e) {
    e.preventDefault();
    const suburb = outageSuburb.trim();
    if (!suburb) return;
    setDeclaringOutage(true);
    try {
      const result = await api.runCustomOutage(suburb, outageState.trim() || null);
      setSelectedScenario(result.scenario);
      setPreviewDeviceIccids([]); // no fixed preview list for a dynamic suburb match
      setOutageMessage(result.matched_device_count === 0
        ? `No devices are registered in "${suburb}" — nothing to affect.`
        : `${result.matched_device_count} device${result.matched_device_count === 1 ? "" : "s"} affected.`);
      await onChanged();
      await focusFirstAffectedDevice(result);
    } finally {
      setDeclaringOutage(false);
    }
  }

  async function clearOutage() {
    if (!unresolvedCustomOutageIncidents.length) return;
    setClearingOutage(true);
    try {
      await Promise.all(unresolvedCustomOutageIncidents.map((i) => api.resolveIncident(i.id)));
      setOutageMessage(null);
      await onChanged();
    } finally {
      setClearingOutage(false);
    }
  }

  async function reset() {
    if (!window.confirm("Reset demo data? This deletes every incident, action, and audit-log entry (devices and config are untouched).")) return;
    setResetting(true);
    try {
      await api.resetDemoData();
      onChanged();
      // Fleet Pulse keeps its own copy of the journey's state entirely separate from the
      // incidents/devices `onChanged` refetches -- see SignalSimulator.jsx's original note
      // on `onReset` (this page replaces that component but keeps the same signal).
      onReset?.();
      setSelectedScenario(null);
      setPreviewDeviceIccids([]);
      setOutageMessage(null);
      setFocusDevice(null);
    } finally {
      setResetting(false);
    }
  }

  return (
    <div>
      {/* Moved to the very top of the page, above the scenario list (2026-11-25 feedback:
          "Move 'Reset demo data' to top somewhere easily visible and user does not have to
          scroll") -- it used to sit at the bottom of the scenario sidebar, below the full
          list of scenarios and the Declare-outage form, so using it meant scrolling down
          past all of that first. Admin-only, same reasoning as before (§16.2/routers/
          scenarios.py): wipes EVERY tenant's incidents/actions/audit log at once. */}
      {isAdmin && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
          <button
            className="btn"
            disabled={resetting}
            onClick={reset}
            style={{ color: "var(--red)" }}
          >
            {resetting ? "Resetting…" : "Reset demo data (clear all incidents)"}
          </button>
        </div>
      )}
      <p style={{ color: "#6b7280", fontSize: 13, margin: "0 0 16px" }}>
        For demo/testing only — injects a simulated network/SIM event, exactly as if it had
        arrived from Telstra or Cisco in production. Select one to preview its devices, then
        Submit to actually run it and see exactly what Continuum decided and why.
      </p>
      <div className="split-layout">
        <div className="split-side">
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <button className="btn" onClick={onOpenJourney} style={{ textAlign: "left", padding: "10px 12px" }}>
              <div style={{ fontWeight: 700 }}>🚚 Fleet Pulse</div>
              <div style={{ fontSize: 12, color: "#6b7280" }}>
                Animated multi-leg journey — a single truck, four signals, played out live on its own map.
              </div>
            </button>
            {ordered.map((s) => {
              const meta = SCENARIO_META[s];
              const isSelected = selectedScenario === s;
              const allowed = scenarioAllowed(s);
              return (
                <button
                  key={s}
                  className="btn"
                  disabled={!allowed}
                  onClick={() => selectScenario(s)}
                  title={allowed ? undefined : "Outside your own fleet — not available for this account"}
                  style={{
                    textAlign: "left", padding: "10px 12px",
                    borderColor: isSelected ? "var(--accent)" : undefined,
                    opacity: allowed ? 1 : 0.45, cursor: allowed ? "pointer" : "not-allowed",
                  }}
                >
                  <div style={{ fontWeight: 700 }}>
                    {meta ? `${meta.number} · ${meta.name}` : s}
                  </div>
                  {meta && <div style={{ fontSize: 12, color: "#6b7280" }}>{meta.description}</div>}
                  {!allowed && <div style={{ fontSize: 11, color: "var(--red)" }}>Outside your own fleet</div>}
                </button>
              );
            })}
          </div>

          {/* Generic simulation (2026-11-24 feature request): an unplanned outage in any
              suburb the user chooses, rather than one of the 8 fixed devices/scenarios.
              Every seeded device "subscribed" to that suburb (i.e. registered there) gets
              a real connectivity-loss event through the exact same engine. This already
              has its own explicit Submit-equivalent ("Declare outage"). */}
          <form onSubmit={declareOutage} className="incident-card" style={{ marginTop: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>⚡ Unplanned outage — any suburb</div>
            <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 8 }}>
              Declares an outage in a suburb of your choice. Every device registered there is
              treated as subscribed to the event and affected.
              {!isAdmin && " Scoped to your own fleet only — a suburb with only other tenants' devices in it affects nothing."}
            </div>
            <input
              type="text"
              list="simulators-known-suburbs"
              placeholder="Suburb (e.g. Port Botany)"
              value={outageSuburb}
              onChange={(e) => setOutageSuburb(e.target.value)}
              style={{ width: "100%", padding: "6px 8px", fontSize: 13, border: "1px solid var(--border)", borderRadius: 6, marginBottom: 6 }}
            />
            <datalist id="simulators-known-suburbs">
              {knownSuburbs.map((s) => <option key={s} value={s} />)}
            </datalist>
            <input
              type="text"
              list="simulators-known-states"
              placeholder="State (optional, to disambiguate)"
              value={outageState}
              onChange={(e) => setOutageState(e.target.value)}
              style={{ width: "100%", padding: "6px 8px", fontSize: 13, border: "1px solid var(--border)", borderRadius: 6, marginBottom: 8 }}
            />
            <datalist id="simulators-known-states">
              {knownStates.map((s) => <option key={s} value={s} />)}
            </datalist>
            <button className="btn" type="submit" disabled={declaringOutage || !outageSuburb.trim()}>
              {declaringOutage ? "Declaring…" : "Declare outage"}
            </button>
            {/* Only appears once there's an actual active custom outage to clear --
                simulates connectivity being restored (2026-11-28 feature request), the one
                thing the custom-outage path has no scripted "restoration" for. */}
            {unresolvedCustomOutageIncidents.length > 0 && (
              <button
                className="btn"
                type="button"
                style={{ marginLeft: 8 }}
                disabled={clearingOutage}
                onClick={clearOutage}
              >
                {clearingOutage ? "Clearing…" : "Clear outage"}
              </button>
            )}
          </form>
        </div>

        <div className="split-main">
          <MapView
            devices={mapDevices}
            incidents={incidents}
            focusDevice={focusDevice}
            height={360}
            onViewDeviceRegistry={onViewDeviceRegistry}
            active={active}
          />

          {isFixedScenario && (
            <div style={{ marginTop: 12 }}>
              <button className="btn primary" onClick={submitScenario} disabled={submitting || previewLoading}>
                {submitting ? "Running…" : "Submit — run this scenario"}
              </button>
              <span style={{ marginLeft: 10, fontSize: 12 }}>
                {previewLoading ? (
                  <span style={{ color: "#6b7280" }}>Loading preview…</span>
                ) : scenarioIncidents.length === 0 ? (
                  <span style={{ color: "#6b7280" }}>
                    Previewing {mapDeviceIccids.length} device{mapDeviceIccids.length === 1 ? "" : "s"} — not run yet.
                  </span>
                ) : (
                  mapDeviceStatuses.map((s, i) => (
                    <span key={i} style={{ marginRight: 10 }}>
                      {i > 0 && <span style={{ color: "#6b7280" }}>· </span>}
                      <span style={{ color: "#6b7280" }}>{s.name}: </span>
                      <span style={{ color: s.color, fontWeight: 600 }}>{s.label}</span>
                    </span>
                  ))
                )}
              </span>
            </div>
          )}

          <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            {!selectedScenario && (
              <p style={{ color: "#6b7280" }}>Select a simulation on the left to preview it here.</p>
            )}
            {outageMessage && (
              <p style={{ color: "#6b7280", fontStyle: "italic" }}>{outageMessage}</p>
            )}
            {selectedScenario && scenarioIncidents.length === 0 && (
              <p style={{ color: "#6b7280" }}>
                {isFixedScenario ? "No incidents from this scenario yet — click Submit to run it." : "No incident was created by this run."}
              </p>
            )}
            {nestedScenarioRoots.map((root) => {
              const children = childrenByParent.get(root.id) || [];
              return (
                <div key={root.id}>
                  <IncidentSummaryCard
                    incident={root}
                    onChanged={onChanged}
                    onViewDiagnostics={onViewDiagnostics}
                    onViewActionRegister={onViewActionRegister}
                  />
                  {/* A correlated outage's member incidents (Scenario 4's 4 sites, Scenario
                      8's two groups) nest under the shared parent instead of appearing as
                      flat, unrelated-looking sibling cards -- same convention Diagnostics
                      already uses (incidentGrouping.js's nestByParent), restoring the
                      grouping the old standalone IncidentsPage.jsx had before it was folded
                      into this page. */}
                  {children.length > 0 && (
                    <details style={{ marginLeft: 16, marginTop: 4 }} open>
                      <summary style={{ cursor: "pointer", color: "#6b7280", fontSize: 13 }}>
                        {children.length} correlated member incident{children.length > 1 ? "s" : ""}
                      </summary>
                      <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 12 }}>
                        {children.map((child) => (
                          <IncidentSummaryCard
                            key={child.id}
                            incident={child}
                            onChanged={onChanged}
                            onViewDiagnostics={onViewDiagnostics}
                            onViewActionRegister={onViewActionRegister}
                          />
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
