-- House photographs: staff replace any photograph of the house photography (the page heroes, the menu pictures and
-- the stand-ins shown until an item has its own photographs) with Quintara's own, from the Photography section.
-- One replacement per scene in each city; without one, the apps show the photograph they ship with.
ALTER TABLE photographs DROP CONSTRAINT photographs_area_check;
ALTER TABLE photographs ADD CONSTRAINT photographs_area_check CHECK (area IN ('experience', 'partner', 'service', 'library', 'house'));
ALTER TABLE photographs ADD COLUMN scene TEXT CHECK (scene ~ '^[a-z0-9-]{2,40}$');
ALTER TABLE photographs DROP CONSTRAINT photographs_check;
ALTER TABLE photographs ADD CONSTRAINT photographs_subject_check
  CHECK (((area IN ('library', 'house')) = (subject_id IS NULL)) AND ((area = 'house') = (scene IS NOT NULL)));
CREATE UNIQUE INDEX photographs_house_scene_idx ON photographs (market_id, scene) WHERE area = 'house';
