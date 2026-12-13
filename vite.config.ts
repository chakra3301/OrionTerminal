/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import { openPencilWorkers } from "./scripts/open-pencil-vite.mjs";
import { xdesignScriptWorker } from "./scripts/xdesign-script-worker.mjs";
import { xdesignNativeReactWorker } from "./scripts/xdesign-native-react-worker.mjs";
import { frontendLicenses, excludeFinderMetadata } from "./scripts/frontend-licenses.mjs";

const require = createRequire(import.meta.url);
const fromTransformers = createRequire(require.resolve("@huggingface/transformers"));
const onnxDist = path.dirname(fromTransformers.resolve("onnxruntime-web"));

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

const scriptWorker = xdesignScriptWorker();
const nativeReactWorker = xdesignNativeReactWorker();

export default defineConfig(async ({ mode }) => appConfig(mode));

function appConfig(mode: string) {
  const standalone = mode === "orion";
  const xdesign = mode === "xdesign";
  // Only ship the standalone editor’s template assets and fonts. The rest of
  // the public directory belongs to Studio, including its 3D welcome scene.
  const xdesignAssets = new Set(xdesign ? [
    "welcome/tektur.ttf",
    "welcome/licenses/Tektur-OFL.txt",
    "welcome/licenses/JetBrains-Mono-OFL.txt",
    "welcome/licenses/Space-Grotesk-OFL.txt",
    ...fs.readdirSync(path.resolve(__dirname, "public/fx-templates"))
      .filter(name => /\.(webp|ttf|txt)$/i.test(name)).map(name => "fx-templates/" + name),
  ] : []);
  const editorEntry = path.resolve(__dirname, "orion.html");
  return ({
  cacheDir: standalone ? "node_modules/.vite-orion" : undefined,
  publicDir: standalone ? false : undefined,
  ...(xdesign ? { cacheDir: "node_modules/.vite-xdesign", publicDir: false } : {}),
  plugins: [
    ...(xdesign ? [{
      name: "xdesign-public-assets",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const asset = req.url?.split("?")[0]?.slice(1);
          if (!asset || !xdesignAssets.has(asset)) return next();
          const types: Record<string, string> = { ".webp": "image/webp", ".ttf": "font/ttf", ".txt": "text/plain" };
          res.setHeader("Content-Type", types[path.extname(asset)]!);
          fs.createReadStream(path.resolve(__dirname, "public", asset)).on("error", next).pipe(res);
        });
      },
      writeBundle({ dir }) {
        if (!dir) return;
        for (const asset of xdesignAssets) {
          const output = path.join(dir, asset);
          fs.mkdirSync(path.dirname(output), { recursive: true });
          fs.copyFileSync(path.resolve(__dirname, "public", asset), output);
        }
      },
    }] : []),
    openPencilWorkers(), scriptWorker, nativeReactWorker, react(), frontendLicenses("main", undefined, () => new Set([...scriptWorker.api.modules(), ...nativeReactWorker.api.modules()])), excludeFinderMetadata()],
  worker: { format: "es", plugins: () => [openPencilWorkers(), frontendLicenses("worker")] },
  optimizeDeps: {
    entries: xdesign ? ["xdesign.html"] : standalone ? ["orion.html"] : ["index.html", "welcome.html"],
    include: ["@huggingface/transformers", "css-tree", "source-map-js/lib/source-map-generator.js", "canvaskit-wasm", "canvaskit-wasm/bin/canvaskit.js", "canvaskit-wasm/bin/full/canvaskit.js", "@xmldom/xmldom", "fontoxpath", "opentype.js", "pptxgenjs", "jspdf", "svg2pdf.js", "svgpath", "@open-pencil/core > expr-eval", "@open-pencil/core > sucrase"],
    exclude: ["onnx-assets", "@open-pencil/core", "@open-pencil/vue"],
  },
  build: {
    outDir: xdesign ? "dist-xdesign" : standalone ? "dist-orion" : "dist",
    license: { fileName: "THIRD_PARTY_FRONTEND_LICENSES.md" },
    // Tauri loads these from disk, so total size matters less than keeping the
    // initial parse small and vendors in their own cacheable chunks. Split the
    // heavy, rarely-changing libs out of the main entry so a cold boot parses
    // app code without dragging three/monaco/markdown through the same chunk.
    rollupOptions: {
      input: xdesign ? path.resolve(__dirname, "xdesign.html") : standalone ? editorEntry : { main: path.resolve(__dirname, "index.html"), welcome: path.resolve(__dirname, "welcome.html") },
      output: {
        manualChunks(id) {
          // Otherwise Rollup can put Vite's shared dynamic-import helper in
          // vendor-monaco, pulling all of Monaco into every workspace at boot.
          if (id === "\0vite/preload-helper.js") return "preload-helper";
          if (!id.includes("node_modules")) return;
          // Only split heavy, self-contained leaf vendors. react and the
          // markdown stack are entangled (react-three needs react, the markdown
          // tree cross-references) — grouping them produces circular chunks, so
          // they stay in the main bundle. three is the single biggest win.
          if (/[\\/]monaco-editor[\\/]/.test(id)) return "vendor-monaco";
          if (/[\\/]@xterm[\\/]/.test(id)) return "vendor-xterm";
          if (/[\\/]three[\\/]/.test(id)) return "vendor-three";
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "onnx-assets": onnxDist,
      "open-pencil-fonts": path.resolve(__dirname,"node_modules/@open-pencil/core/assets"),
      "open-pencil-pdf": path.resolve(__dirname,"node_modules/@open-pencil/core/dist/io/formats/pdf/index.js"),
    },
  },
  clearScreen: false,
  server: {
    port: xdesign ? 1451 : standalone ? 1448 : 1420,
    strictPort: true,
    host: xdesign ? "127.0.0.1" : host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  test: {
    environment: "jsdom",
    server: { deps: { inline: [/\/@open-pencil\/core\//] } },
    globals: true,
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  });
}
