const page = globalThis.orionBrowserSnapshot;
const item = page?.searchControls.get(reference);
if (page?.revision !== revision || page.url !== location.href || !item?.input.isConnected ||
    item.input.name !== item.name || page.eligibleSearch(item.input) !== item.action) return null;
const target = new URL(item.action);
target.search = new URLSearchParams([[item.name, query]]).toString();
return target.href;
