// "Scenario Player" and "Map" were removed as top-level pages here: a device owner doesn't
// browse scenarios (signals arrive remotely, see SimulatorsPage.jsx), and the live map is
// now part of the Dashboard itself rather than a separate place to go look for it.
// Icons (2026-11-25 feature request: "Associate ICONs with all Menu Items") -- purely
// decorative/scannable, not a replacement for the label text itself.
const PAGES = [
  { id: "dashboard", label: "Dashboard", icon: "🏠" },
  // Alerts (2026-11-28 feature request): a device whose status just got worse -- outage
  // impact, or otherwise flagged -- with nothing currently pending anywhere else. Placed
  // right after Dashboard since it's a "look at this" queue like Action Register, just for
  // things that AREN'T awaiting a decision (those already live in Action Register below).
  { id: "alerts", label: "Alerts", icon: "🔔" },
  // "Live Incidents" split into two (2026-11-21): Action Register is the short, clear
  // "what do I need to decide right now" queue; Diagnostics is the full evidence/scoring
  // drill-down for everything else (already resolved, auto-executed, or just informational).
  { id: "actions", label: "Action Register", icon: "📋" },
  { id: "diagnostics", label: "Diagnostics", icon: "🔍" },
  { id: "devices", label: "Device Register", icon: "📇" },
  { id: "audit", label: "Audit Log", icon: "🧾" },
  // Fleet Pulse moved under here as one of the simulations it runs, rather than its own
  // top-level item (2026-11-24 feature request: "Move All 'Simulate incoming signal' to a
  // main menu item ... Fleet Pulse is another simulation within this").
  { id: "simulators", label: "Simulators", icon: "🧪" },
  { id: "config", label: "Configuration", icon: "⚙️" },
];

// Both Alerts and Action Register use the SAME plain dot, not a count (2026-11-28
// feedback: "Action Register shows dot while Alerts show count. It should always be dot
// only if something is pending for both.") -- each page's own list already shows the real
// count the moment it's opened, so the sidebar only needs to say "something's there",
// not how many.
function dotTitleFor(pageId, alertCount, pendingActionCount) {
  if (pageId === "alerts") return `${alertCount} new alert${alertCount === 1 ? "" : "s"}`;
  if (pageId === "actions") return `${pendingActionCount} action${pendingActionCount === 1 ? "" : "s"} awaiting approval`;
  return null;
}

export default function Sidebar({ page, setPage, alertCount = 0, pendingActionCount = 0 }) {
  return (
    <div className="sidebar">
      <div className="brand">
        <img src="/continuum-logo.svg" alt="Continuum" />
      </div>
      {PAGES.map((p) => {
        const showDot = (p.id === "alerts" && alertCount > 0) || (p.id === "actions" && pendingActionCount > 0);
        return (
          <button
            key={p.id}
            // Fleet Pulse lives at its own page id ("journey", reached via Simulators ->
            // "Fleet Pulse"), not "simulators" itself -- still highlights Simulators as the
            // active item while there, so the sidebar doesn't go blank.
            className={`nav-item ${page === p.id || (p.id === "simulators" && page === "journey") ? "active" : ""}`}
            onClick={() => setPage(p.id)}
          >
            <span style={{ marginRight: 8 }}>{p.icon}</span>
            {p.label}
            {showDot && (
              <span
                title={dotTitleFor(p.id, alertCount, pendingActionCount)}
                style={{
                  marginLeft: 8, width: 8, height: 8, borderRadius: "50%",
                  background: "var(--red)", display: "inline-block", verticalAlign: "middle",
                }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
