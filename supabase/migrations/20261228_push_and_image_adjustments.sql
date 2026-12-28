-- Vocal 6 Tournament: Web Push subscriptions, notification dedupe, and leaderboard image adjustments.
-- Run in Supabase SQL Editor (or apply via `psql "$DATABASE_URL" -f ...`).
-- All objects live in the existing `v6` schema; no existing tables or data are modified or removed.

CREATE TABLE IF NOT EXISTS v6.push_subscriptions (
  id              BIGSERIAL PRIMARY KEY,
  registration_id BIGINT NOT NULL REFERENCES v6.registrations(id) ON DELETE CASCADE,
  endpoint        TEXT NOT NULL UNIQUE,
  p256dh          TEXT NOT NULL,
  auth            TEXT NOT NULL,
  enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  preferences     JSONB NOT NULL DEFAULT '{"newTournaments":true,"registrationOpening":true,"announcements":true,"tournamentUpdates":true}'::jsonb,
  user_agent      TEXT NOT NULL DEFAULT '',
  last_error      TEXT,
  last_error_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS push_subscriptions_registration_idx
  ON v6.push_subscriptions (registration_id);

CREATE INDEX IF NOT EXISTS push_subscriptions_enabled_idx
  ON v6.push_subscriptions (enabled) WHERE enabled = TRUE;

-- Event log used to guarantee one notification per tournament status event,
-- even across serverless (Vercel) instances.
CREATE TABLE IF NOT EXISTS v6.notification_events (
  id            BIGSERIAL PRIMARY KEY,
  event_key     TEXT NOT NULL UNIQUE,
  tournament_id BIGINT,
  category      TEXT NOT NULL,
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  url           TEXT NOT NULL,
  sent_count    INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Preserve the original uploaded leaderboard photo alongside the adjusted image.
-- Existing `image_path` continues to be what the public website displays.
ALTER TABLE v6.leaderboard_slots
  ADD COLUMN IF NOT EXISTS image_original_path TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS image_adjustments   JSONB NOT NULL DEFAULT '{}'::jsonb;
