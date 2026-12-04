-- Cities Quintara will open next, announced to members, guests and visitors ("Opening next: London, Spring 2027").
-- Kept apart from markets: an announced city needs no currency, plans or time zone until staff add it under Cities.
CREATE TABLE upcoming_cities (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  opening_label TEXT NOT NULL DEFAULT '' CHECK (char_length(opening_label) <= 60),
  note          TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 240),
  position      INTEGER NOT NULL DEFAULT 0,
  is_published  BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX upcoming_cities_name ON upcoming_cities (lower(name));

-- Who asked to hear when a city opens. Only signed-in people; removed with the city or the person.
CREATE TABLE upcoming_city_interest (
  city_id    UUID NOT NULL REFERENCES upcoming_cities(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (city_id, user_id)
);
CREATE INDEX upcoming_city_interest_user ON upcoming_city_interest (user_id);

-- Collections, "curated by the house": a card on the home page for a theme of the city's calendar ("The Winelands
-- Edit"), opening the experiences of one type. With no photograph of its own, the apps show the house photograph
-- for that type. Without any collections, the home page shows the city's largest types instead, as before.
CREATE TABLE home_collections (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id  UUID NOT NULL REFERENCES markets(id),
  title      TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 80),
  subtitle   TEXT NOT NULL DEFAULT '' CHECK (char_length(subtitle) <= 160),
  category   TEXT NOT NULL DEFAULT '' CHECK (char_length(category) <= 60),
  media_id   UUID REFERENCES media(id),
  alt_text   TEXT NOT NULL DEFAULT '' CHECK (char_length(alt_text) <= 200),
  position   INTEGER NOT NULL DEFAULT 0,
  is_active  BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX home_collections_market ON home_collections (market_id, position);
