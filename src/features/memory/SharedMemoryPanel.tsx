import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Plus, RotateCw } from "lucide-react";
import { create } from "zustand";
import {
  inspectMemory, isLearningEnabled, MAX_MEMORY_LABEL, MAX_MEMORY_TEXT, memoryAppNames, memoryScopes,
  readMemoryPassages, removeMemory, saveMemory, setLearningEnabled,
  type MemoryEntry, type MemoryScope,
} from "./sharedMemory";
import "./sharedMemory.css";

export const useSharedMemoryPanel = create<{ request: { noteId?: string } | null }>(() => ({ request: null }));

type Editor = {
  entry?: MemoryEntry;
  noteId?: string;
  label: string;
  scope: MemoryScope;
  text: string;
};

const statuses = {
  ready: "",
  changed: "Source changed. Review the original decision or passage.",
  missing: "Source was deleted.",
  unavailable: "Archives is unavailable.",
  conflict: "Another memory with this topic and scope disagrees. Review both entries.",
};

export function SharedMemoryPanel({ request, onOpenSource }: {
  request: { noteId?: string };
  onOpenSource: (id: string, title: string) => Promise<void>;
}) {
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [source, setSource] = useState<Awaited<ReturnType<typeof readMemoryPassages>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [learning, setLearning] = useState<boolean | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setAdvanced(!!request.noteId);
    setConfirmation(null);
    setEditor(request.noteId ? { noteId: request.noteId, scope: "studio", label: "", text: "" } : null);
    heading.current?.focus();
    void Promise.all([inspectMemory(), isLearningEnabled()]).then(([items, enabled]) => {
      if (!active) return;
      setEntries(items);
      setLearning(enabled);
    })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : String(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request]);

  const noteId = editor?.noteId;
  useEffect(() => {
    let active = true;
    setSource(null);
    if (noteId) {
      void readMemoryPassages(noteId).then(note => {
        if (!active) return;
        setSource(note);
        setEditor(current => current?.noteId === noteId && !current.label ? { ...current, label: note.title.slice(0, MAX_MEMORY_LABEL) } : current);
      }).catch(err => { if (active) setError(err instanceof Error ? err.message : String(err)); });
    }
    return () => { active = false; };
  }, [noteId]);

  async function act(operation: () => Promise<void>) {
    setError("");
    setBusy(true);
    try { await operation(); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }

  function edit(entry: MemoryEntry) {
    setError("");
    setConfirmation(null);
    setEditor({ entry, noteId: entry.source.kind === "note" ? entry.source.id : undefined,
      label: entry.label, scope: entry.scope, text: entry.text ?? "" });
  }

  const displayed = advanced ? entries : entries.filter(entry => entry.source.kind === "learned");

  return (
    <section className="ot-rosie-body ot-shared-memory" aria-labelledby="shared-memory-title" aria-busy={busy || loading}>
      <div className="ot-shared-memory-head">
        <h2 id="shared-memory-title" ref={heading} tabIndex={-1}>Shared Memory</h2>
        <button type="button" className="ui-button" disabled={busy || loading} onClick={() => void act(async () => {
          setEntries(await inspectMemory());
          if (noteId) setSource(await readMemoryPassages(noteId));
        })}><RotateCw size={13} /> {advanced ? "Check sources" : "Refresh"}</button>
        {advanced && !editor && <button type="button" className="ui-button primary" disabled={busy || loading} onClick={() => {
          setError("");
          setConfirmation(null);
          setEditor({ label: "", scope: "studio", text: "" });
        }}><Plus size={13} /> Add preference</button>}
      </div>
      <div className="ot-shared-memory-learning ot-settings-toggle">
        <div>
          <h3>Learn from conversations</h3>
          <p>Rosie remembers lasting preferences and what you say to try next time. Relevant memories can be used by your selected AI model.</p>
        </div>
        <button type="button" className={`ot-switch${learning ? " on" : ""}`} role="switch"
          aria-label="Learn from conversations" aria-checked={learning === true} disabled={busy || loading || learning === null}
          onClick={() => void act(async () => {
            const enabled = !learning;
            await setLearningEnabled(enabled);
            setLearning(enabled);
          })} />
      </div>
      {learning === false && <p>Learning is paused. Saved memories can still be used.</p>}
      <div className="ot-shared-memory-actions">
        <button type="button" className="ui-button" aria-expanded={advanced} onClick={() => {
          setAdvanced(!advanced);
          setEditor(null);
          setConfirmation(null);
        }}>Advanced</button>
      </div>
      {advanced && <p>The Studio scope covers Rosie, Archives, Orion and XDesign. EMP has its own scope.</p>}
      {error && <p role="alert">{error}</p>}
      {editor && <form className="ot-shared-memory-editor" onSubmit={event => {
        event.preventDefault();
        void act(async () => {
          await saveMemory({
            label: editor.label, scope: editor.scope,
            source: editor.noteId ? { kind: "note", id: editor.noteId, text: editor.text } : { kind: "user", text: editor.text },
          }, editor.entry);
          setEditor(null);
          setEntries(await inspectMemory());
        });
      }}>
        <div className="ot-shared-memory-fields">
          <label>Topic
            <input required maxLength={MAX_MEMORY_LABEL} value={editor.label} placeholder="E.g. Observatory motion"
              onChange={event => setEditor({ ...editor, label: event.currentTarget.value })} />
          </label>
          <label>Share with
            <select value={editor.scope} onChange={event => setEditor({ ...editor, scope: event.currentTarget.value as MemoryScope })}>
              {Object.entries(memoryScopes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>
        {noteId ? <label>Passage from {source?.title ?? "Archives"}
          <select required disabled={!source?.passages.length} value={source?.passages.includes(editor.text) ? editor.text : ""}
            onChange={event => setEditor({ ...editor, text: event.currentTarget.value })}>
            <option value="">Choose a passage</option>
            {source?.passages.map(text => <option key={text} value={text}>{text}</option>)}
          </select>
          {source?.passages.length === 0 && <small>Add a short passage in the source note first.</small>}
        </label> : <label>Preference
          <textarea required rows={3} maxLength={MAX_MEMORY_TEXT} value={editor.text}
            onChange={event => setEditor({ ...editor, text: event.currentTarget.value })} />
        </label>}
        {noteId && editor.text && source?.passages.includes(editor.text) && <blockquote>{editor.text}</blockquote>}
        <div className="ot-shared-memory-actions">
          <button type="submit" className="ui-button primary" disabled={busy || !editor.label.trim() || !editor.text.trim() ||
            !!noteId && !source?.passages.includes(editor.text)}>Save memory</button>
          <button type="button" className="ui-button" disabled={busy} onClick={() => { setError(""); setEditor(null); }}>Cancel</button>
        </div>
      </form>}
      {!displayed.length && !editor && !loading && !error && (advanced
        ? <p>No memories yet. Add a preference here or choose <strong>Add to Shared Memory</strong> from an Archives note’s More menu.</p>
        : <p>No preferences learned yet. Try saying “I prefer short answers” in a chat.</p>)}
      {displayed.map(entry => (
        <article className="ot-shared-memory-entry" key={entry.id} aria-label={entry.label}>
          <h3>{entry.label}</h3>
          <div className="ot-shared-memory-meta">
            {memoryScopes[entry.scope]} · {entry.title ?? (entry.source.kind === "learned"
              ? `${entry.source.signal === "feedback" ? "Your feedback" : "Your preference"} in ${memoryAppNames[entry.source.app]}`
              : entry.source.kind === "user" ? "Added by you" : "Archives")} · {new Date(entry.updatedAt).toLocaleDateString()}
          </div>
          {entry.text && <blockquote>{entry.text}</blockquote>}
          {statuses[entry.status] && <p>{statuses[entry.status]}</p>}
          <div className="ot-shared-memory-actions">
            {entry.source.kind === "learned" && entry.source.work && entry.status === "ready" &&
              <button type="button" className="ui-button" disabled={busy} onClick={() => void act(async () => {
                if (entry.source.kind !== "learned" || !entry.source.work) return;
                const { work, app } = entry.source;
                if (app === "rosie") {
                  const { openWikiSource } = await import("@/features/rosie/openWikiSource");
                  await openWikiSource({ kind: "chat", id: work.chatId, title: entry.title ?? "Rosie conversation" });
                } else {
                  const [{ openFocusedTask }, { fxTaskScope }, { useRosie }] = await Promise.all([
                    import("@/features/rosie/focusedTaskNavigation"), import("@/features/rosie/focusedTasks"), import("@/features/rosie/rosieStore"),
                  ]);
                  await openFocusedTask({ source: "focused", surface: fxTaskScope(work.chatId) ? "fx" : app,
                    id: work.artifactId, chatId: work.chatId, app: memoryAppNames[app], target: entry.label,
                    state: "done", updatedAt: entry.updatedAt }, work.messageId);
                  useRosie.getState().closePanel();
                }
                useSharedMemoryPanel.setState({ request: null });
              })}><ArrowUpRight size={13} /> Open {entry.source.work.outcome === "accepted" ? "accepted" : "rejected"} work</button>}
            {entry.source.kind === "note" && entry.title && <button type="button" className="ui-button" disabled={busy}
              onClick={() => {
                const { source, title } = entry;
                if (source.kind === "note" && title) void act(() => onOpenSource(source.id, title));
              }}><ArrowUpRight size={13} /> Open source</button>}
            {advanced && entry.status !== "missing" && entry.status !== "unavailable" &&
              <button type="button" className="ui-button" disabled={busy} onClick={() => edit(entry)}>Edit</button>}
            {confirmation === entry.id ? <>
              <button type="button" className="ui-button danger" disabled={busy} onClick={() => void act(async () => {
                await removeMemory(entry);
                setConfirmation(null);
                if (editor?.entry?.id === entry.id) setEditor(null);
                setEntries(await inspectMemory());
              })}>Remove memory</button>
              <button type="button" className="ui-button" disabled={busy} onClick={() => setConfirmation(null)}>Keep</button>
            </> : <button type="button" className="ui-button" disabled={busy} onClick={() => setConfirmation(entry.id)}>Remove</button>}
          </div>
        </article>
      ))}
    </section>
  );
}
