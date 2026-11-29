"""Deterministic Fleet Pulse recording script (2026-11-21, rewritten 2026-11-25).

Drives a real browser through the entire Fleet Pulse journey -- Start Journey, all four
legs, every human decision -- via Playwright, and saves the session as a video. Built to
make the Fleet_Pulse_Video_Script.md shot list repeatable: run this once to get a clean,
identical screen-capture every time, then add narration/voiceover over it afterward in an
editor, instead of re-doing every click by hand for each take.

**2026-11-25 rewrite**: matches Fleet_Pulse_Video_Script.md's current scene list exactly --
opens on the Dashboard, searches for Jack's truck by device ID (`ICCID-MELSYD-0011`) in the
Dashboard's own search box and opens its map popup to show its pre-journey status, THEN goes
to Simulators -> the "Fleet Pulse" card (it's no longer its own sidebar item), plays the
journey exactly as before, tours Action Register and Audit Log afterward, and closes by
returning to the Dashboard and running the SAME device-ID search again to show the
post-journey status -- the earlier version's separate front-loaded capability tour
(Device Registry/Configuration/tenant-switcher/etc.) was removed since the new script
doesn't call for it; see git history if that tour is ever wanted back as a standalone clip.

Also fixed here: every sidebar nav button now renders an icon INSIDE the same `<button>`
(Sidebar.jsx, 2026-11-25 feature request), so its accessible name is e.g. "🧪 Simulators",
not "Simulators" -- `_goto()`'s role-based lookup now matches by substring (`exact=False`)
so it still finds these buttons regardless of the icon prefix.

What it does NOT do: narrate or add captions -- it drives the clicks and dwells a few
seconds on each page/state so there's something to narrate over afterward, then hands you a
.webm file to edit.

Setup (one-time):
    pip install playwright
    playwright install chromium

Before running:
    1. The app must already be up: `docker compose up --build -d` from the repo root.
    2. Nothing else needs to be clicked first -- this script resets demo data itself.

Run:
    python tools/record_fleet_pulse_demo.py

Output: tools/recordings/fleet_pulse_demo.webm (overwritten each run).

If this times out partway through, the UI has probably changed since this was written --
re-check the button text/selectors below against the current JourneyPage.jsx and update
them to match, the same way you'd update Fleet_Pulse_Video_Script.md's shot list.
"""
import json
import shutil
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

FRONTEND_URL = "http://localhost:5173"
BACKEND_URL = "http://localhost:8000"
OUTPUT_DIR = Path(__file__).parent / "recordings"
OUTPUT_FILE = OUTPUT_DIR / "fleet_pulse_demo.webm"
TIMELINE_FILE = OUTPUT_DIR / "fleet_pulse_demo_timeline.json"

# Wall-clock elapsed seconds at each named beat, written alongside the video (2026-11-22).
# The video's own internal timestamps are NOT reliable for this -- Playwright/Chromium's
# screencast capture rate drops under compositing load (observed directly: re-extracting
# frames from a recording showed the displayed km figure frozen across several seconds of
# video-internal time right as the map was mid-animation, then catching up), so timing a
# narration track off decoded video seconds drifts. This script's own wall-clock *is*
# real time, one `time.sleep()` call at a time, so logging against IT is what narration/
# voiceover timing (e.g. building an SRT for Google Flow or any other tool) should use --
# treat it as "when did we click this" ground truth, and nudge narration a beat later if a
# given render/export still doesn't land exactly where this log says.
_t0 = None
_timeline = []


def _mark(label):
    elapsed = time.time() - _t0
    print(f"[t={elapsed:6.1f}s] {label}")
    _timeline.append({"t": round(elapsed, 1), "label": label})


def _goto(page, label, button_name, exact=False):
    """Click a sidebar/nav button, wait out SETTLE, then mark -- the mark (and therefore
    any SRT cue built from it) only fires once the destination page has actually had a
    moment to render, not at the instant of the click itself.

    `exact` defaults to False (substring match): every Sidebar button's accessible name is
    now "<icon> <label>" (e.g. "🧪 Simulators"), not just the bare label, since icons were
    added inside the same `<button>` (2026-11-25) -- an exact match against just the label
    text would never find it anymore."""
    page.get_by_role("button", name=button_name, exact=exact).click()
    time.sleep(SETTLE)
    _mark(label)

VIEWPORT = {"width": 1600, "height": 900}
HEADLESS = False  # set True for a faster, invisible run -- same output either way

# How long to linger on a page/state before moving on, so the recording has real dwell
# time to narrate over instead of jump-cutting between actions (seconds).
DWELL_SHORT = 2.0
DWELL_LONG = 3.5

# Brief pause after a nav click, before the destination page is considered "arrived" (user
# feedback, 2026-11-23: menu switches felt instant, and voice-over built against the click
# moment could start before the new screen had actually rendered). `_goto()` below marks
# AFTER this settle, so an SRT cue built from that mark only starts once the screen is
# already showing -- and the pause itself reads as a visible beat between pages, not a cut.
SETTLE = 0.8

JACK_ICCID = "ICCID-MELSYD-0011"

# Generous -- covers the full simulated trip at whatever speed is selected, plus slack for
# a slow machine. At 2x (this script's default, see below) the longest single leg-to-leg
# stretch runs ~35-40s of wall-clock time; a pause waiting on a human decision holds
# indefinitely until this script clicks past it, so these timeouts are really "how long do
# we wait for OUR OWN next click to become clickable", not "how long is the trip".
WAIT_MS = 60_000


def reset_demo_data():
    """Clean slate before recording -- same endpoint the in-app 'Reset demo data' button
    calls, hit directly so the script doesn't depend on clicking through the UI for it."""
    req = urllib.request.Request(f"{BACKEND_URL}/api/scenarios/reset", method="POST")
    with urllib.request.urlopen(req, timeout=10) as resp:
        print("Reset demo data:", json.loads(resp.read()))


def record():
    global _t0
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    reset_demo_data()
    _t0 = time.time()
    _timeline.clear()

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=HEADLESS)
        context = browser.new_context(
            viewport=VIEWPORT,
            record_video_dir=str(OUTPUT_DIR),
            record_video_size=VIEWPORT,
        )
        page = context.new_page()
        # Burns a live wall-clock readout into every page (2026-11-28) -- the recorded
        # webm's OWN internal frame timing is NOT reliable against this script's wall-clock
        # marks (see TIMELINE_FILE's comment above): under compositing load, Chromium's
        # screencast capture rate can stall for 20-30s of real time while barely advancing
        # the video's internal clock, then catch up -- observed directly on the reroute ->
        # leg-3 stretch, where the exact same disabled-button frame was captured unchanged
        # from wall-clock t=87s clear through t=118s. A downstream aligner can't fix this by
        # trusting marks.t as a video-file second; it has to OCR this on-screen readout at
        # many sampled frames to build a real file-second -> wall-clock-second mapping, then
        # invert that to find each anchor's TRUE seek position. High-contrast, huge,
        # fixed-position, updates every 100ms off THIS SAME _t0 so it's on the same clock as
        # every _mark() call.
        page.add_init_script(f"""
            window.__recStart = {_t0 * 1000};
            window.addEventListener('DOMContentLoaded', () => {{
                // 2026-11-28 fix: caught directly (a raw frame extracted straight from the
                // recorded .webm, no ffmpeg processing involved) -- the page can end up
                // scrolled down by a few px for the ENTIRE rest of the recording, clipping
                // the header. Root cause: Playwright's auto-scroll-into-view on a .fill()/
                // .click() nudging the page when real content is juuust a few px taller
                // than the 900px viewport (varies run to run with font/data-load timing,
                // which is why this wasn't caught on every take). `overflow: hidden` on
                // both html and body makes scrolling simply impossible regardless of root
                // cause or content height -- nothing in this recording ever needs the user
                // to scroll the main window, so this has no real cost here.
                const style = document.createElement('style');
                style.textContent = 'html, body {{ overflow: hidden !important; }}';
                document.head.appendChild(style);

                // Bottom-right, not top-left (2026-11-28 fix): top-left is where this
                // app's own sidebar logo lives on every single page -- painting a cleanup
                // box over the overlay there risks (and, caught directly, DID) shave real
                // content too, since the box had to be at least as tall as the overlay's
                // own rendered height, which already reached into the logo below it.
                // Bottom-right is blank page background on every screen this recording
                // visits (checked directly: Dashboard, Fleet Pulse, Action Register, Audit
                // Log all leave it clear), so there's nothing real for the cleanup box to
                // ever risk touching.
                const el = document.createElement('div');
                el.id = '__rec_clock';
                el.style.cssText = 'position:fixed;bottom:0;right:0;z-index:999999;' +
                    'background:#000;color:#0f0;font:bold 22px monospace;' +
                    'padding:2px 8px;letter-spacing:2px;';
                document.documentElement.appendChild(el);
                setInterval(() => {{
                    const t = (Date.now() - window.__recStart) / 1000;
                    el.textContent = 'T=' + t.toFixed(1).padStart(7, '0');
                }}, 100);
            }});
        """)
        # Handles the suspend_sim approve-flow reminder (a real window.confirm()) -- without
        # this, that dialog blocks the page indefinitely and the script hangs. Also covers
        # the "Reset demo data?" confirm if anything in this script ever clicks that button
        # directly instead of calling the API (it doesn't today, but harmless either way).
        # Registered once, on the page itself -- an earlier version also registered a
        # context-level "page" listener that did the same thing, so both fired on the same
        # dialog and the second one threw "Cannot accept dialog which is already handled"
        # (harmless, but noisy in the script's output).
        page.on("dialog", lambda d: d.accept())

        try:
            _run_script(page)
        finally:
            # Video is only flushed to disk once the context is closed -- page.video.path()
            # must be read AFTER this, not before (Playwright's own documented behavior).
            context.close()
            browser.close()

        video_path = Path(page.video.path())
        if OUTPUT_FILE.exists():
            OUTPUT_FILE.unlink()
        shutil.move(str(video_path), str(OUTPUT_FILE))
        print(f"Saved recording to {OUTPUT_FILE}")
        TIMELINE_FILE.write_text(json.dumps(_timeline, indent=2), encoding="utf-8")
        print(f"Saved timing log to {TIMELINE_FILE}")


def _view_evidence_and_return(page, leg_title):
    """Stops at the given leg's card (identified by its exact LEG_ORDER title, e.g.
    "3 · Unexplained connectivity loss, Mittagong"), jumps to Diagnostics via its own
    'View full details in Diagnostics ->' link (JourneyPage.jsx), expands that incident's
    'Technical evidence -- full API trace' panel, dwells on it, then returns to Fleet Pulse
    via the '<- Back to Fleet Pulse' button Diagnostics shows when arrived at this way.

    Matches Fleet_Pulse_Video_Script.md scenes 5-7/14/17 (point at the API trace and
    confidence score before each decision) -- added 2026-11-21 because the first recording
    only clicked straight through each decision without ever opening this evidence, so the
    resulting video never showed the thing the narration script spends three scenes on.

    `leg_title` is required, not just ".first" on "View full details" -- an earlier version
    assumed the current leg's card always sorts to the top (true for an ALREADY-CREATED
    incident), but there's a real race: the "Paused -- awaiting ... decision" banner is a
    frontend-only km-threshold check that can render before the backend has actually created
    that leg's incident. If this runs right after seeing the banner, the only incident cards
    that exist yet may still be earlier, already-settled legs -- so ".first" silently grabbed
    a PRIOR leg's card instead (caught by replaying the recording frame-by-frame: leg 3's
    evidence stop showed leg 2's reroute trace, not leg 3's connectivity-loss trace). Scoping
    to this leg's own title div's container, and waiting for ITS "View full details" button
    specifically, closes that race instead of just hoping sort order saves us.
    """
    # The title div's own text is an exact match for `leg_title` (React renders it with no
    # other text in that div) -- its parent is the `<div key={type}>` wrapper that also
    # holds this leg's JourneySummaryCard, so that parent is what we scope the button
    # lookup to, rather than a `div:has-text` query (which would also match every ancestor
    # container up to the page root, not just this leg's own wrapper).
    leg_title_el = page.get_by_text(leg_title, exact=True)
    leg_container = leg_title_el.locator("xpath=..")
    view_details_btn = leg_container.get_by_role("button", name="View full details in Diagnostics →")
    # 2026-11-28 fix: this mark used to fire BEFORE the wait_for below, at the instant this
    # function was first CALLED, not when the card actually finished populating -- for leg
    # 3 specifically, direct frame-by-frame inspection showed the "Paused -- awaiting
    # technician-dispatch decision" banner (a cheap frontend-only km check) appearing many
    # seconds before this leg's card replaced its "Not reached yet" placeholder with real
    # Event/Risk/Impact content and this button (gated on the backend's triggerJourneyLeg
    # call actually resolving) -- under this recording session's own CPU load, same
    # category of stall as the reroute-resolve one. A mark logged at call-time instead of
    # at wait_for-resolved-time was silently eating that whole real gap into whatever
    # happened to be the NEXT segment's duration instead of its own, which is exactly the
    # kind of mis-timing that previously made leg 3 look like it "doesn't appear in time."
    view_details_btn.wait_for(timeout=WAIT_MS)
    _mark(f"Viewing technical evidence for leg '{leg_title}'")
    view_details_btn.click()
    time.sleep(DWELL_SHORT)
    # The Diagnostics page scrolls+highlights the right incident (outline style) but IDs
    # aren't known to this script -- the highlighted card is the only element with an
    # inline `outline` style, so that's what anchors the evidence panel inside it.
    highlighted = page.locator('[style*="outline"]').first
    highlighted.wait_for(timeout=WAIT_MS)

    # Walkthrough, top to bottom (user feedback, 2026-11-23: show WHY a decision was made,
    # not just jump straight to the API trace) -- IncidentCard.jsx renders Signal/Insight
    # first (already in view from the scroll-into-view above), then Decision, then Action
    # with the evidence trace nested inside it. Scope every lookup to `highlighted` --
    # every incident card on the page shares the same stage-label text, so an unscoped
    # lookup would land on whichever card happens to be first in the DOM, not this leg's.
    decision_heading = highlighted.get_by_text("DECISION", exact=False)
    decision_heading.scroll_into_view_if_needed()
    _mark(f"Scrolled to Decision for leg '{leg_title}'")
    time.sleep(DWELL_SHORT)

    evidence_summary = highlighted.locator("summary", has_text="Technical evidence")
    evidence_summary.scroll_into_view_if_needed()
    evidence_summary.click()
    _mark(f"Evidence expanded for leg '{leg_title}'")
    time.sleep(DWELL_SHORT)

    # Scroll on down through the now-expanded API trace itself so the recording actually
    # shows which calls fired (input/output/source chip per call), not just the collapsed
    # summary line -- this is the "which APIs were called and why" beat.
    for _ in range(3):
        page.mouse.wheel(0, 320)
        time.sleep(1.3)
    time.sleep(DWELL_SHORT)

    page.get_by_role("button", name="← Back to Fleet Pulse").click()
    time.sleep(SETTLE)
    _mark(f"Back to Fleet Pulse from leg '{leg_title}' evidence")
    time.sleep(DWELL_SHORT)


def _search_dashboard_for_jack(page, label):
    """Types Jack's device ID into the Dashboard's own search box (FilterBar.jsx -- extended
    2026-11-25 to match device ID alongside suburb/state/postcode) and waits for the map to
    filter down to his single truck. Used twice: once before the journey starts (Scene 2,
    truck sitting healthy at its Melbourne depot) and once again after it ends (Scene 24,
    same search, different status) -- matching Fleet_Pulse_Video_Script.md's bookend."""
    search_box = page.get_by_placeholder("Search suburb", exact=False)
    search_box.fill("")
    search_box.fill(JACK_ICCID)
    time.sleep(DWELL_SHORT)  # let devicesFiltered recompute and the map re-fit to one marker
    _mark(label)
    time.sleep(DWELL_LONG)


def _open_device_popup(page, label):
    """Clicks the (now singular, thanks to the search above) marker on the Dashboard map and
    waits for its popup. Leaflet's default behavior opens the popup on a direct marker click
    -- no need for `zoomToShowLayer`'s un-cluster dance here since the search already narrowed
    the map down to exactly one device, so there's nothing to un-cluster."""
    page.locator(".device-marker-icon").first.click()
    time.sleep(DWELL_SHORT)
    _mark(label)
    time.sleep(DWELL_LONG)


def _clear_dashboard_search(page):
    page.get_by_placeholder("Search suburb", exact=False).fill("")


def _login_as_admin(page):
    """The app gained a simulated login gate (Login.jsx) after this script was last
    updated -- `if (!user) return <Login onLogin={handleLogin} />` in App.jsx means NOTHING
    else on the page exists (no sidebar, no Dashboard, no search box) until this is done.
    Admin/Telstra123 sees every tenant's fleet, which every other selector in this script
    assumes (e.g. the Customer dimension, and Jack's truck not being hidden behind a
    different tenant's scope)."""
    page.get_by_label("Username").fill("Admin")
    page.get_by_label("Password").fill("Telstra123")
    page.get_by_role("button", name="Sign in").click()
    time.sleep(SETTLE)
    _mark("Logged in as Telstra (Admin)")


def _run_script(page):
    _mark("Loading app")
    page.goto(FRONTEND_URL, wait_until="networkidle")
    time.sleep(DWELL_SHORT)
    _login_as_admin(page)
    time.sleep(DWELL_LONG)
    _mark("Cold open on Dashboard")
    time.sleep(DWELL_SHORT)

    # --- Scenes 2-3: find Jack's truck on the Dashboard before anything has happened -----
    _search_dashboard_for_jack(page, "Searched Dashboard for Jack's device (pre-journey)")
    _open_device_popup(page, "Device popup open on Dashboard (pre-journey, healthy)")
    _clear_dashboard_search(page)

    # --- Scenes 4-5: Simulators -> the Fleet Pulse card (no longer its own sidebar item) --
    _goto(page, "Opening Simulators", "Simulators")
    time.sleep(DWELL_SHORT)

    _mark("Opening Fleet Pulse from Simulators")
    page.get_by_text("🚚 Fleet Pulse", exact=True).click()
    time.sleep(SETTLE)
    _mark("Fleet Pulse journey page loaded")
    time.sleep(DWELL_SHORT)

    _mark("Starting journey")
    page.get_by_role("button", name="Start Journey").click(timeout=WAIT_MS)
    time.sleep(DWELL_SHORT)

    # 2x, not the JourneyPage.jsx default of 4x (user feedback, 2026-11-23: 4x moved too
    # fast to read the map/evidence comfortably in the recording). The <select> only
    # appears once journeyInfo has loaded (post Start).
    _mark("Setting animation speed to 2x")
    # Two <select> elements exist on the page (the tenant switcher in the top bar, and this
    # one) -- scope to the "Speed:" label specifically rather than a bare `select` locator.
    page.locator("label", has_text="Speed").locator("select").select_option("2")
    time.sleep(0.5)

    _mark("Pressing Play")
    page.get_by_role("button", name="Play", exact=True).click()

    # --- Leg 1: unplanned outage (Albury-Wodonga) -- Ignore -----------------------------
    page.get_by_text("Paused — awaiting reroute-or-ignore decision below").wait_for(timeout=WAIT_MS)
    _mark("Leg 1 (unplanned outage) decision point reached")
    time.sleep(DWELL_LONG)  # let the paused, red-truck state register before deciding
    _view_evidence_and_return(page, "1 · Unplanned outage near Albury-Wodonga")
    _mark("Clicking Ignore (leg 1)")
    page.get_by_role("button", name="Ignore", exact=True).click()
    time.sleep(DWELL_SHORT)

    # --- Leg 2: planned outage (Yass -> Goulburn) -- Reroute ---------------------------
    # Button reads "Reroute", not "Approve" -- JourneyPage.jsx/IncidentCard.jsx use the
    # same action-type-aware verb map as Action Register (priority.js's ACTION_VERB) since
    # 2026-11-23, so every reroute/suspend_sim/dispatch_technician decision across the app
    # reads with its actual verb, not a generic Approve/Reject.
    page.get_by_text("Paused — awaiting reroute decision below").wait_for(timeout=WAIT_MS)
    _mark("Leg 2 (planned outage) decision point reached")
    time.sleep(DWELL_LONG)
    _mark("Clicking Reroute (leg 2)")
    page.get_by_role("button", name="Reroute", exact=True).click()
    # JourneyPage.jsx's refresh() (re-fetches journey state + re-renders the detour
    # polyline) measured directly at ~30s of WALL-CLOCK time under this recording's own
    # CPU load (headless Chromium + simultaneous Playwright screencast encoding) -- NOT
    # reproducible in normal interactive use (confirmed manually: reroute resolves near-
    # instantly outside of a recording session). This mark is what lets the aligner cut
    # that dead, recording-environment-only stall out of the video instead of either
    # speed-ramping through a frozen frame or eating into narration time for it.
    page.get_by_text("Truck rerouted via the approved detour.").wait_for(timeout=WAIT_MS)
    _mark("Reroute resolved, detour visible on map")
    time.sleep(DWELL_SHORT)

    # --- Leg 3: unexplained connectivity loss (Mittagong) -- request + approve dispatch -
    page.get_by_text("Paused — awaiting technician-dispatch decision below").wait_for(timeout=WAIT_MS)
    _mark("Leg 3 (connectivity loss) decision point reached")
    time.sleep(DWELL_LONG)
    _view_evidence_and_return(page, "3 · Unexplained connectivity loss, Mittagong")
    _mark("Requesting technician dispatch (leg 3)")
    page.get_by_role("button", name="Request technician dispatch").click()
    time.sleep(DWELL_SHORT)
    _mark("Dispatching the technician (leg 3)")
    page.get_by_role("button", name="Dispatch technician", exact=True).click(timeout=WAIT_MS)
    time.sleep(DWELL_SHORT)

    # --- Leg 4: route deviation (Campbelltown) -- Don't suspend -------------------------
    # No animation pause for this leg (see journey_engine.py / JourneyPage.jsx -- the truck
    # keeps driving to Sydney while this incident is lazily created in the background), so
    # we just wait for its pending-action buttons to exist rather than a "Paused" indicator.
    # Decision is "Don't suspend", not "Suspend SIM" (user feedback, 2026-11-23): this run
    # carries essential medical supply (seed_data.py's criticality_tier="safety-critical"
    # for ICCID-MELSYD-0011) -- cutting connectivity is its own risk if this isn't theft, so
    # the scripted default keeps the SIM active rather than suspending on suspicion. This
    # also means the suspend_sim approve-flow reminder dialog never fires on this path (it's
    # only wired to the Approve/"Suspend SIM" button) -- the dialog handler stays registered
    # regardless, harmless either way.
    page.get_by_role("button", name="Suspend SIM", exact=True).wait_for(timeout=WAIT_MS)
    _mark("Leg 4 (route deviation) decision available")
    time.sleep(DWELL_LONG)
    _view_evidence_and_return(page, "4 · Route deviation approaching Sydney")
    _mark("Clicking Don't suspend (leg 4)")
    page.get_by_role("button", name="Don't suspend", exact=True).click()
    time.sleep(DWELL_LONG)

    # --- Scenes 22-23: Action Register, Audit Log -- the durable record of the whole trip -
    # Closure screens (user feedback, 2026-11-23: "make sure that screen has appeared
    # before voice over starts") -- `_goto()` marks only after SETTLE has passed, so the SRT
    # cue built from each of these marks starts after the page has already rendered, not at
    # the instant of the click.
    _goto(page, "Touring Action Register", "Action Register")
    time.sleep(DWELL_LONG)

    _goto(page, "Touring Audit Log", "Audit Log")
    time.sleep(DWELL_LONG)

    # --- Scenes 24-25: back to the Dashboard, same search, same marker -- different status
    _goto(page, "Returning to Dashboard", "Dashboard")
    time.sleep(DWELL_SHORT)
    _search_dashboard_for_jack(page, "Searched Dashboard for Jack's device again (post-journey)")
    _open_device_popup(page, "Device popup open on Dashboard (post-journey status)")

    # Hold the final frame an extra 2s (2026-11-25 feedback: "keep the last frame up for
    # another 2 seconds") -- on top of _open_device_popup's own closing DWELL_LONG, purely
    # so the very last frame of the recording isn't cut the instant that dwell ends.
    time.sleep(2.0)
    _mark("Script complete")


if __name__ == "__main__":
    record()
