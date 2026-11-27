CREATE TABLE agent_workflow_tasks (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0,
    checkpoint_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX agent_workflow_tasks_chat ON agent_workflow_tasks(chat_id);

CREATE TRIGGER agent_workflow_chat_deleted AFTER DELETE ON chats BEGIN
    DELETE FROM agent_workflow_tasks WHERE chat_id = OLD.id;
END;
