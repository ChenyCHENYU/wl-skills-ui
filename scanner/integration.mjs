/**
 * 接入完整性检查
 * 检查目标项目是否正确引入了 @agile-team/wl-skills-ui 的样式和 runtime
 *
 * 检查项：
 *   I001 — index.html 是否引入 tokens.css（或同等 css-var-compile.css）
 *   I002 — main.scss / 全局入口是否引入 @agile-team/wl-skills-ui/styles 或 shared/index.scss
 *   I003 — 主入口是否引用 runtime，存量 util 文件仅作为待核对线索
 *   I004 — Vue/Element Plus 声明及本地可读版本
 *   I005 — 声明和本地组件版本与推荐组合的匹配情况
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from "node:module";
import { join } from 'node:path';
import { checkIntegrationPeers } from "./integration-peers.mjs";

const require = createRequire(import.meta.url);
const PACKAGE = "@agile-team/wl-skills-ui";

export function integrationCheckStatus(check) {
  return check.status || (check.ok ? "passed" : "failed");
}

export function integrationCheckDisplay(check) {
  switch (integrationCheckStatus(check)) {
    case "passed": return ["✅", "通过"];
    case "unverified": return ["◷", "待验证"];
    case "not-applicable": return ["ℹ️", "不适用"];
    default: return [check.severity === "error" ? "❌" : "⚠️", "未通过"];
  }
}

function tokenLink(html) {
  const markup = html.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  for (const [tag] of markup.matchAll(/<[a-z][\w-]*(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)) {
    if (!/^<link(?=[\s/>])/i.test(tag)) continue;
    const attributes = new Map([...tag.matchAll(/\s+([^\s"'<=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)]
      .map(([, name, double, single, bare]) => [name.toLowerCase(), double ?? single ?? bare]));
    const href = attributes.get("href")?.split(/[?#]/)[0];
    if (attributes.has("disabled") || !attributes.get("rel")?.toLowerCase().split(/\s+/).includes("stylesheet") || !href) continue;
    if (/(?:^|\/)(?:css-var-compile|tokens)\.css$/i.test(href) ||
        /(?:^|\/)wl-skills-ui\/(?:dist\/tokens\.css|design\/tokens\/[^/]+\.css)$/i.test(href)) return true;
  }
  return false;
}

function sassImports(content) {
  // Consume whole comments and strings before looking at literal Sass directives.
  const tokens = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@(?:use|forward|import)\b\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)')/g;
  return [...content.matchAll(tokens)].map(([, double, single]) => double ?? single).filter(Boolean);
}

function runtimeImports(source, typescript) {
  try {
    const { parse } = require("@babel/parser");
    const { program } = parse(source, { sourceType: "unambiguous", plugins: typescript ? ["typescript"] : [] });
    return program.body.filter((node) => node.type === "ImportDeclaration" && node.importKind !== "type" &&
      (!node.specifiers.length || node.specifiers.some((entry) => entry.importKind !== "type")))
      .map((node) => node.source.value);
  } catch {
    return [];
  }
}

/**
 * @param {string} projectRoot — 项目根目录（包含 index.html / src / package.json）
 * @param {{explicit:boolean,profile:{id:string,stylePreset:string,runtimePreset:string}}} resolution
 * @returns {Array<{id, severity, ok, description, suggestion}>}
 */
export function checkIntegration(projectRoot, resolution) {
  if (resolution.profile?.mode === "audit") return checkIntegrationPeers(projectRoot, resolution.profile.peers);
  const profile = resolution.explicit ? resolution.profile : null;
  const checks = [];

  // ── I001: index.html 加载 tokens.css ─────────────────────────────────
  const indexHtml = join(projectRoot, "index.html");
  if (existsSync(indexHtml)) {
    const html = readFileSync(indexHtml, "utf8");
    const hasTokens = tokenLink(html);
    checks.push({
      id: "I001",
      severity: hasTokens ? "info" : "error",
      ok: hasTokens,
      description: hasTokens
        ? "tokens.css 已在 index.html 中引入"
        : "index.html 缺少 tokens.css 引入",
      suggestion: hasTokens
        ? ""
        : '在 <head> 最先加载：<link rel="stylesheet" href="/node_modules/@agile-team/wl-skills-ui/design/tokens/base.css" />',
    });
  } else {
    checks.push({
      id: "I001",
      severity: "warning",
      ok: false,
      description: "未找到 index.html",
      suggestion: "确认 --project 参数指向项目根目录",
    });
  }

  // ── I002: 全局样式入口引入 @agile-team/wl-skills-ui ─────────────────────────
  const styleEntries = [
    "src/assets/style/main.scss",
    "src/assets/style/index.scss",
    "src/styles/main.scss",
    "src/styles/index.scss",
    "src/main.scss",
    "src/style.scss",
  ];
  let styleHit = null;
  for (const rel of styleEntries) {
    const p = join(projectRoot, rel);
    if (existsSync(p)) {
      styleHit = { rel, content: readFileSync(p, "utf8") };
      break;
    }
  }
  if (styleHit) {
    const expectedStyle = profile
      ? `@agile-team/wl-skills-ui/${profile.stylePreset}`
      : "@agile-team/wl-skills-ui/styles";
    // full preset 的等价写法：包根 styles 入口即 full preset（index.scss
    // 直接 @forward './presets/full'）。两种写法任一命中即视为已引入，
    // 避免把存量项目的合法全量引入判红。
    const isFullPreset = profile?.stylePreset === "styles/presets/full";
    const referenced = sassImports(styleHit.content).some((specifier) => {
      const path = specifier.replace(/^~/, "").replace(/(?:\/index)?\.scss$/, "");
      if (profile) return path === expectedStyle || isFullPreset && path === `${PACKAGE}/styles`;
      return path === PACKAGE || path === `${PACKAGE}/styles` ||
        path.startsWith(`${PACKAGE}/styles/`) || path.startsWith(`${PACKAGE}/dist`) ||
        /(?:^|\/)shared\/index$/.test(specifier.replace(/\.scss$/, ""));
    });
    checks.push({
      id: "I002",
      severity: referenced ? "info" : "warning",
      ok: referenced,
      description: referenced
        ? `全局样式入口 ${styleHit.rel} 已引入 ${expectedStyle}`
        : `全局样式入口 ${styleHit.rel} 未引入 ${expectedStyle}`,
      suggestion: referenced
        ? ""
        : `在 ${styleHit.rel} 添加：@use '${expectedStyle}' as *;`,
    });
  } else {
    checks.push({
      id: "I002",
      severity: "warning",
      ok: false,
      description: "未找到全局 SCSS 入口（main.scss / index.scss）",
      suggestion: `在 src/assets/style/main.scss 中 @use '@agile-team/wl-skills-ui/${profile?.stylePreset || "styles"}' as *;`,
    });
  }

  // ── I003: runtime 是否被引入 ─────────────────────────────────────────
  const localUtility = ["src/util/ag-cell-renders.ts", "src/util/define-columns.ts"]
    .find((file) => existsSync(join(projectRoot, file)));
  let runtimeReference;
  const expectedRuntime = profile
    ? `@agile-team/wl-skills-ui/${profile.runtimePreset}`
    : "@agile-team/wl-skills-ui/runtime";
  // native-jh-ag 的 guard 选项与 runtime/auto（legacy 全量兼容入口）
  // 完全同集，import 两者任一即视为已安装 Profile runtime。
  const runtimeAliases =
    profile?.id === "native-jh-ag"
      ? ["@agile-team/wl-skills-ui/runtime/auto"]
      : [];
  const acceptedRuntimes = [expectedRuntime, ...runtimeAliases];
  // 也检查 main.ts 是否 import runtime
  for (const entry of ["src/main.ts", "src/main.js", "src/main-core.ts"]) {
    const p = join(projectRoot, entry);
    if (!existsSync(p)) continue;
    const content = readFileSync(p, "utf8");
    const specifier = runtimeImports(content, entry.endsWith(".ts")).find((runtime) =>
      acceptedRuntimes.includes(runtime) || !profile && runtime.startsWith(`${expectedRuntime}/`));
    if (specifier) {
      runtimeReference = { entry, specifier };
      break;
    }
  }
  const legacyOnly = !profile && !runtimeReference && Boolean(localUtility);
  const runtimeStatus = runtimeReference ? "passed" : legacyOnly ? "unverified" : "failed";
  checks.push({
    id: "I003",
    severity: runtimeReference ? "info" : "warning",
    ok: runtimeStatus !== "failed",
    status: runtimeStatus,
    description: runtimeReference
      ? `runtime 已引入 ${runtimeReference.specifier}（${runtimeReference.entry} 静态引用）`
      : legacyOnly
        ? `发现存量工具文件 ${localUtility}，尚未确认 runtime 接入`
      : profile
        ? `未发现 Profile runtime：${expectedRuntime}`
        : "未发现主入口引用 runtime 或存量工具文件",
    suggestion: runtimeReference
      ? ""
      : legacyOnly
        ? "检查主入口到实际页面的引用链，并在浏览器验证对应功能。"
        : `在 main.ts 中 import "${expectedRuntime}"。`,
  });

  return [...checks, ...checkIntegrationPeers(projectRoot)];
}
