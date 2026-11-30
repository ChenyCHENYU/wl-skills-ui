import { fileURLToPath, URL } from "node:url";
import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

const consumer = process.env.WL_UI_VISUAL_CONSUMER ? realpathSync(process.env.WL_UI_VISUAL_CONSUMER) : null;
const peer = (name: string) => {
  const root = realpathSync(join(consumer!, "node_modules", name));
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  return { root, module: resolve(root, manifest.module || manifest.main), version: manifest.version };
};
const peers = consumer ? { vue: peer("vue"), element: peer("element-plus") } : null;
const compiler = consumer ? createRequire(join(consumer, "package.json"))("vue/compiler-sfc") : undefined;
if (peers) console.log(`[wl-ui visual] consumer peers Vue ${peers.vue.version}, Element Plus ${peers.element.version}`);

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [vue({ compiler })],
  ...(peers ? { resolve: { alias: [
    { find: /^vue$/, replacement: peers.vue.module },
    { find: /^element-plus$/, replacement: peers.element.module },
    { find: /^element-plus\//, replacement: `${peers.element.root}/` },
  ] } } : {}),
  server: {
    host: "127.0.0.1",
    port: 4178,
    strictPort: true,
    fs: {
      allow: [fileURLToPath(new URL("../..", import.meta.url)), ...(consumer ? [consumer] : []), ...(peers ? [peers.vue.root, peers.element.root] : [])],
    },
  },
});
