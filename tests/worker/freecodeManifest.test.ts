/**
 * Public-template packaging checks: the root freecode.jsonc manifest, the catalog artwork in
 * media/, the public README, and the .agents/skills files. These run as plain Node tests (no
 * Miniflare) and fail if a referenced file is missing, a dimension drifts, or a caption or path
 * breaks the freecode.sh catalog limits (https://freecode.sh/docs/github-import).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const MAX_PATH_LENGTH = 180;
const MAX_CAPTION_LENGTH = 120;
const MAX_SKILL_BYTES = 48 * 1024;
const MAX_DESKTOP_IMAGE_BYTES = 450 * 1024;
const PATH_PATTERN = /^[A-Za-z0-9._/-]+$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface ManifestScreenshot {
	path?: string;
	darkPath?: string;
	caption?: string;
	dimensions?: { width?: number; height?: number };
}

interface ManifestFaq {
	question?: string;
	answer?: string;
}

interface Manifest {
	workspace?: { runtime?: string };
	template?: {
		slug?: string;
		title?: string;
		kind?: string;
		description?: string;
		homepage?: string;
		cover?: { path?: string; caption?: string };
		screenshots?: ManifestScreenshot[];
		overview?: { about?: string; useCases?: string[]; includes?: string[] };
		faq?: ManifestFaq[];
		secrets?: { required?: string[] };
		workspace?: unknown;
	};
}

/** Strips // and /* *\/ comments from JSONC without touching string literals (e.g. https://). */
function stripJsoncComments(source: string): string {
	let out = "";
	let inString = false;
	let escaped = false;
	for (let i = 0; i < source.length; i++) {
		const ch = source.charAt(i);
		const next = source.charAt(i + 1);
		if (inString) {
			out += ch;
			if (escaped) escaped = false;
			else if (ch === "\\") escaped = true;
			else if (ch === '"') inString = false;
			continue;
		}
		if (ch === '"') {
			inString = true;
			out += ch;
			continue;
		}
		if (ch === "/" && next === "/") {
			while (i < source.length && source.charAt(i) !== "\n") i++;
			out += "\n";
			continue;
		}
		if (ch === "/" && next === "*") {
			i += 2;
			while (i < source.length) {
				if (source.charAt(i) === "*" && source.charAt(i + 1) === "/") {
					i++;
					break;
				}
				i++;
			}
			continue;
		}
		out += ch;
	}
	return out;
}

function readJsonc(relativePath: string): unknown {
	return JSON.parse(stripJsoncComments(readFileSync(path.join(ROOT, relativePath), "utf8")));
}

function readText(relativePath: string): string {
	return readFileSync(path.join(ROOT, relativePath), "utf8");
}

function pngSize(relativePath: string): { width: number; height: number; bytes: number } {
	const buffer = readFileSync(path.join(ROOT, relativePath));
	expect(buffer.subarray(0, 8).equals(PNG_SIGNATURE), `${relativePath} must be a PNG`).toBe(true);
	return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), bytes: buffer.length };
}

function expectCatalogPath(relativePath: string, label: string): void {
	expect(typeof relativePath, `${label} must be a string`).toBe("string");
	expect(relativePath.length, `${label} length`).toBeLessThanOrEqual(MAX_PATH_LENGTH);
	expect(relativePath, `${label} characters`).toMatch(PATH_PATTERN);
	expect(relativePath.startsWith("/"), `${label} must be relative`).toBe(false);
	expect(relativePath.includes(".."), `${label} must not traverse`).toBe(false);
	expect(existsSync(path.join(ROOT, relativePath)), `${label} exists: ${relativePath}`).toBe(true);
}

function expectCaption(caption: string | undefined, label: string): void {
	expect(typeof caption, `${label} must be a string`).toBe("string");
	const value = caption ?? "";
	expect(value.trim().length, `${label} must not be empty`).toBeGreaterThan(0);
	expect(value.length, `${label} length`).toBeLessThanOrEqual(MAX_CAPTION_LENGTH);
	expect(value.includes("\n"), `${label} must be one line`).toBe(false);
}

function expectPlainText(value: string | undefined, label: string): void {
	expect(typeof value, `${label} must be a string`).toBe("string");
	const text = (value ?? "").trim();
	expect(text.length, `${label} must not be empty`).toBeGreaterThan(0);
	expect(text, `${label} must be plain text (no HTML or Markdown markers)`).not.toMatch(/[<>`]/);
	expect(text.includes("\n"), `${label} must be a single line`).toBe(false);
}

const manifest = readJsonc("freecode.jsonc") as Manifest;
const template = manifest.template ?? {};

describe("freecode.jsonc template manifest", () => {
	it("parses as JSONC and declares a single Worker workspace", () => {
		expect(manifest.workspace?.runtime).toBe("worker");
		expect(template.workspace).toBeUndefined();
	});

	it("has a slug, title, kind and description with no fabricated homepage", () => {
		expect(template.slug).toBe("shipjam");
		expect(template.slug ?? "").toMatch(SLUG_PATTERN);
		expect(template.title).toBe("ShipJam");
		for (const [key, value] of [
			["title", template.title],
			["kind", template.kind],
			["description", template.description],
		] as const) {
			expect(typeof value, `${key} must be a string`).toBe("string");
			expect((value ?? "").trim().length, `${key} must not be empty`).toBeGreaterThan(0);
			expect((value ?? "").includes("\n"), `${key} must be one line`).toBe(false);
		}
		// The homepage is optional and may only be added once a real HTTPS demo exists.
		if (template.homepage !== undefined) {
			expect(template.homepage).toMatch(/^https:\/\/[^\s]+$/);
		}
		// Optional integrations must never be declared as required secrets.
		expect(template.secrets?.required ?? []).toEqual([]);
	});

	it("references a 1440 x 600 catalog cover that exists", () => {
		const coverPath = template.cover?.path ?? "";
		expectCatalogPath(coverPath, "cover.path");
		expect(coverPath).toMatch(/\.png$/);
		expectCaption(template.cover?.caption, "cover.caption");
		const size = pngSize(coverPath);
		expect({ width: size.width, height: size.height }).toEqual({ width: 1440, height: 600 });
		expect(size.bytes).toBeLessThanOrEqual(MAX_DESKTOP_IMAGE_BYTES);
	});

	it("has up to four matched Light + Dark 1600 x 900 screenshots with valid captions", () => {
		const screenshots = template.screenshots ?? [];
		expect(screenshots.length).toBeGreaterThan(0);
		expect(screenshots.length).toBeLessThanOrEqual(4);

		const seen = new Set<string>();
		screenshots.forEach((shot, index) => {
			const label = `screenshots[${index}]`;
			const light = shot.path ?? "";
			const dark = shot.darkPath ?? "";
			expectCatalogPath(light, `${label}.path`);
			expectCatalogPath(dark, `${label}.darkPath`);
			expect(light).toMatch(/\.png$/);
			expect(dark).toMatch(/\.png$/);
			expect(dark, `${label} must use a different file for dark mode`).not.toBe(light);
			expect(seen.has(light), `${label}.path must be unique`).toBe(false);
			expect(seen.has(dark), `${label}.darkPath must be unique`).toBe(false);
			seen.add(light);
			seen.add(dark);
			expect(light, "mobile captures belong outside the desktop gallery").not.toContain("mobile");
			expectCaption(shot.caption, `${label}.caption`);
			expect(shot.dimensions).toEqual({ width: 1600, height: 900 });

			const lightSize = pngSize(light);
			const darkSize = pngSize(dark);
			expect({ width: lightSize.width, height: lightSize.height }, `${light} dimensions`).toEqual({
				width: 1600,
				height: 900,
			});
			expect({ width: darkSize.width, height: darkSize.height }, `${dark} dimensions`).toEqual({
				width: 1600,
				height: 900,
			});
			expect(lightSize.bytes, `${light} size`).toBeLessThanOrEqual(MAX_DESKTOP_IMAGE_BYTES);
			expect(darkSize.bytes, `${dark} size`).toBeLessThanOrEqual(MAX_DESKTOP_IMAGE_BYTES);
		});

		// The four documented views (Expo, Results, Sim Lab, Floor Map) are all present.
		expect(screenshots.map((shot) => path.posix.basename(shot.path ?? ""))).toEqual([
			"expo-light.png",
			"results-light.png",
			"simlab-light.png",
			"floormap-light.png",
		]);
	});

	it("describes the project with an overview and 4-6 use cases / 6-8 includes", () => {
		const overview = template.overview;
		expect(overview).toBeDefined();
		expectPlainText(overview?.about, "overview.about");
		expect((overview?.about ?? "").length).toBeGreaterThanOrEqual(120);

		const useCases = overview?.useCases ?? [];
		expect(useCases.length).toBeGreaterThanOrEqual(4);
		expect(useCases.length).toBeLessThanOrEqual(6);
		useCases.forEach((item, index) => {
			expectPlainText(item, `overview.useCases[${index}]`);
		});

		const includes = overview?.includes ?? [];
		expect(includes.length).toBeGreaterThanOrEqual(6);
		expect(includes.length).toBeLessThanOrEqual(8);
		includes.forEach((item, index) => {
			expectPlainText(item, `overview.includes[${index}]`);
		});
	});

	it("answers exactly eight plain-text FAQ entries with real questions", () => {
		const faq = template.faq ?? [];
		expect(faq.length).toBe(8);
		const questions = new Set<string>();
		faq.forEach((entry, index) => {
			expectPlainText(entry.question, `faq[${index}].question`);
			expect(entry.question ?? "", `faq[${index}].question must be a question`).toMatch(/\?$/);
			expectPlainText(entry.answer, `faq[${index}].answer`);
			expect(
				(entry.answer ?? "").length,
				`faq[${index}].answer should be substantive`,
			).toBeGreaterThanOrEqual(60);
			const key = (entry.question ?? "").toLowerCase();
			expect(questions.has(key), `faq[${index}] duplicates an earlier question`).toBe(false);
			questions.add(key);
		});
	});
});

describe("catalog artwork in media/", () => {
	it("includes the bonus mobile Judge Arena portrait at 780 x 1688 (390 x 844 @2x)", () => {
		const file = "media/mobile-judge.png";
		expect(existsSync(path.join(ROOT, file))).toBe(true);
		const size = pngSize(file);
		expect({ width: size.width, height: size.height }).toEqual({ width: 780, height: 1688 });
		const screenshots = template.screenshots ?? [];
		expect(screenshots.some((shot) => shot.path === file || shot.darkPath === file)).toBe(false);
	});

	it("covers all referenced media files and keeps the folder free of stray PNGs", () => {
		const referenced = new Set<string>();
		if (template.cover?.path) referenced.add(template.cover.path);
		for (const shot of template.screenshots ?? []) {
			if (shot.path) referenced.add(shot.path);
			if (shot.darkPath) referenced.add(shot.darkPath);
		}
		referenced.add("media/mobile-judge.png");
		const onDisk = readdirSync(path.join(ROOT, "media"))
			.filter((name) => name.toLowerCase().endsWith(".png"))
			.map((name) => `media/${name}`);
		expect(onDisk.sort()).toEqual([...referenced].sort());
	});
});

describe("wrangler.jsonc template defaults", () => {
	const wrangler = readJsonc("wrangler.jsonc") as {
		assets?: {
			directory?: string;
			binding?: string;
			not_found_handling?: string;
			run_worker_first?: boolean;
		};
		secrets?: { required?: string[] };
	};

	it("keeps the SPA asset pass-through that delivers the strict HTML CSP", () => {
		expect(wrangler.assets).toEqual({
			directory: "./dist/client",
			binding: "ASSETS",
			not_found_handling: "single-page-application",
			run_worker_first: true,
		});
	});

	it("never declares required secrets (D1, R2, Resend and Discord are optional)", () => {
		expect(wrangler.secrets?.required ?? []).toEqual([]);
	});
});

describe("agent skills in .agents/skills", () => {
	const skillsDir = path.join(ROOT, ".agents", "skills");
	const folders = readdirSync(skillsDir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort();

	it("ships the three task skills plus the vendored design skills", () => {
		expect(folders).toEqual([
			"attach-d1",
			"audit-judging",
			"customize-event",
			"design-slop",
			"design-slop-cop",
			"frontend-design",
		]);
	});

	it("follows the freecode SKILL.md rules for every skill", () => {
		for (const folder of folders) {
			expect(folder).toMatch(SKILL_NAME_PATTERN);
			expect(folder.length).toBeLessThanOrEqual(64);
			const file = path.join(skillsDir, folder, "SKILL.md");
			expect(existsSync(file), `${folder}/SKILL.md exists`).toBe(true);
			expect(statSync(file).size, `${folder}/SKILL.md size`).toBeLessThanOrEqual(MAX_SKILL_BYTES);
			const content = readFileSync(file, "utf8");
			// The frontmatter must start on line 1 with `name:` directly after `---` (no blank line).
			expect(
				content,
				`${folder}/SKILL.md must start with "---" then "name:" on the next line`,
			).toMatch(/^---\r?\nname:/);
			const lines = content.split(/\r?\n/);
			expect(lines[0], `${folder} frontmatter must open with ---`).toBe("---");
			const end = lines.indexOf("---", 1);
			expect(end, `${folder} frontmatter must close with ---`).toBeGreaterThan(1);
			const meta = new Map<string, string>();
			for (const line of lines.slice(1, end)) {
				if (!line.trim()) continue;
				const colon = line.indexOf(":");
				expect(colon, `${folder} frontmatter line format: ${line}`).toBeGreaterThan(0);
				meta.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
			}
			expect(meta.get("name"), `${folder} name must equal its folder`).toBe(folder);
			const description = meta.get("description") ?? "";
			expect(description.length, `${folder} description`).toBeGreaterThan(20);
			expect(description.length, `${folder} description max`).toBeLessThanOrEqual(1024);
			expect(content.slice(lines.slice(0, end + 1).join("\n").length).trim().length).toBeGreaterThan(
				200,
			);
		}
	});
});

describe("public docs hygiene", () => {
	const publicDocs: Array<[string, string]> = [
		["README.md", readText("README.md")],
		["AGENTS.md", readText("AGENTS.md")],
		["freecode.jsonc", readText("freecode.jsonc")],
		...readdirSync(path.join(ROOT, ".agents", "skills"), { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry): [string, string] => [
				`.agents/skills/${entry.name}/SKILL.md`,
				readText(`.agents/skills/${entry.name}/SKILL.md`),
			]),
	];

	it("contains no personal machine paths", () => {
		const patterns = [/[A-Za-z]:\\Users\\/i, /[A-Za-z]:\/Users\//i, /[\\/]Users[\\/]Hunter\b/i];
		for (const [file, content] of publicDocs) {
			for (const pattern of patterns) {
				expect(pattern.test(content), `${file} leaks a personal path (${pattern})`).toBe(false);
			}
		}
	});

	it("README links the catalog badge as a commented placeholder and references real media", () => {
		const readme = readText("README.md");
		expect(readme).toContain("# ShipJam");
		expect(readme).toContain("https://freecode.sh/templates/shipjam");
		expect(readme).toContain("https://freecode.sh/button.svg");
		// The badge must stay commented out until the template is approved.
		const badgeLine = readme.split(/\r?\n/).find((line) => line.includes("freecode.sh/button.svg"));
		expect(badgeLine, "README must contain the Use on freecode badge placeholder").toBeDefined();
		expect(badgeLine ?? "").toContain("<!--");
		expect(badgeLine ?? "").toContain("-->");
		expect(readme).toMatch(/npm run dev:worker/);
		expect(readme).toMatch(/npm run build/);
		expect(readme).toMatch(/Node(\.js)?\s*22\.18/);
		expect(readme).toMatch(/MIT/);

		const mediaRefs = new Set(readme.match(/media\/[A-Za-z0-9._-]+\.png/g) ?? []);
		expect(mediaRefs.size).toBeGreaterThanOrEqual(4);
		for (const ref of mediaRefs) {
			expect(existsSync(path.join(ROOT, ref)), `README references missing ${ref}`).toBe(true);
		}
	});
});
