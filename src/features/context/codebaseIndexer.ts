import { create } from "zustand";
import { ipc, type TreeNode } from "@/lib/ipc";
import {
  listCodeFileHashes,
  listCodeChunks,
  replaceCodeChunks,
  getCodeFileHash,
  type CodeIndexChange,
} from "@/lib/db";
import {
  embed,
  embedBatch,
  hashText,
  serializeVector,
  deserializeVector,
  cosineSimilarity,
} from "@/lib/embeddings";
import { chunkCode, chunkEmbedText, looksMinified } from "./codeChunker";
import { useProjectStore } from "@/store/projectStore";
import { log } from "@/lib/log";
import { beginOrionActivity } from "@/apps/orion/runtimeActivity";

/** Source extensions worth indexing. Everything else (binaries, lockfiles,
 * JSON blobs) only adds noise to retrieval. */
const CODE_EXT = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs",
  "rs", "py", "go", "java", "kt", "swift",
  "c", "h", "m", "cpp", "hpp", "cc", "cs",
  "rb", "php", "css", "scss", "less", "html",
  "vue", "svelte", "sql", "sh", "zsh", "bash",
  "toml", "yaml", "yml", "md",
]);
const MAX_FILE_CHARS = 200_000;
const EMBED_BATCH = 8;
const EMBEDDING_DIMENSIONS = 384;
const MIN_SCORE = 0.25;

type IndexState = {
  state: "idle" | "indexing" | "ready";
  total: number;
  done: number;
};

export const useCodebaseIndex = create<IndexState>(() => ({
  state: "idle",
  total: 0,
  done: 0,
}));

export type CodeHit = {
  path: string; // project-relative
  hash: string;
  startLine: number;
  endLine: number;
  score: number;
};

function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

function collectCodeFiles(tree: TreeNode, root: string): string[] {
  const out: string[] = [];
  const walk = (n: TreeNode) => {
    for (const c of n.children ?? []) {
      if (c.is_dir) walk(c);
      else if (CODE_EXT.has(extOf(c.name))) {
        const path = relPath(root, c.path);
        if (path) out.push(path);
      }
    }
  };
  walk(tree);
  return out;
}

function rootPrefix(root: string): string {
  return root.replaceAll("\\", "/").replace(/\/+$/, "") + "/";
}

function relPath(root: string, abs: string): string | null {
  const prefix = rootPrefix(root);
  const normalized = abs.replaceAll("\\", "/");
  if (!normalized.startsWith(prefix)) return null;
  const path = normalized.slice(prefix.length);
  return path.split("/").some(part => !part || part === "." || part === "..") ? null : path;
}

// In-memory vectors for search — rebuilt lazily after any index write.
let searchCache: {
  projectId: string;
  rows: Array<Omit<CodeHit, "score"> & { vector: Float32Array }>;
} | null = null;

let cacheRevision = 0;

function invalidateSearchCache(projectId?: string): void {
  cacheRevision++;
  if (!projectId || searchCache?.projectId === projectId) searchCache = null;
}

type IndexFile = { projectId: string; root: string; path: string };
type FileJob = { timer?: ReturnType<typeof setTimeout> };
const jobs = new Map<string, FileJob>();
const writes = new Map<string, ReturnType<typeof replaceCodeChunks>>();

function finishSweepIfSettled(): void {
  const { state, done, total } = useCodebaseIndex.getState();
  if (state === "indexing" && done === total && jobs.size === 0) {
    useCodebaseIndex.setState({ state: "ready" });
  }
}

async function prepareChange(
  { projectId, path }: IndexFile,
  absolute: string,
  expectedHash: string | null,
  removed: boolean,
  current: () => boolean,
): Promise<CodeIndexChange | null> {
  const content = removed ? "" : await ipc.readFile(absolute);
  if (!current()) return null;
  const skipped = content.length > MAX_FILE_CHARS || looksMinified(content);
  if (removed || skipped || !content.trim()) {
    if (expectedHash === null) return null;
    return {
      projectId, path, expectedHash, hash: null, expectedCount: 0, chunks: [],
      kind: removed ? "removed" : skipped ? "skipped" : "empty",
    };
  }
  const hash = await hashText(content);
  if (!current() || hash === expectedHash) return null;

  const chunks = chunkCode(content);
  const rows: CodeIndexChange["chunks"] = [];
  for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
    const batch = chunks.slice(i, i + EMBED_BATCH);
    const vectors = await embedBatch(batch.map((c) => chunkEmbedText(path, c)));
    if (!current()) return null;
    if (vectors.length !== batch.length) throw new Error("Incomplete code embedding batch");
    for (const [j, chunk] of batch.entries()) {
      const vector = vectors[j];
      if (!(vector instanceof Float32Array) || vector.length !== EMBEDDING_DIMENSIONS || !vector.every(Number.isFinite)) {
        throw new Error("Invalid code embedding");
      }
      const { idx, startLine, endLine } = chunk;
      rows.push({ idx, startLine, endLine, vector: serializeVector(vector) });
    }
  }
  return { projectId, path, expectedHash, hash, kind: "replace", expectedCount: chunks.length, chunks: rows };
}

async function indexOneFile(
  file: IndexFile,
  knownHash: string | null | undefined,
  removed: boolean,
  job: FileJob = {},
): Promise<boolean> {
  const { projectId, root, path } = file;
  const absolute = rootPrefix(root) + path;
  const current = () => jobs.get(absolute) === job;
  if (jobs.has(absolute) && !current()) return false;
  jobs.set(absolute, job);
  try {
    // A dispatched transaction cannot be cancelled. Even a save reverting to
    // the original text must compare against its outcome, not an old snapshot.
    const pending = writes.get(absolute);
    if (pending) {
      await pending.catch(() => undefined);
      knownHash = undefined;
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!current()) return false;
      const expectedHash = knownHash === undefined ? await getCodeFileHash(projectId, path) : knownHash;
      if (!current()) return false;
      const request = await prepareChange(file, absolute, expectedHash, removed, current);
      if (!request || !current()) return false;
      const write = replaceCodeChunks(request);
      writes.set(absolute, write);
      try {
        const outcome = await write;
        if (outcome === "committed") {
          invalidateSearchCache(projectId);
          return current();
        }
        if (outcome === "unchanged") return false;
        knownHash = undefined;
      } finally {
        writes.delete(absolute);
      }
    }
    throw new Error("Code index changed during retry");
  } finally {
    if (current()) jobs.delete(absolute);
  }
}

let runningGeneration: number | null = null;
let queued: { projectId: string; root: string } | null = null;
let generation = 0;
let kickTimer: ReturnType<typeof setTimeout> | null = null;
let stopProjectSubscription: (() => void) | null = null;

/** Full hash-aware sweep: new/changed files re-embed, deleted files drop.
 * Serial on purpose — inference runs in the worker, so this never janks
 * the UI; serializing just keeps memory flat. */
export async function indexCodebase(projectId: string, root: string): Promise<void> {
  if (runningGeneration === generation) {
    queued = { projectId, root };
    return;
  }
  const runGeneration = generation;
  const endActivity = beginOrionActivity(
    "codebase-index",
    "Wait for Orion's codebase index to finish before disabling the plugin.",
  );
  runningGeneration = runGeneration;
  try {
    const tree = await ipc.readDirTree(root, 10);
    if (runGeneration !== generation) return;
    const files = collectCodeFiles(tree, root);
    const stored = await listCodeFileHashes(projectId);
    if (runGeneration !== generation) return;
    const current = new Set(files);
    const missing = [...stored.keys()].filter(path => !current.has(path));

    useCodebaseIndex.setState({ state: "indexing", total: files.length + missing.length, done: 0 });
    let changed = 0;
    let failed = false;
    for (const path of [...missing, ...files]) {
      if (runGeneration !== generation) return;
      try {
        if (await indexOneFile({ projectId, root, path }, stored.get(path) ?? null, !current.has(path))) {
          changed++;
        }
      } catch (e) {
        failed = true;
        log.warn("code file index failed", e);
      }
      if (runGeneration !== generation) return;
      useCodebaseIndex.setState((s) => ({ done: s.done + 1 }));
    }
    if (runGeneration !== generation) return;
    if (failed) useCodebaseIndex.setState({ state: "idle" });
    else finishSweepIfSettled();
    if (changed > 0) log.info(`codebase index: ${changed} file(s) updated`);
  } catch (e) {
    if (runGeneration !== generation) return;
    log.warn("codebase index failed", e);
    useCodebaseIndex.setState({ state: "idle", total: 0, done: 0 });
  } finally {
    if (runningGeneration === runGeneration) runningGeneration = null;
    endActivity();
    if (queued && runGeneration === generation) {
      const next = queued;
      queued = null;
      void indexCodebase(next.projectId, next.root);
    }
  }
}

function scheduleProjectIndex(project: { id: string; root_path: string } | null): void {
  if (!project) return;
  if (kickTimer) clearTimeout(kickTimer);
  kickTimer = setTimeout(() => {
    kickTimer = null;
    void indexCodebase(project.id, project.root_path);
  }, 4_000);
}

export function startCodebaseIndexing(): () => void {
  if (stopProjectSubscription) return stopProjectSubscription;
  scheduleProjectIndex(useProjectStore.getState().active);
  const unsubscribe = useProjectStore.subscribe((state, previous) => {
    if (state.active?.id !== previous.active?.id || state.active?.root_path !== previous.active?.root_path) {
      stopCodebaseIndexing();
      scheduleProjectIndex(state.active);
    }
  });
  let disposed = false;
  stopProjectSubscription = () => {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    stopProjectSubscription = null;
    stopCodebaseIndexing();
  };
  return stopProjectSubscription;
}

export function stopCodebaseIndexing(): void {
  generation += 1;
  queued = null;
  if (kickTimer) clearTimeout(kickTimer);
  kickTimer = null;
  for (const { timer } of jobs.values()) if (timer) clearTimeout(timer);
  jobs.clear();
  invalidateSearchCache();
  useCodebaseIndex.setState({ state: "idle", total: 0, done: 0 });
}

// ── Single-file reindex on save ───────────────────────────────────────────

export function scheduleCodeFileReindex(
  absPath: string,
  staleHit?: { projectId: string; root: string },
): void {
  if (staleHit && !stopProjectSubscription) return;
  const project = useProjectStore.getState().active;
  if (!project || !CODE_EXT.has(extOf(absPath))) return;
  const root = project.root_path;
  if (staleHit && (staleHit.projectId !== project.id || staleHit.root !== root)) return;
  const path = relPath(root, absPath);
  if (!path) return;
  const absolute = rootPrefix(root) + path;
  const previous = jobs.get(absolute);
  // Repeated searches must not postpone a real save or displace a pending sweep.
  if (previous && staleHit) return;
  if (previous?.timer) clearTimeout(previous.timer);
  const runGeneration = generation;
  const job: FileJob = {};
  jobs.set(absolute, job);
  job.timer = setTimeout(() => {
    if (jobs.get(absolute) !== job) return;
    const endActivity = beginOrionActivity(
      `code-reindex:${absolute}`,
      "Wait for Orion's saved file to finish indexing before disabling the plugin.",
    );
    void indexOneFile({ projectId: project.id, root, path }, undefined, false, job)
      .catch(e => {
        if (runGeneration !== generation || jobs.has(absolute)) return;
        useCodebaseIndex.setState({ state: "idle" });
        log.warn("code reindex on save failed", e);
      })
      .finally(() => {
        endActivity();
        if (runGeneration === generation) finishSweepIfSettled();
      });
  }, 1500);
}

// ── Semantic search ───────────────────────────────────────────────────────

export async function searchCodebase(
  query: string,
  projectId: string,
  k = 4,
): Promise<CodeHit[]> {
  const runGeneration = generation;
  const qv = await embed(query);
  if (!qv || runGeneration !== generation) return [];
  // A concurrent commit can finish between the SQLite snapshot and its IPC
  // response. Re-read once without caching an obsolete snapshot.
  for (let attempt = 0; attempt < 2 && searchCache?.projectId !== projectId; attempt++) {
    const revision = cacheRevision;
    const rows = await listCodeChunks(projectId);
    if (runGeneration !== generation) return [];
    if (revision !== cacheRevision) continue;
    searchCache = {
      projectId,
      rows: rows.map((r) => ({
        path: r.path,
        hash: r.hash,
        startLine: r.start_line,
        endLine: r.end_line,
        vector: deserializeVector(r.vector),
      })),
    };
  }
  if (searchCache?.projectId !== projectId) return [];
  return searchCache.rows
    .map((r) => ({
      path: r.path,
      hash: r.hash,
      startLine: r.startLine,
      endLine: r.endLine,
      score: cosineSimilarity(qv, r.vector),
    }))
    .filter((h) => h.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
