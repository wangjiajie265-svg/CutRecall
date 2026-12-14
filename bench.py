"""Reproduce the cut test. Python 3.12 + numpy + imageio-ffmpeg, Node >=20."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import urllib.request

import imageio_ffmpeg as ff
import numpy as np

RATE = 8000
FILES = [
    ("7/7a", "f9d4bd3f1f892e66338b6294d4331aa657d10d2591b6a663ab7a394d4a1d1719"),
    ("3/3d", "3e110f75a422c60e51a1dd27dce8065349d7413f9dd63a57a322fc629a0ae824"),
]
# (chapter, in-point in ms, length in ms). Chapter 2 is unknown to the search.
CUTS = [
    (1, 155777, 11690), (1, 36111, 13043), (2, 101205, 8500),
    (1, 287000, 9160), (1, 73933, 18400), (1, 155777, 11690),
    (1, 332840, 12855), (2, 184999, 6550), (1, 92007, 10000),
    (1, 197301, 17128), (1, 306003, 9013), (1, 36111, 13043),
    (2, 220705, 14381), (1, 257880, 14660), (1, 472514, 16555),
]


def audio(path):
    out = subprocess.check_output([ff.get_ffmpeg_exe(), "-v", "error", "-i", str(path),
                                   "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"])
    return np.frombuffer(out, dtype="<f4")


def material(folder, download=False):
    tracks = {}
    for i, (part, sha) in enumerate(FILES, 1):
        p = folder / f"chapter{i}.ogg"
        if not p.exists() and download:
            url = f"https://upload.wikimedia.org/wikipedia/commons/{part}/Alice%27s_Adventures_in_Wonderland%2C_chapter_{i}.ogg"
            request = urllib.request.Request(url, headers={"User-Agent": "CutRecall/0.1 (github.com/wangjiajie265-svg/CutRecall)"})
            with urllib.request.urlopen(request, timeout=60) as r:
                data = r.read()
            if hashlib.sha256(data).hexdigest() != sha:
                raise ValueError("Unexpected download")
            p.write_bytes(data)
        if hashlib.sha256(p.read_bytes()).hexdigest() != sha:
            raise ValueError(f"Unexpected input {p}")
        tracks[i] = audio(p)
    return tracks


def challenge():
    # Shorter, independently sampled cuts from a different speaker as source.
    gen = np.random.default_rng(3184)
    pick = [(1, int(gen.integers(25000, 615000)), int(gen.integers(950, 6200))) for _ in range(48)]
    for j in range(4, 48, 5):
        pick[j] = (2, *pick[j][1:])
    for j in range(2, 48, 11):
        pick[j] = pick[0]
    return pick


def run(folder, tracks, edits):
    tracks[1].tofile(folder / "source.f32")
    cuts, truth, dst = [], [], 0
    for chapter, start, duration in edits:
        clip = tracks[chapter][start*8:(start+duration)*8]
        assert len(clip) == duration*8
        cuts.append(clip)
        truth.append(dict(src=start if chapter == 1 else None, dst=dst, length=duration))
        dst += duration
    (folder / "truth.json").write_text(json.dumps(truth))
    np.concatenate(cuts).tofile(folder / "clean.f32")
    signal = np.concatenate([a * [.45, .73, .91][i % 3] for i, a in enumerate(cuts)])
    noise = np.random.default_rng(2026).normal(0, .0007, len(signal))
    mp3 = folder / "edited.mp3"
    subprocess.run([ff.get_ffmpeg_exe(), "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE),
                    "-ac", "1", "-i", "-", "-c:a", "libmp3lame", "-b:a", "32k", str(mp3)],
                   input=(signal+noise).astype("<f4").tobytes(), check=True)
    audio(mp3).tofile(folder / "noisy.f32")
    subprocess.run(["node", str(Path(__file__).with_name("score.js")), str(folder)], check=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", type=Path, help="dedicated benchmark cache")
    ap.add_argument("--download", action="store_true")
    args = ap.parse_args()
    args.folder.mkdir(parents=True, exist_ok=True)
    tracks = material(args.folder, args.download)
    run(args.folder, tracks, CUTS)
    hard = args.folder / "short"
    hard.mkdir(exist_ok=True)
    run(hard, {1: tracks[2], 2: tracks[1]}, challenge())
