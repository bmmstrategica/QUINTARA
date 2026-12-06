-- Quintara TV: staff mark a programme (series) or an episode "coming soon", with an optional premiere date. Until it
-- is lifted, viewers see the details and the date, but not the video.
ALTER TABLE tv_series ADD COLUMN coming_soon BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tv_series ADD COLUMN premieres_on DATE;
ALTER TABLE tv_episodes ADD COLUMN coming_soon BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tv_episodes ADD COLUMN premieres_on DATE;
