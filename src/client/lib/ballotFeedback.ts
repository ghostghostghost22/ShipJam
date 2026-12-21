/**
 * Ballot feedback copy — maps castBallot failures (409 already-voted vs
 * phase_locked, 429 rate limit, 403 disabled, 400 validation) to banner copy.
 */
import { ApiError } from "../../core/api";
import { classifyBallotError } from "./voteModel";

export interface VoteBanner {
	tone: "ok" | "warn" | "alert" | "info";
	title: string;
	body?: string;
}

export const BALLOT_RECORDED_BANNER: VoteBanner = {
	tone: "ok",
	title: "Ballot recorded — thanks for voting!",
	body: "Your picks were counted toward the Audience Choice award.",
};

export const ALREADY_VOTED_BANNER: VoteBanner = {
	tone: "warn",
	title: "Ballot already recorded",
	body: "This device has already voted in this event — every device gets one ballot.",
};

/** Turns a castBallot error into an explanatory banner (never throws). */
export function ballotErrorBanner(err: unknown): VoteBanner {
	const apiErr = err instanceof ApiError ? err : null;
	const kind = apiErr ? classifyBallotError(apiErr.status, apiErr.code) : "unknown";
	switch (kind) {
		case "recorded":
			return ALREADY_VOTED_BANNER;
		case "rate_limited":
			return {
				tone: "warn",
				title: "Too many ballot attempts",
				body: "Please wait a minute before trying again.",
			};
		case "disabled":
			return {
				tone: "alert",
				title: "Audience voting is turned off",
				body: apiErr?.message ?? "The organizer has disabled audience voting for this event.",
			};
		case "closed":
			return {
				tone: "warn",
				title: "Audience voting isn't open yet",
				body: apiErr?.message ?? "Voting opens once projects have been submitted.",
			};
		default:
			return {
				tone: "alert",
				title: "Could not cast your ballot",
				body: apiErr?.message ?? "Something went wrong. Please try again.",
			};
	}
}
