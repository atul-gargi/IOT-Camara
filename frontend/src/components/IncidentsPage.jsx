import IncidentCard from "./IncidentCard.jsx";

export default function IncidentsPage({ incidents, onChanged }) {
  return (
    <div>
      <h2>Live Incidents</h2>
      {incidents.length === 0 && <p style={{ color: "#6b7280" }}>No incidents yet.</p>}
      {incidents.map((i) => (
        <IncidentCard key={i.id} incident={i} onChanged={onChanged} />
      ))}
    </div>
  );
}
