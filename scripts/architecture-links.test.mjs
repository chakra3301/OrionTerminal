import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const guides = [
  "docs/repo-map.md",
  "docs/architecture/README.md",
  "docs/architecture/system-design.md",
  "docs/architecture/performance-plan.md",
];

for (const guide of guides) {
  test(`${guide} points to existing repository paths`, () => {
    const file = new URL(`../${guide}`, import.meta.url);
    const text = readFileSync(file, "utf8");
    const missing = new Set();
    let checked = 0;
    // The guides use inline, relative Markdown links for files and directories.
    for (const [, href] of text.matchAll(/\]\(([^)\s#]+)(?:#[^)\s]*)?\)/g)) {
      const target = new URL(href, file);
      if (target.protocol !== "file:") continue;
      checked++;
      if (!existsSync(target)) missing.add(href);
    }
    assert.ok(checked > 0, `No repository links found in ${guide}`);
    assert.deepEqual([...missing], [], `Update stale paths in ${guide}: ${[...missing].join(", ")}`);
  });
}
