import OverlapDiagram from "./OverlapDiagram.jsx";

// CAMARA Location Verification result, modeled on the spec's own "requested area vs.
// network-estimated area" diagram (camaraproject.org/location-verification): TRUE = fully
// contained (0 offset), FALSE = no overlap (circles pulled apart), PARTIAL = offset scaled
// by matchRate -- so a reviewer can see *why* a verdict landed the way it did, not just
// read the matchRate number.
function percentForResult(result, matchRate) {
  if (result === "TRUE") return 100;
  if (result === "FALSE") return 0;
  return matchRate == null ? 50 : matchRate;
}

export default function LocationOverlapDiagram({ result, matchRate, lastLocationTime }) {
  const percent = percentForResult(result, matchRate);
  const resultColor = result === "TRUE" ? "var(--teal)" : result === "FALSE" ? "var(--red)" : "#b45309";

  return (
    <OverlapDiagram
      percent={percent}
      labelA="requested area (application-defined)"
      labelB="network-estimated device-location area"
      resultText={`${result}${result === "PARTIAL" ? ` · matchRate ${matchRate ?? "?"}%` : ""}`}
      resultColor={resultColor}
      footer={lastLocationTime ? `lastLocationTime: ${lastLocationTime}` : null}
    />
  );
}
