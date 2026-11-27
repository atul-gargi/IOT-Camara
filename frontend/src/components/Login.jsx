import { useState } from "react";

// Simulated login (2026-11-24 feature request; extended 2026-11-25) -- there is no real
// backend auth behind this (see backend/app/tenants.py's module docstring: the API only
// trusts an X-Tenant header, which any client could set to anything). This screen is purely
// a demo-friendly stand-in so the app has a login step and a visible reason why "Admin" sees
// everything while "NationalFreight" sees only its own fleet.
//
// Credentials are no longer shown on screen (2026-11-25 feedback: "No need to expose
// logging as Admin/Telstra123 which can remain hidden") -- Admin/Telstra123 and
// NationalFreight/National123 still work exactly as before, just not advertised in the UI.
export const USERS = {
  // Label is "Telstra", not "Telstra (Admin)" (2026-11-28 feedback: "No where Telstra
  // should be called as Admin") -- "Admin" is only ever the literal username/credential
  // typed to sign in, never Telstra's own displayed name. `role: "admin"` stays an
  // internal code, not shown anywhere in the UI.
  Admin: { password: "Telstra123", role: "admin", label: "Telstra" },
  NationalFreight: { password: "National123", role: "tenant", tenantId: "CUST-LOGISTICS-07", label: "National Freight & Logistics" },
};

// "Allow any user to login as Admin with their own user-id dxxxxx and with any password"
// (2026-11-25 feature request) -- anyone typing a username starting with "d" followed by
// digits (their own chosen ID, e.g. "d12345") gets straight in, password ignored entirely,
// with full Admin-style visibility: EVERY tenant's devices, same as the literal Admin
// login. This is an intentional, wide-open demo convenience, not a security boundary --
// same honest caveat as the rest of this screen: nothing downstream of this trusts it as
// real auth either.
//
// What keeps concurrent self-serve users from stepping on each other isn't tenant scoping
// (2026-11-25 correction: "It should be able to see all devices just like Admin. However,
// the tiles layouts, configuration settings, incidents raised etc. should be independent
// of other users") -- it's `ownerId`, a SEPARATE scoping dimension (see api.js's
// setOwner/X-Owner and backend/app/tenant_scope.py's current_owner) that the backend uses
// to isolate each login's own incidents/actions/audit entries/decision-rubric edits,
// while every login still browses the exact same full device catalog.
const SELF_SERVE_ADMIN_ID = /^d\d+$/i;

export default function Login({ onLogin }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);

  function handleSubmit(e) {
    e.preventDefault();
    const trimmed = username.trim();
    if (SELF_SERVE_ADMIN_ID.test(trimmed)) {
      setError(null);
      // `username` kept as the person's own typed ID (shown in the top bar, saved to their
      // session, and sent as X-Owner on every request) -- "Save the user context if user
      // uses one."
      onLogin({ username: trimmed, role: "admin", label: "Telstra", ownerId: trimmed });
      return;
    }
    const user = USERS[trimmed];
    if (!user || user.password !== password) {
      setError("Unknown username or password.");
      return;
    }
    setError(null);
    onLogin({ username: trimmed, ...user });
  }

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="brand">
          <img src="/continuum-logo.svg" alt="Continuum" />
        </div>
        <form onSubmit={handleSubmit}>
          <label htmlFor="login-username">Username</label>
          <input id="login-username" type="text" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
          <label htmlFor="login-password">Password</label>
          <input id="login-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <div className="login-error">{error}</div>}
          <button type="submit" className="btn primary">Sign in</button>
        </form>
        <div className="login-hint">
          Enter your own user ID (starting with "d", e.g. d12345) and any password to sign in
          — you'll see the full fleet, and your own incidents/decisions stay separate from
          anyone else trying the app at the same time. Or sign in as{" "}
          <strong>NationalFreight</strong> / National123 for that specific tenant.
        </div>
      </div>
    </div>
  );
}
