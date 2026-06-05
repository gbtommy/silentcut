#!/usr/bin/env python3
"""
silentcut — cut long silent gaps out of a demo video and splice in a
SpongeBob "time card" interstitial (the 'A few moments later...' clip) in
their place.

Usage:
    ./silentcut.py input.mov [output.mp4] [options]

Options:
    --min SEC        Minimum silence length to cut. Only long stretches
                     (the generating-waits) get cut (default: 15)
    --noise DB       Silence threshold in dB, more negative = quieter
                     counts as silence (default: -30)
    --pad-start SEC  Let this much silence run AFTER you stop talking, then
                     cut to the card (default: 5.0)
    --pad-end SEC    Lead-in: resume the video this many seconds BEFORE you
                     start talking again (default: 2.0)
    --pad SEC        Convenience: set both pads to the same value.
    --card PATH      Interstitial clip to splice in (default: card.mp4
                     next to this script)
    --crf N          x264 quality, lower = better/bigger (default: 18)
    --dry-run        Just report the gaps it would cut; write nothing.

Needs: ffmpeg + ffprobe on PATH.
"""

import argparse
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))

# canonical normalization targets so every segment + the card concat cleanly
ASR = 48000  # audio sample rate


def run(cmd, capture=True):
    return subprocess.run(
        cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True
    )


def probe(path):
    """Return (duration, width, height, fps_fraction_str)."""
    out = run([
        "ffprobe", "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=width,height,r_frame_rate",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=0",
        path,
    ]).stdout
    info = {}
    for line in out.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            info[k] = v
    if "duration" not in info:
        sys.exit(f"Could not read duration from {path}")
    fps = info.get("r_frame_rate", "30/1")
    if fps in ("0/0", "", "N/A"):
        fps = "30/1"
    return (
        float(info["duration"]),
        int(info["width"]),
        int(info["height"]),
        fps,
    )


def detect_silences(path, noise_db, duration, detect_d=1.0):
    """Return all silences (start, end) >= detect_d seconds.

    We detect short silences too (detect_d small) so that brief noise
    blips inside a long wait can be bridged afterward.
    """
    res = run([
        "ffmpeg", "-hide_banner", "-nostats", "-i", path,
        "-af", f"silencedetect=noise={noise_db}dB:d={detect_d}",
        "-f", "null", "-",
    ])
    text = res.stderr
    starts = [float(m) for m in re.findall(r"silence_start:\s*([0-9.]+)", text)]
    ends = [float(m) for m in re.findall(r"silence_end:\s*([0-9.]+)", text)]
    pairs = []
    for i, s in enumerate(starts):
        e = ends[i] if i < len(ends) else duration  # trailing silence -> EOF
        pairs.append((s, e))
    return pairs


def bridge_and_filter(silences, bridge, min_len):
    """Merge silences separated by a sound burst shorter than `bridge`
    seconds (so a long wait broken by a little movement counts as one),
    then keep only merged stretches at least `min_len` long.
    """
    if not silences:
        return []
    merged = [list(silences[0])]
    for s, e in silences[1:]:
        if s - merged[-1][1] < bridge:   # short noise between -> bridge it
            merged[-1][1] = e
        else:
            merged.append([s, e])
    return [(s, e) for s, e in merged if e - s >= min_len]


def build_plan(duration, silences, pad_start, pad_end):
    """Turn silences into an ordered list of segments.

    Each item is ('keep', start, end) or ('card',). pad_start = how much
    silence to let run after speech stops before cutting; pad_end = lead-in
    silence kept before speech resumes. Keep segments shorter than a couple
    frames are dropped, and the cursor only moves forward so over-padded
    gaps can't overlap.
    """
    plan = []
    cursor = 0.0
    for (s, e) in silences:
        e = duration if e is None else e
        keep_end = min(max(cursor, s + pad_start), duration)
        if keep_end - cursor > 0.05:
            plan.append(("keep", cursor, keep_end))
        plan.append(("card",))
        cursor = max(keep_end, e - pad_end)
    if duration - cursor > 0.05:
        plan.append(("keep", cursor, duration))
    return plan


def build_filtergraph(plan, w, h, fps):
    ncards = sum(1 for p in plan if p[0] == "card")
    parts = []

    # pre-split the card stream into one copy per insertion
    if ncards > 0:
        parts.append(
            f"[1:v]scale={w}:{h}:force_original_aspect_ratio=decrease,"
            f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={fps},"
            f"format=yuv420p,split={ncards}"
            + "".join(f"[cv{i}]" for i in range(ncards))
        )
        parts.append(
            f"[1:a]aresample={ASR},aformat=sample_fmts=fltp:"
            f"channel_layouts=stereo,asplit={ncards}"
            + "".join(f"[ca{i}]" for i in range(ncards))
        )

    concat_inputs = []
    ki = 0
    ci = 0
    for item in plan:
        if item[0] == "keep":
            _, s, e = item
            parts.append(
                f"[0:v]trim=start={s:.3f}:end={e:.3f},setpts=PTS-STARTPTS,"
                f"scale={w}:{h},setsar=1,fps={fps},format=yuv420p[vk{ki}]"
            )
            parts.append(
                f"[0:a]atrim=start={s:.3f}:end={e:.3f},asetpts=PTS-STARTPTS,"
                f"aresample={ASR},aformat=sample_fmts=fltp:"
                f"channel_layouts=stereo[ak{ki}]"
            )
            concat_inputs.append(f"[vk{ki}][ak{ki}]")
            ki += 1
        else:
            concat_inputs.append(f"[cv{ci}][ca{ci}]")
            ci += 1

    n = len(concat_inputs)
    parts.append(
        "".join(concat_inputs) + f"concat=n={n}:v=1:a=1[vout][aout]"
    )
    return ";\n".join(parts)


def fmt(t):
    m, s = divmod(t, 60)
    return f"{int(m)}:{s:05.2f}"


def main():
    ap = argparse.ArgumentParser(add_help=True)
    ap.add_argument("input")
    ap.add_argument("output", nargs="?")
    ap.add_argument("--min", type=float, default=15.0)
    ap.add_argument("--noise", type=float, default=-30.0)
    ap.add_argument("--pad-start", type=float, default=2.5, dest="pad_start")
    ap.add_argument("--pad-end", type=float, default=2.0, dest="pad_end")
    ap.add_argument("--bridge", type=float, default=1.0,
                    help="merge silences separated by a noise blip shorter "
                         "than this many seconds; keep low so spoken words "
                         "aren't merged away (default: 1)")
    ap.add_argument("--pad", type=float, default=None,
                    help="set both pads to this value")
    ap.add_argument("--card", default=os.path.join(HERE, "card.mp4"))
    ap.add_argument("--crf", type=int, default=18)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if args.pad is not None:
        args.pad_start = args.pad_end = args.pad

    if not os.path.exists(args.input):
        sys.exit(f"No such file: {args.input}")
    if not os.path.exists(args.card):
        sys.exit(f"Card clip not found: {args.card}")

    out = args.output
    if not out:
        base, _ = os.path.splitext(args.input)
        out = base + "_cut.mp4"

    duration, w, h, fps = probe(args.input)
    print(f"Input: {os.path.basename(args.input)}  "
          f"{w}x{h} @ {fps}  {fmt(duration)} long")

    raw = detect_silences(args.input, args.noise, duration)
    silences = bridge_and_filter(raw, args.bridge, args.min)
    if not silences:
        print(f"No silent gaps >= {args.min}s found. Nothing to cut.")
        return

    total_silence = sum((duration if e is None else e) - s
                        for s, e in silences)
    print(f"Found {len(silences)} gap(s) >= {args.min}s "
          f"({fmt(total_silence)} of dead air):")
    for s, e in silences:
        e2 = duration if e is None else e
        print(f"   {fmt(s)} -> {fmt(e2)}   ({e2 - s:.1f}s)")

    plan = build_plan(duration, silences, args.pad_start, args.pad_end)
    kept = sum((e - s) for k, s, e in (p for p in plan if p[0] == "keep"))
    ncards = sum(1 for p in plan if p[0] == "card")
    est = kept + ncards * 1.9  # card ~1.9s
    print(f"Estimated output: ~{fmt(est)} "
          f"(was {fmt(duration)}, splicing {ncards} card(s))")

    if args.dry_run:
        print("\n(dry run — nothing written)")
        return

    graph = build_filtergraph(plan, w, h, fps)
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as f:
        f.write(graph)
        graph_path = f.name

    cmd = [
        "ffmpeg", "-y", "-hide_banner",
        "-i", args.input,
        "-i", args.card,
        "-filter_complex_script", graph_path,
        "-map", "[vout]", "-map", "[aout]",
        "-c:v", "libx264", "-crf", str(args.crf), "-preset", "veryfast",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        out,
    ]
    print("\nEncoding...")
    res = subprocess.run(cmd)
    os.unlink(graph_path)
    if res.returncode != 0:
        sys.exit("ffmpeg failed.")
    print(f"\nDone -> {out}")


if __name__ == "__main__":
    main()