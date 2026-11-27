CREATE TABLE agent_follow_ups (
    surface TEXT NOT NULL CHECK (surface IN ('orion', 'archives', 'xdesign', 'rosie', 'fx')),
    owner_id TEXT NOT NULL,
    scope TEXT NOT NULL,
    id TEXT NOT NULL,
    payload TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'sending')),
    PRIMARY KEY (surface, owner_id)
);

CREATE TRIGGER agent_follow_ups_chat_deleted AFTER DELETE ON chats BEGIN
    DELETE FROM agent_follow_ups WHERE surface <> 'fx' AND owner_id = OLD.id;
END;

CREATE TRIGGER agent_follow_ups_fx_thread_deleted AFTER DELETE ON app_state
WHEN OLD.key GLOB 'xdesign.fxThread.*' BEGIN
    DELETE FROM agent_follow_ups WHERE surface = 'fx' AND owner_id = OLD.key;
END;
