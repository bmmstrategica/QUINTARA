-- Where a photograph is held in its frame: staff drag it in the console's Photography section to choose the part that
-- stays in view when a screen crops it (wide headers, square cards, phones). Percentages across and down; 50/50 is the
-- centre, as before.
ALTER TABLE photographs ADD COLUMN focus_x SMALLINT NOT NULL DEFAULT 50 CHECK (focus_x BETWEEN 0 AND 100);
ALTER TABLE photographs ADD COLUMN focus_y SMALLINT NOT NULL DEFAULT 50 CHECK (focus_y BETWEEN 0 AND 100);
