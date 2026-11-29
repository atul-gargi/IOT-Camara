"""Retimes the raw Fleet Pulse screen recording so its on-screen beats land exactly on
Fleet_Pulse_Narration_Synced.srt's cue timestamps, then muxes in the narration audio and
soft (selectable, non-burned-in) subtitles.

Why retiming at all: record_fleet_pulse_demo.py's dwell times were tuned by feel, not
against this SRT -- the raw capture's own beats (see its sibling fleet_pulse_demo_timeline.json)
drift from where the narration expects them by anywhere from a couple seconds (steady
state, mid-journey) to ~15s (the Playwright browser-launch + login screen at the very
start, which the narration treats as near-instant). Piecewise linear retiming (ffmpeg's
`setpts` per segment, keyed to a hand-built list of (label, target_cue_start) anchors
below) fixes this without re-recording take after take by hand.

ANCHORS pairs each already-logged timeline.json label with the SRT cue-start second it
should land on -- built by reading both files side by side once and matching each
narration line to the UI beat it describes (see Fleet_Pulse_Narration_Synced.srt for the
full text). The very first anchor intentionally maps "Cold open on Dashboard" (the first
beat that's actually worth watching) to t=0 -- everything before it (browser launch,
page load, the login screen) is cut entirely, since the narration's opening line is a
title-card-style VO over the already-loaded product, not over Playwright's own startup
lag.

Usage:
    python tools/align_fleet_pulse_video.py
Reads:
    tools/recordings/fleet_pulse_demo.webm        (raw capture, from record_fleet_pulse_demo.py)
    tools/recordings/fleet_pulse_demo_timeline.json
    Fleet_Pulse_Narration_Synced.srt
    tools/generated_voice/Fleet_Pulse_Narration_Australian_Male.wav
Writes:
    tools/recordings/fleet_pulse_demo_aligned.mp4
"""
import json
import re
import subprocess
from pathlib import Path

import imageio_ffmpeg

ROOT = Path(__file__).resolve().parent.parent
RECORDINGS = ROOT / "tools" / "recordings"
RAW_VIDEO = RECORDINGS / "fleet_pulse_demo.webm"
TIMELINE_FILE = RECORDINGS / "fleet_pulse_demo_timeline.json"
CALIBRATION_FILE = RECORDINGS / "fleet_pulse_demo_calibration.json"
SRT_FILE = ROOT / "Fleet_Pulse_Narration_Synced.srt"
NARRATION_AUDIO = ROOT / "tools" / "generated_voice" / "Fleet_Pulse_Narration_Australian_Male.wav"
WORK_DIR = RECORDINGS / "_segments"
OUTPUT_FILE = RECORDINGS / "fleet_pulse_demo_aligned.mp4"

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

# (timeline.json label, target second on the SRT's own clock). Ordered; must be strictly
# increasing in both the timeline and the target column. See module docstring.
ANCHORS = [
    ("Cold open on Dashboard", 0.0),
    ("Searched Dashboard for Jack's device (pre-journey)", 11.3),   # cue 2
    ("Device popup open on Dashboard (pre-journey, healthy)", 17.8),  # cue 3
    ("Opening Simulators", 25.8),                                   # cue 4
    ("Starting journey", 30.9),                                     # cue 5
    ("Pressing Play", 33.5),                                        # cue 6
    ("Leg 1 (unplanned outage) decision point reached", 51.0),      # cue 7
    ("Viewing technical evidence for leg '1 · Unplanned outage near Albury-Wodonga'", 56.0),  # cue 8
    ("Evidence expanded for leg '1 · Unplanned outage near Albury-Wodonga'", 60.4),  # cue 9
    ("Back to Fleet Pulse from leg '1 · Unplanned outage near Albury-Wodonga' evidence", 69.3),  # cue 10
    ("Leg 2 (planned outage) decision point reached", 87.0),        # cue 11
    ("Clicking Reroute (leg 2)", 90.5),                             # cue 12
    # JourneyPage.jsx's refresh() measured at ~30-36s of WALL-CLOCK real time here under
    # this recording session's own CPU load (headless Chromium + simultaneous screencast
    # encoding) -- confirmed NOT reproducible in normal interactive use (manually verified:
    # reroute resolves near-instantly outside of a recording session), so this is a
    # recording-environment artifact, not a real product delay worth dwelling on in the
    # demo video. Giving it only 1.2s here (vs. the 36s it actually took) is a deliberate,
    # hard cut past dead time, not a speed-ramp -- a frozen frame looks identical whether
    # you play it at 1x or 10x, so compressing it "proportionally" (the old approach)
    # wasted narration time on nothing. The genuinely-interesting remainder -- the truck
    # actually driving the new detour -- gets the rest of cue 12's window fairly.
    ("Reroute resolved, detour visible on map", 91.7),
    ("Leg 3 (connectivity loss) decision point reached", 98.7),     # cue 13
    # These two used to snap to cue 14/15's own start (108.0 / 118.6) just because those were
    # the nearest cue boundaries -- but the REAL wall-clock gap between "decision reached" and
    # "card populated" (the next mark) is only ~4.9s (confirmed directly off
    # fleet_pulse_demo_timeline.json: 100.2 -> 105.1), not the 9.3s that snap forced. Forcing
    # 9.3s of target time onto a real 4.9s wait stretched it in SLOW MOTION, so the populated
    # card didn't visibly appear until right as cue 14's narration already started -- exactly
    # the "3rd signal takes a while to appear" complaint. Targeting near-1:1 real elapsed time
    # here instead (98.7+4.9, then +13.2 for the evidence-viewing excursion) makes the card
    # appear while cue 13 is still finishing, well ahead of cue 14, with no SRT changes needed.
    ("Viewing technical evidence for leg '3 · Unexplained connectivity loss, Mittagong'", 103.6),
    ("Back to Fleet Pulse from leg '3 · Unexplained connectivity loss, Mittagong' evidence", 116.8),
    ("Dispatching the technician (leg 3)", 121.4),                  # cue 16
    ("Leg 4 (route deviation) decision available", 128.0),          # cue 17
    ("Viewing technical evidence for leg '4 · Route deviation approaching Sydney'", 131.5),  # cue 18
    ("Evidence expanded for leg '4 · Route deviation approaching Sydney'", 135.9),  # cue 19
    ("Back to Fleet Pulse from leg '4 · Route deviation approaching Sydney' evidence", 146.7),  # cue 20
    ("Touring Action Register", 155.6),                             # cue 21
    ("Touring Audit Log", 159.9),                                   # cue 22
    ("Returning to Dashboard", 164.5),                              # cue 23
    ("Searched Dashboard for Jack's device again (post-journey)", 168.4),  # cue 24
    ("Device popup open on Dashboard (post-journey status)", 173.7),  # cue 25
]

# Held after the last anchor so the final frame doesn't cut the instant cue 25 ends.
TAIL_PAD = 4.0


def load_timeline():
    marks = {m["label"]: m["t"] for m in json.loads(TIMELINE_FILE.read_text(encoding="utf-8"))}
    last_t = max(marks.values())
    return marks, last_t


def load_calibration():
    """(file_second, true_wall_clock_second) pairs from calibrate_fleet_pulse_video.py's
    OCR of the on-page clock overlay -- see that script's docstring for why this exists
    (the raw .webm's own internal frame timing is NOT 1:1 with wall-clock time; it stalls
    hard under load, confirmed directly on this recording's reroute->leg-3 stretch)."""
    if not CALIBRATION_FILE.exists():
        return None
    points = json.loads(CALIBRATION_FILE.read_text(encoding="utf-8"))
    return [(p["file_t"], p["wall_t"]) for p in points]


def wall_clock_to_file_second(wall_t, calibration):
    """Inverts the (file_t -> wall_t) calibration curve: given a wall-clock second (what
    every timeline.json mark and every ANCHOR target already is), find the video-file
    second that actually shows that moment. Linear interpolation between the two bracketing
    calibration points -- calibration is sampled every ~1s, dense enough that the video
    barely moves within one bracket even during a stall (that IS the stall, captured)."""
    if wall_t <= calibration[0][1]:
        return calibration[0][0]
    if wall_t >= calibration[-1][1]:
        return calibration[-1][0]
    for (f0, w0), (f1, w1) in zip(calibration, calibration[1:]):
        if w0 <= wall_t <= w1:
            if w1 == w0:
                return f0
            frac = (wall_t - w0) / (w1 - w0)
            return f0 + frac * (f1 - f0)
    return wall_t  # unreachable given the bounds checks above


def build_segments():
    marks, last_t = load_timeline()
    calibration = load_calibration()
    if calibration is None:
        print("WARNING: no calibration file found -- falling back to raw wall-clock marks "
              "as video-file seconds directly (known to drift under load; run "
              "calibrate_fleet_pulse_video.py first for an accurate result).")

    def to_file_t(wall_t):
        return wall_clock_to_file_second(wall_t, calibration) if calibration else wall_t

    resolved = []
    for label, target in ANCHORS:
        if label not in marks:
            raise SystemExit(f"Anchor label not found in {TIMELINE_FILE.name}: {label!r}")
        resolved.append((to_file_t(marks[label]), target))
    resolved.append((to_file_t(last_t), resolved[-1][1] + (to_file_t(last_t) - resolved[-1][0]) + TAIL_PAD))

    segments = []
    for (orig_start, target_start), (orig_end, target_end) in zip(resolved, resolved[1:]):
        orig_dur = orig_end - orig_start
        target_dur = target_end - target_start
        if orig_dur <= 0:
            continue
        segments.append({
            "orig_start": orig_start,
            "orig_end": orig_end,
            "target_start": target_start,
            "target_end": target_end,
            "speed": orig_dur / target_dur,  # >1 = play faster (compress), <1 = slower
        })
    return segments


def run(cmd):
    print("+", " ".join(cmd))
    subprocess.run(cmd, check=True)


def render_segments(segments):
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    for f in WORK_DIR.glob("*.mp4"):
        f.unlink()
    paths = []
    for i, seg in enumerate(segments):
        out = WORK_DIR / f"seg_{i:03d}.mp4"
        # setpts scales the segment's own internal clock so its *played* duration becomes
        # target_dur -- PTS-STARTPTS zeroes it to the trimmed clip's own start first.
        pts_factor = seg["target_end"] - seg["target_start"]
        orig_dur = seg["orig_end"] - seg["orig_start"]
        scale = pts_factor / orig_dur
        # Input-side seeking (-ss/-to BEFORE -i), not output-side: for a large source range
        # combined with a steep setpts compression (e.g. the 45s leg-2->leg-3 reroute drive
        # squeezed into an 8s target window), output-side seeking decoded zero frames --
        # "Output file is empty" -- even though the exact same range extracts fine without
        # setpts, or with a milder factor. Input seeking sidesteps whatever interacts badly
        # between output-side trimming and this filter instead of chasing why.
        run([
            FFMPEG, "-y",
            "-ss", f"{seg['orig_start']:.3f}", "-to", f"{seg['orig_end']:.3f}",
            "-i", str(RAW_VIDEO),
            "-filter:v", f"setpts={scale:.6f}*(PTS-STARTPTS),fps=30",
            "-an",
            str(out),
        ])
        paths.append(out)
    return paths


def concat_segments(paths):
    """Decodes and re-encodes once via ffmpeg's concat FILTER, not the concat DEMUXER's
    stream-copy ("-c copy") splice -- confirmed directly (extracted a frame from the
    stream-copied concatenated.mp4 BEFORE any of this script's own drawbox/libx264 mux
    step even touches it) that naive bitstream splicing of 26 independently-encoded
    segments clips a few pixels off the top of the frame, consistently, from the very
    first segment on. Each segment has its own SPS (sequence parameter set) from its own
    independent libx264 encode -- stream-copy concat just splices the raw bitstream
    packets together and trusts the player to handle a mid-stream SPS/cropping-window
    change consistently, which clearly isn't holding up here. The concat filter sidesteps
    the whole question by fully decoding every segment and re-encoding the result as a
    single, consistent bitstream -- slower, but there is no silent byte-splicing artifact
    left to produce."""
    inputs = []
    filter_parts = []
    for i, p in enumerate(paths):
        inputs += ["-i", str(p)]
        filter_parts.append(f"[{i}:v]")
    filter_complex = "".join(filter_parts) + f"concat=n={len(paths)}:v=1:a=0[outv]"
    concat_out = WORK_DIR / "concatenated.mp4"
    run([
        FFMPEG, "-y",
        *inputs,
        "-filter_complex", filter_complex,
        "-map", "[outv]",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18",
        str(concat_out),
    ])
    return concat_out


def mux_audio_and_subs(video_path):
    srt_fixed = WORK_DIR / "narration_fixed.srt"
    # "00:02:60,000" (cue 25's end) isn't a valid SRT timestamp -- 60 seconds rolls into the
    # next minute. Normalize before handing it to ffmpeg, which rejects the raw file outright.
    text = SRT_FILE.read_text(encoding="utf-8")
    text = text.replace("00:02:60,000", "00:03:00,000")
    srt_fixed.write_text(text, encoding="utf-8")

    run([
        FFMPEG, "-y",
        "-i", str(video_path),
        "-i", str(NARRATION_AUDIO),
        "-i", str(srt_fixed),
        "-map", "0:v:0", "-map", "1:a:0", "-map", "2:s:0",
        # Paints over the calibration clock overlay (record_fleet_pulse_demo.py's "T=NNN.N"
        # readout, bottom-right -- moved off top-left 2026-11-28, see that script, after a
        # top-left cleanup box this size was caught clipping the real sidebar logo sitting
        # right behind it) -- it's load-bearing for calibrate_fleet_pulse_video.py's OCR
        # pass, but has no business in the actual deliverable video. 1600x900 matches
        # record_fleet_pulse_demo.py's VIEWPORT.
        "-vf", "drawbox=x=1300:y=860:w=300:h=40:color=white:t=fill",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18",
        "-c:a", "aac", "-b:a", "192k",
        "-c:s", "mov_text",
        "-shortest",
        str(OUTPUT_FILE),
    ])


def main():
    if not RAW_VIDEO.exists():
        raise SystemExit(f"Missing raw recording: {RAW_VIDEO}. Run record_fleet_pulse_demo.py first.")
    if not NARRATION_AUDIO.exists():
        raise SystemExit(f"Missing narration audio: {NARRATION_AUDIO}")

    segments = build_segments()
    print(f"Built {len(segments)} segments:")
    for s in segments:
        print(
            f"  orig [{s['orig_start']:6.1f} - {s['orig_end']:6.1f}] "
            f"-> target [{s['target_start']:6.1f} - {s['target_end']:6.1f}]  speed={s['speed']:.2f}x"
        )

    paths = render_segments(segments)
    concatenated = concat_segments(paths)
    mux_audio_and_subs(concatenated)
    print(f"\nFinal aligned video: {OUTPUT_FILE}")


if __name__ == "__main__":
    main()
