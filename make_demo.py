"""Regenerate the bundled 8 kHz PCM example from the two cached Ogg files."""
from pathlib import Path
import sys
import numpy as np
from bench import material

tracks = material(Path(sys.argv[1]))
out = Path(__file__).with_name("demo")
out.mkdir(exist_ok=True)
cuts = [(1, 43000, 57240), (1, 15800, 31700), (2, 160000, 166500),
        (1, 64420, 75880), (1, 54800, 63600), (1, 78900, 93700)]
source = tracks[1][15000*8:94500*8]
edited = np.concatenate([tracks[chapter][a*8:b*8] for chapter, a, b in cuts])
for name, signal in [("source", source), ("recut", edited)]:
    np.rint(np.clip(signal, -1, 1)*32767).astype("<i2").tofile(out / (name+".pcm"))
