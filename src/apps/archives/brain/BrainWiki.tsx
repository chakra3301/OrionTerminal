import { useEffect, useState } from "react";
import { ArrowLeft, BookOpen, ExternalLink, Search } from "lucide-react";
import { toast } from "@/store/toastStore";
import { useBackgroundAi } from "@/store/backgroundAiStore";
import { listWikiPages, rankWikiPages, removeWikiNote, type WikiPage, type WikiSource } from "@/features/rosie/archivesWiki";
import { openWikiSource } from "@/features/rosie/openWikiSource";
import {
  listWikiTopics, requestWikiBuild, searchWikiTopics, setWikiSourceExcluded, useWikiBuildStatus,
  type WikiTopic,
} from "@/features/rosie/wikiTopics";
import "./brainWiki.css";

type View = "topics" | "manual";
const alphabetical = <T extends WikiSource>(a: T, b: T) => a.title.localeCompare(b.title);

export function BrainWiki({ onBack }: { onBack: () => void }) {
  const [topics, setTopics] = useState<WikiTopic[] | null>(null);
  const [manual, setManual] = useState<WikiPage[]>([]);
  const [view, setView] = useState<View>("topics");
  const [error, setError] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const capture = useBackgroundAi(state => state.permissions.wikiCapture);
  const enriched = useBackgroundAi(state => state.permissions.wiki);
  const ready = useBackgroundAi(state => state.loaded);
  const { phase, revision } = useWikiBuildStatus();

  useEffect(() => {
    void useBackgroundAi.getState().load().catch(() => setSettingsError("Could not load Wiki settings."));
  }, []);
  useEffect(() => {
    let active = true;
    void Promise.all([listWikiTopics(), listWikiPages()]).then(
      ([nextTopics, nextManual]) => {
        if (!active) return;
        setError("");
        setTopics(nextTopics.sort(alphabetical));
        setManual(nextManual.sort(alphabetical));
      },
      () => { if (active) setError("Could not load the Wiki. Close and reopen it to retry."); },
    );
    return () => { active = false; };
  }, [revision]);

  const pages = view === "topics" ? topics ?? [] : manual;
  const matches = view === "topics" ? searchWikiTopics(topics ?? [], query) :
    query.trim() ? rankWikiPages(manual, query).map(({ page }) => page) : manual;
  const selected = matches.find(page => page.id === selectedId) ?? matches[0];
  const related = selected ? pages.filter(page => page.id !== selected.id &&
    (selected.links.includes(page.id) || page.links.includes(selected.id))) : [];
  const open = async (source: WikiSource) => {
    try { await openWikiSource(source); }
    catch (cause) { toast.error("Could not open Wiki source", { body: cause instanceof Error ? cause.message : String(cause) }); }
  };
  const toggleUpdates = async (kind: "wiki" | "wikiCapture", enabled: boolean) => {
    setPending(true);
    setSettingsError("");
    try {
      await useBackgroundAi.getState().setConsent(kind, !enabled);
      if (kind === "wiki" && !enabled) requestWikiBuild();
    } catch {
      setSettingsError("Could not save Wiki settings. Try again.");
    } finally {
      setPending(false);
    }
  };
  const exclude = async (source: WikiSource) => {
    setPending(true);
    try {
      if (source.kind !== "chat") await removeWikiNote(source.id);
      await setWikiSourceExcluded({ ...source, kind: source.kind ?? "note" }, true);
      toast.success("Source removed from Rosie’s Wiki");
    } catch {
      toast.error("Could not remove Wiki source");
    } finally {
      setPending(false);
    }
  };
  const changeView = (next: View) => {
    setView(next);
    setQuery("");
    setSelectedId(null);
  };

  return (
    <section className="ar-brain-wiki" aria-labelledby="ar-wiki-title">
      <header>
        <button type="button" autoFocus className="ui-button" onClick={onBack}><ArrowLeft size={14} /> Brain</button>
        <div>
          <h2 id="ar-wiki-title"><BookOpen size={17} /> Rosie’s Wiki</h2>
          <p>Linked topic pages from your Archives notes and Rosie chats.</p>
        </div>
      </header>
      <div className="ar-wiki-controls">
        <div className="ar-wiki-actions" role="group" aria-label="Wiki view">
          <button type="button" className="ui-button" aria-pressed={view === "topics"} onClick={() => changeView("topics")}>Topics</button>
          <button type="button" className="ui-button" aria-pressed={view === "manual"} onClick={() => changeView("manual")}>Added notes</button>
        </div>
        <div className="ar-wiki-actions">
          {enriched && phase === "error" && <button className="ui-button" type="button" onClick={() => requestWikiBuild()}>Retry update</button>}
          <button type="button" className="ui-button" disabled={!ready || pending} onClick={() => void toggleUpdates("wikiCapture", capture)}>
            {capture ? "Pause chat capture" : "Resume chat capture"}
          </button>
          <button type="button" className="ui-button" disabled={!ready || pending} onClick={() => void toggleUpdates("wiki", enriched)}>
            {enriched ? "Pause AI enrichment" : "Enable AI enrichment"}
          </button>
        </div>
      </div>
      {settingsError && <p className="ar-wiki-status" role="alert">{settingsError}</p>}
      {enriched && phase !== "idle" && <p className="ar-wiki-build-status" role="status">
        {phase === "building" ? "Updating topics…" : "The Wiki update couldn’t finish. Check your Archives AI connection and retry."}
      </p>}
      {!enriched && !topics?.length && <p className="ar-wiki-build-status">
        Rosie’s Wiki captures clear facts from new chats on this device. Optional AI enrichment uses your Archives AI plan to compile excerpts from regular notes and new chats into linked topics.
      </p>}
      {error ? <p className="ar-wiki-status" role="alert">{error}</p> :
        topics === null ? <p className="ar-wiki-status" role="status">Loading Wiki…</p> :
        pages.length === 0 ? <div className="ar-wiki-status">
          <h3>{view === "topics" ? "No topic pages yet" : "No notes added yet"}</h3>
          <p>{view === "topics" ? "Topics appear when Rosie finds useful facts or decisions in notes or new chats." :
            "Use More → Add to Rosie’s Wiki on a note to add it here."}</p>
        </div> :
        <div className="ar-wiki-body">
          <nav aria-label="Wiki pages">
            <label className="ar-wiki-search">
              <Search size={14} />
              <input aria-label="Find a Wiki page" placeholder="Find a Wiki page…" value={query}
                onChange={event => setQuery(event.target.value)} />
            </label>
            <div className="ar-wiki-index">
              {matches.map(page => <button key={page.id} type="button"
                aria-current={selected?.id === page.id ? "page" : undefined}
                onClick={() => setSelectedId(page.id)}>{page.title}</button>)}
            </div>
          </nav>
          {selected ? <article aria-label="Wiki page">
            <h3>{selected.title}</h3>
            {selected.passages.length ? <ul>{selected.passages.map(passage => <li key={passage}>{passage}</li>)}</ul> :
              <p>This note has no text available to recall.</p>}
            <h4>Sources</h4>
            <div className="ar-wiki-sources">
              {("sources" in selected ? selected.sources : [selected]).map(source => {
                const isChat = "kind" in source && source.kind === "chat";
                return <div className="ar-wiki-source" key={`${isChat ? "chat" : "note"}:${source.id}`}>
                  <button type="button" className="ui-button" onClick={() => void open(source)}>
                    <ExternalLink size={13} /> {source.title}
                  </button>
                  <button type="button" className="ui-button" disabled={pending}
                    aria-label={`Remove ${source.title} from Wiki`}
                    onClick={() => void exclude(source)}>Exclude {isChat ? "chat" : "note"}</button>
                </div>;
              })}
            </div>
            {!!related.length && <>
              <h4>Related pages</h4>
              <div className="ar-wiki-actions">
                {related.map(page => <button key={page.id} className="ui-button" type="button"
                  onClick={() => { setQuery(""); setSelectedId(page.id); }}>{page.title}</button>)}
              </div>
            </>}
          </article> : <p className="ar-wiki-status" role="status">No Wiki pages match.</p>}
        </div>}
    </section>
  );
}
