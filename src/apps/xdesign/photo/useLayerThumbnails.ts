import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { PhotoDocument } from "./types";

type Thumbnail = { layer: number; png?: string; mask?: string };
type Images = { thumbnails: Record<number,string>; maskThumbnails: Record<number,string> };
const EMPTY: Images = { thumbnails: {}, maskThumbnails: {} };

export function useLayerThumbnails(
  projectId: string | null, document: PhotoDocument | null, visible: boolean, busy: boolean,
): Images {
  const [cache, setCache] = useState<{projectId:string; photoId:string; version:string; images:Images} | null>(null);
  const photoId = document?.id, version = document?.version;
  const current = cache?.projectId === projectId && cache?.photoId === photoId ? cache : null;
  useEffect(() => {
    // A burst can publish many short-lived versions. Thumbnail rendering uses
    // the same image engine as the next stroke, so let the edits finish first.
    if (!visible || busy || !projectId || !photoId || !version || current?.version === version || !isTauri()) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      void invoke<Thumbnail[]>("xdesign_photo_layer_thumbnails", { projectId, photoId, version, size: 56 }).then(list => {
        if (!alive) return;
        const images: Images = { thumbnails: {}, maskThumbnails: {} };
        for (const item of list) {
          if (item.png) images.thumbnails[item.layer] = item.png;
          if (item.mask) images.maskThumbnails[item.layer] = item.mask;
        }
        setCache({ projectId, photoId, version, images });
      }).catch(() => {});
    }, 150);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [visible, busy, projectId, photoId, version, current?.version]);
  return current?.images ?? EMPTY;
}
