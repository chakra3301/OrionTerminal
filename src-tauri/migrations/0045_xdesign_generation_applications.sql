CREATE TABLE xdesign_generation_applications (
    chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    turn_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('applying', 'applied')),
    PRIMARY KEY (chat_id, turn_id)
);

CREATE TRIGGER xdesign_generation_chat_deleted AFTER DELETE ON chats BEGIN
    DELETE FROM xdesign_generation_applications WHERE chat_id = OLD.id;
END;
