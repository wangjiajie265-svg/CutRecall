"""Optional offline end-to-end smoke test. Requires playwright and a browser."""
import argparse
import json
from pathlib import Path
import tempfile
import wave

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("html", type=Path, nargs="?", default=root / "dist/CutRecall.html")
parser.add_argument("--channel", default="chromium")
parser.add_argument("--screens", type=Path)
args = parser.parse_args()


def save(page, selector):
    page.click("#save")
    with page.expect_download() as event:
        page.click(selector)
    return Path(event.value.path()).read_text(encoding="utf-8-sig")


with tempfile.TemporaryDirectory() as folder, sync_playwright() as p:
    tmp = Path(folder)
    for name in ("source", "recut"):
        with wave.open(str(tmp / f"{name}.wav"), "wb") as out:
            out.setparams((1, 2, 8000, 0, "NONE", "NONE"))
            out.writeframes((root / "demo" / (name + ".pcm")).read_bytes())
    browser = p.chromium.launch(channel=args.channel, headless=True)
    page = browser.new_page(viewport={"width": 1320, "height": 880}, offline=True)
    page.set_default_timeout(5000)
    errors, network = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: network.append(r.url) if r.url.startswith("http") else None)
    page.goto(args.html.resolve().as_uri())
    page.locator("#ready", has_text="16").wait_for()
    if args.screens:
        args.screens.mkdir(exist_ok=True, parents=True)
        page.screenshot(path=args.screens / "preview.png", full_page=True)
    assert save(page, "#srt").count(" --> ") == 16
    page.click("#play")
    page.wait_for_timeout(320)
    assert float(page.input_value("#scrub")) > 5
    page.click("#src")
    assert "00:28" in page.inner_text("#clock")
    page.click("#play")
    page.click("#pending")
    page.locator("#captions .row").first.click()
    page.fill("#to", "55")
    page.click("#editor [type=submit]")
    assert page.inner_text("#errorEdit")
    page.fill("#to", "47.9")
    page.fill("#text", "Checked <tag> & text")
    page.click("#hear")
    page.click("#editor [type=submit]")
    assert page.inner_text("#ready") == "17"
    report = json.loads(save(page, "#json"))
    assert any(r.get("confirmed") for r in report["output"])
    assert not report["review"] and len(report["dropped"]) == 2
    srt = save(page, "#srt")
    assert "Checked <tag> & text" in srt and srt.count(" --> ") == 17
    page.click("#open")
    for selector, filename in [("#original", "source.wav"), ("#target", "recut.wav")]:
        page.set_input_files(selector, tmp / filename)
    page.set_input_files("#subtitle", {"name": "bad.srt", "mimeType": "text/plain", "buffer": b"bad"})
    page.click("#files [type=submit]")
    page.wait_for_selector("#files [type=submit]:enabled")
    assert page.inner_text("#error") and page.inner_text("#ready") == "17"
    page.set_input_files("#subtitle", root / "demo/cues.srt")
    page.click("#files [type=submit]")
    page.wait_for_selector("#importer", state="hidden")
    assert page.inner_text("#name") == "recut" and page.inner_text("#ready") == "16"
    assert page.inner_text("#count") == "5"
    page.locator("#clips .row").nth(2).click()
    assert page.is_disabled("#src")
    page.once("dialog", lambda d: d.accept())
    page.click("#demo")
    page.wait_for_selector("#sample")
    for width in [930, 768, 670, 540, 390, 375, 320]:
        page.set_viewport_size({"width": width, "height": 840})
        assert page.evaluate("document.documentElement.scrollWidth") == width
        if width == 390 and args.screens:
            page.screenshot(path=args.screens / "mobile.png", full_page=True)
    assert not errors and not network, (errors, network)
    browser.close()
    print("PASS: playback, manual review, SRT/JSON, invalid import, WAV reimport, responsive layout, offline")
