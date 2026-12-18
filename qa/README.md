# Browser smoke test

Uses a throwaway browser context, a loopback-only static server, and ordinary keyboard/DOM input. The test never connects to an editor backend or reads a real person's drafts. No network is required to run if Playwright and a compatible Chromium are already installed.

From the workspace root:

    node qa/browser-smoke.mjs

The harness requires Node 20+ and Playwright with Chromium. Set `PLAYWRIGHT_PATH` to an existing Playwright installation if not available via Node package resolution. Set `CHROME_PATH` to select a local Chromium executable; otherwise Playwright uses its bundled browser. Set `QA_OUTPUT=/path/to/output` to save a JSON report and screenshots of the running app at desktop and phone sizes.

This is a functional smoke test on Chromium, not a physical Android test. The narrow viewport test checks layout and editing, not the operating system's soft keyboard. External request checks are scoped to the tested browser context and user journeys; they do not claim the whole machine was offline.
