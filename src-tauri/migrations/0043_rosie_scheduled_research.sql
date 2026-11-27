CREATE TABLE rosie_scheduled_research (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    due_at INTEGER NOT NULL,
    provider_binding TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'scheduled'
        CHECK (state IN ('scheduled', 'running', 'paused', 'done', 'failed', 'cancelled')),
    attempt TEXT,
    lease_until INTEGER,
    answer TEXT NOT NULL DEFAULT '',
    attachment_json TEXT
);

CREATE INDEX rosie_scheduled_research_due ON rosie_scheduled_research(state, due_at);
CREATE INDEX rosie_scheduled_research_chat ON rosie_scheduled_research(chat_id);

CREATE TRIGGER rosie_research_chat_deleted AFTER DELETE ON chats BEGIN
    DELETE FROM rosie_scheduled_research WHERE chat_id = OLD.id;
END;
