export default function AuditLog({ auditLog }) {
  return (
    <div>
      <h2>Audit Log</h2>
      <p style={{ color: "#6b7280" }}>Every automated action and the evidence that triggered it (spec §15.4/FR-11).</p>
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Incident</th>
            <th>Action</th>
            <th>Event</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          {auditLog.map((r) => (
            <tr key={r.id}>
              <td>{r.timestamp ? new Date(r.timestamp).toLocaleString() : "—"}</td>
              <td>{r.incident_id ?? "—"}</td>
              <td>{r.action_id ?? "—"}</td>
              <td>{r.event_type}</td>
              <td style={{ fontFamily: "monospace", fontSize: 11 }}>
                {JSON.stringify(r.detail)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
