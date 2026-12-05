-- Announcements: what Quintara broadcasts from the console to the public and to members ("Applications for The
-- Penthouse Sessions close on 15 December"). Each is for everyone (members, guests and visitors) or for members
-- only, in one city or in every city (market_id NULL), and shows between its optional start and end.
CREATE TABLE announcements (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id    UUID REFERENCES markets(id) ON DELETE CASCADE,
  title        TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  body         TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 1000),
  audience     TEXT NOT NULL DEFAULT 'everyone' CHECK (audience IN ('everyone', 'members')),
  link_url     TEXT NOT NULL DEFAULT '' CHECK (char_length(link_url) <= 300),
  link_label   TEXT NOT NULL DEFAULT '' CHECK (char_length(link_label) <= 40),
  is_published BOOLEAN NOT NULL DEFAULT true,
  starts_at    TIMESTAMPTZ,
  ends_at      TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX announcements_live ON announcements (is_published, market_id);
