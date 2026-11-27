// EMP remains a separate repo. Build its host-independent UI into a pinned local package.
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve, join } from "node:path";
import { readFile, writeFile, copyFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { Script } from "node:vm";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = resolve(process.argv[2] || join(process.env.HOME, "Desktop/EMP"));
const require = createRequire(join(source, "package.json"));
const { build } = await import(pathToFileURL(require.resolve("vite")));
const { default: react } = await import(pathToFileURL(require.resolve("@vitejs/plugin-react")));
const { viteSingleFile } = await import(pathToFileURL(require.resolve("vite-plugin-singlefile")));
const output = join(root, "resources/emp.orion-plugin");
await build({
  configFile: false, root: join(root, "integrations/emp"), base: "./",
  plugins: [react(), viteSingleFile(), { name: "emp-classic-inline", enforce: "post", generateBundle: { order: "post", handler(_opts, bundle) {
    for (const asset of Object.values(bundle)) {
      if (asset.type !== "asset" || !asset.fileName.endsWith(".html")) continue;
      let html = String(asset.source);
      const script = /<script\b[^>]*type="module"[^>]*>([\s\S]*?)<\/script>/.exec(html);
      if (!script) throw new Error("Missing inlined EMP script");
      // Replacement strings interpret dollar sequences found in the bundle.
      html = html.replace(script[0], "").replace("</body>", () => `<script>${script[1]}</script></body>`);
      asset.source = html;
    }
  } } }],
  resolve: { alias: {
    "@emp/ui": join(source, "packages/ui/src/index.ts"),
    "@emp/client": join(source, "packages/client/src/index.ts"),
    "@emp/protocol": join(source, "packages/protocol/src/index.ts"),
  }, dedupe: ["react", "react-dom", "zustand", "@xterm/xterm"] },
  build: { outDir: output, emptyOutDir: true, modulePreload: false, cssCodeSplit: false, assetsInlineLimit: () => true, license: { fileName: "THIRD_PARTY_LICENSES.md" },
    rollupOptions: { input: join(root, "integrations/emp/ui.html"), output: { format: "iife", inlineDynamicImports: true } } },
});
const html = await readFile(join(output, "ui.html"));
if (html.length > 2 * 1024 * 1024) throw new Error("EMP exceeds Studio's 2 MiB entrypoint limit");
if (/<script\b[^>]*(?:src=|type="module")|<link[^>]*href=/.test(html.toString())) throw new Error("EMP package is not standalone");
const scripts = Array.from(html.toString().matchAll(/<script>([\s\S]*?)<\/script>/g));
if (scripts.length !== 1) throw new Error("Expected one inline EMP script");
new Script(scripts[0][1], { filename: "EMP ui.html" });
await copyFile(join(root, "integrations/emp/orion-plugin.json"), join(output, "orion-plugin.json"));
await copyFile(join(source, "packages/ui/FONTS-LICENSE.txt"), join(output, "FONTS-LICENSE.txt"));
await writeFile(join(output, "provenance.json"), JSON.stringify({
  source: "EMP", commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: source, encoding: "utf8" }).trim(),
  entrypointSha256: createHash("sha256").update(html).digest("hex"), bytes: html.length,
  build: "node scripts/build-emp-plugin.mjs <EMP checkout>",
  authority: "Opaque sandbox; authenticated native localService:emp relay. No bundled daemon or credentials.",
}, null, 2) + "\n");
console.info(`EMP package: ${(html.length / 1024).toFixed(1)} KiB`);
