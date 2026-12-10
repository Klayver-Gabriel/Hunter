BEGIN;
CREATE TABLE IF NOT EXISTS hunter_themes (
  owner_id uuid NOT NULL REFERENCES hunter_users(id),
  id text NOT NULL,
  title text NOT NULL,
  theme jsonb NOT NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX IF NOT EXISTS hunter_themes_owner ON hunter_themes(owner_id, updated_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS hunter_theme_preferences (
  owner_id uuid PRIMARY KEY REFERENCES hunter_users(id),
  default_theme_id text NOT NULL DEFAULT 'preset_codex',
  sheet_themes jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS hunter_shared_themes (
  share_id text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES hunter_users(id),
  theme_id text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  theme jsonb NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hunter_shared_themes_owner ON hunter_shared_themes(owner_id, created_at DESC) WHERE revoked_at IS NULL;
COMMIT;
