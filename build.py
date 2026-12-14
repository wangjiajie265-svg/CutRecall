"""Bundle the application. No third-party build or runtime dependencies."""
import base64
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent


def web(name):
    return (ROOT / "web" / name).read_text(encoding="utf-8")


def audio(name):
    return base64.b64encode((ROOT / "demo" / name).read_bytes()).decode("ascii")


def build(path):
    demo = {"a": audio("source.pcm"), "b": audio("recut.pcm"),
            "cues": (ROOT / "demo/cues.srt").read_text(encoding="utf-8")}
    html = web("index.html")
    for key, value in {"STYLE": web("design.css"), "ENGINE": web("align.js"),
                       "APP": web("map.js") + "\n" + web("app.js"),
                       "BUNDLE": json.dumps(demo, ensure_ascii=False).replace("<", "\\u003c")}.items():
        marker = "/* " + key + " */"
        assert html.count(marker) == 1
        html = html.replace(marker, value)
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(html, encoding="utf-8", newline="\n")
    print(path, path.stat().st_size)


if __name__ == "__main__":
    build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist/CutRecall.html")
