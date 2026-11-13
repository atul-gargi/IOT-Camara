import { useEffect, useState, useCallback } from "react";
import Sidebar from "./components/Sidebar.jsx";
import Dashboard from "./components/Dashboard.jsx";
import IncidentsPage from "./components/IncidentsPage.jsx";
import ScenarioPlayer from "./components/ScenarioPlayer.jsx";
import DeviceRegistry from "./components/DeviceRegistry.jsx";
import AuditLog from "./components/AuditLog.jsx";
import ConfigurationPage from "./components/ConfigurationPage.jsx";
import MapView from "./components/MapView.jsx";
import { api } from "./api.js";

export default function App() {
  const [page, setPage] = useState("dashboard");
  const [incidents, setIncidents] = useState([]);
  const [devices, setDevices] = useState([]);
  const [scenarios, setScenarios] = useState([]);
  const [auditLog, setAuditLog] = useState([]);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const [inc, dev, scn, audit] = await Promise.all([
        api.listIncidents(),
        api.listDevices(),
        api.listScenarios(),
        api.listAuditLog(),
      ]);
      setIncidents(inc.incidents);
      setDevices(dev.devices);
      setScenarios(scn.scenarios);
      setAuditLog(audit.audit_log);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <div className="app-shell">
      <Sidebar page={page} setPage={setPage} />
      <div className="main">
        {error && (
          <div className="incident-card" style={{ borderColor: "#b91c1c" }}>
            Could not reach the backend API: {error}
          </div>
        )}
        {page === "dashboard" && <Dashboard incidents={incidents} />}
        {page === "incidents" && <IncidentsPage incidents={incidents} onChanged={refresh} />}
        {page === "scenarios" && <ScenarioPlayer scenarios={scenarios} onChanged={refresh} />}
        {page === "devices" && <DeviceRegistry devices={devices} />}
        {page === "audit" && <AuditLog auditLog={auditLog} />}
        {page === "config" && <ConfigurationPage />}
        {page === "map" && <MapView devices={devices} incidents={incidents} />}
      </div>
    </div>
  );
}
