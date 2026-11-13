import OverlapDiagram from "./OverlapDiagram.jsx";

// Visualizes the `derived` field attached to a Network Availability trace entry
// (scenario_player.py's na_derived): the outage-overlap % between a device's registered
// geofence and the outage's affected area -- or, when the API response carried no
// affected_area polygon at all, the binary suburb-name fallback that decided it instead.
// This is the actual answer to "why is this device considered impacted by this outage",
// which otherwise only shows up as a bare number (`O`) in the evidence grid.
export default function OutageOverlapDiagram({ derived }) {
  if (!derived) return null;
  const { outage_overlap_percent: percent, fallback_suburb_match, suburb_match, device_suburb, affected_area_wkt } = derived;
  // High overlap = strong corroboration for the outage-caused hypothesis (a benign
  // explanation), so it's colored teal/positive like other confirmatory signals; low
  // overlap means this device likely wasn't actually impacted by THIS outage.
  const resultColor = percent >= 80 ? "var(--teal)" : percent > 0 ? "#b45309" : "var(--grey)";

  if (fallback_suburb_match) {
    return (
      <OverlapDiagram
        percent={percent}
        labelA="device's registered suburb"
        labelB="outage's reported suburb"
        resultText={`suburb_match = ${suburb_match} (no affected_area polygon returned -- overlap % derived from suburb-name match only)`}
        resultColor={resultColor}
        footer={`device_suburb: ${device_suburb}`}
      />
    );
  }

  return (
    <OverlapDiagram
      percent={percent}
      labelA="device's registered geofence"
      labelB="outage's affected area (polygon)"
      resultText={`outage_overlap_percent = ${percent?.toFixed(1)}%`}
      resultColor={resultColor}
      footer={`device_suburb: ${device_suburb}${affected_area_wkt ? ` · affected_area: ${affected_area_wkt}` : ""}`}
    />
  );
}
