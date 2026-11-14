# Continuum — Demo Script

Target: a 4–5 minute live demo slot + Q&A. Run `docker compose up --build` before you go on; have the Dashboard tab open and the terminal with `docker compose logs -f` hidden but ready in case something needs a quick peek.

Core narrative arc: **one expensive problem → the system explains it → the system acts → it shows its work.** This isn't a tour of 8 things the system can do — it's proof of one business case, stress-tested against the cases that would normally break an automated system. Every scenario run live should land that same 4-beat rhythm.

---

## 0. Opening hook (30s) — say this before touching the keyboard, lead with the cost, not the tech

> "When a connected asset goes dark, this costs money two ways today: operators dispatch a truck-roll for things that turn out to be a known outage, and — the worse failure — GPS-spoofed or cloned SIMs go undetected because nobody's watching location and usage data together. Those live in two disconnected systems: Telstra's network APIs and Cisco's SIM management platform. Continuum fuses both into one engine that classifies the cause with a scored, auditable confidence level, and then **acts** — not just alerts: suppresses the false alarm, dispatches a technician only when it's real, or suspends a compromised SIM. Signal → Insight → Decision → Action. I'll show you the fraud case first, because that's the one with teeth — then prove it isn't naive."

Switch to the browser, Dashboard tab, empty state ("No incidents yet — run a scenario").

---

## 1. Scenario 2 — Port Botany, GPS spoofing / cargo theft (60–90s) — **lead with this, it's the business case**

**Action:** run "2 · Port Botany — GPS spoofing / cargo theft"

**Say (before it finishes):** "Now the one that matters commercially. A refrigerated truck's own app says it's safely inside the depot. But watch what the network says."

**After it classifies — walk the evidence panel deliberately:**
- "Location Verification: `FALSE` — the network's own location estimate doesn't overlap the depot at all."
- "Cisco session data shows the same independent result — two separate vendors agreeing the device isn't where it claims."
- "And a usage spike plus a roaming change on the SIM — consistent with cloning, not a legitimate device."
- "Three independent signals. Confidence score: 100%. That's not a guess — that's a computed, auditable number."

**Point at:** the `location-spoofed` badge (red), the `suspend_sim` action row showing `executed` and the reason string referencing the Cisco `Edit Device Details` call.

**Say:** "And this is the part that should make everyone nervous and also the part we took seriously: this isn't a reckless auto-suspend. It only fired because **corroboration count was 3 — three independent signal sources, each from a genuinely separate measurement** (Telstra's own verification call, Cisco's usage data, and Cisco's session location compared against the claimed GPS) — not one dominant score counted twice. If this asset were safety-critical, the system would have held it for human approval instead, no matter how high the score. Watch — next scenario shows exactly that."

---

## 2. Scenario 4 — Regional NSW, unplanned mass outage (45–60s) — **prove it scales**

**Action:** run "4 · Regional NSW — Unplanned mass outage"

**Say:** "Last one: a flood takes out connectivity for four sites at once — a cold-chain depot, a water pump, a delivery truck, a backup generator. A naive system raises four tickets. Watch the incident list."

**Point at:** the four device-level incidents collapsing into one `PARENT` incident, status `escalated` not `suppressed` — "Because this outage is **unplanned**, with no restoration ETA, it doesn't get silently suppressed like Melbourne did — it gets escalated, with contingency actions logged: reroute, prioritize backup-power alerts for the safety-critical sites."

**Line to land:** "Twenty alarms become one incident. That's the disaster-resilience case — situational awareness, not alert fatigue."

---

## 3. Scenario 5 — the "we thought about this" moment (45s) — **prove it's not naive**

**Action:** run "5 · Conflicting signals"

**Say:** "Last one, because the hardest question about an auto-remediation system is: what happens when evidence disagrees? Here, the raw outage score is actually *higher* than the fraud score — 92 versus 90 — both clear their own thresholds. A naive 'pick the biggest number' system would call this a network outage and do nothing. Continuum has a fixed precedence rule: fraud outranks convenience. It still correctly calls this spoofing."

**Then point at the two incidents it produces:** "Same signals, two different assets. Standard asset — auto-suspended. Safety-critical asset — same evidence, same confidence — held for human approval, exactly as I said a minute ago. The policy isn't just 'suspend when confident,' it's risk-tiered."

---

## 4. Close (20s)

Switch to Dashboard tab — point at the stat tiles (truck-rolls avoided, SIMs suspended, technicians dispatched, pending approvals) and **read the actual numbers shown**, don't recite a memorized count — it depends on exactly which scenarios you ran and in what order (running Scenarios 2, 4, 5 only gives 1 suspended / 1 pending-approval / 1 escalated group).

**Say:** "Every one of these numbers came from the same engine, across every kind of outcome it can produce — suppressed, dispatched, suspended, held for human review — all logged to an audit trail. Sold as a per-SIM managed add-on through the platform enterprises already use — Cisco Control Center — with zero new integration for the customer. That's Continuum."

---

## Also validated, not demoed live by default — have ready if a judge asks

Only 3 of 8 scenarios get stage time above, by design — the rest are proof-of-rigor evidence, not separate pitches. If a judge asks "what about X," run it live; `run_self_test.py` asserts all 8 on every commit, so none of this is a claim without a receipt:

| Scenario | What it proves, if asked |
|---|---|
| 1 · Melbourne, planned maintenance | The boring, correct case: a real outage gets silently suppressed, no ticket — the baseline the fraud/fault cases are contrasted against. |
| 3 · Fremantle, hardware fault | Same starting signal (connectivity loss) as every other scenario, but no outage + stationary location + failed SMS ping → correctly routes to a technician dispatch, not a SIM suspension. |
| 6 · Anomalous usage, no location mismatch | Usage spike alone, with location sources agreeing — deliberately *not* classified as spoofing, held for human review instead. Proves the system doesn't over-call fraud. |
| 7 · Insufficient evidence | A weak, ambiguous signal with nothing to corroborate it — no hypothesis clears threshold, routed to human triage rather than guessing. Proves the system knows when it doesn't know. |
| 8 · Two distinct simultaneous outages | Two unrelated outages (Lismore NSW, Brisbane QLD) at the same time stay as two separate incidents, not merged into one — proves the correlation logic keys on the actual outage, not just timing. |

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

Cut to: Hook (20s) → Scenario 2 spoofing (75s) → Scenario 4 mass outage (45s) → Close (20s) = ~2:40, leaves buffer. Skip Scenario 5 unless asked — "what about conflicting evidence / safety-critical assets" is the one question most likely to need it, so have it ready to run live rather than describing it from memory.
