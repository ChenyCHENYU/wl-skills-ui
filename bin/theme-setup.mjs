import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { inspectThemeOwnership } from "../scanner/theme-ownership.mjs";
import { defaultTheme, THEMES } from "../scanner/theme-entry.mjs";
import { resolveProjectProfile, resolveThemeRole } from "../standards/profiles-loader.mjs";
import atomic from "./atomic-write.cjs";
import integration from "./project-integration.cjs";
import { beginInstallTransaction } from "./install-transaction.mjs";
import { createState, extract, hash, HTML_START, HTML_END, safeFile, validMarkers, writeOwnedFile } from "./install-lifecycle.mjs";
import { brandSpecifier, getBrand, listThemes } from "./theme-catalog.mjs";

export const themeScript = "src/wl-ui-theme.js";
const index = "index.html";
const labels = {
  auto: "业务应用 · 有基座就继承，独立运行时自己装载",
  host: "平台基座 · 统一管理整个系统",
  library: "组件库 · 读取平台的设计变量",
  child: "子应用 · 始终继承平台",
  standalone: "独立应用 · 联邦入口只继承",
  legacy: "存量项目 · 平台不能改，需要兼容样式",
  scoped: "局部页面 · 只装载到指定容器",
};
const inherits = role => role === "library" || role === "child";
const label = id => ({ walsin: "华新企业版", base: "通用标准版" })[id] ?? "企业主题";
const name = id => label(id) + " " + id;

function knownTheme(root, id) {
  getBrand(root, id);
  return id;
}

// 只在第一次人工接入时询问。自动化、更新和已有选择不等待用户输入。
async function choose(rl, question, ids, display, preferred) {
  const choices = [preferred, ...ids.filter(id => id !== preferred)];
  console.log("\n" + question);
  choices.forEach((id, i) => console.log(`  ${i + 1}. ${display(id)}${i ? "" : "  （默认）"}`));
  const input = (await rl.question("输入序号，按回车用默认项，q 退出 > ")).trim();
  if (!input) return preferred;
  if (input.toLowerCase() === "q") throw Error("已取消，未写入文件。");
  const id = choices[Number(input) - 1];
  if (!id) throw Error("请输入列表中的序号。未写入文件。");
  return id;
}

export async function promptTheme(root, legacy, rl) {
  const typical = ["auto", "host", "library"];
  const more = Object.keys(labels).filter(id => !typical.includes(id));
  const display = id => {
    if (id === "more") return "更多方式 · 固定继承、独立、兼容或局部装载";
    return id === "auto" && legacy ? labels.auto + "，保留 JH 兼容样式" : labels[id];
  };
  let role = await choose(rl, "这个工程负责什么？", [...typical, "more"], display, "auto");
  if (role === "more") role = await choose(rl, "请选择装载方式", more, display, legacy ? "legacy" : "child");
  const theme = inherits(role) ? undefined : await choose(rl, role === "host" ? "平台统一使用哪套设计？" : "独立装载时用哪套设计？", listThemes(root), name, defaultTheme);
  return { role, theme };
}

function detect(root, role) {
  const graph = inspectThemeOwnership({ projectRoot: root, role: role || "standalone" });
  const owner = graph.entries.find(e => e.kind === "main") ?? graph.entries[0];
  const initial = owner?.native[0]?.theme ?? (owner?.legacy.tokens ? "walsin" : undefined);
  const controlled = graph.entries.some(e => e.native.length || e.legacy.tokens || e.legacy.lock || e.uncertain) ||
    graph.findings.some(f => /_(?:OLD|CONFLICT|PATH)$/.test(f.code));
  return { graph, initial, controlled };
}

async function select(root, values, bound, detected, legacy) {
  const role = resolveThemeRole(root, values.role);
  const theme = values.theme ?? bound.theme;
  if (theme !== undefined && !theme) throw Error("请指定主题标识，默认华新可省略 --theme。");
  if (theme && inherits(role)) throw Error("基座负责选主题，组件库和继承方无需 --theme。");
  if (values.theme && bound.theme && values.theme !== bound.theme) {
    throw Error(`已绑定 ${bound.theme}。如需切换，请运行 wl-ui theme use ${values.theme}。`);
  }
  if (theme || role || detected || values["dry-run"] || !process.stdin.isTTY || !process.stdout.isTTY || process.env.CI) {
    return { role, theme };
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await promptTheme(root, legacy, rl);
  } finally { rl.close(); }
}

function resolveSelection(root, choice, { initial, controlled, graph }, legacy) {
  let { role, theme } = choice;
  if (inherits(role)) {
    if (controlled) throw Error("检测到原有主题入口。请先移除重复装载或旧版主题锁，再选择继承。");
    return { role, binding: { themeRole: role } };
  }
  const existing = graph.entries.find(e => e.kind === "main");
  const mountedRole = existing?.native.find(item => item.installer === "mountProjectTheme")?.role;
  if (mountedRole && role && role !== mountedRole) throw Error(`入口按 ${mountedRole} 装载，不能直接改为 ${role}。请先核对并迁移入口。`);
  if (!role && mountedRole && Object.hasOwn(labels, mountedRole)) role = mountedRole;
  if (controlled && theme && initial !== theme) {
    throw Error(`现有入口${initial ? "装载 " + initial : "主题待核验"}，无法直接指定 ${theme}。请运行 wl-ui theme status 核对。`);
  }
  theme ??= initial ?? (controlled ? undefined : defaultTheme);
  if (theme) knownTheme(root, theme);
  if (!role && theme && (!THEMES.includes(theme) || (legacy && theme !== "walsin"))) role = legacy ? "legacy" : "auto";
  return { role, theme, binding: { ...(role && { themeRole: role }), ...(theme && { theme }) } };
}

export async function planTheme({ projectRoot: root, values, profileResolution, updating, manifest }) {
  const bound = integration.readProjectConfig(root).value.ui ?? {};
  const isAudit = profileResolution.profile.mode === "audit";
  if (isAudit || values["skills-only"]) {
    if (values.theme || values.role) throw Error("仅接入技能或独立审计时无需指定主题及装载职责。");
    return { skillsOnly: true };
  }
  const oldRole = resolveThemeRole(root);
  if (bound.theme) knownTheme(root, bound.theme);
  if (updating) return { skillsOnly: Boolean(oldRole || manifest?.skillsOnly), role: oldRole, theme: bound.theme };
  const legacy = !profileResolution.agOnly && profileResolution.profile.mode === "skin";
  const initialRole = resolveThemeRole(root, values.role);
  let previous = detect(root, initialRole);
  const choice = await select(root, values, bound, previous.controlled, legacy);
  // 组件库读组件导出入口，和应用的启动入口不同。TTY 选完后按实际职责复核。
  if (choice.role === "library" && initialRole !== "library") previous = detect(root, choice.role);
  // 旧版模板只声明职责时仍由原入口控制，不补写默认皮肤。
  if (oldRole && !bound.theme && !values.role && !values.theme) return { role: oldRole, skillsOnly: true };
  const setup = resolveSelection(root, choice, previous, legacy);
  setup.legacy = legacy;
  setup.skillsOnly = Boolean(setup.role);
  const main = previous.graph.entries.find(entry => entry.kind === "main");
  // 旧托管 CSS 只有变量，没有供子应用复用的基座实例。只有显式选职责才迁移。
  if (values.role && main?.native.some(item => item.kind === "css")) {
    if (setup.role === "scoped" || !manifest?.contributions?.[index] ||
        main.native.length !== 1 || main.native[0].entry !== index || main.legacy.tokens || main.legacy.lock) {
      throw Error("现有静态样式无法直接改为该装载职责，请先迁移手写入口或移除重复来源。");
    }
    setup.replaceStatic = true;
  }
  if (values.role && values.role !== "legacy" && (main?.legacy.tokens || main?.legacy.lock)) {
    throw Error("现有兼容入口仍启用旧令牌或主题锁，请先迁移原入口，再指定新职责。");
  }
  if (values.role && !setup.replaceStatic && previous.graph.findings.some(item => item.code === "THEME_ENTRY_HOST")) {
    throw Error("原有入口不提供基座实例，请迁移到 installPlatformTheme 或 mountProjectTheme 后再绑定 host。");
  }
  setup.generate = setup.replaceStatic || (setup.skillsOnly && !inherits(setup.role) && !previous.controlled && !manifest?.files?.[themeScript]);
  return setup;
}

export function persistTheme(root, binding) {
  if (!binding || !Object.keys(binding).length) return;
  const { configPath, value, inPackageJson } = integration.readProjectConfig(root);
  safeFile(root, relative(root, configPath));
  const ui = { ...value.ui, ...binding };
  if (JSON.stringify(value.ui) === JSON.stringify(ui)) return;
  const settings = { ...value, ui };
  const data = inPackageJson ? { ...JSON.parse(readFileSync(configPath, "utf8")), wlSkills: settings } : settings;
  atomic.atomicWriteFile(configPath, JSON.stringify(data, null, 2) + "\n");
}

function moduleSource(root, { theme, role, legacy }) {
  const q = JSON.stringify;
  const brand = !THEMES.includes(theme);
  const compatibility = role === "legacy" || (legacy && ["auto", "standalone"].includes(role));
  return [
    "// 由 wl-ui 管理。切换时运行 wl-ui theme use <主题标识>。",
    'import { mountProjectTheme } from "@agile-team/wl-skills-ui/theme"',
    ...(brand ? ["import brand from " + q(brandSpecifier(root, theme))] : []),
    ...(compatibility ? ['import "@agile-team/wl-skills-ui/styles/presets/managed-jh.scss"',
      'import { installUiRuntimeGuards } from "@agile-team/wl-skills-ui/runtime"'] : []),
    role === "scoped" ? "export const mountTheme = scope => mountProjectTheme({ scope," : "export const appearance = mountProjectTheme({",
    `  role: ${q(role)}, theme: ${q(theme)}, allowedThemes: [${q(theme)}],`,
    ...(brand ? ["  brands: [brand],"] : []),
    ...(compatibility ? ["  compatibility: true,"] : []),
    "})",
    ...(compatibility ? ['if (appearance.mode === "legacy") installUiRuntimeGuards({ themeLock: false })'] : []),
    ...(role === "scoped" ? [] : ["if (import.meta.hot) import.meta.hot.dispose(() => appearance.dispose())"]),
    "",
  ].join("\n");
}

const scriptTag = '<script type="module" src="/src/wl-ui-theme.js"></script>';

function writeHtml(root, state, tag, dryRun, replacing) {
  const full = safeFile(root, index);
  const html = readFileSync(full, "utf8");
  const current = extract(html, HTML_START, HTML_END);
  const previous = state.old.contributions?.[index];
  if (!validMarkers(html, HTML_START, HTML_END) || (replacing ? !current || hash(current) !== previous?.installedHash : current || !html.includes("</head>"))) {
    throw Error("index.html 的托管入口不存在、已有修改或无法定位。请先核对，未替换现有代码。");
  }
  const block = `${HTML_START}\n    ${tag}\n    ${HTML_END}`;
  const suffix = previous?.suffix ?? "\n  ";
  const updated = replacing ? html.replace(current, block) : html.replace("</head>", block + suffix + "</head>");
  if (dryRun) console.log("  [dry-run] index.html 将接入 " + tag);
  else if (html !== updated) atomic.atomicWriteFile(full, updated);
  state.contributions[index] = { kind: "html-tokens", installedHash: hash(block), suffix };
}

export function applyModule(root, state, setup, dryRun, replacing = setup.replaceStatic) {
  if (!writeOwnedFile({ root, rel: themeScript, content: moduleSource(root, setup), state, dryRun })) {
    throw Error("src/wl-ui-theme.js 不是未修改的托管入口，已保留。");
  }
  if (setup.role === "scoped") {
    console.log("  局部主题需在组件挂载后传入容器，卸载时释放。组件入口示例：");
    console.log('  import { mountTheme } from "@/wl-ui-theme.js"\n  import { ref, onMounted, onUnmounted } from "vue"');
    console.log('  const container = ref(null) // 模板容器上添加 ref="container"\n  let appearance');
    console.log("  onMounted(() => { appearance = mountTheme(container.value) })\n  onUnmounted(() => appearance?.dispose())");
  } else if (existsSync(join(root, index)) && (!replacing || state.old.contributions?.[index])) {
    writeHtml(root, state, scriptTag, dryRun, replacing);
  } else {
    console.log("  还需在应用启动文件中引入主题入口，例如在 src/main.ts 顶部添加 import './wl-ui-theme.js'。");
  }
}

export function themeInstructions(role, root) {
  if (inherits(role)) {
    const { graph } = detect(root, role);
    const issue = graph.findings[0];
    if (issue?.code === "THEME_ENTRY_MISSING") {
      return "没有找到可检查的入口，已保留原文件。请用 npx wl-ui check --entry <工程内真实入口路径> 核对，再到基座验证实际效果。";
    }
    if (issue) return "已保留原文件。请核对 " + issue.message + " " + issue.suggestion;
  }
  const message = {
    child: "继承平台，无需再选主题。请在基座内打开子应用，验证表格与弹窗跟随平台。",
    library: "组件库无需装载。组件读取 var(--wl-color-primary) 等设计变量，在基座内验证显示效果。",
    host: "基座统一装载。请让登录和设置页复用同一个实例，移除原有逐色回写。",
    auto: "有基座时继承，独立运行时自行装载。联邦入口未执行主入口时，需从联邦样式入口引用同一个模块。",
  };
  return message[role] ?? labels[role];
}

function reportStatus(root, json) {
  const { value, configPath } = integration.readProjectConfig(root);
  const role = resolveThemeRole(root);
  const theme = value.ui?.theme;
  const { initial, graph: detected } = detect(root, role);
  const graph = !role && detected.entries.some(e => e.legacy.tokens) ? detect(root, "legacy").graph : detected;
  const problems = [...graph.findings];
  if (theme && initial !== theme) problems.push({ message: `项目绑定 ${theme}，实际入口声明 ${initial ?? "待确认"}。` });
  if (theme) {
    try { knownTheme(root, theme); }
    catch (error) {
      if (!problems.some(f => f.message.includes(error.message))) problems.push({ message: error.message });
    }
  }
  const report = { role: role ?? null, theme: theme ?? null, source: relative(root, configPath),
    initial: initial ?? null, runtime: "unverified", findings: problems };
  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log("职责  " + (labels[role] ?? "使用原有入口"));
    console.log("项目选择  " + (theme ? name(theme) + " · " + report.source : inherits(role) ? "继承平台" : "未单独绑定"));
    console.log("入口声明  " + (initial ?? "未读取到固定主题") + "\n浏览器效果  待验证，请在登录和切换菜单后核对。");
    for (const issue of problems.slice(0, 3)) console.log("请核对  " + issue.message);
  }
}

function useTheme(root, theme, dryRun, { readManifest, writeManifest }) {
  knownTheme(root, theme);
  const { profile, agOnly } = resolveProjectProfile({ projectRoot: root });
  if (profile.mode === "audit") throw Error("当前工程只做静态审计，不切换主题。");
  const role = resolveThemeRole(root);
  if (inherits(role)) throw Error("当前项目继承平台，请在平台基座切换主题。");
  const old = readManifest(root);
  const dynamic = old?.files[themeScript];
  const { graph } = detect(root, role);
  if (!dynamic && !old?.contributions?.[index]) throw Error("没有可更新的托管入口。请先 wl-ui init 或在原有手写入口中切换。");
  if (graph.entries.some(e => e.legacy.tokens || e.legacy.lock || e.native.length > 1)) {
    throw Error("检测到历史样式、主题锁或重复入口，请先迁移到单一装载入口，再切换。");
  }
  if (dynamic && !existsSync(join(root, themeScript))) {
    throw Error("托管入口 src/wl-ui-theme.js 已移除，请先恢复入口并核对实际启动文件。");
  }
  if (old.contributions?.[index] && !existsSync(join(root, index))) {
    throw Error("托管入口 index.html 已移除，请先恢复入口并核对实际启动文件。");
  }
  const entry = dynamic ? themeScript : index;
  if (graph.entries.some(e => e.native.some(n => n.entry !== entry && n.theme !== theme))) {
    throw Error("检测到其他入口独立指定了主题。请先统一入口，避免联邦模块与当前工程使用不同品牌。");
  }
  if (graph.findings.some(f => /_(?:ROLE|HOST|OLD|CONFLICT|PATH)$/.test(f.code))) {
    throw Error("主题职责或入口与项目配置存在冲突，请先运行 wl-ui theme status 核对。");
  }
  const config = integration.readProjectConfig(root);
  const files = [index, themeScript, relative(root, config.configPath), ".wl-skills/state/ui/manifest.json"];
  const transaction = dryRun ? null : beginInstallTransaction(root, files);
  const state = createState(old);
  const mode = role || "auto";
  const generated = dynamic || !THEMES.includes(theme);
  try {
    if (generated) {
      applyModule(root, state, { role: mode, theme, legacy: !agOnly && profile.mode === "skin" }, dryRun, true);
    } else {
      writeHtml(root, state, `<link rel="stylesheet" href="/node_modules/@agile-team/wl-skills-ui/dist/themes/${theme}.css" />`, dryRun, true);
    }
    if (!dryRun) {
      persistTheme(root, { theme, ...(generated && { themeRole: mode }) });
      writeManifest(root, { ...old, files: state.files, contributions: state.contributions, createdDirs: [...state.createdDirs] });
    }
    transaction?.commit();
  } catch (error) {
    transaction?.rollback();
    throw error;
  }
  console.log((dryRun ? "预览，未写入。计划切换" : "已更新入口和项目选择，重新构建后验证") + " · " + name(theme));
}

export function manageTheme(args, lifecycle) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    project: { type: "string", default: "." }, json: { type: "boolean" }, "dry-run": { type: "boolean" },
  } });
  const project = resolve(values.project);
  const [action, id] = positionals;
  if (action === "status" && positionals.length === 1) return reportStatus(project, values.json);
  if (action === "use" && values.json) throw Error("切换时暂不支持 --json，请用 wl-ui theme status --json 读取配置。");
  if (action === "use" && id && positionals.length === 2) return useTheme(project, id, values["dry-run"], lifecycle);
  throw Error("请使用 wl-ui theme status 或 wl-ui theme use <主题标识>。");
}
