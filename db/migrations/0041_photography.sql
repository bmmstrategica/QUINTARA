-- Quintara, migration 0041: photography.
-- The photographs staff add for what the apps show: each experience, partner and service can have several, shown in
-- the order staff choose (the first is the cover). The library holds photographs kept for later, not shown anywhere.
-- The image bytes stay in media (and the bucket); this table says where each photograph is used.
CREATE TABLE photographs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id   UUID NOT NULL REFERENCES markets(id),
  area        TEXT NOT NULL CHECK (area IN ('experience', 'partner', 'service', 'library')),
  subject_id  UUID,
  media_id    UUID NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  -- Read aloud to people who cannot see the picture.
  alt_text    TEXT NOT NULL DEFAULT '' CHECK (char_length(alt_text) <= 200),
  caption     TEXT NOT NULL DEFAULT '' CHECK (char_length(caption) <= 160),
  -- Photographer or agency, when the photograph needs crediting.
  credit      TEXT NOT NULL DEFAULT '' CHECK (char_length(credit) <= 120),
  position    INTEGER NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 10000),
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((area = 'library') = (subject_id IS NULL))
);
CREATE INDEX photographs_subject_idx ON photographs (area, subject_id, position, created_at);
CREATE INDEX photographs_market_idx ON photographs (market_id, area, created_at DESC);
