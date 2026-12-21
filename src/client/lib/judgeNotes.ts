/**
 * Private per-pair scratch notes for judges, stored on this device only
 * (localStorage, guarded). Notes are never sent to the API or shown publicly.
 */
const PREFIX = "shipjam_judge_note:";
export const NOTE_MAX = 280;

function keyFor(slug: string, judgeId: string, pairKey: string): string {
	return `${PREFIX}${slug}:${judgeId}:${pairKey}`;
}

export function loadJudgeNote(slug: string, judgeId: string, pairKey: string): string {
	try {
		const raw = globalThis.localStorage?.getItem(keyFor(slug, judgeId, pairKey)) ?? "";
		return raw.slice(0, NOTE_MAX);
	} catch {
		return "";
	}
}

export function saveJudgeNote(slug: string, judgeId: string, pairKey: string, note: string): void {
	const key = keyFor(slug, judgeId, pairKey);
	try {
		if (!note.trim()) globalThis.localStorage?.removeItem(key);
		else globalThis.localStorage?.setItem(key, note.slice(0, NOTE_MAX));
	} catch {
		/* storage unavailable: the note simply stays in memory for this visit */
	}
}
