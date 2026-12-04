-- The home page wording (its headline and introduction) and what visitors read about experiences become editable
-- from the admin console's Descriptions page, like the other sections.
ALTER TABLE section_copy DROP CONSTRAINT IF EXISTS section_copy_key_check;
ALTER TABLE section_copy ADD CONSTRAINT section_copy_key_check CHECK (key IN (
  'qera', 'club', 'concierge', 'lifestyle', 'privileges', 'boutique', 'bookings', 'messaging', 'curator',
  'experiences', 'business', 'relationship', 'matching', 'services', 'partners', 'tv', 'membership', 'guest', 'notifications',
  'home', 'experiences_guests'));
