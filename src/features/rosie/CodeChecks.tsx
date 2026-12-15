import { useEffect } from "react";
import { create } from "zustand";
import { isPathDirty, useTabsStore } from "@/store/tabsStore";
import { useFileTreeRefresh } from "@/store/fileTreeRefreshStore";
import { checkDetail, latestChecks } from "./checkEvidence";
import { codeWorkVersion } from "./workVersion";
import type { CodeTask } from "./codeTask";

const useReview = create(() => ({ results: new Map<string, boolean>() }));
const reviewKey = (task: CodeTask) => JSON.stringify([
  task.id, task.target?.projectId, task.target?.rootPath, task.files, task.fileVersions, task.checkedRevision,
]);

export function recordCodeReview(task: CodeTask, changed: boolean) {
  const key = reviewKey(task);
  useReview.setState(state => {
    const results = new Map(state.results);
    results.delete(key);
    results.set(key, changed);
    if (results.size > 128) results.delete(results.keys().next().value!);
    return { results };
  });
}

export async function reviewCodeOutputs(task: CodeTask) {
  const { checkCodeOutputs } = await import("./codeTask");
  const [version, files] = await Promise.all([codeWorkVersion(task), checkCodeOutputs(task)]);
  const changed = files.filter(file => file.state !== "current");
  const mismatch = task.checkedRevision != null && task.checkedRevision !== version?.revision;
  return { changed, mismatch };
}

export function CodeChecks({ task, recent = false }: { task: CodeTask | null; recent?: boolean }) {
  const key = task && reviewKey(task);
  const changed = useReview(state => !!key && state.results.get(key));
  const dirty = useTabsStore(state => !!task?.target && Array.isArray(task.files)
    && task.files.some(path => isPathDirty(`${task.target!.rootPath}/${path}`, state.fileBuffers)));
  const refresh = useFileTreeRefresh(state => recent ? 0 : state.version);
  useEffect(() => {
    // Only inspect the recorded outputs of an opened result. Recent tasks reuses
    // those observations and never reads project files just to render the list.
    if (!task?.target || recent || dirty || task.pendingWrite || task.state === "running"
      || !task.files?.length || !latestChecks(task.checks)?.length) return;
    let cancelled = false;
    void reviewCodeOutputs(task).then(({ changed, mismatch }) => {
      if (!cancelled) recordCodeReview(task, mismatch || changed.length > 0);
    }).catch(() => { if (!cancelled) recordCodeReview(task, true); });
    return () => { cancelled = true; };
  }, [key, recent, dirty, refresh, task?.state, task?.pendingWrite]);
  const detail = checkDetail(task, dirty || changed);
  const historical = detail !== "Needs review" && detail !== "Checks unavailable" && detail !== "No checks run";
  return <div className="ot-rosie-checks" role="status" aria-atomic="true">
    {detail}{historical && " · Saved revision"}
  </div>;
}
