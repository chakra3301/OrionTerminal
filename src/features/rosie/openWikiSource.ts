import type { WikiSource } from "./archivesWiki";

export async function openWikiSource(source: WikiSource) {
  if (source.kind === "chat") {
    const { useRosie } = await import("./rosieStore");
    const rosie = useRosie.getState();
    if (rosie.threadId !== source.id) {
      if (rosie.running) throw new Error("Wait for Rosie to finish before opening another conversation.");
      await rosie.loadThread(source.id);
      if (useRosie.getState().threadId !== source.id) throw new Error("This conversation is no longer available.");
    }
    useRosie.getState().openPanel();
    return;
  }
  const { openArchivesSource } = await import("./archivesResearch");
  await openArchivesSource({ ...source, kind: "note" });
}
