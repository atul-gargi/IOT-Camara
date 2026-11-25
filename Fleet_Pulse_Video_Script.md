# Fleet Pulse — Narrated Video Script & Shot List

A production-ready script for a narrated walkthrough of the Fleet Pulse journey, covering
every beat of Continuum's Signal → Insight → Decision → Action pipeline end to end: the
opening Dashboard introduction, searching for Jack's truck before anything has happened,
all four legs of the journey, every human decision, the live API-call evidence behind each
one, and how it all lands in Action Register, the Audit Log, and back on the Dashboard.
Usable two ways:

- **Live screen recording**: follow this as your shot list, read the narration lines as
  voiceover timed to the on-screen actions described.
- **AI-generated video** (e.g. via Copilot): hand this whole document over as the script —
  each row is already a scene with its own visual description and narration text.

**2026-11-25 rewrite**: recreated end to end around the current navigation — Fleet Pulse is
no longer its own sidebar item; it's reached via **Simulators → 🚚 Fleet Pulse**. This version
also opens on the Dashboard (not cold on Fleet Pulse) and bookends the whole journey with a
device search: Jack's truck (`ICCID-MELSYD-0011`) is found sitting quietly in Melbourne
*before* the journey starts, and found again at its post-journey resting status at the very
end — the same search, same map, same device, now telling a completely different story.

Pulls from the actual running app (`docker compose up`, :5173) and the Fleet Pulse feature
already documented in `Demo_Script.md`'s "Fleet Pulse" section. If the UI has changed since
this was written, walk through it once yourself before recording to confirm labels/flows
still match — in particular, re-check that the Dashboard search box still matches device ID
(it was extended to do so on 2026-11-25; confirm the placeholder still reads "Search suburb,
state, postcode, device ID…").

**Automated recording (last updated 2026-11-25, now matches this rewrite's flow end to
end):** `tools/record_fleet_pulse_demo.py` drives it via Playwright and saves
`tools/recordings/fleet_pulse_demo.webm` — silent, no audio/narration track. Needs a login
step first (Admin/Telstra123 — the app gained a login gate after this script was originally
written) before anything else on the page exists.

**Narration track:** `Fleet_Pulse_Narration_Synced.srt` holds condensed narration lines timed
against `tools/recordings/fleet_pulse_demo_timeline.json` — the real wall-clock timestamp of
every beat in the CURRENT recording (captured by the script itself, not estimated from the
video file — Chromium's screencast capture rate drops under compositing load, so timing off
decoded video seconds drifts). Use the `.srt` + the `.webm` together in any editor that adds
narration/voiceover or burned-in captions to an existing video. If the UI or journey flow
changes enough to shift these cues, re-run the recording script (new timeline.json) and
regenerate the `.srt` from it, the same way this version was built.

---

## 0. Pre-production checklist

1. `curl -X POST http://localhost:8000/api/scenarios/reset` — clean slate, no leftover
   incidents/actions from testing. Jack's truck should show no open incidents and sit at its
   registered Melbourne depot location.
2. Open the app at a clean browser window and sign in as **Admin / Telstra123** (the
   simulated login screen) — this is **Telstra (Admin)**, not scoped to one customer, so
   every column/filter is visible.
3. Zoom browser to 100% (or whatever renders cleanly at your recording resolution — 1920×1080
   is the safe target).
4. Recording tools:
   - **Screen + audio capture**: OBS Studio (free, cross-platform) or the built-in
     Windows Game Bar (`Win+Alt+R`) for a quick capture. Record at 1080p/30fps minimum.
   - **Narration**: record live while clicking through, OR record screen silently first and
     voice over afterward in an editor (Premiere/DaVinci Resolve/CapCut/Descript) — the
     second approach gives you more control over pacing and is recommended, since you can
     re-take lines without re-doing the clicks.
   - **If generating via AI video tool**: paste each scene's "Visual" + "Narration" pair in
     as its own slide/segment; the tool will need actual screenshots or screen-recording
     clips of the described UI state as the visual source — a narration script alone has
     nothing to render from.
5. Start on the **Dashboard**, filters cleared, search box empty. Do NOT type into search
   until the recording actually starts (Scene 2 below is the first action).

**Target total runtime: ~7–8 minutes.** Longer than the 3-minute live-pitch demo in
`Demo_Script.md` on purpose — this is the deep-dive version for a judge/viewer who wants to
see everything, not the time-boxed stage pitch.

**The two hard rules for this cut, both from direct feedback on earlier takes:**

1. **Narration never starts before the thing it's describing is actually visible on
   screen.** If a click triggers a page navigation, a popup, or a pause/resume, wait until
   that has *visibly finished rendering* before the first word of narration for that scene.
   Reading the line a beat early, over a still-loading or still-blank screen, is the single
   easiest way to make a narrated demo feel unsynced.
2. **Pause between every page switch.** Sidebar navigations, the Simulators → Fleet Pulse
   hand-off, and Diagnostics deep-links all take a visible beat to repaint — markers to
   re-cluster, charts to redraw, a new page's own data fetch to resolve. Hold on the blank/
   loading moment for **1–2 full seconds** before cutting or narrating. This is dead air on
   purpose; it reads as "the system is responding," not as a mistake, as long as it's a clean
   held beat rather than a stutter.

---

## 1. Scene-by-scene script

| # | Visual (what's on screen / what you click) | Narration (read as voiceover — only once the Visual has actually finished rendering) | ~Time |
|---|---|---|---|
| 1 | Cold open on the **Dashboard**: Overview Stats at top, Live Fleet Map below, sidebar showing all tabs. Let it sit a full beat before speaking. | "This is Continuum — a triage engine that fuses Telstra's network APIs with Cisco's SIM management platform into one decision-making system. Most IoT fleet tools stop at 'here's a map, here's a status.' Continuum goes four steps further: Signal, Insight, Decision, Action. I'll show you that whole pipeline live, for one driver's truck, start to finish." | 0:20 |
| 2 | In the Dashboard's search box, type `ICCID-MELSYD-0011` (Jack's device ID) and let the fleet map filter down to it. **Pause** — let the marker finish settling before narrating. | "Meet Jack. His truck is sitting at its depot in Melbourne right now — nothing's happened yet. I searched for it by its device ID directly, the same way you'd look up any asset in this fleet." | 0:15 |
| 3 | Click the truck's marker icon on the map. **Pause** for the popup to fully render — asset name, Device ID, customer, asset type, criticality, and current Status line. | "And here's its live status card, straight off the map — device ID, which customer it belongs to, its criticality tier, and a plain status: healthy, no open incidents. This is the exact same popup you'd get for any of the other devices in this fleet." | 0:20 |
| 4 | Click **Simulators** in the sidebar. **Pause** for the page to load — scenario cards visible, including the 🚚 **Fleet Pulse** card. | "Now let's put that truck in motion. Every simulation in this app — scripted scenarios, a custom outage, and a full animated journey — lives here, under Simulators." | 0:15 |
| 5 | Click the **🚚 Fleet Pulse** card. **Pause** for the Fleet Pulse journey page to load — intro map (Melbourne→Sydney, Hume Highway corridor), outage zones marked, nothing moving yet. | "This is Fleet Pulse — Jack's truck, Melbourne to Sydney, carrying essential medical supply in cold storage, tracked the whole way via Telstra CAMARA. That cargo detail matters: every decision on this trip has to weigh a real cost against a real risk, not just chase the biggest confidence score." | 0:25 |
| 6 | Click **Start Journey**. **Pause** briefly for the journey state to initialize. | "I'm starting the journey now. Everything from here plays back as a scripted replay so we can watch it at a sane pace — but every signal, every API call, every decision is the exact same pipeline Continuum runs for real." | 0:15 |
| 7 | Click **Play**. Truck marker (🚚) begins moving along the dashed route line. Let it run a few seconds before narrating. | "The truck is now in transit. Nothing's wrong yet — this is the calm state: a live position, a planned corridor, no open incidents." | 0:12 |
| 8 | Truck approaches the Albury-Wodonga outage circle; animation **auto-pauses**, marker turns red. **Pause** — let the leg-1 summary card finish appearing below the map before narrating. | "There's the first signal. The truck just entered a network outage nobody scheduled — Telstra's Loss of Connectivity event fired the instant it crossed into the zone. That's the Signal stage: a raw event, nothing interpreted yet." | 0:18 |
| 9 | Point at the card's **Event / Risk / Impact / Expected action** text. Read the risk line aloud (predicted minutes vs. tolerance). | "Now the Insight stage. Continuum has taken the truck's current speed, the size of the outage zone, and Telstra's own restore-time estimate, and computed whether it'll be inside that outage longer than its cold-chain tolerance allows. That math is Continuum's own — never claimed to be something Telstra returned — and it's what turns a raw signal into an actual judgment call." | 0:25 |
| 10 | Click **Diagnostics** in the sidebar. **Pause** for the page/data to load, then scroll to this incident's card and expand **"Technical evidence — full API trace."** Point at the Loss of Connectivity call, then Network Availability. | "This is Diagnostics — read-only, this is where Continuum shows its work. Here's the Loss of Connectivity call, the triggering signal. And here's Network Availability — where the restore-time estimate came from. Every input, every output, logged and inspectable. Nothing here is a black box." | 0:25 |
| 11 | Point at the **confidence score / corroboration** line and the "How this score was computed" detail. | "And here's the actual scoring behind the classification — which signals, which weights, why this number and not another. If anyone ever asks 'why did it decide this,' the answer is right here, not a guess." | 0:18 |
| 12 | Navigate back to **Fleet Pulse** (Simulators → 🚚 Fleet Pulse — your in-progress journey is still there, exactly where you left it). **Pause** for it to reload. Point at the **Reroute / Ignore** buttons on the leg-1 card. | "Now the Decision stage. Continuum doesn't reroute the truck on its own authority — a predicted tolerance breach is advisory, not a license to redirect a real vehicle. It's a genuine two-way choice: Reroute around it, or Ignore it, because this outage is short enough to just ride out. I'll click Ignore." | 0:20 |
| 13 | Click **Ignore**. Card updates to "✓ Ignored — continuing straight through…" in teal, not red. Animation auto-resumes. | "That's the Action stage — logged, not silent. It reads 'Ignored,' not 'Rejected.' A human reviewing evidence and deciding there's nothing to do is just as legitimate an outcome as approving something." | 0:18 |
| 14 | Truck continues, approaches the planned-outage zone (Yass→Goulburn); pauses again. **Pause** for the leg-2 card to finish appearing. | "Second signal, different flavor. This outage is scheduled — Continuum already knows about it in advance. Not a reaction to something breaking; forward planning." | 0:15 |
| 15 | Point at leg-2's card — only **Approve reroute** is offered (no Ignore). Click **Approve**. **Pause** — watch the blue dashed detour polyline draw on the map before narrating further. | "This one only has one real path forward: a foreseeable, longer maintenance window isn't something you ride out. Approved — and watch the route itself change. That's a real detour being mapped, not just a status flag flipping." | 0:20 |
| 16 | Truck continues toward Mittagong; pauses again. **Pause** for the leg-3 card ("Unexplained connectivity loss"). | "Third signal, and a different shape again — connectivity just dropped, but there's no outage anywhere near this location. That rules out the network as the cause." | 0:15 |
| 17 | Click **Diagnostics**. **Pause** for load, scroll to this incident, expand the API trace, point at **Cisco Send SMS (diagnostic ping)** showing FAILED. | "Here's the evidence that proves it: a diagnostic SMS ping through Cisco came back failed. Combined with no competing outage, that's corroborating evidence of an actual device fault — not a network problem." | 0:20 |
| 18 | Back to Fleet Pulse. **Pause** for reload. Click **"Request technician dispatch,"** then **Approve** on the resulting pending action. | "Because the evidence is still 'inconclusive, probably a fault' rather than proven, this doesn't auto-dispatch — a human requests it, then approves it. The Decision stage gating a real-world cost: sending someone out." | 0:20 |
| 19 | Animation resumes, truck continues toward Campbelltown; pauses a final time. **Pause** for the leg-4 card ("Route deviation"). | "Final signal of the trip, and this one has teeth. The truck's network-measured position no longer matches its expected route, and there's a usage/roaming anomaly riding along with it." | 0:15 |
| 20 | Open Diagnostics for this incident. **Pause** for load. Point at **Location Verification: FALSE** and the usage-spike evidence. | "Same cross-domain pattern as a real cargo-theft case — Telstra's network-layer location check disagreeing with the registered route, plus Cisco's usage data showing a spike. Two independent vendors, two different kinds of evidence, agreeing." | 0:20 |
| 21 | Back to Fleet Pulse / Action Register. Point at the pending **suspend_sim** action and the card's **Impact** line calling out the medical-supply cargo. Click **Don't suspend**. | "Because this touches SIM security, it never auto-executes — ever, at any confidence level. Here's the twist: on a standard asset I'd suspend it. This truck is carrying medical supply — cutting its connectivity is a real cost, not a free safeguard, if this isn't theft. So: Don't suspend. The SIM stays active, logged as a deliberate decision, not a denial. Same evidence, same engine, a different answer, because the asset at stake is different." | 0:28 |
| 22 | Navigate to **Action Register**. **Pause** for load. Filter by **Device ID = ICCID-MELSYD-0011**. Show all 4 entries — priority, status, decision history. | "Here's the whole trip from one place: every decision this truck generated, what happened, and its current status — a durable log, nothing disappears once it's actioned." | 0:20 |
| 23 | Navigate to **Audit Log**. **Pause** for load. Filter/search for the same device. Point at the **Device** column and a row's Diagnostics view link. | "And the full audit trail underneath it — every action, timestamped, with a one-click link back to the full evidence behind it. Inspectable after the fact, not just in the moment." | 0:18 |
| 24 | Navigate back to **Dashboard**. **Pause** for the page to settle. Type `ICCID-MELSYD-0011` into the search box again — same search as Scene 2. **Pause** for the map to filter down to it. | "One last stop — back where we started. Let's look up Jack's truck the exact same way: by its device ID, on the Dashboard." | 0:15 |
| 25 | Click the truck's marker. **Pause** for the popup to render fully before narrating. Point at its Status line — now reflecting the journey's outcome, not the "healthy, no incidents" state from Scene 3. | "Same device, same popup, completely different status now. Four signals, four different kinds of evidence, four human decisions — and it's all sitting right here on the exact same card we opened with." | 0:20 |
| 26 | Final frame: Dashboard, Overview Stats visible. | "That's Continuum — Signal to Insight to Decision to Action, for an entire fleet, not just one truck." | 0:10 |

**Running total: ~7:30** (scene times are narration-read estimates, not counting the
mandatory 1–2s held pause before each page-switch scene — budget those separately, they add
roughly another 40–50s across the full script).

---

## 2. Delivery notes

- **The pause-before-narrating rule (Scenes 3, 4, 5, 8, 10, 12, 14, 15, 16, 17, 18, 19, 20,
  22, 23, 24, 25) is not optional.** Every one of those is a page navigation, a popup open,
  or an auto-pause moment. Cut the clip, watch it render, THEN start the voiceover — don't
  read the line while the screen is still catching up. If recording live rather than
  dubbing afterward, it is far better to sit in silence for a beat than to talk early.
- **Don't talk over the auto-pause moments** (scenes 8, 14, 16, 19 especially) — let the red
  marker/pause visibly register before narrating. That pause IS the point: the system
  stopped and waited for a human.
- **Never claim live API calls**: this is a scripted replay with simulated/scenario-override
  adapter responses (same honesty convention as every scenario in the app) — if asked live,
  say so rather than imply these are real Telstra/Cisco production calls. The `SOURCE_LABEL`
  chips in Diagnostics (`SIMULATED FALLBACK` / `SCENARIO OVERRIDE` / `CCC CONTRACT
  SIMULATION`) are visible during scenes 10/17/20 — don't crop them out; pointing at one and
  naming it is a credibility builder, not a weakness to hide.
- **Captions**: burn in captions for classification badges and button labels
  (`outage-transit-red`, `Ignore`, `Approve`, `suspend_sim`) during scenes 8-21 — viewers
  skimming with sound off should still follow the decision points.
- **If a scene runs long in a take**: the animation's **Speed** control (0.5×/1×/2×/4×) can
  shorten dead travel time between decision points — bump to 2-4× while the truck is just
  driving, drop back to 1× approaching a pause point, so the cut doesn't look jarring.
- **Scene 12 and 18 both say "navigate back to Fleet Pulse"**: this now means Simulators →
  🚚 Fleet Pulse again, not a direct sidebar click — the journey's in-progress state (which
  leg you're on, what's already been decided) persists across that hop, so there's nothing
  to re-select once you land back on it; just let the page finish loading before narrating.

---

## 3. If generating via AI video tool instead of screen-recording

Each row's **Visual** column needs an actual image/clip to render from — an AI tool can't
invent the specific UI you just built. Two options:
1. Screen-record each scene silently first (muted, no voiceover) following this shot list,
   then feed those clips + this script's narration text into the AI tool as the audio track
   over your real footage (this is "mostly real recording, AI handles narration timing/
   editing," not "AI invents the visuals").
2. Take one high-quality screenshot per scene (26 total) at the exact moment described, and
   hand the AI tool the screenshots + narration text as a slideshow-with-voiceover brief —
   lower fidelity than real screen capture, but workable for a quick draft cut.

Either way, the narration **text** in the table above is the final script either path needs
— that part doesn't change.
