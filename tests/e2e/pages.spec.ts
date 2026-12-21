import { expect, test } from "@playwright/test";
import {
	capture,
	expectCleanErrors,
	expectNoHorizontalOverflow,
	FLAGSHIP,
	switchRole,
	trackErrors,
} from "./helpers";

test("sim lab: default Harsh Judges run shows the Spearman chart, positive deltas and full seed", async ({
	page,
}) => {
	const errors = trackErrors(page);
	await page.goto(`${FLAGSHIP}/lab`);
	await expect(
		page.getByRole("heading", { level: 1, name: "Why pairwise beats star averages" }),
	).toBeVisible();

	await expect(page.getByRole("button", { name: "Harsh Judges", exact: true })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(page.getByText("Harsh Judges preset", { exact: true })).toBeVisible();
	await expect(page.getByText(/Completed in/)).toBeVisible();

	// Default chart metric is Spearman, with a positive BT advantage on the two headline metrics.
	await expect(page.getByRole("button", { name: "Spearman Rank", exact: true })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(
		page.getByRole("img", { name: /^Spearman Rank convergence: Bradley-Terry/ }),
	).toBeVisible();
	await expect(page.locator('p.truncate:has-text("Spearman") + p')).toHaveText(/^\+\d/);
	await expect(page.locator('p.truncate:has-text("Top-3") + p')).toHaveText(/^\+\d+ pts$/);
	await expect(
		page.getByRole("heading", { name: "Rank reconstruction: truth vs methods" }),
	).toBeVisible();

	// SEED block: full value rendered and not clipped inside its card.
	const seed = page.getByText("20261207", { exact: true });
	await expect(seed).toBeVisible();
	const seedFit = await seed.evaluate((el) => {
		const card = el.parentElement;
		const box = el.getBoundingClientRect();
		const cardBox = card?.getBoundingClientRect();
		return {
			scrollWidth: el.scrollWidth,
			clientWidth: el.clientWidth,
			text: el.textContent ?? "",
			right: box.right,
			cardRight: cardBox?.right ?? Number.POSITIVE_INFINITY,
		};
	});
	expect(seedFit.text).toBe("20261207");
	expect(seedFit.scrollWidth, "seed text must not be horizontally clipped").toBeLessThanOrEqual(
		seedFit.clientWidth + 1,
	);
	expect(seedFit.right).toBeLessThanOrEqual(seedFit.cardRight + 1);

	await expectNoHorizontalOverflow(page, "sim lab");
	await capture(page, "sim-lab.png");
	expectCleanErrors(errors);
});

test("floor map: no zone label intersects a pin; organizer Edit layout state works", async ({
	page,
}) => {
	const errors = trackErrors(page);
	await page.goto(`${FLAGSHIP}/map`);
	await expect(page.getByRole("heading", { level: 1, name: "Expo Floor Map" })).toBeVisible();

	const canvas = page
		.locator("svg")
		.filter({ has: page.locator('g[role="button"]') })
		.first();
	await expect(canvas).toBeVisible();
	await expect(canvas.locator('g[role="button"]')).toHaveCount(16);

	const geometry = await canvas.evaluate((root) => {
		const svg = root as SVGSVGElement;
		const pins = Array.from(svg.querySelectorAll('g[role="button"]'));
		const labels = Array.from(svg.querySelectorAll("text")).filter(
			(t) => !t.closest('g[role="button"]') && !t.closest("g[transform]"),
		);
		const intersects = (a: DOMRect, b: DOMRect) =>
			a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
		const hits: string[] = [];
		for (const label of labels) {
			const zoneRect = label.parentElement?.querySelector("rect")?.getBoundingClientRect();
			const labelRect = label.getBoundingClientRect();
			if (!zoneRect) continue;
			// Keep the label inside its own zone too (it used to sit under the pins).
			if (labelRect.left < zoneRect.left - 1 || labelRect.right > zoneRect.right + 1) {
				hits.push(`outside zone: ${label.textContent ?? ""}`);
			}
			if (labelRect.top < zoneRect.top - 1 || labelRect.bottom > zoneRect.bottom + 1) {
				hits.push(`outside zone: ${label.textContent ?? ""}`);
			}
			for (const pin of pins) {
				if (intersects(labelRect, pin.getBoundingClientRect())) {
					hits.push(`${label.textContent ?? ""} x ${pin.getAttribute("aria-label") ?? ""}`);
				}
			}
		}
		return {
			labels: labels.map((l) => (l.textContent ?? "").trim()),
			hits,
		};
	});
	expect(geometry.labels).toEqual(
		expect.arrayContaining([
			"Stage",
			"Check-In Desk",
			"Snack Bar",
			"AI & Agents Aisle",
			"Civic & Campus Aisle",
			"Dev Tools Aisle",
			"Creative Tech Aisle",
		]),
	);
	expect(geometry.hits, "zone labels overlapping pins or leaving their zone").toEqual([]);

	// Public visitors get no layout controls.
	await expect(page.getByRole("button", { name: "Edit layout" })).toHaveCount(0);
	await capture(page, "floor-map.png");
	await expectNoHorizontalOverflow(page, "floor map");

	// Organizers can toggle edit layout on and off.
	await switchRole(page, "Organizer");
	const editButton = page.getByRole("button", { name: "Edit layout", exact: true });
	await expect(editButton).toBeVisible();
	await expect(editButton).toHaveAttribute("aria-pressed", "false");
	await expect(page.getByRole("button", { name: "By Coverage", exact: true })).toBeVisible();
	const firstPin = canvas.locator('g[role="button"]').first();
	await expect(firstPin).not.toHaveAttribute("aria-label", /Drag or use arrow keys/);

	await editButton.click();
	await expect(editButton).toHaveAttribute("aria-pressed", "true");
	await expect(firstPin).toHaveAttribute("aria-label", /Drag or use arrow keys to move\./);
	await expect(
		page.getByText("Drag a pin, or focus one and use arrow keys to nudge by 20."),
	).toBeVisible();

	await editButton.click();
	await expect(editButton).toHaveAttribute("aria-pressed", "false");
	await expect(firstPin).not.toHaveAttribute("aria-label", /Drag or use arrow keys/);
	expectCleanErrors(errors);
});

test("print center: tabs switch, print media hides chrome and paints a white page", async ({
	page,
}) => {
	const errors = trackErrors(page);
	await page.emulateMedia({ colorScheme: "dark" });
	await page.goto(`${FLAGSHIP}/print`);
	await expect(page.getByRole("heading", { level: 1, name: "Print Center" })).toBeVisible();

	const tentsTab = page.getByRole("tab", { name: "QR Table Tents", exact: true });
	const certsTab = page.getByRole("tab", { name: "Award Certificates", exact: true });
	await expect(tentsTab).toHaveAttribute("aria-selected", "true");
	await expect(certsTab).toHaveAttribute("aria-selected", "false");
	await expect(page.getByRole("region", { name: /^Tent sheet 1 of \d+$/ })).toBeVisible();
	await expect(
		page.getByRole("img", { name: "Scan to view and vote for Roommate Roulette" }),
	).toBeVisible();
	await expect(page.locator(".sj-no-print").first()).toBeVisible();
	await capture(page, "print-tents.png");

	await certsTab.click();
	await expect(certsTab).toHaveAttribute("aria-selected", "true");
	await expect(tentsTab).toHaveAttribute("aria-selected", "false");
	await expect(page.locator("#print-panel-certs")).toBeVisible();
	// Public visitors see the anti-anchoring gate on certificates.
	await expect(page.getByText(/Certificates unlock once results are published/)).toBeVisible();

	await page.emulateMedia({ media: "print" });
	const printState = await page.evaluate(() => {
		const chrome = Array.from(document.querySelectorAll<HTMLElement>(".sj-no-print"));
		return {
			chromeCount: chrome.length,
			visibleChrome: chrome.filter((el) => getComputedStyle(el).display !== "none").length,
			bodyBg: getComputedStyle(document.body).backgroundColor,
			htmlBg: getComputedStyle(document.documentElement).backgroundColor,
			sheetDisplay: getComputedStyle(
				document.querySelector<HTMLElement>('[id^="print-panel-"]') ?? document.body,
			).display,
		};
	});
	expect(printState.chromeCount).toBeGreaterThan(0);
	expect(printState.visibleChrome, ".sj-no-print elements visible under print media").toBe(0);
	expect(printState.bodyBg).toBe("rgb(255, 255, 255)");
	expect(printState.htmlBg).toBe("rgb(255, 255, 255)");
	expect(printState.sheetDisplay).not.toBe("none");
	expectCleanErrors(errors);
});

test("organizer: roster actions, integrity labels and cycle select stay unclipped", async ({
	page,
}) => {
	const errors = trackErrors(page);
	// 1024px is where the roster used to sit in a squeezed two-column grid.
	await page.setViewportSize({ width: 1024, height: 900 });
	await page.goto(`${FLAGSHIP}/organizer`);
	await switchRole(page, "Organizer");
	await page.getByRole("tab", { name: "Judges & Invites", exact: true }).click();

	const table = page.locator("table").first();
	await expect(table).toBeVisible();
	await expect
		.poll(() =>
			page.evaluate(() => {
				const t = document.querySelector("table");
				if (!t?.parentElement) return null;
				const s = t.parentElement.getBoundingClientRect();
				const buttons = [...t.querySelectorAll("tbody tr:first-child td:last-child button")];
				const header = t.querySelector("thead th:last-child")?.getBoundingClientRect();
				return {
					actionsInside:
						buttons.length > 0 &&
						buttons.every((b) => {
							const r = b.getBoundingClientRect();
							return r.left >= s.left - 0.5 && r.right <= s.right + 0.5;
						}) &&
						(header?.right ?? Number.POSITIVE_INFINITY) <= s.right + 0.5,
					pillSingleLine: buttons.every((b) => b.getBoundingClientRect().height <= 32),
				};
			}),
		)
		.toEqual({ actionsInside: true, pillSingleLine: true });

	await page.getByRole("tab", { name: "Diagnostics", exact: true }).click();
	const cycle = page.locator("#cycle-source");
	await expect(cycle).toBeVisible();

	const diagnostics = await page.evaluate(() => {
		const summary = [...document.querySelectorAll("section")].find(
			(s) => s.querySelector("h2")?.textContent === "Integrity summary",
		);
		const grid = summary?.querySelector("div.grid");
		const labels = [...(grid?.querySelectorAll("p:first-child > span:last-child") ?? [])];
		const labelFit = labels.map((el) => ({
			text: el.textContent ?? "",
			fits: el.scrollWidth <= el.clientWidth + 1,
		}));

		const select = document.querySelector<HTMLSelectElement>("#cycle-source");
		const panel = select?.closest("section")?.getBoundingClientRect();
		const sr = select?.getBoundingClientRect();
		let selectFits = false;
		if (select && sr && panel) {
			const canvas = document.createElement("canvas").getContext("2d");
			const cs = getComputedStyle(select);
			if (canvas) {
				canvas.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
				const optionText = select.options[select.selectedIndex]?.textContent ?? "";
				// ~40px covers left padding, arrow area and right padding.
				selectFits =
					canvas.measureText(optionText).width + 40 <= sr.width &&
					sr.left >= panel.left - 0.5 &&
					sr.right <= panel.right + 0.5;
			}
		}
		return { labelFit, selectFits };
	});
	expect(diagnostics.labelFit.length).toBeGreaterThanOrEqual(7);
	expect(diagnostics.labelFit.filter((l) => !l.fits)).toEqual([]);
	expect(diagnostics.selectFits, "cycle source select must show its full option text").toBe(true);
	expectCleanErrors(errors);
});

test("tablet widths: header, gallery toolbar and demo note are not clipped", async ({ page }) => {
	const errors = trackErrors(page);
	for (const width of [768, 900, 1024]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto(`${FLAGSHIP}/organizer`);
		await switchRole(page, "Organizer");
		await expectNoHorizontalOverflow(page, `organizer header @${width}`);
	}

	await page.setViewportSize({ width: 1024, height: 900 });
	await page.goto(FLAGSHIP);
	await expectNoHorizontalOverflow(page, "gallery toolbar @1024");
	const layout = page.getByRole("group", { name: "Project layout" });
	await expect(layout).toBeVisible();
	const layoutBox = await layout.evaluate((el) => {
		const r = el.getBoundingClientRect();
		return { width: r.width, right: r.right, viewport: window.innerWidth };
	});
	expect(layoutBox.width, "grid/list toggle must not collapse").toBeGreaterThanOrEqual(60);
	expect(layoutBox.right).toBeLessThanOrEqual(layoutBox.viewport);

	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(FLAGSHIP);
	await expect(page.getByRole("heading", { level: 1, name: "Northstar Hack 2026" })).toBeVisible();
	const noteFit = await page.evaluate(() => {
		const note = [...document.querySelectorAll("span")].find((s) =>
			(s.textContent ?? "").includes("Changes save in this browser"),
		);
		return note
			? { truncated: note.scrollWidth > note.clientWidth + 1, text: note.textContent }
			: null;
	});
	expect(noteFit?.truncated, "demo note must not be truncated on mobile").toBe(false);
	expect(noteFit?.text).toContain("session only");
	expectCleanErrors(errors);
});

test("join deep link prefills a token and never redeems it on page load", async ({ page }) => {
	const errors = trackErrors(page);
	const redeemRequests: string[] = [];
	page.on("request", (req) => {
		if (req.method() === "POST" && /\/auth\/redeem(?:\?|$)/.test(new URL(req.url()).pathname)) {
			redeemRequests.push(req.url());
		}
	});

	await page.goto(`${FLAGSHIP}/join/fake-token-1234567890`);
	const tokenInput = page.locator("#invite-token");
	await expect(tokenInput).toBeVisible();
	await expect(tokenInput).toHaveValue("fake-token-1234567890");
	await expect(page.getByText("Join with an invite", { exact: true })).toBeVisible();
	await page.waitForLoadState("networkidle");
	await expect(tokenInput).toHaveValue("fake-token-1234567890");
	await expect(page.getByRole("button", { name: "Accept invite", exact: true })).toBeVisible();

	expect(
		redeemRequests,
		"no POST /auth/redeem may fire without an explicit Accept invite click",
	).toEqual([]);
	expectCleanErrors(errors);
});
