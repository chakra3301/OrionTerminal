import type { WorkflowRef } from "./workflowBudget";
import { invoke } from "@tauri-apps/api/core";
import { useModelPrefs, type ModelSurface } from "@/store/modelPrefsStore";
import { useProvidersStore } from "@/store/providersStore";
import { sha256 } from "@/features/repoAnalysis/sourceText";
import { providerSessionIdentity, routeFor, routeSupportsImages } from "./dispatchSend";
import { owningProvider, parseModelValue } from "./modelSelection";
import { resolveSendFromStores } from "./resolveSend";

export type TaskBinding = { signature: string; label: string; images: boolean; nativeAccount?: string };
export type TaskCheck = (() => void) & Pick<TaskBinding, "nativeAccount"> & { workflow?: WorkflowRef };

export async function subscriptionFingerprint(kind: string, projectRoot?: string): Promise<string | undefined> {
  if (kind !== "claude" && kind !== "anthropic" && kind !== "codex_cli" && kind !== "gemini_cli") return;
  return await invoke<string | null>("cli_subscription_fingerprint", {
    engine: kind === "anthropic" ? "claude" : kind, projectRoot,
  }) ?? undefined;
}

/** Bind the next model call to the reviewed selection and effective scope.
 * The saved fingerprint contains neither instructions nor connector details. */
export async function taskPreflight(input: {
  surface: ModelSurface;
  expectedSelection?: string;
  scope: () => unknown;
  signal: AbortSignal;
  prior?: TaskBinding;
  projectRoot?: string;
}) {
  const { surface, expectedSelection, scope, signal, prior } = input;
  const changed = () => new Error("The model connection, instructions, or tool permissions changed. Restore the original settings to resume, or start a new task.");
  const current = () => {
    signal.throwIfAborted();
    const selection = useModelPrefs.getState().modelFor(surface);
    if (expectedSelection && expectedSelection !== selection) throw changed();
    const resolved = resolveSendFromStores(selection);
    const providers = useProvidersStore.getState().providers;
    const route = routeFor(providers, resolved.model);
    const owner = owningProvider(providers, resolved.model)!;
    return {
      kind: owner.kind,
      raw: JSON.stringify([selection, resolved, providerSessionIdentity(owner), scope()]),
      label: owner.models.find(model => model.id === parseModelValue(resolved.model).modelId)?.label ?? owner.name,
      images: routeSupportsImages(route),
    };
  };
  const initial = current();
  const { raw, kind, ...capabilities } = initial;
  const [signature, nativeAccount] = await Promise.all([sha256(raw), subscriptionFingerprint(kind, input.projectRoot)]);
  const binding = { ...capabilities, signature, nativeAccount };
  if (prior && (prior.signature !== binding.signature || prior.nativeAccount && prior.nativeAccount !== nativeAccount)) throw changed();
  const check: TaskCheck = Object.assign(() => {
    if (current().raw !== raw) throw changed();
  }, { nativeAccount });
  check();
  return { binding, check };
}
