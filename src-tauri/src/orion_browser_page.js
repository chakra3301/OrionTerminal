const rendered = element => {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
    rect.top < innerHeight && rect.left < innerWidth &&
    style.visibility === "visible" && style.opacity !== "0" && !element.closest("[aria-hidden=true], [hidden]");
};
const visible = element => rendered(element) && !element.closest("input, textarea, select, [contenteditable]");
const clean = (text, length) => text.replace(/\s+/g, " ").trim().slice(0, length);
const scope = document.body;
const links = [];
const references = new Map();
if (scope) {
  let checked = 0;
  for (const anchor of scope.querySelectorAll("a[href]")) {
    if (links.length >= 80 || ++checked > 4000) break;
    if (!visible(anchor) || anchor.hasAttribute("download") || !/^https?:/.test(anchor.href)) continue;
    const name = clean(anchor.getAttribute("aria-label") || anchor.innerText || anchor.title || anchor.querySelector("img")?.alt || "", 160);
    if (!name) continue;
    const reference = links.length + 1;
    links.push({ reference, name });
    references.set(reference, { anchor, href: anchor.href });
  }
}
const excerpt = [];
if (scope) {
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  let remaining = 6400;
  for (let node = walker.nextNode(), checked = 0; node && remaining > 0 && checked < 8000; node = walker.nextNode(), checked++) {
    const element = node.parentElement;
    if (!node.data.trim() || !element || element.closest("script, style, noscript, template") || !visible(element)) continue;
    const range = new Range();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= innerHeight || rect.right <= 0 || rect.left >= innerWidth) continue;
    const part = clean(node.data, remaining);
    if (!part) continue;
    excerpt.push(part);
    remaining -= part.length + 1;
  }
}
const eligibleSearch = input => {
  const form = input.form;
  const actionAttribute = form?.getAttribute("action");
  if (input.type !== "search" || !input.name || input.name.length > 80 || input.readOnly || input.matches(":disabled") || !rendered(input) ||
      !actionAttribute || (form.getAttribute("method") || "get").toLowerCase() !== "get") return null;
  const controls = Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, "elements").get.call(form);
  if (controls.length > 80 || Array.from(controls).some(control => control !== input && control.name && !control.matches(":disabled") &&
      !["submit", "button", "reset"].includes(control.type))) return null;
  try {
    const action = new URL(actionAttribute, document.baseURI);
    return action.origin === location.origin && !action.username && !action.password ? action.href : null;
  } catch { return null; }
};
const searches = [];
const searchControls = new Map();
if (scope) {
  let checked = 0;
  for (const input of scope.querySelectorAll('input[type="search"]')) {
    if (searches.length === 8 || ++checked > 80) break;
    const action = eligibleSearch(input);
    if (!action) continue;
    const reference = searches.length + 1;
    const name = clean(input.getAttribute("aria-label") || input.labels?.[0]?.innerText || input.placeholder || "Site search", 80);
    searches.push({ reference, name });
    searchControls.set(reference, { input, name: input.name, action });
  }
}
const passwords = scope?.querySelectorAll('input[type="password"]');
globalThis.orionBrowserSnapshot = { revision, url: location.href, references, visible, eligibleSearch, searchControls };
return {
  generation: revision, url: location.href, title: clean(document.title, 180), links, searches,
  screenshotAllowed: !passwords || (passwords.length <= 80 && !Array.from(passwords).some(rendered)),
  text: excerpt.join("\n"), canScrollDown: scrollY + innerHeight < (document.scrollingElement?.scrollHeight ?? 0),
};
