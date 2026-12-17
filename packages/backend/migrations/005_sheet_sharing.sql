BEGIN;

CREATE TABLE IF NOT EXISTS hunter_sheet_shares (
  id uuid PRIMARY KEY,
  sheet_id uuid NOT NULL REFERENCES hunter_sheets(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES hunter_campaigns(id) ON DELETE CASCADE,
  target_user_id uuid NOT NULL REFERENCES hunter_users(id) ON DELETE CASCADE,
  granted_by uuid NOT NULL REFERENCES hunter_users(id),
  permission text NOT NULL CHECK (permission IN ('view', 'edit')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sheet_id, campaign_id, target_user_id)
);
CREATE INDEX IF NOT EXISTS hunter_sheet_shares_sheet
  ON hunter_sheet_shares(sheet_id, campaign_id);
CREATE INDEX IF NOT EXISTS hunter_sheet_shares_target
  ON hunter_sheet_shares(target_user_id, sheet_id);

CREATE TABLE IF NOT EXISTS hunter_sheet_share_links (
  id uuid PRIMARY KEY,
  sheet_id uuid NOT NULL REFERENCES hunter_sheets(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES hunter_users(id),
  token_hash text NOT NULL UNIQUE,
  permission text NOT NULL CHECK (permission IN ('view', 'edit')),
  label text NOT NULL DEFAULT '' CHECK (length(label) <= 120),
  expires_at timestamptz NULL,
  revoked_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hunter_sheet_share_links_sheet
  ON hunter_sheet_share_links(sheet_id, created_at DESC);

COMMIT;
