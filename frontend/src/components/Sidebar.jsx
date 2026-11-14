// "Scenario Player" and "Map" were removed as top-level pages here: a device owner doesn't
// browse scenarios (signals arrive remotely, see SignalSimulator.jsx), and the live map is
// now part of the Dashboard itself rather than a separate place to go look for it.
const PAGES = [
  { id: "dashboard", label: "Dashboard" },
  { id: "incidents", label: "Live Incidents" },
  { id: "devices", label: "Device Registry" },
  { id: "audit", label: "Audit Log" },
  { id: "config", label: "Configuration" },
];

export default function Sidebar({ page, setPage }) {
  return (
    <div className="sidebar">
      <div className="brand">
        <img src="/continuum-logo.svg" alt="Continuum" />
      </div>
      {PAGES.map((p) => (
        <button
          key={p.id}
          className={`nav-item ${page === p.id ? "active" : ""}`}
          onClick={() => setPage(p.id)}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
