import { useProjectStore } from "@/store/projectStore";

/** A switch away and back during lookup still invalidates the original request. */
export function trackContextProject() {
  const project = useProjectStore.getState().active;
  let changed = false;
  const dispose = useProjectStore.subscribe(({ active }) => {
    if (active?.id !== project?.id || active?.root_path !== project?.root_path) changed = true;
  });
  return { project, changed: () => changed, dispose };
}
