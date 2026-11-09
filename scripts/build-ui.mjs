import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/renderer");

function plugins() {
  return [
    react(),
    {
      name: "strip-crossorigin",
      transformIndexHtml(html) {
        return html.replaceAll(" crossorigin", "").replaceAll(/<link rel="modulepreload"[^>]*>/g, "");
      },
    },
  ];
}

async function buildPage(input, emptyOutDir) {
  await build({
    root,
    base: "./",
    plugins: plugins(),
    build: {
      outDir: "../../dist/renderer",
      emptyOutDir,
      assetsDir: "assets",
      modulePreload: false,
      rollupOptions: { input },
    },
  });
}

await buildPage(path.join(root, "index.html"), true);
await buildPage(path.join(root, "settings.html"), false);
