# CutRecall · 剪迹

**Move subtitles through a re-edit.** Give CutRecall the old soundtrack, the new soundtrack and the old SRT. It traces which pieces survived, maps a line to each reuse, and sets aside interrupted sentences for you to hear and repair.

[**Download the offline app (3.3 MB)**](https://github.com/wangjiajie265-svg/CutRecall/releases/download/v0.1.0/CutRecall.html) · [Release](https://github.com/wangjiajie265-svg/CutRecall/releases/latest) · [Phone layout](docs/mobile.png) · [Measurements](#reproducible-test)

![Two connected waveforms for the original and recut of an audiobook, with a segment inspector and subtitle editor](docs/preview.png)

## 快速上手

下载上方单文件，用新版 Edge 或 Chrome 打开。界面为中文。示例包含两段《爱丽丝漫游奇境》的朗读、18 条中文字幕和一段未见过的新声音。音频比对、试听和编辑都在本机完成。

1. 点击色带查看原版和新版位置，点击左下片段试听。播放时可切换「听原版」「听新版」，灰色区域请单独检查。
2. 在「可导出」里看同一句“我要迟到了！”如何被复用。打开「待复核」试听被切断的句子，确认或修改起止时间和文字，再纳入导出。
3. 「导入素材」接受原版音频、新版音频和可选的 UTF-8 SRT。文件仅存在内存中，刷新页面前请导出。SRT 只含完整迁移和手工确认的条目。JSON 还含原始字幕、文件名、剪辑区间、空缺和未使用条目。
4. 新版匹配时长只描述找到来源的时间占比。请在剪辑软件中核对边界、字幕内容和重叠情况。

## A listening test in under a minute

Open the downloaded HTML locally in recent Chrome or Edge. The interface is in Chinese. Click any connecting band, then switch between **听原版** (original) and **听新版** (recut) at the same point in a clip. Space toggles playback outside controls. The striped 6.5-second passage comes from another reader. The watch-pocket line is cut mid-sentence.

Use **导入素材** for your own media. Use **待复核** to listen to partial cues, edit their wording and constrain their timestamps to the surviving clip. **导出结果** saves an SRT or audit JSON. A cue that survives twice can legitimately produce two output entries. Unmatched, partial and unused material is visible in the report.

## How the mapping works

- A local worker downsamples the search problem to 18 spectral bands per 20 ms hop, from mono audio decoded by Web Audio at 8 kHz. Six deterministic 13-bit tables shortlist half-second candidates. Silent frames cannot vote.
- Each query checks similarity and runner-up separation. Consistent offsets form local runs in **edit order**. Their source positions may jump backwards or repeat.
- Phase-coherent audio gets a second pass. Sample-level lag search refines timing, and a local correlation check looks for equal-duration replacements hidden between agreeing anchors.
- Each SRT interval is intersected with all source runs. A boundary tolerance of 40 ms accommodates rounding. Shorter overlaps are ignored. Blank lines and invalid timings are rejected in the editor. No speech recognition or translation service is involved.
- JSON indices are zero-based. Times are in seconds. The `originalCues` array preserves the input. `output`, `review` and `dropped` carry source cue IDs. `mapping.regions` holds start pairs and durations. The score is mean spectral agreement, not a probability. Split runs can have a null vote count.

## Reproducible test

Two public-domain audiobook chapters serve as alternating source and intruder. Both tests reorder, delete and reuse speech. The first edit uses 15 hand-chosen intervals. A second seeded edit switches speakers and samples 48 shorter intervals (0.95 to 6.2 s range). The degraded versions cycle through 0.45, 0.73 and 0.91 gain, add Gaussian noise (standard deviation 0.0007 on unit-scale samples) and round-trip through 32 kbps MP3.

| Test including cut edges | Correct / known probes | Recall | False matches on inserted probes | Best single offset |
|---|---:|---:|---:|---:|
| Longer cuts, PCM | 630 / 630 | 100% | 0 / 118 | 11.75% |
| Longer cuts, degraded | 630 / 630 | 100% | 0 / 118 | 11.75% |
| Short cuts, PCM | 607 / 609 | 99.67% | 0 / 106 | 4.11% |
| Short cuts, degraded | 597 / 609 | 98.03% | 0 / 106 | 4.11% |

Each interval is probed every 250 ms starting 125 ms after its first sample. A correct probe must point to source time within 80 ms. The baseline chooses the best *single* shift with access to ground truth. It illustrates why one subtitle delay breaks after recutting. It is not a comparison against other fingerprinting software. These are two constructed edits of real speech. Probe recall does not measure subtitle accuracy, exact cut boundaries or performance on productions in general.

[Longer edit results](docs/long.json) and [short edit results](docs/short.json) include additional scores away from edit edges. See [bench.py](bench.py) for the edit lists and [score.js](score.js) for the evaluator. The matching engine never receives the edit list.

## Build and test

Python 3.12 and Node 22 suffice for the offline bundle and unit tests.

```sh
python build.py
node --test tests/align.test.js
```

Open `dist/CutRecall.html`. Optional browser test with a Playwright Chromium installation or installed Edge (`--channel msedge`).

```sh
python -m pip install playwright
python -m playwright install chromium
python tests/browser.py
```

Optional benchmark and example regeneration. Use a dedicated cache folder. The download command fetches two checksummed Ogg files. Regenerating the example writes the two PCM files in `demo/`.

```sh
python -m pip install numpy==2.5.5 imageio-ffmpeg==0.8.2
python bench.py build/audio --download
python make_demo.py build/audio
```

## Practical limits

Each input must be 1 second to 15 minutes and at most 80 MiB. SRT input is limited to 2 MiB. Browser codec support varies. WAV and MP3 are good starting points. Monitoring uses 8 kHz mono. Use the original media for final mixing. The workspace is in memory. Export before reloading. Exported files can include private names and dialogue.

Very short edits, long silences, repeated sources, mismatched mixes and hard transitions can produce missed or ambiguous matches. Constant-speed excerpts are expected. Time stretch, pitch changes and drift are outside the design. New dialogue cannot acquire a subtitle from the old timeline. Inspect results before delivery.

## Context and credits

Related tools include [audfprint](https://github.com/dpwe/audfprint) for audio fingerprinting and [ClipSync](https://github.com/Chirag-Galani/clipsync) for clip alignment. This independent implementation focuses on one-to-many subtitle transfer, local listening and human review of interrupted lines.

Code is [MIT licensed](LICENSE). The bundled example uses public-domain LibriVox readings of Lewis Carroll's *Alice's Adventures in Wonderland*, via Wikimedia Commons. [Chapter 1](https://commons.wikimedia.org/wiki/File:Alice%27s_Adventures_in_Wonderland,_chapter_1.ogg) is read by Kristen McQuillin and [Chapter 2](https://commons.wikimedia.org/wiki/File:Alice%27s_Adventures_in_Wonderland,_chapter_2.ogg) by Brad Bush. Excerpts were downsampled, cut and reordered. The Chinese demo cues are short adaptations. No external media or font is fetched by the app.
