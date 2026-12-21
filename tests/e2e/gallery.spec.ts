import { expect, test } from "@playwright/test";
import {
	capture,
	expectCleanErrors,
	expectNoHorizontalOverflow,
	expectNoSeriousAxe,
	expectPathname,
	FLAGSHIP,
	switchRole,
	trackErrors,
} from "./helpers";

const GALLERY = "/";
const FEATURED = "Roommate Roulette";
const EVENT_NAME = "Northstar Hack 2026";

test.describe("expo gallery (desktop 1440x900)", () => {
	test("dark and light themes render cleanly with zero overflow and zero serious axe issues", async ({
		page,
	}) => {
		const errors = trackErrors(page);
		await page.emulateMedia({ colorScheme: "dark" });
		await page.goto(GALLERY);

		await expect(page.getByRole("heading", { level: 1, name: EVENT_NAME })).toBeVisible();
		const featured = page.getByRole("link", { name: FEATURED, exact: true });
		await expect(featured).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

		await capture(page, "expo-dark.png");
		await expectNoHorizontalOverflow(page, "desktop dark /");
		await expectNoSeriousAxe(page, "desktop dark /");

		await page.getByRole("button", { name: "Switch to light theme" }).click();
		await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
		await expect(page.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();
		await expect(featured).toBeVisible();

		await capture(page, "expo-light.png");
		await expectNoHorizontalOverflow(page, "desktop light /");
		await expectNoSeriousAxe(page, "desktop light /");

		expectCleanErrors(errors);
	});

	test("theme toggle persists across reload", async ({ page }) => {
		const errors = trackErrors(page);
		await page.emulateMedia({ colorScheme: "dark" });
		await page.goto(GALLERY);
		await expect(page.getByRole("heading", { level: 1, name: EVENT_NAME })).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

		await page.getByRole("button", { name: "Switch to light theme" }).click();
		await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

		await page.reload();
		await expect(page.getByRole("heading", { level: 1, name: EVENT_NAME })).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
		await expect(page.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();
		expect(await page.evaluate(() => localStorage.getItem("shipjam_theme"))).toBe("light");

		await page.getByRole("button", { name: "Switch to dark theme" }).click();
		await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
		await page.reload();
		await expect(page.getByRole("heading", { level: 1, name: EVENT_NAME })).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
		expect(await page.evaluate(() => localStorage.getItem("shipjam_theme"))).toBe("dark");

		expectCleanErrors(errors);
	});

	test("project drawer opens on click, closes on Escape, and bookmarks survive reload", async ({
		page,
	}) => {
		const errors = trackErrors(page);
		await page.goto(GALLERY);
		const cardLink = page.getByRole("link", { name: FEATURED, exact: true });
		await expect(cardLink).toBeVisible();
		await cardLink.click();

		const dialog = page.getByRole("dialog");
		await expect(dialog).toBeVisible();
		await expectPathname(page, `${FLAGSHIP}/p/p01`);
		await expect(dialog.getByRole("heading", { name: FEATURED, exact: true })).toBeVisible();

		await page.keyboard.press("Escape");
		await expect(dialog).toHaveCount(0);
		await expectPathname(page, GALLERY);

		const cardBookmark = page.getByRole("button", { name: `Bookmark ${FEATURED}`, exact: true });
		await expect(cardBookmark).toHaveAttribute("aria-pressed", "false");
		await cardBookmark.click();
		await expect(
			page.getByRole("button", { name: `Remove bookmark from ${FEATURED}`, exact: true }),
		).toHaveAttribute("aria-pressed", "true");

		await page.reload();
		await expect(
			page.getByRole("button", { name: `Remove bookmark from ${FEATURED}`, exact: true }),
		).toHaveAttribute("aria-pressed", "true");

		await page.getByRole("link", { name: FEATURED, exact: true }).click();
		await expect(dialog).toBeVisible();
		const drawerBookmark = dialog.getByRole("button", { name: "Remove bookmark", exact: true });
		await expect(drawerBookmark).toHaveAttribute("aria-pressed", "true");
		await drawerBookmark.click();
		await expect(
			dialog.getByRole("button", { name: "Bookmark project", exact: true }),
		).toHaveAttribute("aria-pressed", "false");
		await page.keyboard.press("Escape");
		await expect(dialog).toHaveCount(0);
		await expect(cardBookmark).toHaveAttribute("aria-pressed", "false");

		await page.reload();
		await expect(cardBookmark).toHaveAttribute("aria-pressed", "false");
		expectCleanErrors(errors);
	});
});

test.describe("mobile 390x844", () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test("gallery, judge, vote and map pages never overflow horizontally", async ({ page }) => {
		const errors = trackErrors(page);

		await page.goto(GALLERY);
		await expect(page.getByRole("heading", { level: 1, name: EVENT_NAME })).toBeVisible();
		await expect(page.getByRole("link", { name: FEATURED, exact: true })).toBeVisible();
		await expectNoHorizontalOverflow(page, "mobile /");

		await page.goto(`${FLAGSHIP}/judge`);
		await expect(page.getByRole("heading", { level: 1, name: EVENT_NAME })).toBeVisible();
		await switchRole(page, "Judge");
		await expect(page.getByRole("button", { name: /^Prefer A$/ })).toBeVisible();
		await expectNoHorizontalOverflow(page, "mobile judge");
		await capture(page, "judge-mobile.png");

		await page.goto(`${FLAGSHIP}/vote`);
		await expect(
			page.getByRole("heading", { level: 1, name: "Audience Choice voting" }),
		).toBeVisible();
		await expectNoHorizontalOverflow(page, "mobile vote");

		await page.goto(`${FLAGSHIP}/map`);
		await expect(page.getByRole("heading", { level: 1, name: "Expo Floor Map" })).toBeVisible();
		await expectNoHorizontalOverflow(page, "mobile map");

		expectCleanErrors(errors);
	});
});
