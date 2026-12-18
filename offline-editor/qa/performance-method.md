# Editor interaction benchmark

Run against a local exported checkout of this **offline editor**, not the native app. No remote service, user data or file import is involved. Requires Node 20+, Playwright, and a compatible Chromium. The script never needs an external network connection.

    node qa/performance-browser.mjs /path/to/baseline > before.json
    node qa/performance-browser.mjs /path/to/candidate > after.json

If Playwright is installed elsewhere, set PLAYWRIGHT_PATH to the package path. Set CHROME_PATH to use an installed Chrome binary. Use the same browser, host, benchmark script, and CPU conditions for both runs.

- Two deterministic workspaces contain 40 or 160 already-stored drafts. Most files are 1.5/2.8 thousand ASCII characters; the two big drafts in each contain about 32/192 KiB. Two populated versioned snapshots fit within ordinary local storage. There is no simulated quota increase.
- Switch between two small and then two large open drafts through their real tab click handlers. The source text must match the selected file each time. Measure dispatch-to-ready including a forced layout; separately report time through two animation frames (a presentation proxy, not GPU timing). Track retained first-tab DOM nodes and writes to full draft snapshot keys.
- On the active large draft, alternate two literal end-of-file queries and time dispatch until the expected text is displayed, plus the same two animation frames. Each interaction gets 3 warmup iterations and 24 measurements, p50/p95 nearest-rank.
- Reload DCL is a separate metric: saved workspace, no HTTP cache, same warm browser process, 2 warmups and 12 samples. DCL does not imply first paint or a native cold launch.
- Headless Chrome can vary with shared CPU and the 60 Hz frame clock. Small timing changes and tail percentiles are noisy. Test physical target devices before generalizing.

## Recorded run

See [the full measurement matrix](performance-results.json) for p50 and p95. With 160 saved drafts in desktop Chromium 159 on a 2-vCPU Linux VPS, selecting a small draft went from **9.3 to 1.6 ms** median. Switching between two ~192 KiB drafts went from **31.7 to 26.2 ms** (p95: 61.5 to 34.3 ms). The proposed editor retained the same first tab node for all 24 switches and wrote **zero full draft snapshots**, versus 24 rewritten snapshots before.

Finding a filename among 160 drafts took 0.7 ms median (new command, not a speedup over a baseline). In-file end-of-document find was already sub-millisecond. The heavy full-reload DCL was **slower** this run (64.4 to 147.4 ms), and a preceding run of the candidate was faster than baseline. We do **not** claim startup, disk import, native app (not tested), or all-case frame-rate improvements. These are measurements of a standalone local prototype, not a native app.

## Interleaved workspace restore check

The large sequential reload difference above prompted an isolated repeat. Run `node qa/performance-restore.mjs /path/to/baseline /path/to/candidate` (same browser environment options). One Chromium process alternates before/after, after/before, then before/after; each side gets a fresh private context for every observation. Fixtures, 160 tabs, both saved snapshot contents and the selected 192 KiB draft are identical. Measure one first mount of that saved workspace, then a reload. Each block has one discarded warm-up pair and eight retained pairs, for 24 samples per mode per version. No reference to a physical device or native OS app launch is intended.

**The 147.4 ms reload median did not reproduce.** Across 24 pairs, reload DCL went from 58.9 to 62.1 ms (p95: 113.6 to 111.6). First mount of the saved workspace was modestly slower on the candidate: 64.9 to 71.8 ms median; 90.8 to 127.5 ms p95. Local resource availability went from 46.4 to 52.9 ms median on first mount; the remaining time to DCL went from 14.6 to 16.2 ms. These stage summary medians are not additive. Profile initialization separately before making further changes. [Summary and block medians](performance-restore-results.json).
