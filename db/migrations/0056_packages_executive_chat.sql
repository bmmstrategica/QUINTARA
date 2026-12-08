-- Quintara, migration 0056: experience packages for visitors to the city, and the Executive Group Chat.

/* ---------- Experience packages ---------- */
-- A package brings several experiences together at one price (e.g. "Cape Town, the Luxury Week" for tourists).
-- Staff edit what is inside, in order, and the price. Guests ask for dates; the Lifestyle Curator confirms.
CREATE TABLE experience_packages (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id     UUID NOT NULL REFERENCES markets(id),
  title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  audience      TEXT NOT NULL DEFAULT 'tourists' CHECK (audience IN ('tourists', 'members', 'everyone')),
  summary       TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 300),
  description   TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  price_minor   BIGINT NOT NULL CHECK (price_minor > 0),
  currency      CHAR(3) NOT NULL DEFAULT 'ZAR',
  price_basis   TEXT NOT NULL DEFAULT 'person' CHECK (price_basis IN ('person', 'couple', 'group')),
  days          INT NOT NULL DEFAULT 1 CHECK (days BETWEEN 1 AND 30),
  min_guests    INT NOT NULL DEFAULT 1 CHECK (min_guests BETWEEN 1 AND 50),
  max_guests    INT NOT NULL DEFAULT 8 CHECK (max_guests BETWEEN 1 AND 50),
  items         JSONB NOT NULL DEFAULT '[]'::jsonb,       -- [{ id, title, detail, duration, scene, experienceId }]
  included      TEXT[] NOT NULL DEFAULT '{}',
  scene         TEXT NOT NULL DEFAULT 'cape-town',
  image_id      UUID REFERENCES media(id),
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  position      INT NOT NULL DEFAULT 0,
  updated_by    UUID REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (min_guests <= max_guests)
);
CREATE INDEX experience_packages_market ON experience_packages (market_id, status, position);

CREATE TABLE package_requests (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id  UUID NOT NULL REFERENCES experience_packages(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date  DATE NOT NULL,
  guests      INT NOT NULL CHECK (guests BETWEEN 1 AND 50),
  notes       TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  quoted_minor BIGINT NOT NULL,                          -- the package price times guests (or the group price) when asked
  status      TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'declined', 'cancelled')),
  staff_note  TEXT NOT NULL DEFAULT '' CHECK (char_length(staff_note) <= 1000),
  decided_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at  TIMESTAMPTZ
);
CREATE INDEX package_requests_status ON package_requests (status, created_at);
CREATE INDEX package_requests_user ON package_requests (user_id, created_at);

-- The first package, for Cape Town: published, and editable in the console.
INSERT INTO experience_packages (market_id, title, audience, summary, description, price_minor, currency, price_basis, days, min_guests, max_guests, items, included, scene, status)
SELECT m.id, 'Cape Town, the Luxury Week', 'tourists',
  'Six days of the Cape at its finest: the Winelands, the peninsula from the air, Cape Point, the mountain on foot and a day on safari.',
  'Our signature journey for visitors to Cape Town. Each day is arranged privately by the Quintara Lifestyle Curator with a dedicated driver-guide, timed around the weather, and finished with dinner at one of our partner tables. Tell us your dates and party, and we confirm every booking before anything is paid.',
  6850000, m.currency_code, 'person', 6, 1, 8,
  '[
    {"id":"winelands","title":"Cape Winelands tour","detail":"A private day in Stellenbosch and Franschhoek: cellar tastings at three estates, lunch among the vines.","duration":"Full day","scene":"winelands","experienceId":null},
    {"id":"helicopter","title":"Helicopter flight over the peninsula","detail":"The Atlantic seaboard, the Twelve Apostles and Table Mountain from the air, from the V&A Waterfront.","duration":"30 minutes","scene":"atlantic-air","experienceId":null},
    {"id":"cape-point","title":"Cape Point and the Cape of Good Hope","detail":"Chapman''s Peak, Boulders Beach penguins and the lighthouse at the tip of the peninsula.","duration":"Full day","scene":"cape-town2","experienceId":null},
    {"id":"lions-head","title":"Lion''s Head sunrise hike","detail":"A guided climb for sunrise over the city and the two oceans, then breakfast in Sea Point.","duration":"Morning","scene":"cape-town","experienceId":null},
    {"id":"table-mountain","title":"Table Mountain hike and cableway","detail":"Up Platteklip Gorge with a guide, and down by the cableway at golden hour.","duration":"Half day","scene":"cape-town","experienceId":null},
    {"id":"safari","title":"Safari day","detail":"A private game drive at a Big Five reserve within reach of the city, with lunch in the bush.","duration":"Full day","scene":"safari","experienceId":null}
  ]'::jsonb,
  ARRAY['A private driver-guide every day', 'Airport transfers in both directions', 'Park and reserve fees', 'Lunch each touring day', 'Your Lifestyle Curator throughout'],
  'atlantic-air', 'published'
FROM markets m WHERE m.slug = 'cape-town';

/* ---------- The Executive Group Chat ---------- */
-- A private conversation for the executives the Super Administrator adds. Invisible to everyone else.
CREATE TABLE exec_chat_members (
  user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT '' CHECK (char_length(title) <= 80),     -- "Chief Financial Officer"
  division   TEXT NOT NULL DEFAULT '' CHECK (char_length(division) <= 80),
  added_by   UUID REFERENCES users(id),
  added_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_read  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE exec_chat_messages (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  kind       TEXT NOT NULL DEFAULT 'message' CHECK (kind IN ('message', 'kpi', 'system')),
  body       TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 4000),
  image_id   UUID REFERENCES media(id),
  division   TEXT NOT NULL DEFAULT '' CHECK (char_length(division) <= 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CHECK (kind <> 'message' OR body <> '' OR image_id IS NOT NULL)
);
CREATE INDEX exec_chat_messages_time ON exec_chat_messages (created_at);

-- Key performance indicators by division, kept and discussed in the group.
CREATE TABLE exec_kpis (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  division   TEXT NOT NULL CHECK (char_length(division) BETWEEN 2 AND 80),
  name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  period     TEXT NOT NULL CHECK (period ~ '^[0-9]{4}(-Q[1-4]|-[0-9]{2}|-H[12]|-FY)$'),
  target     NUMERIC(18, 2) NOT NULL,
  actual     NUMERIC(18, 2),
  unit       TEXT NOT NULL DEFAULT '' CHECK (char_length(unit) <= 20),
  direction  TEXT NOT NULL DEFAULT 'higher' CHECK (direction IN ('higher', 'lower')),
  owner_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  note       TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  archived_at TIMESTAMPTZ
);
CREATE INDEX exec_kpis_division ON exec_kpis (division, period);
