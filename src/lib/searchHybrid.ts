import {
  getDb,
  searchArchive,
  type SearchHit,
  type NoteKind,
  type SearchEntityType,
  type ChatOrigin,
} from "@/lib/db";
import { semanticSearch, type SemanticHit } from "@/lib/semanticSearch";
import { appRegistry } from "@/plugins/appRegistry";
import { log } from "./log";

/** Minimum cosine score for a semantic-only hit to surface. The query
 * embedding is L2-normalized so this is a dot product; ~0.35 keeps loose
 * conceptual matches while filtering noise. */
const SEMANTIC_FLOOR = 0.35;

type EnrichRow = {
  id: string;
  entity_type: SearchEntityType;
  title: string;
  body_excerpt: string;
  note_kind: NoteKind | null;
  chat_origin: ChatOrigin | null;
};

/** Pull title + a short body excerpt for a batch of semantic-only hits so
 * they render with proper UI affordance alongside FTS5 results. Reads from
 * the canonical tables (notes / chats / assets) rather than search_index so
 * we get full plaintext (not just the FTS-tokenized columns). */
async function enrichSemanticHits(
  hits: SemanticHit[],
  signal?: AbortSignal,
): Promise<Map<string, EnrichRow>> {
  if (hits.length === 0) return new Map();
  const db = await getDb();
  const byKind = new Map<SearchEntityType, string[]>();
  for (const h of hits) {
    const arr = byKind.get(h.kind) ?? [];
    arr.push(h.id);
    byKind.set(h.kind, arr);
  }
  const out = new Map<string, EnrichRow>();
  const noteIds = byKind.get("note") ?? [];
  if (noteIds.length > 0 && !signal?.aborted) {
    const placeholders = noteIds.map((_, i) => `$${i + 1}`).join(",");
    const rows = await db.select<
      Array<{
        id: string;
        title: string;
        plaintext: string;
        kind: NoteKind;
      }>
    >(
      `SELECT id, title, plaintext, kind
         FROM notes
        WHERE id IN (${placeholders})`,
      noteIds,
    );
    for (const r of rows) {
      out.set(`note:${r.id}`, {
        id: r.id,
        entity_type: "note",
        title: r.title || "Untitled",
        body_excerpt: (r.plaintext ?? "").slice(0, 160),
        note_kind: r.kind,
        chat_origin: null,
      });
    }
  }
  const chatIds = byKind.get("chat") ?? [];
  if (chatIds.length > 0 && !signal?.aborted) {
    const placeholders = chatIds.map((_, i) => `$${i + 1}`).join(",");
    const rows = await db.select<
      Array<{ id: string; title: string; searchable_text: string; origin: ChatOrigin | null }>
    >(
      `SELECT id, title, searchable_text, origin
         FROM chats
        WHERE id IN (${placeholders})`,
      chatIds,
    );
    for (const r of rows) {
      out.set(`chat:${r.id}`, {
        id: r.id,
        entity_type: "chat",
        title: r.title || "Untitled chat",
        body_excerpt: (r.searchable_text ?? "").slice(0, 160),
        note_kind: null,
        chat_origin: r.origin,
      });
    }
  }
  const assetIds = byKind.get("asset") ?? [];
  if (assetIds.length > 0 && !signal?.aborted) {
    const placeholders = assetIds.map((_, i) => `$${i + 1}`).join(",");
    const rows = await db.select<
      Array<{ id: string; title: string | null; original_name: string }>
    >(
      `SELECT id, title, original_name
         FROM assets
        WHERE id IN (${placeholders})`,
      assetIds,
    );
    for (const r of rows) {
      out.set(`asset:${r.id}`, {
        id: r.id,
        entity_type: "asset",
        title: r.title || r.original_name || "Asset",
        body_excerpt: "",
        note_kind: null,
        chat_origin: null,
      });
    }
  }
  return out;
}

export const isArchiveHitVisible = (hit: SearchHit) =>
  (hit.chatOrigin !== "orion" || appRegistry.has("orion")) &&
  (hit.chatOrigin !== "xdesign" || appRegistry.has("xdesign"));

/** Spotlight can publish validated keywords before deciding whether to run
 * inference. Other callers retain parallel lookup and one final result. */
export async function searchHybrid(
  query: string,
  limit = 20,
  progressive?: { onKeywords: (hits: SearchHit[]) => void; signal?: AbortSignal },
): Promise<SearchHit[]> {
  const trimmed = query.trim();
  const signal = progressive?.signal;
  if (!trimmed || limit <= 0 || signal?.aborted) return [];

  const [ftsHits, parallelHits] = progressive
    ? [await searchArchive(trimmed, limit, undefined, signal), null] as const
    : await Promise.all([
        searchArchive(trimmed, limit),
        semanticSearch(trimmed, limit, SEMANTIC_FLOOR),
      ]);
  if (signal?.aborted) return [];

  const seen = new Set<string>();
  const keywords: SearchHit[] = [];
  for (const h of ftsHits) {
    const key = `${h.entityType}:${h.entityId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (isArchiveHitVisible(h)) keywords.push(h);
    if (keywords.length === limit) break;
  }
  progressive?.onKeywords(keywords);
  if (keywords.length === limit || signal?.aborted) return keywords;

  try {
    const semHits = parallelHits ?? await semanticSearch(trimmed, limit, SEMANTIC_FLOOR, signal);
    if (signal?.aborted) return keywords;
    const semOnly = semHits.filter(h => {
      const key = `${h.kind}:${h.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!semOnly.length) return keywords;

    const enriched = await enrichSemanticHits(semOnly, signal);
    if (signal?.aborted) return keywords;
    const merged = [...keywords];
    for (const h of semOnly) {
      if (merged.length >= limit) break;
      const e = enriched.get(`${h.kind}:${h.id}`);
      if (!e) continue;
      const hit: SearchHit = {
        entityId: e.id,
        entityType: e.entity_type,
        title: e.title,
        snippet: e.body_excerpt,
        noteKind: e.note_kind,
        chatOrigin: e.chat_origin,
      };
      if (isArchiveHitVisible(hit)) merged.push(hit);
    }
    return merged;
  } catch (error) {
    if (!progressive) throw error;
    if (!signal?.aborted) log.warn("spotlight semantic search failed", error);
    return keywords;
  }
}
