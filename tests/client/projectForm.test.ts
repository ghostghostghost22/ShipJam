import { describe, expect, it } from "vitest";
import {
	buildProjectCreateInput,
	buildProjectPatch,
	emptyProjectForm,
	isProjectFormDirty,
	PROJECT_LIMITS,
	parseTagList,
	projectToForm,
	toggleTrackId,
	validateProjectForm,
} from "../../src/client/lib/projectForm";
import type { ProjectRecord } from "../../src/core/types";

const TRACKS = [
	{ id: "t1", name: "AI" },
	{ id: "t2", name: "Civic" },
	{ id: "t3", name: "Dev Tools" },
];

function validState() {
	return {
		...emptyProjectForm("t1"),
		title: "Tidal Tutor",
		tagline: "Marine biology study cards",
		description: "Spaced repetition for coral reef taxonomy.",
		url: "https://tidal.example",
		imageUrl: "https://tidal.example/cover.png",
		teamName: "Team Tidal",
		teamMembers: "Ada Lovelace, Grace Hopper",
		techTags: "React, Hono, D1",
		coiTags: "Coral Lab, mentor",
	};
}

describe("parseTagList", () => {
	it("splits on commas, semicolons and newlines, trimming and dropping blanks", () => {
		expect(parseTagList(" React , Hono \n D1 ;; ,  ")).toEqual(["React", "Hono", "D1"]);
		expect(parseTagList("")).toEqual([]);
		expect(parseTagList("  ,  ; \n ")).toEqual([]);
	});

	it("collapses whitespace and de-duplicates case-insensitively keeping first spelling", () => {
		expect(parseTagList("AI   Agents, ai agents, Civic, AI Agents")).toEqual(["AI Agents", "Civic"]);
	});
});

describe("form state conversion", () => {
	it("starts empty with an optional preselected track", () => {
		expect(emptyProjectForm().trackIds).toEqual([]);
		expect(emptyProjectForm("t2").trackIds).toEqual(["t2"]);
		expect(emptyProjectForm().title).toBe("");
	});

	it("maps an existing project into editable form state", () => {
		const project: ProjectRecord = {
			id: "p1",
			eventId: "e1",
			title: "Tidal Tutor",
			tagline: "Cards",
			description: "Desc",
			url: "https://tidal.example",
			imageUrl: "https://tidal.example/c.png",
			teamName: "Team Tidal",
			teamMembers: ["Ada", "Grace"],
			techTags: ["React", "Hono"],
			coiTags: ["coral lab"],
			trackIds: ["t1", "t2"],
		};
		const form = projectToForm(project);
		expect(form).toMatchObject({
			title: "Tidal Tutor",
			tagline: "Cards",
			url: "https://tidal.example",
			teamName: "Team Tidal",
			teamMembers: "Ada, Grace",
			techTags: "React, Hono",
			coiTags: "coral lab",
			trackIds: ["t1", "t2"],
		});
		expect(projectToForm(null)).toEqual(emptyProjectForm());
	});

	it("falls back to the legacy single trackId when trackIds is absent", () => {
		const form = projectToForm({ id: "p", eventId: "e", title: "T", trackId: "t2" });
		expect(form.trackIds).toEqual(["t2"]);
	});
});

describe("validateProjectForm", () => {
	it("accepts a valid form and builds a complete ProjectInput", () => {
		const { errors, input } = validateProjectForm(validState(), TRACKS);
		expect(errors).toEqual({});
		expect(input).toEqual({
			title: "Tidal Tutor",
			tagline: "Marine biology study cards",
			description: "Spaced repetition for coral reef taxonomy.",
			url: "https://tidal.example",
			imageUrl: "https://tidal.example/cover.png",
			teamName: "Team Tidal",
			teamMembers: ["Ada Lovelace", "Grace Hopper"],
			trackIds: ["t1"],
			trackId: "t1",
			techTags: ["React", "Hono", "D1"],
			coiTags: ["coral lab", "mentor"],
		});
	});

	it("requires a non-empty title within 200 characters", () => {
		expect(validateProjectForm({ ...validState(), title: "   " }, TRACKS).errors.title).toBeTruthy();
		expect(
			validateProjectForm({ ...validState(), title: "x".repeat(201) }, TRACKS).errors.title,
		).toBeTruthy();
		expect(
			validateProjectForm({ ...validState(), title: "x".repeat(200) }, TRACKS).errors.title,
		).toBeUndefined();
	});

	it("enforces tagline, description and team name bounds", () => {
		expect(
			validateProjectForm({ ...validState(), tagline: "x".repeat(201) }, TRACKS).errors.tagline,
		).toBeTruthy();
		expect(
			validateProjectForm({ ...validState(), description: "x".repeat(5001) }, TRACKS).errors
				.description,
		).toBeTruthy();
		expect(
			validateProjectForm({ ...validState(), teamName: "x".repeat(121) }, TRACKS).errors.teamName,
		).toBeTruthy();
	});

	it("accepts only http(s) URLs and allows blank optional URLs", () => {
		const { errors } = validateProjectForm(
			{ ...validState(), url: "javascript:alert(1)", imageUrl: "ftp://x.example/a.png" },
			TRACKS,
		);
		expect(errors.url).toBeTruthy();
		expect(errors.imageUrl).toBeTruthy();
		expect(
			validateProjectForm({ ...validState(), url: "ftp://demo.example" }, TRACKS).errors.url,
		).toBeTruthy();
		expect(
			validateProjectForm({ ...validState(), url: "https://ok.example/a" }, TRACKS).errors.url,
		).toBeUndefined();

		const blank = validateProjectForm({ ...validState(), url: "", imageUrl: "" }, TRACKS);
		expect(blank.errors.url).toBeUndefined();
		expect(blank.errors.imageUrl).toBeUndefined();
	});

	it("requires at least one known track and ignores unknown track ids", () => {
		expect(
			validateProjectForm({ ...validState(), trackIds: [] }, TRACKS).errors.trackIds,
		).toBeTruthy();
		expect(
			validateProjectForm({ ...validState(), trackIds: ["ghost"] }, TRACKS).errors.trackIds,
		).toBeTruthy();
		const ok = validateProjectForm({ ...validState(), trackIds: ["ghost", "t3"] }, TRACKS);
		expect(ok.errors.trackIds).toBeUndefined();
		expect(ok.input?.trackIds).toEqual(["t3"]);
		expect(ok.input?.trackId).toBe("t3");
	});

	it("bounds tech tags and team members", () => {
		const manyTech = Array.from({ length: 51 }, (_, i) => `t${i}`).join(", ");
		expect(
			validateProjectForm({ ...validState(), techTags: manyTech }, TRACKS).errors.techTags,
		).toBeTruthy();
		expect(
			validateProjectForm({ ...validState(), techTags: "x".repeat(41) }, TRACKS).errors.techTags,
		).toBeTruthy();
		const manyMembers = Array.from({ length: 51 }, (_, i) => `m${i}`).join(", ");
		expect(
			validateProjectForm({ ...validState(), teamMembers: manyMembers }, TRACKS).errors.teamMembers,
		).toBeTruthy();
		expect(
			validateProjectForm({ ...validState(), teamMembers: "x".repeat(121) }, TRACKS).errors
				.teamMembers,
		).toBeTruthy();
	});

	it("validates private COI tags against the server's tag grammar", () => {
		const bad = validateProjectForm({ ...validState(), coiTags: "Lab!, @mentor" }, TRACKS);
		expect(bad.errors.coiTags).toBeTruthy();
		const ok = validateProjectForm({ ...validState(), coiTags: "Coral Lab, judge_1, co-op" }, TRACKS);
		expect(ok.errors.coiTags).toBeUndefined();
		expect(ok.input?.coiTags).toEqual(["coral lab", "judge_1", "co-op"]);
		expect(PROJECT_LIMITS.coiTags).toBe(50);
	});
});

describe("payload builders", () => {
	it("omits blank optional fields when creating", () => {
		const state = { ...emptyProjectForm("t2"), title: "  Solo  " };
		expect(buildProjectCreateInput(state)).toEqual({
			title: "Solo",
			trackIds: ["t2"],
			trackId: "t2",
			teamMembers: [],
			techTags: [],
			coiTags: [],
		});
	});

	it("sends empty strings to clear optional fields when patching", () => {
		const state = { ...emptyProjectForm("t1"), title: "Edited" };
		const patch = buildProjectPatch(state);
		expect(patch).toMatchObject({
			title: "Edited",
			tagline: "",
			description: "",
			url: "",
			imageUrl: "",
			teamName: "",
			trackIds: ["t1"],
			trackId: "t1",
			teamMembers: [],
			techTags: [],
			coiTags: [],
		});
	});
});

describe("dirty tracking and track toggling", () => {
	it("treats an unchanged form as clean and any edit as dirty", () => {
		const state = validState();
		const baseline = { ...state, trackIds: [...state.trackIds] };
		expect(isProjectFormDirty(state, baseline)).toBe(false);
		expect(isProjectFormDirty({ ...state, title: "Tidal Tutor 2" }, baseline)).toBe(true);
		expect(isProjectFormDirty({ ...state, coiTags: "" }, baseline)).toBe(true);
		expect(isProjectFormDirty({ ...state, trackIds: ["t1", "t2"] }, baseline)).toBe(true);
	});

	it("ignores track ordering differences", () => {
		const baseline = { ...emptyProjectForm(), trackIds: ["t1", "t2"] };
		const current = { ...emptyProjectForm(), trackIds: ["t2", "t1"] };
		expect(isProjectFormDirty(current, baseline)).toBe(false);
	});

	it("toggles tracks while preserving event track order", () => {
		expect(toggleTrackId(["t1"], "t3", ["t1", "t2", "t3"])).toEqual(["t1", "t3"]);
		expect(toggleTrackId(["t1", "t3"], "t1", ["t1", "t2", "t3"])).toEqual(["t3"]);
		expect(toggleTrackId([], "t2", ["t1", "t2"])).toEqual(["t2"]);
	});
});
