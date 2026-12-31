// 仅在维护者主动生成草案时加载 Vite。输出到新建的临时目录，双击即可离线查看。
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";
import vue from "@vitejs/plugin-vue";

export async function buildPreview(root, dir) {
  await build({
    root, configFile: false, envDir: false, publicDir: false, logLevel: "error",
    plugins: [vue()],
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      target: "es2020", outDir: dir, emptyOutDir: false, license: { fileName: "licenses.json" },
      lib: { entry: join(root, "tests/visual/theme-draft.ts"), formats: ["iife"], name: "ThemePreview",
        fileName: () => "preview.js", cssFileName: "preview" },
    },
  });
  writeFileSync(join(dir, "index.html"), `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>企业风格试用 · 采购订单</title>
  <link rel="stylesheet" href="preview.css">
  <link rel="stylesheet" href="theme.css">
</head>
<body><div id="app"></div><script src="preview.js"></script></body>
</html>\n`);
}
