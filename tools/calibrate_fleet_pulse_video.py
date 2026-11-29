"""Builds a (video-file-second -> real wall-clock-second) calibration curve for the raw
Fleet Pulse recording, by OCR-reading the on-screen clock overlay record_fleet_pulse_demo.py
now burns into the page (top-left, 'T=087.4' style, driven off the SAME _t0 as every
timeline.json mark).

Why this exists: proved directly (sampling frames manually) that the raw .webm's internal
frame timing drifts hard from wall-clock time under load -- the exact same "awaiting reroute
decision" frame was captured unchanged from wall-clock t=87s clear through t=118s on one
run, a 31s real stretch collapsed into what the video file itself treats as a couple of
seconds of its own internal timeline. align_fleet_pulse_video.py used to seek into the raw
video by TRUSTING that a timeline.json mark's wall-clock second IS the video-file second --
correct on average (the two totals are close) but wrong locally, exactly where it matters
most (the longest, most compute-heavy stretch of the whole recording). This script measures
the real correspondence by sampling many frames, OCRing the burned-in clock on each, and
keeping (file_second, true_wall_clock_second) pairs -- align_fleet_pulse_video.py then
inverts that mapping to find the correct file-second for each anchor instead of assuming
identity.

Usage:
    python tools/calibrate_fleet_pulse_video.py
Reads:
    tools/recordings/fleet_pulse_demo.webm
Writes:
    tools/recordings/fleet_pulse_demo_calibration.json
"""
import json
import re
import subprocess
from pathlib import Path

import imageio_ffmpeg

ROOT = Path(__file__).resolve().parent.parent
RECORDINGS = ROOT / "tools" / "recordings"
RAW_VIDEO = RECORDINGS / "fleet_pulse_demo.webm"
OUT_FILE = RECORDINGS / "fleet_pulse_demo_calibration.json"
FRAMES_DIR = RECORDINGS / "_calib_frames"

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
TESSERACT = "tesseract"  # on PATH

# Crop matches the overlay's own CSS (bottom:0, right:0 -- moved off top-left, 2026-11-28,
# see record_fleet_pulse_demo.py; ~22px bold monospace, generous box so OCR isn't thrown
# by sub-pixel rendering at the edges). 1600x900 is VIEWPORT in record_fleet_pulse_demo.py.
CROP = "300:40:1300:860"

STRIDE_SECONDS = 1.0


def get_duration():
    r = subprocess.run([FFMPEG, "-i", str(RAW_VIDEO)], capture_output=True, text=True)
    m = re.search(r"Duration: (\d+):(\d+):(\d+\.\d+)", r.stderr)
    h, mnt, s = m.groups()
    return int(h) * 3600 + int(mnt) * 60 + float(s)


def extract_frames(duration):
    FRAMES_DIR.mkdir(parents=True, exist_ok=True)
    for f in FRAMES_DIR.glob("*.png"):
        f.unlink()
    t = 0.0
    paths = []
    while t < duration - 0.2:
        out = FRAMES_DIR / f"f_{t:07.2f}.png"
        subprocess.run(
            [FFMPEG, "-y", "-ss", f"{t:.2f}", "-i", str(RAW_VIDEO),
             "-frames:v", "1", "-vf", f"crop={CROP}", str(out)],
            capture_output=True,
        )
        paths.append((t, out))
        t += STRIDE_SECONDS
    return paths


def ocr_frame(path):
    r = subprocess.run(
        [TESSERACT, str(path), "stdout", "--psm", "7",
         "-c", "tessedit_char_whitelist=T=0123456789."],
        capture_output=True, text=True,
    )
    text = r.stdout.strip()
    # Tesseract reads the overlay reliably but not always perfectly -- e.g. "T=00224. 3"
    # (stray space before the final digit) was observed directly. \d{1,3} (no + for 5
    # zero-padded leading digits) and a literal adjacent "." (no tolerance for that space)
    # were both wrong here -- \d+ and an explicit \s* around the dot fix both.
    m = re.search(r"T=?\s*(\d+)\s*\.\s*(\d)", text)
    if not m:
        return None
    return float(f"{m.group(1)}.{m.group(2)}")


def main():
    duration = get_duration()
    print(f"Raw video duration: {duration:.1f}s")
    frames = extract_frames(duration)
    print(f"Extracted {len(frames)} calibration frames, OCRing...")

    points = []
    for file_t, path in frames:
        wall_t = ocr_frame(path)
        if wall_t is not None:
            points.append({"file_t": round(file_t, 2), "wall_t": wall_t})

    # Drop outliers (occasional OCR misread) by comparing each point against the PREVIOUS
    # RAW sample, not the last KEPT one (2026-11-28 fix: comparing against last-kept let a
    # single bad misread -- OCR briefly reading some garbled huge value -- poison every
    # correct reading after it forever, since each one legitimately smaller than that
    # bad spike looked like it had "gone backwards" relative to it; caught directly when a
    # run kept only 70/174 points, all from before the first bad read). A bad point here
    # just rejects itself (or its immediate neighbor), it can't cascade.
    cleaned = []
    prev_raw = None
    for p in points:
        if prev_raw is not None:
            dt_file = p["file_t"] - prev_raw["file_t"]
            dt_wall = p["wall_t"] - prev_raw["wall_t"]
            if dt_wall < -0.5 or dt_wall > dt_file * 10 + 5:
                prev_raw = p
                continue
        cleaned.append(p)
        prev_raw = p

    print(f"OCR succeeded on {len(points)}/{len(frames)} frames, {len(cleaned)} kept after cleaning")
    OUT_FILE.write_text(json.dumps(cleaned, indent=2), encoding="utf-8")
    print(f"Saved calibration to {OUT_FILE}")

    for f in FRAMES_DIR.glob("*.png"):
        f.unlink()
    FRAMES_DIR.rmdir()


if __name__ == "__main__":
    main()
