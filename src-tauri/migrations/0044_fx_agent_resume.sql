CREATE TABLE fx_agent_run_checkpoints (
    chat_id TEXT PRIMARY KEY REFERENCES app_state(key) ON DELETE CASCADE,
    turn_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('running', 'completed', 'failed', 'cancelled')),
    tool_in_flight TEXT,
    tools_finished INTEGER NOT NULL DEFAULT 0,
    answer TEXT NOT NULL DEFAULT '',
    resume_json TEXT
);

CREATE TRIGGER fx_agent_run_thread_deleted AFTER DELETE ON app_state
WHEN OLD.key GLOB 'xdesign.fxThread.*' BEGIN
    DELETE FROM fx_agent_run_checkpoints WHERE chat_id = OLD.key;
END;
