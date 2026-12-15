import { dispatchError, type WorkflowRef } from "@/features/agents/workflowBudget";
import { convertFileSrc } from "@tauri-apps/api/core";
import { ipc } from "@/lib/ipc";
import { useAssetsStore } from "@/store/assetsStore";
import { getAssetById } from "@/lib/db";
import { useProvidersStore } from "@/store/providersStore";
import type { DesignPlan, PlanImage, PlanImages, PlanNode } from "./designPlan";
import { defaultSize, getImageModelOverride, resolveImageModelForProvider } from "./imageGen";
import { resolveImageProvider } from "./imageProviderRuntime";
import { loadRasterResource } from "./rasterResources";

export const DESIGN_IMAGE_LIMIT = 4;
type ImageRequest = { kind: "archive" | "generate"; value: string };
export type SaveGeneratedArtwork = (prompt: string, generate: (beforeSend: () => Promise<void>, workflow?: WorkflowRef) => Promise<PlanImage>) => Promise<PlanImage>;
class ArtworkProviderUnavailable extends Error {}

function* imageNodes(nodes: PlanNode[]): Generator<PlanNode> {
  for (const node of nodes) {
    if (node?.type === "image") yield node;
    if (Array.isArray(node?.children)) yield* imageNodes(node.children);
  }
}

export async function prepareDesignPlanMedia(
  plans: DesignPlan[],
  brief: string,
  signal: AbortSignal,
  approvedImageIds: ReadonlySet<string> = new Set(),
  saveGenerated?: SaveGeneratedArtwork,
  onPreview?: (images: PlanImages, phase: "loading" | "generating" | "ready") => void,
) {
  const images = new Map<PlanNode, PlanImage>();
  const results = new Map<string, PlanImage | null>();
  const warnings = new Set<string>();
  let provider: Awaited<ReturnType<typeof resolveImageProvider>> | undefined;
  const load = async (request: ImageRequest, beforeSend?: () => Promise<void>, workflow?: WorkflowRef) => {
    if (request.kind === "archive") {
      if (approvedImageIds.has(request.value)) {
        const asset = await getAssetById(request.value);
        signal.throwIfAborted();
        if (asset?.kind !== "image" || !asset.file_path) throw new Error("The attached Archives image is unavailable.");
        return loadRasterResource(convertFileSrc(asset.file_path), signal);
      }
      const name = request.value.toLowerCase();
      if (!brief.toLowerCase().includes(name)) throw new Error("Name the Archives image in your brief to reuse it.");
      const store = useAssetsStore.getState();
      if (!store.loaded) await store.load();
      const matches = [...useAssetsStore.getState().assets.values()].filter(asset =>
        asset.kind === "image" && asset.filePath && [asset.id, asset.title, asset.originalName].some(label => label.toLowerCase() === name),
      );
      if (matches.length !== 1) throw new Error(`Could not identify a single Archives image named “${request.value}”.`);
      return loadRasterResource(convertFileSrc(matches[0]!.filePath), signal);
    }
    if (provider === undefined) provider = await resolveImageProvider(useProvidersStore.getState().providers);
    signal.throwIfAborted();
    if (!provider) throw new ArtworkProviderUnavailable("Connect an image provider to generate artwork.");
    const model = resolveImageModelForProvider(provider, getImageModelOverride(provider.id));
    await beforeSend?.();
    signal.throwIfAborted();
    const { b64, mime } = await ipc.xdesignImageGen(
      provider.kind, provider.baseUrl, provider.keyRef, model,
      request.value, defaultSize(), ...(workflow ? [workflow] as const : []),
    ).catch(error => { throw dispatchError(error, workflow); });
    signal.throwIfAborted();
    return loadRasterResource(`data:${mime};base64,${b64}`, signal);
  };

  for (const plan of plans) {
    for (const node of imageNodes(plan.screen.children)) {
      signal.throwIfAborted();
      const asset = typeof node.imageAsset === "string" ? node.imageAsset.trim().slice(0, 240) : "";
      const prompt = typeof node.imagePrompt === "string" ? node.imagePrompt.trim().slice(0, 1200) : "";
      const request = asset ? { kind: "archive" as const, value: asset } : prompt ? { kind: "generate" as const, value: prompt } : null;
      if (!request) {
        warnings.add("An image slot has no artwork prompt or Archives source.");
        continue;
      }
      const key = `${request.kind}:${request.kind === "archive" ? request.value.toLowerCase() : request.value}`;
      if (!results.has(key)) {
        if (results.size >= DESIGN_IMAGE_LIMIT) {
          warnings.add(`Up to ${DESIGN_IMAGE_LIMIT} distinct images can be prepared per design request.`);
          continue;
        }
        const managed = request.kind === "generate" && saveGenerated;
        try {
          onPreview?.(images, request.kind === "generate" ? "generating" : "loading");
          results.set(key, managed ? await managed(request.value, (beforeSend, workflow) => load(request, beforeSend, workflow)) : await load(request));
        } catch (error) {
          signal.throwIfAborted();
          if (managed && !(error instanceof ArtworkProviderUnavailable)) throw error;
          results.set(key, null);
          warnings.add(error instanceof Error ? error.message : "An image could not be prepared.");
        }
      }
      const image = results.get(key);
      if (image) {
        images.set(node, image);
        onPreview?.(new Map(images), "ready");
      }
    }
  }
  return { images, warnings: [...warnings] };
}
