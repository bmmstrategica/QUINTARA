-- QÉRA Social for members and visitors, and the QÉRA Partner Portal.

-- What a member or visitor shows when they opt in to be suggested.
ALTER TABLE qera_profile_settings
  ADD COLUMN social_show_interests BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN social_from TEXT NOT NULL DEFAULT '' CHECK (char_length(social_from) <= 80);  -- "London", for visitors

-- Introductions that involve a visitor (members among themselves use connections).
-- Contact details are revealed to both only once the other person accepts.
CREATE TABLE qera_intros (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note         TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 300),
  status       TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'accepted', 'declined')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at   TIMESTAMPTZ,
  CHECK (from_user <> to_user),
  UNIQUE (from_user, to_user)
);
CREATE INDEX qera_intros_to ON qera_intros (to_user, status);

-- Partner Portal: staff invite a partner's contact by email; the link in that email, opened while signed in, gives
-- that account the portal for that partner. Only a hash of the invitation is kept.
CREATE TABLE partner_portal_invites (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id   UUID NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  email        TEXT NOT NULL CHECK (char_length(email) BETWEEN 3 AND 200),
  token_hash   TEXT NOT NULL UNIQUE,
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL DEFAULT now() + interval '14 days',
  accepted_at  TIMESTAMPTZ,
  accepted_by  UUID REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE partner_portal_users (
  partner_id   UUID NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (partner_id, user_id)
);
CREATE INDEX partner_portal_users_user ON partner_portal_users (user_id);
