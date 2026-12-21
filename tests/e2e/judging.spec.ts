import { expect, test } from "@playwright/test";
import {
	expectCleanErrors,
	expectNoHorizontalOverflow,
	FLAGSHIP,
	switchRole,
	trackErrors,
} from "./helpers";

const EVENT_NAME = "Northstar Hack 2026";

test("demo judge: Prefer A shows an Undo toast and Undo marks the history row Undone", async ({
	page,
}) => {
	const errors = trackErrors(page);
	await page.goto(`${FLAGSHIP}/judge`);
	await expect(page.getByRole("heading", { level: 1, name: EVENT_NAME })).toBeVisible();

	await page.getByRole("button", { name: "Switch to Judge", exact: true }).click();
	const preferA = page.getByRole("button", { name: /^Prefer A$/ });
	await expect(preferA).toBeVisible();
	await preferA.click();

	const toast = page.locator('div[role="status"][aria-live="polite"]');
	const undoButton = toast.getByRole("button", { name: "Undo", exact: true });
	await expect(undoButton).toBeVisible();
	await expect(toast).toContainText("A over B");
	await expect(toast).toContainText("beats");
	await undoButton.click();

	const history = page.getByRole("region", { name: "Vote history" });
	await expect(history).toBeVisible();
	const newestRow = history.locator("li").first();
	await expect(newestRow).toContainText("A > B");
	await expect(newestRow).toContainText("Undone");
	await expect(toast).toContainText("Vote undone");
	expectCleanErrors(errors);
});

test("demo team: judging phase locks submissions with a read-only form", async ({ page }) => {
	const errors = trackErrors(page);
	await page.goto(`${FLAGSHIP}/team`);
	await expect(page.getByRole("heading", { level: 1, name: EVENT_NAME })).toBeVisible();

	await switchRole(page, "Team");
	await expect(
		page.getByText("Submissions are locked — event is in Judging Open (judging)"),
	).toBeVisible();
	await expect(page.locator("#project-title")).toBeDisabled();
	await expect(page.locator("#project-title")).toHaveValue("Roommate Roulette");
	await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeDisabled();
	expectCleanErrors(errors);
});

test("organizer: results confidence chart and organizer tabs with invite QR", async ({ page }) => {
	const errors = trackErrors(page);
	await page.goto(`${FLAGSHIP}/results`);
	// Public visitors hit the anti-anchoring gate first; the demo offers a one-click role switch.
	await expect(page.getByText("Results are hidden while judging is live")).toBeVisible();
	await page.getByRole("button", { name: "Switch to Organizer", exact: true }).click();

	// Results & confidence intervals (organizer preview while results are hidden).
	await expect(
		page.getByRole("heading", { level: 1, name: "Results & confidence intervals" }),
	).toBeVisible();
	await expect(page.getByText(/Organizer preview/i).first()).toBeVisible();
	const chart = page.getByRole("region", { name: "Confidence interval chart" });
	await expect(chart).toBeVisible();
	await expect(chart.locator("li svg").first()).toBeVisible();
	await expect(chart.locator("li svg circle").first()).toBeVisible();
	// Whisker + tick lines are zero-width/height SVG strokes, so assert presence, not visibility.
	expect(await chart.locator("li svg line").count()).toBeGreaterThan(0);
	await expectNoHorizontalOverflow(page, "organizer results");

	// Organizer Command Center via the sub-nav (session persists in-app).
	await page
		.getByRole("navigation", { name: "Event sections" })
		.getByRole("link", { name: "Organizer", exact: true })
		.click();
	const tabs = page.getByRole("tablist");
	await expect(tabs).toBeVisible();
	for (const name of ["Judges & Invites", "Coverage", "Diagnostics", "Exports & Audit"]) {
		await expect(page.getByRole("tab", { name, exact: true })).toBeVisible();
	}

	await page.getByRole("tab", { name: "Judges & Invites", exact: true }).click();
	await expect(page.locator("#invite-label")).toBeVisible();
	await page.locator("#invite-label").fill("E2E Judge");
	await page.getByRole("button", { name: "Create invite", exact: true }).click();

	const shareUrl = page.getByLabel(/Share link \(join page\)/);
	await expect(shareUrl).toBeVisible();
	await expect(shareUrl).toHaveValue(/\/e\/northstar-2026\/join\/[A-Za-z0-9_-]+$/);
	const token = await shareUrl.inputValue();
	await expect(page.getByText(token.split("/").pop() ?? "", { exact: true }).first()).toBeVisible();
	const qr = page.getByRole("img", { name: "QR code to join northstar-2026 as Judge" });
	await expect(qr).toBeVisible();
	await expect(qr.locator("rect").first()).toHaveAttribute("fill", "#FFFFFF");
	await expect(qr.locator("path").first()).toHaveAttribute("fill", "#111210");

	await page.getByRole("tab", { name: "Coverage", exact: true }).click();
	await expect(
		page.getByRole("heading", { name: "Exposure by project", exact: true }),
	).toBeVisible();
	await expect(page.getByText("Mean exposure", { exact: true })).toBeVisible();

	await page.getByRole("tab", { name: "Diagnostics", exact: true }).click();
	await expect(page.getByRole("heading", { name: "Integrity summary", exact: true })).toBeVisible();

	await page.getByRole("tab", { name: "Exports & Audit", exact: true }).click();
	await expect(page.getByRole("heading", { name: "Exports", exact: true })).toBeVisible();
	await expect(page.getByText("Rankings CSV", { exact: true })).toBeVisible();

	await expectNoHorizontalOverflow(page, "organizer center");
	expectCleanErrors(errors);
});
