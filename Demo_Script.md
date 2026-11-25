# Continuum — Demo Script

Target: a 4–5 minute live demo slot + Q&A. Run `docker compose up --build` before you go on; have the Dashboard tab open and the terminal with `docker compose logs -f` hidden but ready in case something needs a quick peek.

Core narrative arc: **one expensive problem → the system explains it → the system acts → it shows its work.** This isn't a tour of 8 things the system can do — it's proof of one business case, stress-tested against the cases that would normally break an automated system. Every scenario run live should land that same 4-beat rhythm.

---

## 0. Opening hook (30s) — say this before touching the keyboard, lead with the cost, not the tech

> "Continuum is a cross-platform IoT incident commander. It correlates Telstra network intelligence, Cisco Jasper connectivity, device-platform telemetry, and business-impact weighting, calculates each asset's time-to-impact, and prioritises incidents across a fleet to orchestrate the safest recovery action — before service, safety, or cargo is affected. Here's why that's needed: Telstra already gives you the pieces — network APIs that know about outages and location, Cisco Jasper that knows the SIM — but nobody correlates them into one answer. So today, a connected asset going dark costs money two ways: operators dispatch a truck-roll for things that turn out to be a known outage, and — the harder failure to catch — a SIM ends up somewhere it shouldn't be, or paired with cargo it isn't supposed to be on, and nobody's watching location and usage data together to notice. Continuum sits above both platforms, correlates them into one scored, auditable decision, weighs it against what's actually at stake — a vaccine fridge is not a standard delivery truck — then **acts**, not just alerts: suppresses the false alarm, dispatches a technician only when it's real, or recommends a contained response for a human to approve, with a kill-switch and a full audit trail underneath all of it. Signal → Insight → Decision → Action. I'll show you the security-relevant case first, because that's the one with teeth — then prove it isn't naive, and isn't over-claiming what the evidence actually proves."

Switch to the browser, Dashboard tab, empty state ("No incidents yet — run a scenario").

---

## 1. Scenario 2 — Port Botany, possible cargo theft / SIM-asset separation (60–90s) — **lead with this, it's the business case**

**Action:** run "2 · Port Botany — possible cargo theft / SIM-asset separation"

**Say (before it finishes):** "Now the one that matters commercially. A refrigerated truck's own app says it's safely inside the depot. But watch what the network says."

**After it classifies — walk the evidence panel deliberately:**
- "Location Verification: `FALSE` — Telstra's own network-measured location doesn't match the depot area the device is registered against at all. That's measured at the network/RF layer by the telco, not self-reported by the device."
- "And separately, a usage spike plus a roaming change on the SIM — Cisco's data, a different kind of evidence (behavior, not location)."
- "Two cross-domain signals, from two separate vendors, agreeing. Confidence score: 100%. That's not a guess — that's a computed, auditable number. But notice the badge: `location-identity-inconsistency`, not 'spoofing' or 'theft'. This evidence says the location/identity picture doesn't add up — it doesn't, by itself, prove *why*. Could be theft. Could also be a legitimate reassignment, a stale expected-location registry, or the SIM moved to another device during maintenance. That's exactly why the next thing it does is recommend, not act."

**Point at:** the `location-identity-inconsistency` badge (red), the `suspend_sim` action row showing `pending-approval` with Approve/Reject buttons, and the reason string explaining why.

**Say:** "This is the part we took most seriously after review: suspend_sim never auto-executes — full stop, for any asset, at any confidence or corroboration level. A location/usage mismatch is strong corroborating evidence that a human should look at this now, not proof of compromise. One click — Approve — and it calls Cisco's `Edit Device Details` for real; Reject logs that too. Nothing about the SIM's state changes until a person signs off."

*(If asked "why only two sources, not three": an earlier version also compared Telstra's point against a Cisco "session location" and the device's self-reported GPS. We checked Cisco Control Center's actual documented API — Get Session Details returns only session timestamps and IP, no location field at all — and device-reported GPS had no real ingestion path either. Rather than keep a fabricated third signal, we cut it: two real, cross-domain, trustworthy sources beat three where one is fake.)*

*(If asked "why not call it GPS spoofing": because Location Verification can only tell you the network-measured location doesn't match the expected one — it cannot distinguish a tampered device from a stale registry entry, a legitimate reassignment, or an honest SIM/device swap. "Location-identity-inconsistency" is the honest name for what the evidence actually shows; the panel's sub-reason line is a labeled best guess, never presented as proof.)*

---

## 2. Scenario 4 — Regional NSW, unplanned mass outage (45–60s) — **prove it scales**

**Action:** run "4 · Regional NSW — Unplanned mass outage"

**Say:** "Last one: a flood takes out connectivity for four sites at once — a cold-chain depot, a water pump, a delivery truck, a backup generator. A naive system raises four tickets. Watch the incident list."

**Point at:** the four device-level incidents collapsing into one `PARENT` incident, status `escalated` not `suppressed` — "Because this outage is **unplanned**, with no restoration ETA, it doesn't get silently suppressed like Melbourne did — it gets escalated, with contingency actions logged: reroute, prioritize backup-power alerts for the safety-critical sites."

**Line to land:** "Twenty alarms become one incident. That's the disaster-resilience case — situational awareness, not alert fatigue."

---

## 3. Scenario 5 — the "we thought about this" moment (45s) — **prove it's not naive**

**Action:** run "5 · Conflicting signals"

**Say:** "Last one, because the hardest question about a decision-automation system is: what happens when evidence disagrees? Here, the raw outage score is actually *higher* than the location/identity-mismatch score — 92 versus 90 — both clear their own thresholds. A naive 'pick the biggest number' system would call this a network outage and do nothing. Continuum has a fixed precedence rule: a security-relevant mismatch outranks a convenient outage explanation. It still correctly classifies this as location-identity-inconsistency, not outage-caused."

**Then point at the two incidents it produces:** "Same signals, two different assets — standard and safety-critical. Both land on `pending-approval`, both need a human to click Approve before anything happens to the SIM. The safety-critical asset additionally carries its own explicit exception called out in the reason string — so even if the suspend policy ever changed for standard assets, this one would still never auto-act."

---

## 4. Close (20s)

Switch to Dashboard tab — point at the stat tiles (truck-rolls avoided, SIMs suspended, technicians dispatched, pending approvals) and **read the actual numbers shown**, don't recite a memorized count — it depends on exactly which scenarios you ran and in what order (running Scenarios 2, 4, 5 only gives 2 pending-approval / 1 escalated group; "SIMs suspended" only climbs once one of those pending approvals is actually clicked).

**Say:** "Every one of these numbers came from the same engine, across every kind of outcome it can produce — suppressed, dispatched, held for human review, suspended once approved — all logged to an audit trail. Sold as a per-SIM managed add-on through the platform enterprises already use — Cisco Control Center — with zero new integration for the customer. That's Continuum."

---

## 5. Bonus — Fleet Pulse: the Melbourne → Sydney live journey (optional, if time/interest allows)

**Action:** switch to the "Fleet Pulse" tab, click "Start Journey". This run carries
essential medical supply in cold storage (`ICCID-MELSYD-0011`, `criticality_tier=
"safety-critical"`) — worth saying out loud before you start, because it changes leg 4's
decision below.

**Say:** "Every scenario so far is one signal, one reaction. Real fleet ops isn't that — it's one asset, one continuous trip, generating several different kinds of signal along the way. Same engine, same Signal → Insight → Decision → Action loop, just applied over time instead of once." Let the animation play; it auto-pauses at each decision point (truck icon turns red) rather than running to Sydney unattended.

Four legs, each a different signal type:

| # | Leg | What happens | Classification | Decision asked |
|---|---|---|---|---|
| 1 | Unplanned outage, Albury-Wodonga | Connection drops the instant the truck enters an outage nobody scheduled. Continuum predicts how long it'll be inside at current speed vs. the cold-chain tolerance, reading Telstra's own restore-time estimate where one exists. | `outage-transit-red`/`amber` | **Reroute or Ignore** — a genuine two-way call; "ignore" is legitimate when the outage is short enough to just ride out. |
| 2 | Planned outage, Yass → Goulburn | A *scheduled* maintenance window — foreseeable in advance, reasoned about ahead of time rather than reacted to. Surfaced only once the truck has just cleared leg 1. | `outage-transit-red` | **Approve reroute** — the only scripted path here; an approved detour draws on the map. |
| 3 | Unexplained connectivity loss, Mittagong | Connectivity drops with **no outage** anywhere nearby. A diagnostic SMS ping is sent and fails, corroborating a hardware fault, not a network one. | `insufficient-evidence` → `device-fault` | **Request technician dispatch**, then Approve/Reject it. |
| 4 | Route deviation, approaching Sydney | Network-measured location no longer matches the expected corridor, alongside a usage/roaming anomaly — the same cross-domain mismatch pattern as Scenario 2, mid-journey. | `location-identity-inconsistency` | **Suspend the SIM, or Don't suspend.** |

**Line to land (leg 4):** "Same evidence pattern as the Port Botany case, but a different asset and a different call. This truck is carrying medical supply — cutting its connectivity is a real cost, not a free safeguard, if this turns out not to be theft. So the decision here is Don't suspend: the SIM stays active, logged as a deliberate choice, not a denial. Same evidence, same engine, a different answer — because the asset at stake is different."

**Line to land (whole trip):** "The connection drops twice on this trip — once from a real unplanned outage, once from an actual hardware fault with no outage anywhere near it. Same symptom, two different causes, two different actions, because it's the evidence driving the decision, not the symptom."

*(If asked "which APIs does this actually call":* six real/simulated calls fire, each leg only calling what's relevant to its own signal — same discipline as every other scenario:

| API | Fires on | Why |
|---|---|---|
| Telstra Loss of Connectivity (subscription event) | Leg 1, Leg 3 | The triggering signal for a genuine *unplanned* connectivity drop — leg 2 skips this, since a scheduled outage is foreseen, not reacted to. |
| Telstra Network Availability | All 4 legs | Is a known outage covering this location right now — also where legs 1/2's restore-time estimate is read from. |
| Telstra Location Verification | Leg 4 | Network-measured position vs. expected route corridor. |
| Cisco Get Device Usage | Legs 3, 4 | Usage/roaming anomaly — flat usage for the fault leg, a roaming spike for the deviation leg. |
| Cisco Get Session Details | Legs 3, 4 | Recent/active session, ended abruptly or not. |
| Cisco Send SMS (diagnostic ping) | Leg 3 | Reachability probe — fails, corroborating hardware fault over network cause. |

Not called: Telstra Location Retrieval — only meaningful for a *stationary* asset's "did it move" baseline; a truck is expected to move every reading, so that signal carries no fault meaning for it here, same as it's excluded for any other mobile asset. And legs 1/2's amber/red split isn't an API call at all — it's Continuum's own ETA-vs-tolerance math over Network Availability's restore-time field, labeled as derived, never presented as something Telstra returned directly.)*

---

## Also validated, not demoed live by default — have ready if a judge asks

Only 3 of 8 scenarios get stage time above, by design — the rest are proof-of-rigor evidence, not separate pitches. If a judge asks "what about X," run it live; `run_self_test.py` asserts all 8 on every commit, so none of this is a claim without a receipt:

| Scenario | What it proves, if asked |
|---|---|
| 1 · Melbourne, planned maintenance | The boring, correct case: a real outage gets silently suppressed, no ticket — the baseline the fraud/fault cases are contrasted against. |
| 3 · Fremantle, hardware fault | Same starting signal (connectivity loss) as every other scenario, but no outage + stationary location + failed SMS ping → correctly routes to a technician dispatch, not a SIM suspension. The failed ping alone is never enough — device-fault also requires no competing outage AND the ping floor to each individually clear, not just a weighted average. |
| 6 · Anomalous usage, no location mismatch | Usage spike alone, with Location Verification agreeing — deliberately *not* classified as a location/identity mismatch, held for human review instead. Proves the system doesn't over-call the security hypothesis. |
| 7 · Insufficient evidence | A weak, ambiguous signal with nothing to corroborate it — no hypothesis clears threshold, routed to human triage rather than guessing. Proves the system knows when it doesn't know. |
| 8 · Two distinct simultaneous outages | Two unrelated outages (Lismore NSW, Brisbane QLD) at the same time stay as two separate incidents, not merged into one — proves the correlation logic keys on the actual outage, not just timing. |

---

## Anticipated Q&A — have these ready, don't wait to be asked

| Likely question | Short answer |
|---|---|
| "Is this really calling Telstra's API?" | Network Availability: yes, live sandbox call attempted first, with simulated fallback. Location Retrieval, Location Verification and Loss of Connectivity are documented closed-beta with fixed sample data regardless of input, so no live call is attempted for those at all — they're pure scenario-override functions built to the real contract shape, which is honestly labeled in the evidence panel (a `SCENARIO OVERRIDE` chip on every one of those calls), not presented as live. |
| "What about Cisco?" | No sandbox access exists for Control Center, so it's fully simulated — built strictly to their published REST function docs, swappable for the live API by a config flag only, no code change. Labeled `CCC CONTRACT SIMULATION` in the evidence panel. |
| "Isn't auto-suspending a SIM risky?" | It doesn't auto-suspend, period — suspend_sim always requires an explicit human Approve click, for every asset, at any confidence or corroboration level (a policy made unconditional after internal review). What *does* run automatically underneath that: a corroboration-count floor shown for context, a safety-critical asset flag called out explicitly in the reason string, a system-wide kill-switch, and a logged, reversible operator override once something is approved. Scenario 5 demonstrates both assets landing on `pending-approval` identically. |
| "Why isn't this called GPS spoofing / fraud detection?" | Because Location Verification only proves the network-measured location doesn't match the registered expected area — it can't by itself distinguish tampering from a stale registry, a legitimate reassignment, or an honest SIM/device swap. `location-identity-inconsistency` is the accurate name for what the evidence shows; the panel's "possible explanation" line is a labeled best guess, never a proven verdict. |
| "What happens if two outages overlap and you get duplicate tickets?" | Event-correlation groups simultaneous connectivity-loss events inside one outage polygon into a single parent incident — shown in Scenario 4. |
| "How would this actually run in production?" | As an independently-deployed service operated by the telco, consuming both API families as upstream dependencies — not hosted inside Cisco Control Center, which is a SIM console, not an app platform. |
| "What's not finished?" | Full incident-lifecycle state machine (deferred, not needed for this scope), formal NFRs (security/retention, latency targets, observability) — tracked explicitly as backlog, not hidden. |
| "Is Fleet Pulse a real-time feed?" | No — it's a scripted replay (play/pause/speed controls) of a hand-authored route and leg sequence, same "honestly labeled, not a real routing engine" convention as every scenario JSON. The point is proving the engine holds up over one asset's whole trip, not real-time GPS ingestion. |
| "Why hand-tuned weights, not AI/ML, given Telstra has millions of devices?" | No real labeled outcome data exists yet to train on — that's a Northstar, not a hackathon-scope gap. Every approve/reject/override is already logged with an operator and timestamp, so the same mechanism that builds trust today (a transparent, auditable rubric) is already manufacturing the training labels a learned model would need tomorrow, at real fleet scale. One constraint carries forward regardless: the evidence/confidence panel stays inspectable even if the scoring gets smarter — never "the model said so." |

## Timing budget (if you only get 3 minutes)

Cut to: Hook (20s) → Scenario 2 (75s) → Scenario 4 mass outage (45s) → Close (20s) = ~2:40, leaves buffer. Skip Scenario 5 unless asked — "what about conflicting evidence / safety-critical assets" is the one question most likely to need it, so have it ready to run live rather than describing it from memory.
