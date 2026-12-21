#!/usr/bin/env node
/**
 * Regenerates the catalog artwork in media/ from the real built app.
 *
 * - 4 matched Light + Dark desktop pairs at 1600 x 900 (expo, results, simlab, floormap)
 * - 1 bespoke catalog cover at 1440 x 600 (12:5) using the bundled fonts + dark palette
 * - 1 bonus mobile Judge Arena portrait at 780 x 1688 (390 x 844 @2x)
 *
 * Requires `npm run build` first (serves dist/client via `wrangler dev` on 127.0.0.1:8787).
 * If a ShipJam server is already running on that port in Demo Mode it is reused; otherwise the
 * script starts its own and always shuts it down in `finally`. Any console error, page error,
 * failed request or HTTP >= 400 fails the run. Exact PNG dimensions are verified from the file
 * headers after capture.
 *
 * Usage: node scripts/capture-media.mjs [--only=expo,results,simlab,floormap,catalog-cover,mobile-judge]
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MEDIA_DIR = path.join(ROOT, "media");
// Defaults to the same port playwright.config.ts uses; override only to avoid a busy port.
const PORT = Number(process.env.SHIPJAM_MEDIA_PORT ?? 8787);
const BASE = `http://127.0.0.1:${PORT}`;
const FLAGSHIP = "/e/northstar-2026";
const EVENT_NAME = "Northstar Hack 2026";
const DESKTOP = { width: 1600, height: 900 };

const onlyArg = process.argv.find((arg) => arg.startsWith("--only="));
const ONLY = onlyArg
	? new Set(
			onlyArg
				.slice("--only=".length)
				.split(",")
				.map((part) => part.trim())
				.filter(Boolean),
		)
	: null;
const want = (name) => !ONLY || ONLY.has(name);

const EXPECTED = [
	{ file: "expo-light.png", width: 1600, height: 900 },
	{ file: "expo-dark.png", width: 1600, height: 900 },
	{ file: "results-light.png", width: 1600, height: 900 },
	{ file: "results-dark.png", width: 1600, height: 900 },
	{ file: "simlab-light.png", width: 1600, height: 900 },
	{ file: "simlab-dark.png", width: 1600, height: 900 },
	{ file: "floormap-light.png", width: 1600, height: 900 },
	{ file: "floormap-dark.png", width: 1600, height: 900 },
	{ file: "catalog-cover.png", width: 1440, height: 600 },
	{ file: "mobile-judge.png", width: 780, height: 1688 },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, { timeout = 20_000, interval = 100, label = "condition" } = {}) {
	const start = Date.now();
	let lastError;
	while (Date.now() - start < timeout) {
		try {
			if (await predicate()) return;
		} catch (error) {
			lastError = error;
		}
		await sleep(interval);
	}
	throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ""}`);
}

// ---------------------------------------------------------------------------
// Local server (wrangler dev serving dist/client in Demo Mode)
// ---------------------------------------------------------------------------

async function fetchHealth() {
	try {
		const res = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(1500) });
		if (!res.ok) return null;
		const body = await res.json();
		return body && body.service === "shipjam" ? body : null;
	} catch {
		return null;
	}
}

async function stopServer(server) {
	if (!server?.child || server.reused) return;
	const { child } = server;
	if (process.platform === "win32") {
		spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
	} else {
		child.kill("SIGTERM");
		await sleep(800);
		if (child.exitCode === null) child.kill("SIGKILL");
	}
	await sleep(200);
}

async function ensureServer() {
	const existing = await fetchHealth();
	if (existing) {
		if (existing.mode !== "demo") {
			throw new Error(
				`A ShipJam server is already running on ${BASE} in "${existing.mode}" mode. Stop it so the artwork is captured in Demo Mode.`,
			);
		}
		return { child: null, reused: true };
	}
	if (!existsSync(path.join(ROOT, "dist", "client", "index.html"))) {
		throw new Error("dist/client is missing. Run `npm run build` first.");
	}
	const npx = process.platform === "win32" ? "npx.cmd" : "npx";
	const child = spawn(npx, ["wrangler", "dev", "--port", String(PORT), "--ip", "127.0.0.1"], {
		cwd: ROOT,
		stdio: ["ignore", "ignore", "pipe"],
		windowsHide: true,
		// Windows cannot spawn .cmd shims (npx.cmd) directly; the shell resolves it.
		shell: process.platform === "win32",
	});
	let stderr = "";
	let exitCode = null;
	child.stderr.on("data", (chunk) => {
		stderr = `${stderr}${String(chunk)}`.slice(-4000);
	});
	child.on("exit", (code) => {
		exitCode = code ?? -1;
	});
	const start = Date.now();
	while (Date.now() - start < 120_000) {
		if (exitCode !== null) {
			throw new Error(`wrangler dev exited early (code ${exitCode}).\n${stderr}`);
		}
		const health = await fetchHealth();
		if (health) {
			if (health.mode !== "demo") {
				await stopServer({ child, reused: false });
				throw new Error("Local ShipJam server is not in Demo Mode.");
			}
			return { child, reused: false };
		}
		await sleep(400);
	}
	await stopServer({ child, reused: false });
	throw new Error(`Timed out waiting for ${BASE}/api/health.\n${stderr}`);
}

// ---------------------------------------------------------------------------
// Browser helpers
// ---------------------------------------------------------------------------

async function newContext(browser, options) {
	const context = await browser.newContext({
		viewport: { width: options.width, height: options.height },
		screen: { width: options.width, height: options.height },
		deviceScaleFactor: options.deviceScaleFactor ?? 1,
		isMobile: options.isMobile ?? false,
		hasTouch: options.hasTouch ?? false,
		colorScheme: options.theme,
		reducedMotion: "reduce",
		locale: "en-US",
		timezoneId: "UTC",
	});
	// Persist the explicit theme before the app boots (index.html defaults to light).
	await context.addInitScript((theme) => {
		try {
			window.localStorage.setItem("shipjam_theme", theme);
		} catch {
			/* storage unavailable */
		}
	}, options.theme);
	return context;
}

function trackPage(page, errors, label) {
	page.on("console", (msg) => {
		if (msg.type() === "error") errors.push(`[${label}] console.error: ${msg.text()}`);
	});
	page.on("pageerror", (error) => errors.push(`[${label}] pageerror: ${error.message}`));
	page.on("requestfailed", (request) => {
		const failure = request.failure();
		if (failure && !failure.errorText.includes("ERR_ABORTED")) {
			errors.push(
				`[${label}] request failed: ${request.method()} ${request.url()} (${failure.errorText})`,
			);
		}
	});
	page.on("response", (response) => {
		if (response.status() >= 400) {
			errors.push(`[${label}] HTTP ${response.status()}: ${response.url()}`);
		}
	});
	return page;
}

async function openPage(context, errors, label) {
	return trackPage(await context.newPage(), errors, label);
}

async function goto(page, route) {
	await page.goto(`${BASE}${route}`, { waitUntil: "load" });
}

async function settle(page) {
	await page.evaluate(async () => {
		await document.fonts.ready;
		await new Promise((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined))),
		);
	});
}

async function switchRole(page, role) {
	const switcher = page.getByRole("group", { name: "Demo role switcher" });
	await switcher.waitFor({ state: "visible" });
	const button = switcher.getByRole("button", { name: role, exact: true });
	await button.click();
	await waitFor(async () => (await button.getAttribute("aria-pressed")) === "true", {
		label: `demo role "${role}"`,
	});
}

/**
 * Saves a PNG for the current viewport. Right before the shot the live indicator is refreshed
 * (click = checkNow) so both themes show the identical "Live · just now" label; if a 1 s tick
 * changes it while the screenshot is being taken the shot is retaken.
 */
async function snap(page, fileName, errors) {
	const file = path.join(MEDIA_DIR, fileName);
	const livePill = page.getByRole("button", { name: /updates now$/ });
	for (let attempt = 1; attempt <= 5; attempt++) {
		const pill = (await livePill.count()) > 0 ? livePill.first() : null;
		const hasPill = pill ? await pill.isVisible() : false;
		if (pill && hasPill) {
			await pill.click();
			await waitFor(async () => (await pill.innerText()).includes("just now"), {
				timeout: 4000,
				label: `${fileName}: live indicator to show "just now"`,
			});
		}
		await settle(page);
		const buffer = await page.screenshot({ type: "png" });
		if (pill && hasPill) {
			const text = await pill.innerText().catch(() => "");
			if (!text.includes("just now")) continue;
		}
		writeFileSync(file, buffer);
		return file;
	}
	errors.push(`[${fileName}] could not freeze the live indicator at "just now"`);
	return file;
}

/**
 * Waits for transient toast messages (e.g. "Viewing as Organizer …") to expire. Toasts can be
 * pushed asynchronously right after a role switch, so give them a moment to appear before
 * waiting for the toast region to detach, and confirm it stays gone.
 */
async function waitForToastsToClear(page) {
	// `.fixed` distinguishes the floating toast region from inline role="status" notices
	// such as the "Organizer preview" banner on the Results page.
	const toasts = page.locator('div[role="status"].fixed');
	await sleep(450);
	for (let round = 0; round < 3; round++) {
		if ((await toasts.count()) === 0) {
			await sleep(200);
			if ((await toasts.count()) === 0) return;
		}
		await toasts.waitFor({ state: "detached", timeout: 9000 }).catch(() => {});
		await sleep(150);
	}
}

function assertNoOverflow(page, label) {
	return page
		.evaluate(() => ({
			doc: document.documentElement.scrollWidth,
			client: document.documentElement.clientWidth,
		}))
		.then(({ doc, client }) => {
			if (doc > client + 1) throw new Error(`${label}: horizontal overflow (${doc} > ${client})`);
		});
}

// ---------------------------------------------------------------------------
// View captures (one fresh tab per view → fresh demo state per tab)
// ---------------------------------------------------------------------------

async function captureExpo(browser, theme, errors) {
	const context = await newContext(browser, { ...DESKTOP, theme });
	try {
		const page = await openPage(context, errors, `expo-${theme}`);
		await goto(page, FLAGSHIP);
		await page.getByRole("heading", { level: 1, name: EVENT_NAME }).waitFor();
		await page.getByRole("link", { name: "Roommate Roulette", exact: true }).waitFor();

		// Deterministic bookmarks: two overlaid bookmark ribbons + "Saved 2" pill.
		for (const title of ["Roommate Roulette", "Moodboard FM"]) {
			const add = page.getByRole("button", { name: `Bookmark ${title}`, exact: true });
			if ((await add.count()) > 0) {
				await add.first().click();
			}
			const remove = page.getByRole("button", {
				name: `Remove bookmark from ${title}`,
				exact: true,
			});
			await waitFor(async () => (await remove.first().getAttribute("aria-pressed")) === "true", {
				label: `bookmark on ${title}`,
			});
		}
		await page
			.getByRole("button", { name: /Saved\s*2/ })
			.first()
			.waitFor();
		// Let the bookmark toast expire so both themes show the same calm state.
		await waitForToastsToClear(page);
		await assertNoOverflow(page, `expo-${theme}`);
		await snap(page, `expo-${theme}.png`, errors);
	} finally {
		await context.close();
	}
}

async function captureResults(browser, theme, errors) {
	const context = await newContext(browser, { ...DESKTOP, theme });
	try {
		const page = await openPage(context, errors, `results-${theme}`);
		await goto(page, `${FLAGSHIP}/results`);
		await page.getByText("Results are hidden while judging is live").waitFor();
		await page.getByRole("button", { name: "Switch to Organizer", exact: true }).click();
		await page.getByRole("heading", { level: 1, name: "Results & confidence intervals" }).waitFor();
		await page
			.getByText(/Organizer preview/i)
			.first()
			.waitFor();
		const chart = page.getByRole("region", { name: "Confidence interval chart" });
		await chart.waitFor();
		await chart.locator("li svg circle").first().waitFor();
		await page.waitForFunction(
			() =>
				document.querySelectorAll('section[aria-label="Confidence interval chart"] li svg circle')
					.length >= 16,
			undefined,
			{ timeout: 15_000 },
		);
		await chart.getByText("Locked", { exact: true }).first().waitFor();
		// Let the "Viewing as Organizer" toast expire so it does not cover the chart footer.
		await waitForToastsToClear(page);
		await assertNoOverflow(page, `results-${theme}`);
		await snap(page, `results-${theme}.png`, errors);
	} finally {
		await context.close();
	}
}

async function captureSimLab(browser, theme, errors) {
	const context = await newContext(browser, { ...DESKTOP, theme });
	try {
		const page = await openPage(context, errors, `simlab-${theme}`);
		await goto(page, `${FLAGSHIP}/lab`);
		await page.getByRole("heading", { level: 1, name: "Why pairwise beats star averages" }).waitFor();
		await page.getByText("Harsh Judges preset", { exact: true }).waitFor();
		await page
			.getByText(/Completed in \d+ ms/)
			.first()
			.waitFor();
		await page.getByRole("img", { name: /^Spearman Rank convergence: Bradley-Terry/ }).waitFor();
		await page.getByText("20261207", { exact: true }).waitFor();
		await waitFor(
			async () =>
				/^\+\d/.test((await page.locator('p.truncate:has-text("Spearman") + p').innerText()).trim()),
			{ label: "positive Spearman Δ tile" },
		);
		await waitFor(
			async () =>
				/^\+\d+ pts$/.test((await page.locator('p.truncate:has-text("Top-3") + p').innerText()).trim()),
			{ label: "positive Top-3 Δ tile" },
		);
		await assertNoOverflow(page, `simlab-${theme}`);
		await snap(page, `simlab-${theme}.png`, errors);
	} finally {
		await context.close();
	}
}

async function captureFloorMap(browser, theme, errors) {
	const context = await newContext(browser, { ...DESKTOP, theme });
	try {
		const page = await openPage(context, errors, `floormap-${theme}`);
		await goto(page, `${FLAGSHIP}/map`);
		await page.getByRole("heading", { level: 1, name: "Expo Floor Map" }).waitFor();
		const pin = page.locator('g[role="button"][aria-label^="Table B1:"]').first();
		await pin.waitFor();
		await pin.click();
		await page.locator('g[role="button"][aria-label^="Table B1:"][aria-pressed="true"]').waitFor();
		await page.getByRole("heading", { level: 2, name: "Bus Bench Bulletin", exact: true }).waitFor();
		await assertNoOverflow(page, `floormap-${theme}`);
		await snap(page, `floormap-${theme}.png`, errors);
	} finally {
		await context.close();
	}
}

async function captureMobileJudge(browser, errors) {
	const context = await newContext(browser, {
		width: 390,
		height: 844,
		deviceScaleFactor: 2,
		isMobile: true,
		hasTouch: true,
		theme: "dark",
	});
	try {
		const page = await openPage(context, errors, "mobile-judge");
		await goto(page, `${FLAGSHIP}/judge`);
		await page.getByRole("heading", { level: 1, name: EVENT_NAME }).waitFor();
		await switchRole(page, "Judge");
		await page.getByRole("button", { name: /^Prefer A$/ }).waitFor();
		// Let the "Viewing as Judge" toast expire so it does not sit over the comparison card.
		await waitForToastsToClear(page);
		await assertNoOverflow(page, "mobile-judge");
		await snap(page, "mobile-judge.png", errors);
	} finally {
		await context.close();
	}
}

// ---------------------------------------------------------------------------
// Catalog cover (1440 x 600) — real in-app fonts, dark palette, framed previews
// ---------------------------------------------------------------------------

const COVER_CSS = `
#root { display: none !important; }
html, body { margin: 0 !important; padding: 0 !important; background: #111210 !important; overflow: hidden !important; }
#catalog-cover {
	position: fixed; inset: 0; width: 1440px; height: 600px; overflow: hidden; box-sizing: border-box;
	display: flex; align-items: center; gap: 36px; padding: 0 84px;
	color: #f2f0ea; font-family: "Inter Variable", "Inter", sans-serif;
	background:
		radial-gradient(760px 460px at 86% 16%, rgba(240, 100, 65, 0.26), transparent 72%),
		radial-gradient(640px 420px at 2% 106%, rgba(240, 100, 65, 0.12), transparent 72%),
		linear-gradient(rgba(242, 240, 234, 0.04) 1px, transparent 1px) 0 0 / 48px 48px,
		linear-gradient(90deg, rgba(242, 240, 234, 0.04) 1px, transparent 1px) 0 0 / 48px 48px,
		#111210;
}
#catalog-cover * { box-sizing: border-box; }
.cc-left { flex: 0 0 668px; display: flex; flex-direction: column; gap: 20px; position: relative; z-index: 4; }
.cc-brand { display: flex; align-items: center; gap: 12px; font-family: "JetBrains Mono Variable", monospace; font-size: 13px; font-weight: 600; letter-spacing: 0.18em; text-transform: uppercase; color: #f06441; }
.cc-title { margin: 0; font-family: "Space Grotesk Variable", "Space Grotesk", sans-serif; font-weight: 700; font-size: 152px; line-height: 0.9; letter-spacing: -0.045em; color: #f2f0ea; white-space: nowrap; }
.cc-title .cc-accent { color: #f06441; }
.cc-tagline { margin: 4px 0 0; font-size: 23px; line-height: 1.3; font-weight: 500; letter-spacing: -0.01em; color: #d9d5cc; white-space: nowrap; }
.cc-tagline strong { color: #f2f0ea; font-weight: 600; }
.cc-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; max-width: 620px; }
.cc-chip { display: inline-flex; align-items: center; gap: 7px; padding: 6px 11px; border-radius: 999px; border: 1px solid rgba(240, 100, 65, 0.42); background: rgba(240, 100, 65, 0.10); color: #f6a58e; font-family: "JetBrains Mono Variable", monospace; font-size: 12.5px; font-weight: 500; letter-spacing: 0.01em; white-space: nowrap; }
.cc-chip i { width: 6px; height: 6px; border-radius: 999px; background: #f06441; display: inline-block; }
.cc-proof { display: flex; align-items: center; gap: 14px; margin-top: 2px; font-family: "JetBrains Mono Variable", monospace; font-size: 12px; color: #a7a49b; letter-spacing: 0.02em; }
.cc-proof span { display: inline-flex; align-items: center; gap: 6px; }
.cc-proof b { color: #46c386; font-weight: 600; }
.cc-right { position: relative; flex: 1 1 auto; height: 440px; }
.cc-frame { position: absolute; border-radius: 14px; overflow: hidden; border: 1px solid rgba(242, 240, 234, 0.18); background: #191b18; box-shadow: 0 34px 70px rgba(0, 0, 0, 0.62), 0 6px 18px rgba(0, 0, 0, 0.45); }
.cc-frame img { display: block; width: 100%; height: auto; }
.cc-frame-expo { left: 0; top: 168px; width: 398px; transform: rotate(-3.2deg); z-index: 1; }
.cc-frame-results { right: 0; top: -6px; width: 506px; transform: rotate(2.4deg); z-index: 2; }
.cc-label { position: absolute; z-index: 3; display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px; background: #111210; border: 1px solid rgba(242, 240, 234, 0.2); font-family: "JetBrains Mono Variable", monospace; font-size: 11.5px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: #f2f0ea; box-shadow: 0 10px 24px rgba(0, 0, 0, 0.5); white-space: nowrap; }
.cc-label i { width: 6px; height: 6px; border-radius: 999px; display: inline-block; }
.cc-label-results { right: 26px; top: -28px; transform: rotate(2.4deg); }
.cc-label-expo { left: 30px; top: 404px; transform: rotate(-3.2deg); }
`;

function coverHtml(resultsDataUri, expoDataUri) {
	return `
<div id="catalog-cover">
	<div class="cc-left">
		<div class="cc-brand">
			<svg width="40" height="40" viewBox="0 0 24 24" aria-hidden="true">
				<rect x="1" y="1" width="22" height="22" rx="6" fill="#f06441" />
				<path d="M6.2 17 L12 5.6 17.8 17 Z" fill="#111210" />
				<circle cx="12" cy="13.6" r="1.7" fill="#f06441" />
			</svg>
			<span>Open-source hackathon platform</span>
		</div>
		<h1 class="cc-title">Ship<span class="cc-accent">Jam</span></h1>
		<p class="cc-tagline"><strong>Hackathon &amp; Demo-Day Platform</strong> · Pairwise Judging</p>
		<div class="cc-chips">
			<span class="cc-chip"><i></i>Bradley–Terry 95% CI</span>
			<span class="cc-chip"><i></i>COI-safe matchmaking</span>
			<span class="cc-chip"><i></i>Zero-key Demo Mode</span>
			<span class="cc-chip"><i></i>Cloudflare Worker + D1</span>
		</div>
	</div>
	<div class="cc-right">
		<div class="cc-frame cc-frame-expo"><img src="${expoDataUri}" alt="" /></div>
		<div class="cc-frame cc-frame-results"><img src="${resultsDataUri}" alt="" /></div>
		<div class="cc-label cc-label-expo"><i style="background:#46c386"></i>Expo gallery</div>
		<div class="cc-label cc-label-results"><i style="background:#f06441"></i>95% CI leaderboard</div>
	</div>
</div>`;
}

async function captureCatalogCover(browser, errors) {
	const resultsFile = path.join(MEDIA_DIR, "results-dark.png");
	const expoFile = path.join(MEDIA_DIR, "expo-dark.png");
	for (const file of [resultsFile, expoFile]) {
		if (!existsSync(file)) {
			throw new Error(`Missing ${path.basename(file)} — capture the desktop pairs first.`);
		}
	}
	const toDataUri = (file) => `data:image/png;base64,${readFileSync(file).toString("base64")}`;
	const context = await newContext(browser, { width: 1440, height: 600, theme: "dark" });
	try {
		const page = await openPage(context, errors, "catalog-cover");
		await goto(page, FLAGSHIP);
		await page.getByRole("heading", { level: 1, name: EVENT_NAME }).waitFor();

		// Build the artwork on the same origin so the app's bundled fonts + CSS are available.
		await page.evaluate(
			({ css, html }) => {
				const style = document.createElement("style");
				style.textContent = css;
				document.head.appendChild(style);
				const host = document.createElement("div");
				host.innerHTML = html;
				document.body.appendChild(host.firstElementChild);
				document.documentElement.dataset.theme = "dark";
				document.documentElement.style.colorScheme = "dark";
			},
			{ css: COVER_CSS, html: coverHtml(toDataUri(resultsFile), toDataUri(expoFile)) },
		);

		// Make sure the three bundled families are loaded at the weights the cover uses.
		await page.evaluate(async () => {
			await Promise.all([
				document.fonts.load('700 152px "Space Grotesk Variable"', "ShipJam"),
				document.fonts.load('500 23px "Inter Variable"', "Hackathon & Demo-Day Platform"),
				document.fonts.load('600 13px "JetBrains Mono Variable"', "Bradley–Terry 95% CI"),
			]);
			await document.fonts.ready;
		});

		const layout = await page.evaluate(() => {
			const root = document.getElementById("catalog-cover");
			if (!root) return { missing: true };
			const rect = (selector) => {
				const el = root.querySelector(selector);
				if (!el) return null;
				const r = el.getBoundingClientRect();
				return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
			};
			const images = Array.from(root.querySelectorAll("img")).map((img) => ({
				complete: img.complete,
				width: img.naturalWidth,
			}));
			const fonts = [
				'700 152px "Space Grotesk Variable"',
				'500 23px "Inter Variable"',
				'600 13px "JetBrains Mono Variable"',
			].map((font) => ({ font, ok: document.fonts.check(font) }));
			return {
				images,
				fonts,
				title: rect(".cc-title"),
				tagline: rect(".cc-tagline"),
				chips: rect(".cc-chips"),
				expo: rect(".cc-frame-expo"),
				results: rect(".cc-frame-results"),
				labelExpo: rect(".cc-label-expo"),
				labelResults: rect(".cc-label-results"),
			};
		});
		if (layout.missing) throw new Error("Catalog cover markup was not injected.");
		for (const img of layout.images) {
			if (!img.complete || img.width === 0)
				throw new Error("Catalog cover preview image failed to load.");
		}
		for (const font of layout.fonts) {
			if (!font.ok) throw new Error(`Catalog cover font not loaded: ${font.font}`);
		}
		// Everything important must sit inside the central safe band (wide catalog crops trim edges).
		for (const key of ["title", "tagline", "chips", "expo", "results", "labelExpo", "labelResults"]) {
			const box = layout[key];
			if (!box) throw new Error(`Catalog cover element missing: ${key}`);
			if (box.left < 40 || box.right > 1400 || box.top < 24 || box.bottom > 576) {
				throw new Error(`Catalog cover ${key} leaves the safe area: ${JSON.stringify(box)}`);
			}
		}
		await settle(page);
		await page.screenshot({ path: path.join(MEDIA_DIR, "catalog-cover.png"), type: "png" });
	} finally {
		await context.close();
	}
}

// ---------------------------------------------------------------------------
// Dimension verification + report
// ---------------------------------------------------------------------------

function readPngSize(file) {
	const buffer = readFileSync(file);
	const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
	for (let i = 0; i < signature.length; i++) {
		if (buffer[i] !== signature[i]) throw new Error(`${file} is not a PNG file.`);
	}
	return {
		width: buffer.readUInt32BE(16),
		height: buffer.readUInt32BE(20),
		bytes: buffer.length,
	};
}

function verifyAndReport() {
	const failures = [];
	const rows = [];
	for (const expected of EXPECTED) {
		const file = path.join(MEDIA_DIR, expected.file);
		if (!existsSync(file)) {
			if (want(expected.file.replace(/-[a-z]+\.png$/, "")) || !ONLY) {
				failures.push(`${expected.file}: missing`);
			}
			continue;
		}
		const { width, height, bytes } = readPngSize(file);
		const kb = `${(bytes / 1024).toFixed(1)} KB`;
		rows.push(
			`media/${expected.file.padEnd(20)} ${String(width).padStart(4)} x ${String(height).padEnd(4)}  ${kb.padStart(10)}`,
		);
		if (width !== expected.width || height !== expected.height) {
			failures.push(
				`${expected.file}: expected ${expected.width} x ${expected.height}, got ${width} x ${height}`,
			);
		}
	}
	// Matched pairs must be byte-for-byte the same dimensions.
	for (const base of ["expo", "results", "simlab", "floormap"]) {
		const light = path.join(MEDIA_DIR, `${base}-light.png`);
		const dark = path.join(MEDIA_DIR, `${base}-dark.png`);
		if (existsSync(light) && existsSync(dark)) {
			const a = readPngSize(light);
			const b = readPngSize(dark);
			if (a.width !== b.width || a.height !== b.height) {
				failures.push(`${base}: light and dark captures have different dimensions`);
			}
		}
	}
	console.log("\nCatalog artwork in media/");
	console.log("------------------------------------------------------------");
	for (const row of rows) console.log(row);
	console.log("------------------------------------------------------------");
	if (failures.length > 0) {
		console.error("MEDIA CHECKS FAILED:");
		for (const failure of failures) console.error(`  - ${failure}`);
		return false;
	}
	console.log(`All ${rows.length} image(s) verified.`);
	return true;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
	mkdirSync(MEDIA_DIR, { recursive: true });
	const server = await ensureServer();
	const errors = [];
	let browser;
	let fatal = null;
	try {
		browser = await chromium.launch();
		if (want("expo")) {
			for (const theme of ["dark", "light"]) await captureExpo(browser, theme, errors);
		}
		if (want("results")) {
			for (const theme of ["dark", "light"]) await captureResults(browser, theme, errors);
		}
		if (want("simlab")) {
			for (const theme of ["dark", "light"]) await captureSimLab(browser, theme, errors);
		}
		if (want("floormap")) {
			for (const theme of ["dark", "light"]) await captureFloorMap(browser, theme, errors);
		}
		if (want("catalog-cover")) await captureCatalogCover(browser, errors);
		if (want("mobile-judge")) await captureMobileJudge(browser, errors);
	} catch (error) {
		fatal = error;
	} finally {
		if (browser) await browser.close().catch(() => {});
		await stopServer(server);
	}

	if (errors.length > 0) {
		console.error("Browser errors captured during media capture:");
		for (const error of errors) console.error(`  - ${error}`);
	}
	if (fatal) {
		console.error(`\nMedia capture failed: ${fatal.message}`);
		process.exitCode = 1;
		return;
	}
	const ok = verifyAndReport();
	if (errors.length > 0 || !ok) process.exitCode = 1;
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
