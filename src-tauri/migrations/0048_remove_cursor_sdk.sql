-- Keep model preferences, chats and run records. Existing selections require
-- explicit reselection, so background work does not switch accounts on upgrade.
DELETE FROM providers WHERE kind = 'cursor_sdk';
