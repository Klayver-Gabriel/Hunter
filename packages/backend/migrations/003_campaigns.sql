BEGIN;
CREATE TABLE IF NOT EXISTS hunter_campaigns (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES hunter_users(id),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  invite_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hunter_campaigns_owner ON hunter_campaigns(owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS hunter_campaign_members (
  campaign_id uuid NOT NULL REFERENCES hunter_campaigns(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES hunter_users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, user_id)
);
CREATE INDEX IF NOT EXISTS hunter_campaign_members_user ON hunter_campaign_members(user_id, campaign_id);

CREATE TABLE IF NOT EXISTS hunter_campaign_join_requests (
  id uuid PRIMARY KEY,
  campaign_id uuid NOT NULL REFERENCES hunter_campaigns(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES hunter_users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, user_id)
);
CREATE INDEX IF NOT EXISTS hunter_campaign_requests_owner ON hunter_campaign_join_requests(campaign_id, status, created_at);
CREATE INDEX IF NOT EXISTS hunter_campaign_requests_user ON hunter_campaign_join_requests(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS hunter_campaign_characters (
  campaign_id uuid NOT NULL REFERENCES hunter_campaigns(id) ON DELETE CASCADE,
  sheet_id uuid NOT NULL REFERENCES hunter_sheets(id) ON DELETE CASCADE,
  linked_by uuid NOT NULL REFERENCES hunter_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, sheet_id)
);
CREATE INDEX IF NOT EXISTS hunter_campaign_characters_sheet ON hunter_campaign_characters(sheet_id, campaign_id);
COMMIT;
