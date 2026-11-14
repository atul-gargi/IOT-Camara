import { deviceStatus, latestIncidentForDevice } from "../deviceStatus.js";

export default function DeviceRegistry({ devices, incidents }) {
  return (
    <div>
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
            <th>Mobility</th>
            <th>Criticality</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {devices.map((d) => {
            const status = deviceStatus(latestIncidentForDevice(d.iccid, incidents || []), incidents);
            return (
              <tr key={d.iccid}>
                <td>{d.iccid}</td>
                <td>{d.msisdn}</td>
                <td>{d.asset_name}</td>
                <td>{d.asset_type}</td>
                <td>{d.suburb}, {d.state} {d.postcode}</td>
                <td title={
                  d.mobility_type === "mobile"
                    ? "Mobile — expected_geofence is only its registered home depot/route radius, not a live position"
                    : "Fixed — permanently geo-fenced at this one location"
                }>
                  {d.mobility_type === "mobile" ? "Mobile" : "Fixed / geo-fenced"}
                </td>
                <td className={d.criticality_tier === "safety-critical" ? "tier-safety-critical" : ""}>
                  {d.criticality_tier}
                </td>
                <td style={{ color: status.color, fontWeight: 600 }}>{status.label}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
