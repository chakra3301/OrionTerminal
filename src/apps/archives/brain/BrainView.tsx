/** Brain — the automatic knowledge graph over everything in Orion Studio.
 * Notes, journal entries, projects, chats, media, mood boards, tags and
 * collections become nodes; wikilinks, hierarchy, tags, board membership,
 * title mentions and semantic-embedding similarity become edges — no manual
 * linking required.
 *
 * Atlas and Studio Original share the approved spatial physics and hover cards. */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { BookOpen, RefreshCw, Search, Sparkles, ExternalLink, X } from "lucide-react";
import { useArchives } from "@/apps/archives/useArchives";
import { openChatById } from "@/apps/archives/searchNav";
import { sendToArchivesChat } from "@/apps/archives/chatBridge";
import { useBrainGraph } from "@/apps/archives/brain/useBrainGraph";
import {
  neighborsOf,
  type BrainGraph,
  type BrainNode,
  type BrainNodeType,
} from "@/apps/archives/brain/graphBuild";
import { log } from "@/lib/log";
import { BrainCanvas, type BrainCanvasHandle } from './BrainCanvas';
import { BrainAppearance } from './BrainAppearance';
import { useBrainAppearance } from './appearancePreferences';
import { BrainWiki } from "./BrainWiki";
import type { FormState } from './scene/BrainScene';
import './brainAppearance.css';

type MarkerShape = "circle" | "ring" | "square" | "diamond" | "dot";

/** Monochrome identity: type reads from marker shape and a mono suffix. */
const TYPE_MARKER: Record<BrainNodeType, MarkerShape> = {
  note: "circle",
  journal: "ring",
  project: "square",
  chat: "diamond",
  asset: "square",
  board: "square",
  tag: "dot",
  collection: "dot",
};

const TYPE_SUFFIX: Record<BrainNodeType, string> = {
  note: ".note",
  journal: ".journal",
  project: ".project",
  chat: ".chat",
  asset: ".media",
  board: ".board",
  tag: ".tag",
  collection: ".set",
};

const TYPE_LABEL: Record<BrainNodeType, string> = {
  note: "Notes",
  journal: "Journal",
  project: "Projects",
  chat: "Chats",
  asset: "Media",
  board: "Boards",
  tag: "Tags",
  collection: "Collections",
};

const ALL_TYPES: BrainNodeType[] = [
  "note",
  "journal",
  "project",
  "chat",
  "asset",
  "board",
  "tag",
  "collection",
];

/** Route "open this node" to the right surface, same rules as global search. */
function openNode(n: BrainNode) {
  const a = useArchives.getState();
  switch (n.type) {
    case "journal":
      a.setView("journal");
      a.setSelectedNoteId(n.refId);
      break;
    case "project":
      a.setView("projects");
      a.setOpenProjectId(n.refId);
      break;
    case "note":
      a.setView("notes");
      a.setOpenNoteId(n.refId);
      break;
    case "chat":
      void openChatById(n.refId).catch((e) => log.warn("brain openChat failed", e));
      break;
    case "asset":
      a.setView("media");
      a.setPreviewingAssetId(n.refId);
      break;
    case "board":
      a.setView("mood");
      a.setOpenBoardId(n.refId);
      break;
    case "tag":
      a.setSelectedTag(n.refId);
      a.setView("notes");
      break;
    case "collection":
      a.setSelectedCollectionId(n.refId);
      a.setView("notes");
      break;
  }
}

export function BrainView() {
  const { graph, loading, refresh } = useBrainGraph();
  const [query, setQuery] = useState("");
  const [hiddenTypes, setHiddenTypes] = useState<Set<BrainNodeType>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // ── Filtered graph (type chips) ─────────────────────────────────────
  const visible = useMemo<BrainGraph>(() => {
    if (hiddenTypes.size === 0) return graph;
    const nodes = graph.nodes.filter((n) => !hiddenTypes.has(n.type));
    const keep = new Set(nodes.map((n) => n.id));
    const edges = graph.edges.filter((e) => keep.has(e.a) && keep.has(e.b));
    return { nodes, edges };
  }, [graph, hiddenTypes]);

  const nodeById = useMemo(
    () => new Map(visible.nodes.map((n) => [n.id, n])),
    [visible],
  );

  const matchIds = useMemo<Set<string> | null>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return new Set(
      visible.nodes
        .filter((n) => n.label.toLowerCase().includes(q))
        .map((n) => n.id),
    );
  }, [visible, query]);

  const { appearance, setAppearance, mode } = useBrainAppearance();
  const [paused, setPaused] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [wikiOpen, setWikiOpen] = useState(false);
  const wikiButton = useRef<HTMLButtonElement>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const controls = useRef<BrainCanvasHandle | null>(null);
  useEffect(() => {
    if (selectedId && !nodeById.has(selectedId)) setSelectedId(null);
  }, [selectedId, nodeById]);

  const toggleType = useCallback((t: BrainNodeType) => {
    setHiddenTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  }, []);

  const selected = selectedId ? nodeById.get(selectedId) ?? null : null;
  const selectedNeighbors = useMemo(() => {
    if (!selected) return [];
    return neighborsOf(visible, selected.id)
      .map((id) => nodeById.get(id))
      .filter((n): n is BrainNode => !!n)
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 24);
  }, [selected, visible, nodeById]);

  const autoLinked = useMemo(
    () => graph.edges.filter((e) => e.kind === "semantic" || e.kind === "mention").length,
    [graph],
  );

  const askClaude = (n: BrainNode) => {
    const links = selectedNeighbors.map((x) => `"${x.label}" (${x.type})`).join(", ");
    const prompt =
      `From my Brain graph: tell me about "${n.label}" (${n.type}) in my archive.` +
      (links ? ` It's connected to: ${links}.` : "") +
      ` Summarize what I have on it and suggest connections or gaps I might be missing.`;
    if (!sendToArchivesChat(prompt)) log.warn("brain: archives chat not mounted");
  };

  const typeCounts = useMemo(() => {
    const counts = new Map<BrainNodeType, number>();
    for (const n of graph.nodes) counts.set(n.type, (counts.get(n.type) ?? 0) + 1);
    return counts;
  }, [graph]);

  const graphView = (
    <div className="ar-brain" data-brain-mode={mode} inert={wikiOpen}>
      <BrainCanvas graph={visible} config={{ style: appearance.style, mode, colours: appearance.colours[`${appearance.style}:${mode}`] ?? null, paused: paused || wikiOpen, cameraTravel: appearance.cameraTravel, autoForms: appearance.style === 'atlas' && appearance.autoForms, settingsOpen, selectedId, matches: matchIds }} onSelect={setSelectedId} onOpen={id => { const n = nodeById.get(id); if (n) openNode(n); }} onFormState={setForm} controls={controls} />
      <BrainAppearance appearance={appearance} setAppearance={setAppearance} mode={mode} paused={paused} setPaused={setPaused} open={settingsOpen} setOpen={setSettingsOpen} controls={controls} form={form} />

      <div className="ar-brain-topbar">
        <button type="button" ref={wikiButton} className="ar-brain-wiki-button" onClick={() => setWikiOpen(true)}>
          <BookOpen size={13} /> Wiki
        </button>
        <div className="ar-brain-search">
          <Search size={12} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find in brain…"
            spellCheck={false}
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} title="Clear">
              <X size={11} />
            </button>
          )}
        </div>
        <div className="ar-brain-chips">
          {ALL_TYPES.map((t) => {
            const count = typeCounts.get(t) ?? 0;
            if (count === 0) return null;
            const off = hiddenTypes.has(t);
            return (
              <button
                key={t}
                type="button"
                className={`ar-brain-chip${off ? " off" : ""}`}
                onClick={() => toggleType(t)}
                title={`${off ? "Show" : "Hide"} ${TYPE_LABEL[t].toLowerCase()}`}
              >
                <TypeGlyph type={t} />
                {TYPE_LABEL[t]}
                <span className="n">{count}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="ar-brain-refresh"
          onClick={refresh}
          title="Rebuild graph"
        >
          <RefreshCw size={12} className={loading ? "spin" : undefined} />
        </button>
      </div>

      <div className="ar-brain-status">
        {visible.nodes.length} nodes · {visible.edges.length} links ·{" "}
        <span className="auto">{autoLinked} auto-linked</span>
        {loading ? " · indexing…" : ""}
      </div>

      {graph.nodes.length === 0 && !loading && (
        <div className="ar-brain-empty">
          <div className="title">Your brain is empty</div>
          <div className="hint">
            Everything you create in Orion Studio — notes, journal entries,
            projects, chats, media — appears here and links itself
            automatically.
          </div>
        </div>
      )}

      {selected && (
        <div className="ar-brain-detail">
          <div className="ar-brain-detail-head">
            <TypeGlyph type={selected.type} />
            <div className="titles">
              <div className="title" title={selected.label}>
                {selected.label}
              </div>
              <div className="sub">
                {TYPE_SUFFIX[selected.type]} · {selected.degree}{" "}
                {selected.degree === 1 ? "link" : "links"}
              </div>
            </div>
            <button
              type="button"
              className="close"
              onClick={() => setSelectedId(null)}
              title="Close"
            >
              <X size={12} />
            </button>
          </div>
          <div className="ar-brain-detail-actions">
            <button type="button" onClick={() => openNode(selected)}>
              <ExternalLink size={11} /> Open
            </button>
            <button type="button" className="ask" onClick={() => askClaude(selected)}>
              <Sparkles size={11} /> Ask AI
            </button>
          </div>
          {selectedNeighbors.length > 0 && (
            <>
              <div className="ar-brain-detail-section">Connections</div>
              <div className="ar-brain-detail-links scroll">
                {selectedNeighbors.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className="link"
                    onClick={() => setSelectedId(n.id)}
                    onDoubleClick={() => openNode(n)}
                    title={n.label}
                  >
                    <TypeGlyph type={n.type} />
                    <span className="lbl">{n.label}</span>
                    <span className="kind">{TYPE_SUFFIX[n.type]}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
  return (
    <div className="ar-brain-workspace">
      {graphView}
      {wikiOpen && <BrainWiki onBack={() => {
        setWikiOpen(false);
        requestAnimationFrame(() => wikiButton.current?.focus());
      }} />}
    </div>
  );
}

function TypeGlyph({ type }: { type: BrainNodeType }) {
  return <span className="ar-brain-glyph" data-shape={TYPE_MARKER[type]} aria-hidden />;
}
