import type { SessionInfo, UserRole } from "../core/api";
import type { EventRow } from "./db/rows";

export interface Env {
	/** Optional so the Worker boots and dry-runs without any D1 attached. */
	DB?: D1Database;
	UPLOADS?: R2Bucket;
	RESEND_API_KEY?: string;
	/** Optional From header for Resend; defaults to ShipJam's onboarding sender. */
	RESEND_FROM?: string;
	DISCORD_WEBHOOK_URL?: string;
	ASSETS: Fetcher;
}

export interface Viewer {
	session: SessionInfo;
	userId: string | null;
	role: UserRole;
	judgeId: string | null;
	teamProjectId: string | null;
}

export interface AppEnv {
	Bindings: Env;
	Variables: {
		db: D1Database;
		event: EventRow;
		viewer: Viewer;
	};
}
