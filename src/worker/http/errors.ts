/**
 * Central error mapper: ApiError -> exact status/code/message, ZodError -> 400
 * with concise field issues, anything else -> generic 500 with no internal
 * details (no SQLite errors, no stack traces).
 */
import { ZodError } from "zod";
import { ApiError } from "../../core/api";

export interface MappedError {
	status: number;
	body: Record<string, unknown>;
}

export function mapError(err: unknown): MappedError {
	if (err instanceof ApiError) {
		return { status: err.status, body: { error: err.message, code: err.code } };
	}
	if (err instanceof ZodError) {
		return {
			status: 400,
			body: {
				error: "Validation failed",
				code: "validation_error",
				issues: err.issues.slice(0, 10).map((issue) => ({
					path: issue.path.join("."),
					message: issue.message,
				})),
			},
		};
	}
	return { status: 500, body: { error: "Internal server error", code: "internal_error" } };
}
