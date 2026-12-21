import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright E2E against the production build served by `wrangler dev`
 * (Demo mode: no D1 binding in wrangler.jsonc, so the SPA uses DemoLocalAdapter).
 * Artifacts go to `test-results/artifacts` so the curated verification
 * screenshots in `test-results/verify/` are never wiped between runs.
 */
const PORT = 8787;
const baseURL = `http://127.0.0.1:${PORT}`;
// Windows needs the npx.cmd shim when spawned without a shell; CI (Linux) uses npx.
const npx = process.platform === "win32" ? "npx.cmd" : "npx";

export default defineConfig({
	testDir: "tests/e2e",
	outputDir: "test-results/artifacts",
	timeout: 60_000,
	expect: { timeout: 10_000 },
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI
		? [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]]
		: [["list"]],
	use: {
		baseURL,
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
	},
	projects: [
		{
			name: "chromium",
			use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
		},
	],
	webServer: {
		command: `${npx} wrangler dev --port ${PORT} --ip 127.0.0.1`,
		url: `${baseURL}/api/health`,
		reuseExistingServer: !process.env.CI,
		timeout: 120_000,
		stdout: "ignore",
		stderr: "pipe",
	},
});
