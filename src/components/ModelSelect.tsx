import { Info } from "lucide-react";
import { useModelPrefs, type ModelSurface } from "@/store/modelPrefsStore";
import { DEFAULT_MODEL_ID } from "@/lib/models";
import { useProvidersStore } from "@/store/providersStore";
import { useAgentsStore } from "@/store/agentsStore";
import { formatAgentValue } from "@/features/agents/agentValue";
import { owningProvider, providerModelValue, selectedModelValue } from "@/features/agents/modelSelection";
import { routeFor, routeSupportsImages } from "@/features/agents/dispatchSend";
import { resolveSendFromStores } from "@/features/agents/resolveSend";
import { appAllowedTools, useAppConfig } from "@/store/appConfigStore";

const harnessSurfaces = ["rosie", "orion", "archives", "xdesign", "fx"];

export function ModelCapabilities({ surface }: { surface: ModelSurface }) {
  const value = useModelPrefs(s => s.models[surface] || s.models.default) || DEFAULT_MODEL_ID;
  const providers = useProvidersStore(s => s.providers);
  useAgentsStore(s => s.agents);
  useAppConfig();
  let name = "No model connection selected";
  let details: string[] = [];
  try {
    const resolved = resolveSendFromStores(value);
    const owner = owningProvider(providers, resolved.model);
    const route = routeFor(providers, resolved.model);
    name = owner?.name ?? name;
    const native = route === "claude" || "engine" in route;
    const tools = surface === "orion" || surface === "archives" || surface === "xdesign" ? appAllowedTools(surface) : null;
    details = [
      routeSupportsImages(route) ? "Supports attached images in visual review." : "Text input. Image attachments are unavailable on this route.",
      surface === "fx" ? "Uses the current scene’s FX tools." : tools?.length === 0 ? "App tools are disabled for this surface." : "Actions use this app’s configured permissions.",
      !native ? "Supports live corrections and saved checkpoints for eligible turns." : surface === "fx"
        ? "Stop at any time. Continue from the saved scene."
        : "Stop at any time. Resume appears when a saved turn is eligible.",
    ];
  } catch { /* Keep the model selector available when a route cannot be resolved. */ }
  return <details className="ot-model-connection">
    <summary title="Connection capabilities" aria-label="Connection capabilities"><Info size={13} /></summary>
    <div className="ot-model-connection-panel"><strong>{name}</strong>{details.map(detail => <p key={detail}>{detail}</p>)}</div>
  </details>;
}

export function ModelSelect({ surface, disabled = false }: { surface: ModelSurface; disabled?: boolean }) {
  const value = useModelPrefs((s) => s.models[surface] || s.models.default) || DEFAULT_MODEL_ID;
  const setModel = useModelPrefs((s) => s.setModel);
  const providers = useProvidersStore((s) => s.providers);
  const agents = Array.from(useAgentsStore((s) => s.agents).values());
  const selected = selectedModelValue(providers, value);
  const available = providers.some((p) => p.enabled && p.models.some((m) => providerModelValue(p.id, m.id) === selected)) || agents.some((a) => formatAgentValue(a.id) === selected);

  return <>
    <select
      className="ot-model-select"
      value={selected}
      disabled={disabled}
      aria-label="Model or agent for this assistant"
      title={disabled ? "Stop the current response before switching models" : "Model or agent for this assistant"}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setModel(surface, e.target.value)}
    >
      {surface !== "default" && <option value="">Use default AI</option>}
      {!available && <option value={selected} disabled>{providers.some((p) => p.enabled) ? "Choose a model" : "No AI connected"}</option>}
      {providers
        .filter((p) => p.enabled)
        .map((p) => (
          <optgroup key={p.id} label={p.name}>
            {p.models.map((m) => (
              <option key={`${p.id}/${m.id}`} value={providerModelValue(p.id, m.id)}>
                {m.label}
              </option>
            ))}
          </optgroup>
        ))}
      {agents.length > 0 && (
        <optgroup label="Your Agents">
          {agents.map((a) => (
            <option key={a.id} value={formatAgentValue(a.id)}>
              {a.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
    {harnessSurfaces.includes(surface) && <ModelCapabilities surface={surface} />}
  </>;
}
