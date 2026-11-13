export default function DeviceRegistry({ devices }) {
  return (
    <div>
      <h2>Device Registry</h2>
      <p style={{ color: "#6b7280" }}>
        ICCID ↔ MSISDN ↔ asset metadata ↔ expected geofence correlation table (spec §7).
      </p>
      <table>
        <thead>
          <tr>
            <th>ICCID</th>
            <th>MSISDN</th>
            <th>Asset</th>
            <th>Type</th>
            <th>Location</th>
            <th>Criticality</th>
          </tr>
        </thead>
        <tbody>
          {devices.map((d) => (
            <tr key={d.iccid}>
              <td>{d.iccid}</td>
              <td>{d.msisdn}</td>
              <td>{d.asset_name}</td>
              <td>{d.asset_type}</td>
              <td>{d.suburb}, {d.state} {d.postcode}</td>
              <td className={d.criticality_tier === "safety-critical" ? "tier-safety-critical" : ""}>
                {d.criticality_tier}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
