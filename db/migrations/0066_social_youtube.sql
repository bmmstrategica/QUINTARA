-- QÉRA Social Studio: YouTube joins the platforms a person can connect. Additive only: the platform lists widen,
-- nothing is removed. YouTube publishes through the YouTube Data API (videos.insert, resumable upload) with Google OAuth.
ALTER TABLE social_accounts DROP CONSTRAINT IF EXISTS social_accounts_platform_check;
ALTER TABLE social_accounts ADD CONSTRAINT social_accounts_platform_check
  CHECK (platform IN ('instagram', 'tiktok', 'youtube', 'linkedin', 'x', 'facebook', 'pinterest'));
ALTER TABLE social_variants DROP CONSTRAINT IF EXISTS social_variants_platform_check;
ALTER TABLE social_variants ADD CONSTRAINT social_variants_platform_check
  CHECK (platform IN ('instagram', 'tiktok', 'youtube', 'linkedin', 'x', 'facebook', 'pinterest'));

ALTER TABLE consent_events DROP CONSTRAINT IF EXISTS consent_events_consent_key_check;
ALTER TABLE consent_events ADD CONSTRAINT consent_events_consent_key_check
  CHECK (consent_key IN ('directory_listing', 'marketing_email', 'suggestions', 'guest_terms', 'calendar', 'whatsapp', 'auto_renew', 'push', 'qera_gmail', 'qera_calendar', 'qera_memory',
    'qera_social_instagram', 'qera_social_tiktok', 'qera_social_youtube', 'qera_social_linkedin', 'qera_social_x', 'qera_social_facebook', 'qera_social_pinterest', 'qera_social_autonomy'));

INSERT INTO qera_features (key, enabled, audience, stage, note) VALUES
  ('social_youtube', true, 'everyone', 'live', 'YouTube video publishing (private until the YouTube API compliance audit; about six uploads a day on the default quota)')
ON CONFLICT (key) DO NOTHING;
