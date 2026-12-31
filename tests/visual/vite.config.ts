import { fileURLToPath, URL } from "node:url";
import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import { consumer, robot, mach } from "./consumer.ts";

const allowed = [fileURLToPath(new URL("../..", import.meta.url))];
const aliases: { find: RegExp; replacement: string }[] = [];
const peer = (name: string) => {
  const root = realpathSync(join(consumer!, "node_modules", name));
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  allowed.push(root);
  console.log(`[wl-ui visual] ${name} ${manifest.version}`);
  return { root, module: resolve(root, manifest.module || manifest.main) };
};
if (consumer) {
  aliases.push({ find: /^vue$/, replacement: peer("vue").module });
  if (robot) {
    aliases.push({ find: /^naive-ui$/, replacement: peer("naive-ui").module });
    peer("@robot-admin/naive-ui-components");
    if (mach) peer("@agile-team/mach-table-vue");
  } else {
    const element = peer("element-plus");
    aliases.push({ find: /^element-plus$/, replacement: element.module },
      { find: /^element-plus\//, replacement: element.root + "/" });
  }
}
const compiler = consumer ? createRequire(join(consumer, "package.json"))("vue/compiler-sfc") : undefined;
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [vue({ compiler }), robot && {
    name: "robot-visual-peers",
    resolveId(source) {
      if (source.startsWith("@robot-admin/naive-ui-components/") || (mach && /^@agile-team\/mach-table-vue(?:\/|$)/.test(source))) {
        return this.resolve(source, join(consumer!, "package.json"), { skipSelf: true });
      }
    },
  }],
  resolve: { alias: aliases },
  optimizeDeps: { entries: robot ? ["robot.html", ...(mach ? ["mach.html"] : [])] : ["index.html", "scroll-lifecycle.html", "scrollbar-contract.html"] },
  server: {
    host: "127.0.0.1",
    port: 4178,
    strictPort: true,
    fs: { allow: allowed },
  },
});
