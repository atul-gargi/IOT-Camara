import { deviceStatus, latestIncidentForDevice } from "./deviceStatus.js";

// Shared with App.jsx (sidebar badge count) and AlertsPage.jsx (the actual list), so the
// two can never disagree on what counts as an alert. See AlertsPage.jsx's module docstring
// for why these three `kind`s are excluded -- each already has something pending elsewhere.
const EXCLUDED_ALERT_KINDS = new Set(["healthy", "pending-approval", "flagged"]);

// One entry per device currently worse-than-healthy with nothing pending -- not per
// incident, so each device caught in a shared correlated outage still gets its own entry.
export function computeAlerts(devices, incidents) {
  return (devices || [])
    .map((d) => {
      const incident = latestIncidentForDevice(d.iccid, incidents || []);
      if (!incident) return null;
      const status = deviceStatus(incident, incidents);
      if (EXCLUDED_ALERT_KINDS.has(status.kind)) return null;
      return { device: d, incident, status };
    })
    .filter(Boolean);
}

// Which alert ids this browser has already SEEN by actually opening the Alerts page --
// separate from "dismissed" (AlertDismissal, backend-persisted): a user who opens Alerts,
// looks at everything, but clears nothing shouldn't keep seeing a sidebar indicator for
// alerts they've already looked at (2026-11-28 feature request: "Whenever there is a new
// Alert and if user has not visited the page yet, indicate on Menu. Once user has visited
// the page, remove the indicator."). Per-browser localStorage, same convention as the
// tenant/owner identity in api.js and the dashboard tile layout -- this is "have I looked
// at this" UI state, not a real action, so it doesn't need backend persistence or to be
// shared across devices/tabs the way a dismissal does.
const SEEN_STORAGE_KEY = "continuum:seenAlertIds";

export function loadSeenAlertIds() {
  try {
    const raw = localStorage.getItem(SEEN_STORAGE_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set(); // private-browsing/blocked storage -- just never marks anything seen
  }
}

export function saveSeenAlertIds(ids) {
  try {
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // ignore -- see above
  }
}
