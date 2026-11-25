// Shared "where else can I go from this Device ID" quick-nav row (2026-11-21) -- used
// anywhere a device/incident is shown so a user isn't stuck on whichever page happened to
// render it. Each `onView*` prop is a zero-arg callback the caller already bound to the
// specific device/incident (e.g. `() => goToDevice(iccid)`) -- this component only decides
// WHETHER a link makes sense, not where it goes.
export default function DeviceLinks({ incident, onViewMap, onViewActionRegister, onViewDeviceRegistry, onViewDiagnostics }) {
  // "Action Register (if there is a pending action)" -- per user feedback, this link only
  // makes sense when something is actually awaiting a decision; otherwise it's a dead end
  // into a register row with nothing to do, which is worse than not offering it at all.
  const hasPendingAction = incident?.actions?.some((a) => a.status === "pending-approval") ?? false;
  // Icon-only, no text label, to save space in tables with many rows (2026-11-25 feature
  // request: "use ICONs for links ... to save space") -- `title` keeps each one
  // identifiable on hover, same convention Action Register's own View column now uses.
  const buttonStyle = { fontSize: 13, padding: "2px 6px" };
  return (
    <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
      {onViewMap && (
        <button className="btn" style={buttonStyle} onClick={onViewMap} title="Show this device on the map">
          🗺
        </button>
      )}
      {onViewActionRegister && hasPendingAction && (
        <button className="btn" style={buttonStyle} onClick={onViewActionRegister} title="Has an action pending human approval — Action Register">
          📋
        </button>
      )}
      {onViewDeviceRegistry && (
        <button className="btn" style={buttonStyle} onClick={onViewDeviceRegistry} title="Device Register entry">
          📇
        </button>
      )}
      {/* "Diagnostic page (latest entry) if there is one available" -- `incident` here is
          expected to already be the device's LATEST one (callers compute that, e.g. via
          deviceStatus.js's latestIncidentForDevice), so this simply doesn't render when
          there's nothing to show yet, rather than linking to an empty page. */}
      {onViewDiagnostics && incident && (
        <button className="btn" style={buttonStyle} onClick={onViewDiagnostics} title="Latest diagnostics entry for this device">
          🔍
        </button>
      )}
    </span>
  );
}
