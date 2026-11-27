ALTER TABLE xdesign_generation_applications ADD COLUMN photo_rejected INTEGER NOT NULL DEFAULT 0 CHECK (photo_rejected IN (0, 1));
