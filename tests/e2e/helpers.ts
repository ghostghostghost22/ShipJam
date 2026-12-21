import { mkdirSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Curated screenshots for manual review; kept apart from Playwright's artifact dir. */
export const VERIFY_DIR = path.resolve(process.cwd(), "test-results/verify");
export const FLAGSHIP = "/e/northstar-2026";

export type DemoRole = "Public" | "Team" | "Judge" | "Organizer";

export interface ErrorLog {
	consoleErrors: string[];
	pageErrors: string[];
}

/** Collects console errors and uncaught page errors for a test. */
export function trackErrors(page: Page): ErrorLog {
	const log: ErrorLog = { consoleErrors: [], pageErrors: [] };
	page.on("console", (msg) => {
		if (msg.type() === "error") log.consoleErrors.push(msg.text());
	});
	page.on("pageerror", (err) => {
		log.pageErrors.push(err.message);
	});
	return log;
}

export function expectCleanErrors(log: ErrorLog): void {
	expect(log.pageErrors, "uncaught page errors").toEqual([]);
	expect(log.consoleErrors, "console errors").toEqual([]);
}

/** Saves a viewport screenshot into `test-results/verify/<name>`. */
export async function capture(page: Page, name: string): Promise<void> {
	mkdirSync(VERIFY_DIR, { recursive: true });
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({ path: path.join(VERIFY_DIR, name) });
}

export async function expectPathname(page: Page, expected: string): Promise<void> {
	await expect.poll(() => new URL(page.url()).pathname, { timeout: 5_000 }).toBe(expected);
}

/** Page-level horizontal overflow check (document + body against the viewport). */
export async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
	const box = await page.evaluate(() => ({
		viewport: window.innerWidth,
		docScroll: document.documentElement.scrollWidth,
		docClient: document.documentElement.clientWidth,
		bodyScroll: document.body.scrollWidth,
	}));
	expect(
		box.docScroll,
		`${label}: document scrollWidth (${box.docScroll}/${box.docClient})`,
	).toBeLessThanOrEqual(box.docClient + 1);
	expect(
		box.bodyScroll,
		`${label}: body scrollWidth (${box.bodyScroll}/${box.viewport})`,
	).toBeLessThanOrEqual(box.viewport + 1);
}

/** Switches role through the Demo Sandbox role switcher and waits for it to apply. */
export async function switchRole(page: Page, role: DemoRole): Promise<void> {
	const switcher = page.getByRole("group", { name: "Demo role switcher" });
	await expect(switcher).toBeVisible();
	const button = switcher.getByRole("button", { name: role, exact: true });
	await button.click();
	await expect(button).toHaveAttribute("aria-pressed", "true");
}

export interface AxeReport {
	serious: Array<{ id: string; impact: string; help: string; targets: string[] }>;
	total: number;
}

/** Runs axe-core and keeps only critical/serious violations. */
export async function auditAxe(page: Page): Promise<AxeReport> {
	const results = await new AxeBuilder({ page }).analyze();
	const serious = results.violations
		.filter((v) => v.impact === "critical" || v.impact === "serious")
		.map((v) => ({
			id: v.id,
			impact: v.impact ?? "unknown",
			help: v.help,
			targets: v.nodes.slice(0, 40).map((n) => n.target.join(" ")),
		}));
	return { serious, total: results.violations.length };
}

export async function expectNoSeriousAxe(page: Page, label: string): Promise<void> {
	const report = await auditAxe(page);
	const lines = report.serious.map(
		(v) => `${v.id} [${v.impact}] ${v.help} :: ${v.targets.join(" | ")}`,
	);
	expect(lines, `${label}: axe critical/serious violations`).toEqual([]);
}
