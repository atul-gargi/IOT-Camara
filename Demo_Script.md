# Continuum — Demo Script

Target: a 4–5 minute live demo slot + Q&A. Run `docker compose up --build` before you go on; have the Dashboard tab open and the terminal with `docker compose logs -f` hidden but ready in case something needs a quick peek.

Core narrative arc: **a believable crisis → the system explains it → the system acts → it shows its work.** Every scenario should land that same 4-beat rhythm so judges see the pattern, not four disconnected demos.

---

## 0. Opening hook (30s) — say this before touching the keyboard

> "When a connected asset goes dark, nobody can tell in real time whether it's a known outage, a dead battery, GPS spoofing, or SIM fraud. Continuum fuses Telstra's network-side signals with Cisco IoT Control Center's SIM data into one engine that classifies the cause with a scored, auditable confidence level — and then **acts**: suppresses the false alarm, dispatches a technician, or suspends a compromised SIM. Signal → Insight → Decision → Action. Let me show you."

Switch to the browser, Dashboard tab, empty state ("No incidents yet — run a scenario").

---

## 1. Scenario 1 — Melbourne, planned maintenance (30s)

**Action:** Scenario Player → run "1 · Melbourne — Planned maintenance"

**Say:** "A SIM just dropped off network in Melbourne CBD. Most monitoring tools raise a ticket right here." *(point at the incident card as it appears)* "Continuum checked Telstra's Network Availability API, found this exact outage is planned maintenance, currently active — and **suppressed it**. No ticket. No truck roll."

**Point at:** the `outage-caused` badge, the `suppressed` status pill, the action row showing `Suppressed (no ticket)` with its reason string.

---

## 2. Scenario 3 — Fremantle, hardware fault (30s)

**Action:** run "3 · Fremantle — Hardware fault"

**Say:** "Different SIM, same symptom — offline. But this time: no matching outage, the last known location is stationary, and a diagnostic SMS ping comes back failed. That's not a network problem, that's a dead device."

**Point at:** the evidence grid (`O`, `P`, `S` values), the `device-fault` badge, the dispatch-technician action.

**Line to land:** "Same starting signal — connectivity loss — two completely different, evidence-backed outcomes. That's the fusion engine working, not a single API call."

---

## 3. Scenario 2 — Port Botany, GPS spoofing / cargo theft (60–90s) — **the headline scenario**

**Action:** run "2 · Port Botany — GPS spoofing / cargo theft"

**Say (before it finishes):** "Now the one that matters commercially. A refrigerated truck's own app says it's safely inside the depot. But watch what the network says."

**After it classifies — walk the evidence panel deliberately:**
- "Location Verification: `FALSE` — the network's own location estimate doesn't overlap the depot at all."
- "Cisco session data shows the same independent result — two separate vendors agreeing the device isn't where it claims."
- "And a usage spike plus a roaming change on the SIM — consistent with cloning, not a legitimate device."
- "Three independent signals. Confidence score: 100%. That's not a guess — that's a computed, auditable number."

**Point at:** the `location-spoofed` badge (red), the `suspend_sim` action row showing `executed` and the reason string referencing the Cisco `Edit Device Details` call.

**Say:** "And this is the part that should make everyone nervous and also the part we took seriously: this isn't a reckless auto-suspend. It only fired because **corroboration count was 3 — three independent signal sources, each from a genuinely separate measurement** (Telstra's own verification call, Cisco's usage data, and Cisco's session location compared against the claimed GPS) — not one dominant score counted twice. If this asset were safety-critical, the system would have held it for human approval instead, no matter how high the score. I can show that directly."

*(Optional, if time allows — jump to Scenario 5 here instead of at the end, see §5 below.)*

---

## 4. Scenario 4 — Regional NSW, unplanned mass outage (45–60s)

**Action:** run "4 · Regional NSW — Unplanned mass outage"

**Say:** "Last one: a flood takes out connectivity for four sites at once — a cold-chain depot, a water pump, a delivery truck, a backup generator. A naive system raises four tickets. Watch the incident list."

**Point at:** the four device-level incidents collapsing into one `PARENT` incident, status `escalated` not `suppressed` — "Because this outage is **unplanned**, with no restoration ETA, it doesn't get silently suppressed like Melbourne did — it gets escalated, with contingency actions logged: reroute, prioritize backup-power alerts for the safety-critical sites."

**Line to land:** "Twenty alarms become one incident. That's the disaster-resilience case — situational awareness, not alert fatigue."

---

## 5. Scenario 5 — the "we thought about this" moment (45s, use if Q&A time allows or proactively if judges look skeptical about automation)

**Action:** run "5 · Conflicting signals" (or describe it if out of time)

**Say:** "One more, because the hardest question about an auto-remediation system is: what happens when evidence disagrees? Here, the raw outage score is actually *higher* than the fraud score — 92 versus 90 — both clear their own thresholds. A naive 'pick the biggest number' system would call this a network outage and do nothing. Continuum has a fixed precedence rule: fraud outranks convenience. It still correctly calls this spoofing."

**Then point at the two incidents it produces:** "Same signals, two different assets. Standard asset — auto-suspended. Safety-critical asset — same evidence, same confidence — held for human approval. The policy isn't just 'suspend when confident,' it's risk-tiered."

---

## 6. Close (20s)

Switch to Dashboard tab — point at the stat tiles (truck-rolls avoided, SIMs suspended, technicians dispatched, pending approvals) and **read the actual numbers shown**, don't recite a memorized count — it depends on exactly which scenarios you ran and in what order (running Scenarios 1, 3, 2, 4 only gives 1/1/1/0; adding Scenario 5 adds one more suspended SIM and one pending-approval).

**Say:** "Every one of these numbers came from the same engine, across every kind of outcome it can produce — suppressed, dispatched, suspended, held for human review — all logged to an audit trail. Sold as a per-SIM managed add-on through the platform enterprises already use — Cisco Control Center — with zero new integration for the customer. That's Continuum."

---

## Anticipated Q&A — have these ready, don't wait to be asked

| Likely question | Short answer |
|---|---|
| "Is this really calling Telstra's API?" | Network Availability: yes, live sandbox call attempted first, with simulated fallback. The beta location/connectivity APIs are closed-beta with fixed sample data regardless of input, so those use a scenario-override layer on top of a real call — still the real contract shape. |
| "What about Cisco?" | No sandbox access exists for Control Center, so it's fully simulated — built strictly to their published REST function docs, swappable for the live API by a config flag only, no code change. |
| "Isn't auto-suspending a SIM risky?" | That's exactly why §15 exists: corroboration-count rule (≥2 independent sources, not one dominant signal), a safety-critical asset exception that never auto-acts, a system-wide kill-switch, and a logged, reversible operator override. Scenario 5 demonstrates the corroboration rule and the safety-critical exception live; the kill-switch itself is an env var (`AUTO_REMEDIATION_ENABLED`), not yet a runtime UI toggle, so describe it rather than flip it live. |
| "What happens if two outages overlap and you get duplicate tickets?" | Event-correlation groups simultaneous connectivity-loss events inside one outage polygon into a single parent incident — shown in Scenario 4. |
| "How would this actually run in production?" | As an independently-deployed service operated by the telco, consuming both API families as upstream dependencies — not hosted inside Cisco Control Center, which is a SIM console, not an app platform. |
| "What's not finished?" | Full incident-lifecycle state machine (deferred, not needed for this scope), formal NFRs (security/retention, latency targets, observability) — tracked explicitly as backlog, not hidden. |

## Timing budget (if you only get 3 minutes)

Cut to: Hook (20s) → Scenario 2 spoofing (75s) → Scenario 4 mass outage (45s) → Close (20s) = ~2:40, leaves buffer. Skip Scenarios 1, 3, 5 unless asked — have them ready to run live if a judge asks "what about a boring outage" or "what about safety-critical assets."
