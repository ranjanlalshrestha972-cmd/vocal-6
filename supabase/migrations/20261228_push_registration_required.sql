-- Vocal 6 Tournament: allow pre-registration Web Push subscriptions and mute/unmute.
-- Run in Supabase SQL Editor (or via `psql "$DATABASE_URL" -f ...`).
-- Non-destructive: preserves all existing rows and relationships.

ALTER TABLE v6.push_subscriptions
  ADD COLUMN IF NOT EXISTS subscriber_token TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS muted BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE v6.push_subscriptions
  ALTER COLUMN registration_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS push_subscriptions_token_idx
  ON v6.push_subscriptions (subscriber_token);

CREATE INDEX IF NOT EXISTS push_subscriptions_active_idx
  ON v6.push_subscriptions (subscriber_token, enabled)
  WHERE enabled = TRUE;
