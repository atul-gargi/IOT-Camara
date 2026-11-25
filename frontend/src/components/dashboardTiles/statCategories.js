// The Dashboard's 7 fixed Overview Stats categories -- shared between StatsTileBody (which
// renders the numbers) and Dashboard.jsx (which needs the same predicates to apply whichever
// one the user clicked as a filter on the Map/chart tiles below, 2026-11-25 feature request).
export const CATEGORIES = [
  { key: "total", label: "Total incidents", match: () => true },
  { key: "suppressed", label: "Truck-rolls avoided (suppressed)", match: (i) => i.actions.some((a) => a.action_type === "suppress" && a.status === "executed") },
  // Not "auto-suspended" -- suspend_sim is always created pending-approval (action_executor.py's
  // unconditional approval gate for it) and only reaches "executed" once a human approves it
  // (2026-11-25 feedback: "SIMs are never auto suspended").
  { key: "suspended", label: "SIMs suspended (fraud, approved)", match: (i) => i.actions.some((a) => a.action_type === "suspend_sim" && a.status === "executed") },
  { key: "dispatched", label: "Technicians dispatched", match: (i) => i.actions.some((a) => a.action_type === "dispatch_technician" && a.status === "executed") },
  // "Held for review" implied something was being blocked/withheld -- nothing is; the
  // hold_for_review action already executed, it's just flagging the incident as worth a
  // look, not holding anything back (2026-11-25 feedback: "nothing is on hold for this").
  { key: "heldForReview", label: "Recommended for review", match: (i) => i.actions.some((a) => a.action_type === "hold_for_review" && a.status === "executed") },
  { key: "pending", label: "Pending approval", match: (i) => i.actions.some((a) => a.status === "pending-approval") },
  { key: "resolved", label: "Resolved (auto or manual)", match: (i) => i.status === "resolved" },
];
