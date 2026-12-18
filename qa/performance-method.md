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
