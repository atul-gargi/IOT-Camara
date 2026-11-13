const PAGES = [
  { id: "dashboard", label: "Dashboard" },
  { id: "incidents", label: "Live Incidents" },
  { id: "scenarios", label: "Scenario Player" },
  { id: "map", label: "Map" },
  { id: "devices", label: "Device Registry" },
  { id: "audit", label: "Audit Log" },
  { id: "config", label: "Configuration" },
];

export default function Sidebar({ page, setPage }) {
  return (
    <div className="sidebar">
      <h1>Continuum</h1>
      <p className="tagline">Network-Intelligence Resilience & Fraud Response</p>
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
