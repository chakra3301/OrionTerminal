ALTER TABLE rosie_scheduled_research ADD COLUMN kind TEXT NOT NULL DEFAULT 'archives'
    CHECK (kind IN ('archives', 'orion', 'fx', 'website'));
ALTER TABLE rosie_scheduled_research ADD COLUMN payload_json TEXT;

UPDATE rosie_scheduled_research
SET answer = replace(replace(replace(answer,
    'Scheduled research cancelled.', 'Scheduled task cancelled.'),
    'Research paused.', 'Task paused.'),
    'Research was interrupted.', 'Task was interrupted.')
WHERE state IN ('cancelled', 'paused');
