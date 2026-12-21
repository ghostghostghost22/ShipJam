/**
 * Canonical idempotent schema statements. MUST stay 100% in sync with
 * migrations/0001_init.sql - tests/worker/schema.test.ts enforces this.
 */
export const SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  phase TEXT NOT NULL DEFAULT 'registration' CHECK (phase IN ('registration','submissions','judging','deliberation','published')),
  scoring_mode TEXT NOT NULL DEFAULT 'pairwise' CHECK (scoring_mode IN ('pairwise','hybrid')),
  audience_enabled INTEGER NOT NULL DEFAULT 1 CHECK (audience_enabled IN (0,1)),
  audience_max_picks INTEGER NOT NULL DEFAULT 3 CHECK (audience_max_picks BETWEEN 1 AND 10),
  results_public INTEGER NOT NULL DEFAULT 0 CHECK (results_public IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1,
  floor_layout_json TEXT NOT NULL DEFAULT '{"width":1000,"height":600,"zones":[]}',
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tracks (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#6B7280',
  sponsor_name TEXT,
  max_winners INTEGER NOT NULL DEFAULT 1 CHECK (max_winners >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (event_id, name)
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('organizer','judge','team')),
  display_name TEXT NOT NULL,
  email TEXT,
  password_hash TEXT,
  coi_tags_json TEXT NOT NULL DEFAULT '[]',
  track_scope_json TEXT NOT NULL DEFAULT '[]',
  excluded_project_ids_json TEXT NOT NULL DEFAULT '[]',
  max_pairs INTEGER CHECK (max_pairs IS NULL OR max_pairs >= 0),
  checked_in INTEGER NOT NULL DEFAULT 0 CHECK (checked_in IN (0,1)),
  created_at TEXT NOT NULL,
  UNIQUE (event_id, email)
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('organizer','judge','team')),
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  track_scope_json TEXT NOT NULL DEFAULT '[]',
  project_id TEXT,
  judge_id TEXT,
  max_uses INTEGER NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
  uses INTEGER NOT NULL DEFAULT 0 CHECK (uses >= 0),
  expires_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  owner_user_id TEXT,
  title TEXT NOT NULL,
  tagline TEXT,
  team_name TEXT,
  description TEXT,
  demo_url TEXT,
  repo_url TEXT,
  image_url TEXT,
  image_key TEXT,
  tech_tags_json TEXT NOT NULL DEFAULT '[]',
  team_members_json TEXT NOT NULL DEFAULT '[]',
  table_code TEXT,
  map_x REAL,
  map_y REAL,
  coi_tags_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','withdrawn')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_tracks (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, track_id)
);
CREATE TABLE IF NOT EXISTS comparisons (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  judge_id TEXT NOT NULL,
  track_id TEXT,
  project_a_id TEXT NOT NULL,
  project_b_id TEXT NOT NULL,
  winner_id TEXT,
  decision TEXT NOT NULL CHECK (decision IN ('win_a','win_b','tie','skip','coi')),
  duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  note TEXT,
  superseded_by TEXT,
  created_at TEXT NOT NULL,
  CHECK (project_a_id <> project_b_id)
);
CREATE TABLE IF NOT EXISTS rubric_scores (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  judge_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  criteria_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  UNIQUE (event_id, judge_id, project_id)
);
CREATE TABLE IF NOT EXISTS ballots (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  voter_fingerprint_hash TEXT NOT NULL,
  project_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (event_id, voter_fingerprint_hash, project_id)
);
CREATE TABLE IF NOT EXISTS rating_snapshots (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  track_key TEXT NOT NULL,
  event_version INTEGER NOT NULL,
  computed_at TEXT NOT NULL,
  results_json TEXT NOT NULL,
  PRIMARY KEY (event_id, track_key)
);
CREATE TABLE IF NOT EXISTS rate_buckets (
  bucket_key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  actor_user_id TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tracks_event ON tracks(event_id);
CREATE INDEX IF NOT EXISTS idx_users_event ON users(event_id);
CREATE INDEX IF NOT EXISTS idx_sessions_event ON sessions(event_id);
CREATE INDEX IF NOT EXISTS idx_invites_event ON invites(event_id);
CREATE INDEX IF NOT EXISTS idx_projects_event_status ON projects(event_id, status);
CREATE INDEX IF NOT EXISTS idx_project_tracks_track ON project_tracks(track_id);
CREATE INDEX IF NOT EXISTS idx_comparisons_event_judge ON comparisons(event_id, judge_id);
CREATE INDEX IF NOT EXISTS idx_comparisons_event_superseded ON comparisons(event_id, superseded_by);
CREATE INDEX IF NOT EXISTS idx_rubrics_event ON rubric_scores(event_id);
CREATE INDEX IF NOT EXISTS idx_ballots_event_voter ON ballots(event_id, voter_fingerprint_hash);
CREATE INDEX IF NOT EXISTS idx_audit_event_created ON audit_logs(event_id, created_at);
CREATE INDEX IF NOT EXISTS idx_invites_project ON invites(project_id);
`;

export const SCHEMA_STATEMENTS: string[] = SCHEMA_SQL.split(";")
	.map((s) => s.trim())
	.filter((s) => s.length > 0);
