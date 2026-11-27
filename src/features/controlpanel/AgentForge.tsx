import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { ulid } from "ulid";
import { convertFileSrc } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Brain, Zap, Hammer } from "lucide-react";
import { useAgentsStore } from "@/store/agentsStore";
import { useSkillsStore } from "@/store/skillsStore";
import { useProvidersStore } from "@/store/providersStore";
import { useModelPrefs } from "@/store/modelPrefsStore";
import { owningProvider, providerModelValue, selectedModelValue } from "@/features/agents/modelSelection";
import type { Agent, Skill } from "@/features/agents/agentTypes";
import { SkillTile } from "./SkillTile";
import { SkillEmblem } from "./SkillEmblem";
import { ParticleOrb } from "@/identity/ParticleOrb";
import { skillAccent } from "@/identity/color";
import { attachmentLayout, FUSION_SIZE } from "@/identity/orbFusion";
import { hexToRgb } from "./sigil";
import { toast } from "@/store/toastStore";

const ACCENTS = ["#b14cff", "#00e0ff", "#39ff88", "#e6ff3a", "#ff3ea5"];

function blank(): Agent {
  const selected = useModelPrefs.getState().modelFor("default");
  const brainModel = selected.startsWith("agent:") ? useAgentsStore.getState().agents.get(selected.slice(6))?.brainModel ?? "" : selected;
  return { id: ulid(), name: "New Agent", role: "", accent: "#b14cff", avatarAssetId: null, avatarUrl: null, brainModel, actionModel: "", skillIds: [] };
}

function ForgePortrait({ identity, url, accent, equipped, onPick, onUnequip }: { identity: string; url: string | null; accent: string; equipped: Skill[]; onPick: () => void; onUnequip: (id: string) => void }) {
  const attachments = useMemo(() => equipped.map((skill) => ({ identity: `skill:${skill.id}`, accent: skillAccent(skill.id, skill.accent) })), [equipped]);
  const layout = attachmentLayout(equipped.length);
  return (
    <div className="forge-portrait-wrap" style={{ "--acc-rgb": hexToRgb(accent) } as CSSProperties}>
      <button type="button" className="forge-portrait" onClick={onPick} title="Choose a portrait image" aria-label={url ? "Change agent portrait" : "Add agent portrait"}>
        {url && <img className="forge-portrait-image" src={url} alt="" />}
        <ParticleOrb identity={identity} accent={accent} size={FUSION_SIZE} showGlyph={false} attachments={attachments} />
        {!url && <span className="fp-empty">ADD IMAGE</span>}
      </button>
      <div className="forge-orbit">
        {equipped.map((s, i) => {
          const pos = layout[i]!;
          return (
            <button type="button" key={s.id} className="forge-orbit-skill" style={{ transform: `translate(${(.5 + pos.x) * FUSION_SIZE}px, ${(.5 + pos.y) * FUSION_SIZE}px) translate(-50%, -50%)` }} onClick={() => onUnequip(s.id)} title={`${s.name} — unequip`} aria-label={`Unequip ${s.name}`}>
              <SkillEmblem skill={s} size={pos.diameter * FUSION_SIZE} equipped showField={false} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function AgentForge() {
  const agents = Array.from(useAgentsStore((s) => s.agents).values());
  const skills = Array.from(useSkillsStore((s) => s.skills).values());
  const save = useAgentsStore((s) => s.save);
  const remove = useAgentsStore((s) => s.remove);
  const providers = useProvidersStore((s) => s.providers);
  const runnableModels = providers.filter((p) => p.enabled).flatMap((p) => p.models.map((m) => ({ id: providerModelValue(p.id, m.id), label: `${m.label} · ${p.name}` })));
  const [draft, setDraft] = useState<Agent>(blank());
  const [saving, setSaving] = useState(false);
  const forge = async () => {
    if (saving) return;
    const submitted = draft;
    setSaving(true);
    try {
      if (!draft.name.trim() || !owningProvider(providers, draft.brainModel) || (draft.actionModel && !owningProvider(providers, draft.actionModel))) throw new Error("Choose available models and give the agent a name.");
      if (draft.skillIds.filter((id) => id.startsWith("imported:")).length > 4) throw new Error("Attach at most four imported skills to an agent.");
      for (const id of draft.skillIds.filter((id) => id.startsWith("imported:"))) {
        if (!useSkillsStore.getState().loaded || !useSkillsStore.getState().get(id)?.imported?.enabled) throw new Error("Enable or detach unavailable imported skills before saving this agent.");
      }
      await save({ ...draft, name: draft.name.trim() });
      setDraft((current) => current === submitted ? blank() : current);
    } catch (e) { toast.error("Agent was not saved", { body: String(e) }); }
    finally { setSaving(false); }
  };

  const equipped = new Set(draft.skillIds);
  const equippedSkills = draft.skillIds.map((id) => skills.find((x) => x.id === id)).filter((s): s is Skill => !!s);
  const toggleSkill = (id: string) =>
    setDraft((d) => ({ ...d, skillIds: equipped.has(id) ? d.skillIds.filter((x) => x !== id) : [...d.skillIds, id] }));

  const pickAvatar = async () => {
    const path = await openDialog({ multiple: false, filters: [{ name: "Image", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }] });
    if (typeof path === "string") setDraft({ ...draft, avatarUrl: convertFileSrc(path), avatarAssetId: null });
  };

  const short = (m: string) => runnableModels.find((item) => item.id === selectedModelValue(providers, m))?.label ?? m;

  return (
    <div className="forge">
      <div className="forge-grid">
        <div className="forge-equip">
          <div className="cp-eyebrow">Equipment</div>
          <div className="forge-slot brain">
            <div className="forge-slot-label"><Brain size={13} strokeWidth={2} /> Brain · thinks</div>
            <select aria-label="Agent planning model" value={selectedModelValue(providers, draft.brainModel)} onChange={(e) => setDraft({ ...draft, brainModel: e.target.value })}>
              {runnableModels.length === 0 && <option value="">No AI connected · add one in Providers</option>}
              {runnableModels.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </div>
          <div className="forge-slot action">
            <div className="forge-slot-label"><Zap size={13} strokeWidth={2} /> Action · runs the plan</div>
            <select aria-label="Agent execution model" value={draft.actionModel ? selectedModelValue(providers, draft.actionModel) : ""} onChange={(e) => setDraft({ ...draft, actionModel: e.target.value })}>
              <option value="">same as brain</option>
              {runnableModels.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </div>
        </div>

        <div className="forge-center">
          <ForgePortrait identity={`agent:${draft.id}`} url={draft.avatarUrl} accent={draft.accent} equipped={equippedSkills} onPick={pickAvatar} onUnequip={toggleSkill} />
          <input className="forge-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <input className="forge-role" placeholder="class / title" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} />
          <div className="forge-accents">
            {ACCENTS.map((c) => <button key={c} type="button" className={`forge-dot${draft.accent === c ? " on" : ""}`} style={{ background: c, color: c }} onClick={() => setDraft({ ...draft, accent: c })} aria-label="accent" />)}
          </div>
          <div className="cp-eyebrow">Equipped <span className="cp-count">{draft.skillIds.length}</span></div>
        </div>

        <div className="forge-inv">
          <div className="cp-eyebrow">Skill Inventory <span className="cp-count">{skills.length}</span></div>
          <p style={{ fontSize: 11, color: "var(--t-secondary)", margin: "8px 0" }}>Equip skills to shape what this agent knows. Built-in skills can grant tools; imported skills are text-only guidance and never get shell access.</p>
          {draft.skillIds.filter((id) => id.startsWith("imported:") && !skills.some((s) => s.id === id)).map((id) => <p key={id} role="alert">Missing imported skill · {id} <button className="cp-link-danger" onClick={() => toggleSkill(id)}>Detach missing skill</button></p>)}
          <div className="cp-skill-grid">
            {skills.map((s) => (
              <SkillTile key={s.id} skill={s} equipped={equipped.has(s.id)} disabled={!!s.imported && !s.imported.enabled && !equipped.has(s.id)} onClick={() => toggleSkill(s.id)} title={equipped.has(s.id) ? "Unequip" : s.imported && !s.imported.enabled ? "Enable in Skill Codex first" : "Equip"} />
            ))}
          </div>
        </div>
      </div>

      <div className="forge-bar">
        <div className="forge-summary">
          Brain <b>{short(draft.brainModel)}</b> · Action <b>{short(draft.actionModel || draft.brainModel)}</b> · <b>{draft.skillIds.length}</b> skills
          {draft.actionModel && draft.actionModel !== draft.brainModel ? (
            <span className="forge-twopass"> · two-pass</span>
          ) : null}
        </div>
        <button className="forge-btn" disabled={saving} onClick={() => void forge()}><Hammer size={14} strokeWidth={2.2} /> {saving ? "Saving…" : "Forge Agent"}</button>
      </div>

      {agents.length > 0 && (
        <div className="forge-saved">
          <div className="cp-eyebrow">Your Agents <span className="cp-count">{agents.length}</span></div>
          {agents.map((a) => (
            <div key={a.id} className="cp-card" style={{ "--acc-rgb": hexToRgb(a.accent) } as CSSProperties}>
              <div className="cp-card-main"><div className="cp-card-title">{a.name}</div><div className="cp-card-sub">{a.role || "—"} · {short(a.brainModel)}</div></div>
              <button className="cp-link-danger" onClick={() => setDraft(a)}>Edit</button>
              <button className="cp-link-danger" onClick={() => void remove(a.id).catch((e) => toast.error("Agent was not deleted", { body: String(e) }))}>Delete</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
