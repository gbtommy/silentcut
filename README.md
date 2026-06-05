# 🧽 SilentCut

Auto-trims demo videos: finds the long silent "watch it generate" waits, cuts
them out, and splices in the SpongeBob "time card" interstitial in their place.

## Web version (no install)

Open **[the hosted page](https://gbtommy.github.io/silentcut/)**, drag a video
in, click trim, download the result. Everything runs in your browser — nothing
is uploaded. (First load grabs the video engine from a CDN; use Chrome.)

## Command-line version

Needs `ffmpeg` + `python3`.

```bash
./silentcut.py "video.mp4"            # writes video_cut.mp4 next to it
./silentcut.py "video.mp4" --dry-run  # just list the gaps it would cut
```

Tuned defaults: only cut silences ≥15s, let 2.5s run after you stop talking
before cutting, resume 2s before you talk again, and bridge blips shorter than
1s so a little background movement doesn't fragment a long wait.

| flag | default | meaning |
|------|---------|---------|
| `--min` | 15 | only cut silences this long or longer (seconds) |
| `--pad-start` | 2.5 | run this much silence after you stop, then cut |
| `--pad-end` | 2.0 | resume this many seconds before you talk again |
| `--bridge` | 1.0 | merge gaps split by a noise blip shorter than this |
| `--noise` | -30 | silence loudness floor in dB (more negative = stricter) |

The card clip lives at `card.mp4` (swap with `--card <path>`).