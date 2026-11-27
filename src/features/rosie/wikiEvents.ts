export const wikiSourceEvents = new EventTarget();

export function wikiSourcesChanged() {
  wikiSourceEvents.dispatchEvent(new Event("change"));
}
