import { getDb } from "@/lib/db";
import type { ContextChip, ContextItemKind } from "@/features/context/contextProviders";

export type FollowUpSurface = "orion" | "archives" | "xdesign" | "rosie" | "fx";
export type FollowUpOwner = { surface: FollowUpSurface; ownerId: string };
export type FollowUpMessage = { text: string; attached?: ContextChip[] };
export type SavedFollowUp = FollowUpOwner & {
  id: string;
  scope: string;
  message: FollowUpMessage;
  state: "queued" | "sending";
};

const kinds: ReadonlySet<ContextItemKind> = new Set(["file", "folder", "problems", "terminal", "git-diff", "note", "code"]);

function isChip(value: unknown): value is ContextChip {
  if (!value || typeof value !== "object") return false;
  const chip = value as Partial<ContextChip>;
  return typeof chip.id === "string" && typeof chip.label === "string"
    && chip.kind !== undefined && kinds.has(chip.kind)
    && (chip.detail === undefined || typeof chip.detail === "string");
}

function isMessage(value: unknown): value is FollowUpMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as Partial<FollowUpMessage>;
  return typeof message.text === "string" && !!message.text.trim()
    && (message.attached === undefined || Array.isArray(message.attached) && message.attached.every(isChip));
}

export async function readFollowUp(owner: FollowUpOwner): Promise<SavedFollowUp | null> {
  const db = await getDb();
  const [row] = await db.select<(Pick<SavedFollowUp, "id" | "scope" | "state"> & { payload: string })[]>(
    "SELECT id, scope, payload, state FROM agent_follow_ups WHERE surface = $1 AND owner_id = $2",
    [owner.surface, owner.ownerId],
  );
  if (!row) return null;
  const message: unknown = JSON.parse(row.payload);
  if (!isMessage(message)) throw new Error("The saved follow-up could not be read.");
  return { ...owner, id: row.id, scope: row.scope, state: row.state, message };
}

export async function saveFollowUp(item: SavedFollowUp): Promise<boolean> {
  const db = await getDb();
  const result = await db.execute(
    `INSERT INTO agent_follow_ups (surface, owner_id, scope, id, payload, state)
     SELECT $1, $2, $3, $4, $5, $6
     WHERE ($1 = 'fx' AND $2 GLOB 'xdesign.fxThread.*' AND EXISTS (SELECT 1 FROM app_state WHERE key = $2))
        OR EXISTS (SELECT 1 FROM chats WHERE id = $2 AND $1 = COALESCE(origin,
          CASE WHEN project_id IS NULL THEN 'archives' ELSE 'orion' END))
     ON CONFLICT(surface, owner_id) DO NOTHING`,
    [item.surface, item.ownerId, item.scope, item.id, JSON.stringify(item.message), item.state],
  );
  return result.rowsAffected === 1;
}

export async function changeFollowUpState(item: SavedFollowUp, state: SavedFollowUp["state"]): Promise<boolean> {
  const db = await getDb();
  const result = await db.execute(
    `UPDATE agent_follow_ups SET state = $1
     WHERE surface = $2 AND owner_id = $3 AND id = $4 AND state = $5`,
    [state, item.surface, item.ownerId, item.id, item.state],
  );
  return result.rowsAffected === 1;
}

export async function deleteFollowUp(item: SavedFollowUp): Promise<boolean> {
  const db = await getDb();
  const result = await db.execute(
    "DELETE FROM agent_follow_ups WHERE surface = $1 AND owner_id = $2 AND id = $3 AND state = $4",
    [item.surface, item.ownerId, item.id, item.state],
  );
  return result.rowsAffected === 1;
}
