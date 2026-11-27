import { getDb } from "@/lib/db";
import type { AppChatMessage } from "@/store/appChatStore";

export type GenerationTarget =
  | { kind: "design"; brief: string }
  | { kind: "svg" }
  | { kind: "photo"; repaired?: true }
  | { kind: "raster"; aspect: number; photo?: true }
  | { kind: "html"; boardId?: string; priorDigest: string | null; refine: boolean; repaired: boolean };

export type GenerationApplication = "applying" | "applied" | "rejected";

export function decodeGenerationTarget(value?: string): GenerationTarget | null {
  if (!value) return null;
  try {
    const data = JSON.parse(value) as Record<string, unknown> | null;
    if (data?.kind === "design" && typeof data.brief === "string") return { kind: "design", brief: data.brief };
    if (data?.kind === "svg") return { kind: "svg" };
    if (data?.kind === "photo" && (data.repaired === undefined || data.repaired === true)) {
      return { kind: "photo", ...(data.repaired ? { repaired: true } : {}) };
    }
    if (data?.kind === "raster" && typeof data.aspect === "number" && data.aspect >= 0.1 && data.aspect <= 10) {
      if (data.photo !== undefined && data.photo !== true) return null;
      return { kind: "raster", aspect: data.aspect, ...(data.photo ? { photo: true } : {}) };
    }
    if (data?.kind === "html" && (data.boardId === undefined || typeof data.boardId === "string")
      && (data.priorDigest === null || (typeof data.priorDigest === "string" && /^[a-f0-9]{64}$/.test(data.priorDigest)))
      && typeof data.refine === "boolean" && typeof data.repaired === "boolean") {
      return { kind: "html", boardId: data.boardId, priorDigest: data.priorDigest, refine: data.refine, repaired: data.repaired };
    }
  } catch {
    return null;
  }
  return null;
}

export function completedGeneration(messages: AppChatMessage[]) {
  const reply = messages.at(-1);
  const prompt = messages.at(-2);
  if (reply?.role !== "assistant" || reply.pending || prompt?.role !== "user" || reply.checkpointTurnId !== prompt.id
    || !prompt.recoveryCanvas) return null;
  const target = decodeGenerationTarget(prompt.recoveryGeneration);
  return target ? { prompt, reply, target } : null;
}

export async function generationHtmlDigest(html: string | null) {
  if (html === null) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(html));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function generationApplication(chatId: string, turnId: string): Promise<GenerationApplication | null> {
  const db = await getDb();
  const rows = await db.select<{ state: GenerationApplication }[]>(
    "SELECT CASE WHEN photo_rejected = 1 THEN 'rejected' ELSE state END AS state FROM xdesign_generation_applications WHERE chat_id = $1 AND turn_id = $2",
    [chatId, turnId],
  );
  return rows[0]?.state ?? null;
}

export async function claimGenerationApplication(chatId: string, turnId: string) {
  const db = await getDb();
  const result = await db.execute(
    `INSERT INTO xdesign_generation_applications (chat_id, turn_id, state)
      SELECT run.chat_id, run.turn_id, 'applying'
      FROM orion_agent_run_checkpoints AS run JOIN chats ON chats.id = run.chat_id
      WHERE run.chat_id = $1 AND run.turn_id = $2 AND run.state = 'completed' AND chats.origin = 'xdesign'
      ON CONFLICT(chat_id, turn_id) DO NOTHING`,
    [chatId, turnId],
  );
  return result.rowsAffected === 1;
}

export async function finishGenerationApplication(chatId: string, turnId: string) {
  const db = await getDb();
  await db.execute(
    "UPDATE xdesign_generation_applications SET state = 'applied' WHERE chat_id = $1 AND turn_id = $2 AND state = 'applying' AND photo_rejected = 0",
    [chatId, turnId],
  );
}

export async function rejectPhotoGenerationApplication(chatId: string, turnId: string) {
  const db = await getDb();
  await db.execute(
    "UPDATE xdesign_generation_applications SET photo_rejected = 1 WHERE chat_id = $1 AND turn_id = $2 AND state = 'applying'",
    [chatId, turnId],
  );
}
