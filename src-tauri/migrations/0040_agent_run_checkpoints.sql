CREATE TABLE orion_agent_run_checkpoints (
    chat_id TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
    turn_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('running', 'completed', 'failed', 'cancelled')),
    tool_in_flight TEXT,
    tools_finished INTEGER NOT NULL DEFAULT 0,
    answer TEXT NOT NULL DEFAULT ''
);

CREATE TRIGGER orion_agent_run_chat_deleted AFTER DELETE ON chats BEGIN
    DELETE FROM orion_agent_run_checkpoints WHERE chat_id = OLD.id;
END;
