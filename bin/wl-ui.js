#!/usr/bin/env node
/**
 * wl-ui — wl-skills-ui 统一 CLI
 *
 * 子命令：
 *   wl-ui init   [--role <职责>] [--theme <标识>] [--project <path>] [--editor <editor|all>] [--dry-run]
 *                首次接入可选业务应用（自动识别 JH）、平台基座、组件库或更多方式，默认华新。
                --role auto|host|library|child|standalone|legacy|scoped。继承方 child、library 不指定 --theme。
                默认 compact，为选定宿主写入短入口和 MCP 配置，技能正文保留在 npm 包
 *   wl-ui scan   → 委托给 scanner/index.mjs
 *   wl-ui check  → 委托给 scanner/index.mjs
 *   wl-ui fix    → 委托给 scanner/index.mjs
 *   wl-ui all    → 委托给 scanner/index.mjs
 *   wl-ui audit/drift/exempt/snapshot → 委托给 scanner/index.mjs
 *
 * 向后兼容：wl-scan 仍可用（直接调用 scanner/index.mjs）
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  statSync,
} from "node:fs";
import { join, resolve, dirname, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import atomic from "./atomic-write.cjs";
import { taskGateway } from "./task-gateway.mjs";
import { inspectThemeOwnership } from "../scanner/theme-ownership.mjs";
import { defaultTheme, inspectThemeEntries, themeDiagnosis } from "../scanner/theme-entry.mjs";
import hostProfiles from "./host-profiles.cjs";
import integrationPolicy from "./project-integration.cjs";
import projectScope from "./project-scope.cjs";
import { beginInstallTransaction } from "./install-transaction.mjs";
import { cliCommands, cliParser } from "./cli-catalog.mjs";
import { createState, writeOwnedFile, writeRouter, removeOwnedFile, remove as removeRouter, safeFile, validMarkers, HTML_START, HTML_END } from "./install-lifecycle.mjs";
import { prepareMcpManifest, planMcpInstall, applyMcpInstall, inspectMcpInstall } from "./mcp-install.mjs";
import { getRule, listRules } from "../standards/rules-loader.mjs";
import {
  listProfiles,
  supportsSkill,
  ruleEnabledForProfile,
  ruleForProfile,
  resolveProjectProfile,
} from "../standards/profiles-loader.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PKG_ROOT = resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const PKG = require("../package.json");
const { atomicWriteFile } = atomic;
const MANIFEST_NAME = ".wl-skills/state/ui/manifest.json";
const LEGACY_MANIFEST_NAME = ".wl-skills-ui-manifest.json";
const MANIFEST_SOURCE = Symbol("manifestSource");
const MANAGED_BLOCK_START = "<!-- wl-skills-ui:begin -->";
const MANAGED_BLOCK_END = "<!-- wl-skills-ui:end -->";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 常量
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const EDITOR_TARGETS = loadEditorTargets();

// ── 参数解析 ─────────────────────────────────────────────────────────────────
const rawArgs = process.argv.slice(2);
const SUBCOMMANDS = new Set(cliCommands().map((command) => command.name));
let subcommand = "help";

if (rawArgs[0] === "workspace") {
  subcommand = "workspace";
  process.exitCode = require("./workspace-cli.cjs").main(rawArgs.slice(1));
} else if (rawArgs.length > 0 && SUBCOMMANDS.has(rawArgs[0])) {
  subcommand = rawArgs.shift();
} else if (rawArgs.length === 0) {
  subcommand = "help";
} else if (["--help", "-h", "--version", "-v"].includes(rawArgs[0])) {
  subcommand = "help";
} else {
  console.error(`[wl-ui] 未知命令：${rawArgs[0]}`);
  console.error("运行 wl-ui --help 查看可用命令。");
  process.exit(1);
}

// 非 init 子命令：直接委托给 scanner/index.mjs
if (subcommand === "protocol") {
  const { runCli } = await import("./protocol-cli.mjs");
  process.exitCode = await runCli(rawArgs);
} else if (cliCommands("task").some((command) => command.name === subcommand)) {
  const { taskCli } = await import("./task-integration.mjs");
  const result = taskCli(subcommand, rawArgs);
  process.exitCode = subcommand === "doctor-host" && result.entryReadiness !== "ready" ? 1 : 0;
}

const SCANNER_CMDS = new Set(cliCommands("scanner").map((command) => command.name));
if (SCANNER_CMDS.has(subcommand)) {
  const scannerBin = join(PKG_ROOT, "scanner", "index.mjs");
  try {
    execFileSync(process.execPath, [scannerBin, subcommand, ...rawArgs], {
      stdio: "inherit",
    });
  } catch (e) {
    process.exit(e.status ?? 1);
  }
  process.exit(0);
}

if (subcommand === "contract") {
  const contractBin = join(PKG_ROOT, "scanner", "contract-cli.mjs");
  try {
    execFileSync(process.execPath, [contractBin, ...rawArgs], {
      stdio: "inherit",
    });
  } catch (error) {
    process.exit(error.status ?? 1);
  }
  process.exit(0);
}

if (subcommand === "rules") {
  const { values, positionals } = parseArgs({ args: rawArgs, ...cliParser("rules"), allowPositionals: true });
  const action = positionals[0] || "list";
  const profile = values.profile || values.project || projectScope.resolveScope({ projectRoot: process.cwd(), packageName: PKG.name }).scope.status === "applicable"
    ? resolveProjectProfile({ projectRoot: values.project, profile: values.profile }).profile : null;
  if (action === "describe") {
    const rule = getRule(String(positionals[1] || "").toUpperCase());
    if (!rule) {
      console.error(`[wl-ui rules] 未找到规则：${rawArgs[1] || "(empty)"}`);
      process.exit(1);
    }
    if (profile && !ruleEnabledForProfile(rule, profile.id)) {
      console.error(`[wl-ui rules] ${rule.id} 不适用于当前预设 ${profile.id}`);
      process.exit(1);
    }
    const effective = ruleForProfile(rule, profile);
    console.log(JSON.stringify(effective, null, 2));
  } else {
    console.log(
      JSON.stringify(
        listRules().filter(rule => !profile || ruleEnabledForProfile(rule, profile.id)).map(({ id, category, severity, title, autoFixable }) => ({
          id,
          category,
          severity,
          title,
          autoFixable,
        })),
        null,
        2,
      ),
    );
  }
  process.exit(0);
}

if (subcommand === "profiles") {
  const { values } = parseArgs({ args: rawArgs, ...cliParser("profiles") });
  const profiles = listProfiles();
  const details = values.project ? resolveProjectProfile({ projectRoot: values.project }) : undefined;
  console.log(JSON.stringify(details ? { ...details, profiles } : profiles, null, 2));
  process.exit(0);
}

function themeHelp() {
  return `  wl-ui theme status [--json]                      查看项目选择、入口声明和待核验项
  wl-ui theme use <id> [--dry-run]                 主动切换托管主题，保留手写入口
  wl-ui theme list                                 查看可用主题
  wl-ui theme export [--out <目录>]                导出标准版 Word 和 Excel
  wl-ui theme import <文件> --id <标识> [--dry-run] 校验并创建企业主题
  wl-ui theme create <id> [--from <id>]            创建品牌
  wl-ui theme diff <id> [--from <id>]              核对变化
  wl-ui theme preview <id> [--out <目录>]          预览效果
  wl-ui theme verify [--all]                       验证主题资产`;
}

if (subcommand === "theme" && (!rawArgs.length || rawArgs.includes("--help") || rawArgs.includes("-h"))) {
  console.log("首次接入用 wl-ui init。平台选一次品牌，组件库与固定继承子应用不选色。\n");
  console.log(themeHelp());
  process.exit(0);
}

// ── help ──────────────────────────────────────────────────────────────────────
if (
  subcommand === "help" ||
  rawArgs.includes("--help") ||
  rawArgs.includes("-h")
) {
  if (rawArgs.includes("--version") || rawArgs.includes("-v")) {
    console.log(PKG.version);
    process.exit(0);
  }
  printHelp();
  process.exit(0);
}

if (subcommand === "theme") {
  try {
    const { values, positionals } = parseArgs({ args: rawArgs, ...cliParser("theme"), allowPositionals: true });
    if (["status", "use"].includes(positionals[0])) {
      const { manageTheme } = await import("./theme-setup.mjs");
      manageTheme(rawArgs, { readManifest, writeManifest });
    } else {
      const code = await (await import("./theme-tools.mjs")).runThemeTools(rawArgs, resolve(values.project));
      if (typeof code === "number") process.exitCode = code;
    }
  } catch (error) {
    console.error("[wl-ui theme] " + error.message);
    process.exitCode = 1;
  }
}

// ── init ──────────────────────────────────────────────────────────────────────
if (subcommand === "init" || subcommand === "update") {
  let values, mcp;
  try {
    mcp = integrationPolicy.requestedMcp(rawArgs);
    ({ values } = parseArgs({ args: rawArgs, ...cliParser(subcommand) }));
  } catch (error) {
    console.error(`[wl-ui ${subcommand}] 参数无效，未写入文件。MCP 默认开启，关闭请使用 --no-mcp。\n${error.message}`);
    process.exit(1);
  }

  const projectRoot = resolve(values.project);
  const dryRun = values["dry-run"];
  const profileResolution = resolveProjectProfile({
    projectRoot,
    profile: values.profile || undefined,
    mode: values.mode || undefined,
  });
  const profile = profileResolution.profile;
  const mode = profile.mode;
  const manifest = prepareMcpManifest(projectRoot, readManifest(projectRoot));
  const { planTheme, themeScript, persistTheme, applyModule, themeInstructions } = await import("./theme-setup.mjs");
  let setup;
  try {
    setup = await planTheme({ projectRoot, values, profileResolution, updating: subcommand === "update", manifest });
  } catch (error) {
    console.error(`[wl-ui ${subcommand}] ${error.message}`);
    process.exit(1);
  }
  const { role, skillsOnly } = setup;
  const nativeProfile = profile.id === "native-element" || profileResolution.agOnly;
  if (setup.theme) console.log(`  主题 ${setup.theme} · ${subcommand === "update" ? "保留项目选择" : "首次接入或沿用已有入口"}`);
  if (!manifest && [MANIFEST_NAME, LEGACY_MANIFEST_NAME].some((rel) => existsSync(join(projectRoot, rel)))) {
    throw new Error("本包安装清单无效或路径不安全，已保留原文件且未写入；请先修复清单再更新。");
  }
  const policy = integrationPolicy.resolveIntegration({ packageKey: "ui",
    projectRoot, hosts: values.hosts, editor: values.editor || undefined,
    integration: values.integration || undefined, recorded: manifest,
    mcp,
  });
  const mcpPlan = planMcpInstall(projectRoot, policy, manifest);
  const editors = policy.integration === "expanded" ? expandedEditors(policy.hosts) : [];
  const gatewayPaths = hostProfiles.gatewayInstallPaths(PKG.name, policy);
  const entryFiles = policy.entryFiles.map((rel) => resolveEntryFile(projectRoot, rel.replace("<skill>", PKG.name.replace("@agile-team/", ""))));
  const paths = installPaths({ projectRoot, editors, entryFiles, gatewayPaths, mode, profile, skillsOnly, policy, mcpPlan });
  if (setup.generate || manifest?.files?.[themeScript]) paths.push(themeScript, "index.html");
  // Resolve config and every write boundary before the first mutation. Directory
  // presence does not select a host or grant ownership of its files.
  integrationPolicy.readProjectConfig(projectRoot);
  console.log(`\n[wl-ui ${subcommand}] 目标项目：${projectRoot}`);
  console.log(
    `[wl-ui ${subcommand}] 检查模式：${profileResolution.agOnly ? "AG Grid" : mode === "audit" ? "静态审计" : mode === "skin" ? "兼容 (skin)" : "原生 (native)"}`,
  );
  console.log(
    `[wl-ui ${subcommand}] Profile：${profile.id} (${profileResolution.source})`,
  );
  if (dryRun)
    console.log(`[wl-ui ${subcommand}] DRY-RUN 模式：不实际写入文件\n`);

  console.log(`[wl-ui ${subcommand}] 接入：${policy.integration}；宿主：${policy.hosts.join(", ")}`);
  console.log(`[wl-ui ${subcommand}] 安装计划：${paths.length} 个候选路径；正文从 npm 包按需读取。`);
  try { for (const rel of paths) safeFile(projectRoot, rel); }
  catch (error) {
    console.error(`[wl-ui ${subcommand}] 安装预检失败，未写入任何文件：${error.message}`);
    process.exit(2);
  }
  const transaction = dryRun ? null : beginInstallTransaction(projectRoot, [...paths, ...Object.keys(manifest?.files || {}), ...Object.keys(manifest?.contributions || {}), MANIFEST_NAME, LEGACY_MANIFEST_NAME, relative(projectRoot, policy.configPath || join(projectRoot, "package.json"))]);
  try {
    // 2. 安装 skills（按 mode 过滤）
    const state = createState(manifest || {});
    for (const rel of gatewayPaths) {
      writeOwnedFile({ root: projectRoot, rel, content: taskGateway(profile), state, dryRun });
    }
    for (const rel of entryFiles.filter((rel) => !editors.some((editor) => EDITOR_TARGETS[editor].singleFile === rel))) {
      const skill = hostProfiles.gatewayForEntry(PKG.name, policy, rel);
      writeRouter({ root: projectRoot, rel, block: compactRouter(profile, skill), state, dryRun, legacyHeader: legacyHeaderForEntry(rel) });
    }
    for (const editor of editors) {
      installSkills({ projectRoot, editor, mode, profile, dryRun, state });
    }
    if (policy.integration === "expanded") installSupportFiles({ projectRoot, dryRun, state, profile });
    retireContributions({ projectRoot, desired: new Set(paths), state, dryRun });
    applyMcpInstall(projectRoot, mcpPlan, state, dryRun);
    if (!profileResolution.agOnly) installProfileConfig({
      projectRoot, role,
      profile,
      source: profileResolution.source,
      owned: Boolean(manifest?.files?.[".wl-ui-profile.json"]),
      dryRun,
      state,
    });

    // 3. 安装接入配置（非 --skills-only 时）
    if (setup.generate) applyModule(projectRoot, state, setup, dryRun);
    if (!skillsOnly) {
      installStyleSetup({ projectRoot, mode, profile, dryRun, state,
        nativeProfile, theme: setup.theme ?? defaultTheme,
        updating: subcommand === "update",
      });
    }

    if (!dryRun) {
      integrationPolicy.saveProjectConfig(projectRoot, policy);
      persistTheme(projectRoot, setup.binding);
      integrationPolicy.ensureStateIgnore(projectRoot);
      writeManifest(projectRoot, {
        version: PKG.version,
        schemaVersion: 2, integration: policy.integration, hosts: policy.hosts, mcp: policy.mcp, mcpHosts: policy.mcpHosts,
        editor: editors.join(","),
        editors,
        mode,
        ...(skillsOnly ? { skillsOnly: true } : {}),
        // 仅显式 --profile 的安装才把 profile 固化进清单；
        // 自动识别的安装不写该字段，避免清单反过来触发严格校验。
        ...(profileResolution.explicit ? { profile: profile.id } : {}),
        installedAt: new Date().toISOString(),
        createdDirs: [...state.createdDirs],
        files: state.files,
        managedBlocks: state.managedBlocks,
        blockAffixes: state.blockAffixes,
        managedJson: state.managedJson,
        managedJsonText: state.managedJsonText,
        managedMcp: state.managedMcp,
        contributions: state.contributions,
        references: state.references,
      });
      retireLegacyManifest(projectRoot, manifest);
    }
    transaction?.commit();
  } catch (error) {
    transaction?.rollback();
    throw error;
  }

  if (dryRun) {
    console.log(`\n[wl-ui ${subcommand}] 预览结束，未写入文件。\n`);
    process.exit(0);
  }
  console.log(`\n✅ wl-ui ${subcommand} 完成！\n`);
  printInstallSummary({
    projectRoot,
    mode,
    profile: profile.id,
    policy, role,
  });
  console.log("下一步：");
  if (role && mode !== "audit") {
    console.log(`  主题职责 ${role}，运行 npx wl-ui check --fail-on-error 验证真实入口和源码。`);
    console.log("  " + themeInstructions(role, projectRoot));
  } else if (mode === "audit") {
    console.log("  bun run wl-ui scan --target src --output summary");
  } else if (mode === "skin" && !profileResolution.agOnly) {
    console.log(`  npx wl-ui scan --target src --profile ${profile.id} --output summary`);
  } else {
    console.log("  npx wl-ui check --project . # 验证接入完整性");
    console.log("  npx wl-ui all   --project . # 完整扫描报告");
  }
  console.log("");
  process.exit(0);
}

if (subcommand === "diff") {
  const { values } = parseArgs({
    args: rawArgs,
    ...cliParser(subcommand),
  });
  runDiff(resolve(values.project));
  process.exit(0);
}

if (subcommand === "clean") {
  const { values } = parseArgs({
    args: rawArgs,
    ...cliParser(subcommand),
  });
  runClean(resolve(values.project), values["dry-run"]);
  process.exit(0);
}

if (subcommand === "doctor") {
  const { values } = parseArgs({
    args: rawArgs,
    ...cliParser(subcommand),
  });
  if (values["print-overrides"]) {
    await printOverrides(resolve(values.project));
    process.exit(0);
  }
  runDoctor(resolve(values.project));
  process.exit(0);
}

if (subcommand === "prompts") {
  const { values } = parseArgs({ args: rawArgs, ...cliParser(subcommand) });
  console.log(triggerPrompts(resolveProjectProfile({ projectRoot: values.project }).profile));
  process.exit(0);
}

// ── add-preset ─────────────────────────────────────────────────────────────────
if (subcommand === "add-preset") {
  const presetName = rawArgs[0];
  if (!presetName) {
    console.error(
      "[wl-ui add-preset] 请提供预设名称，例如：wl-ui add-preset my-biz",
    );
    process.exit(1);
  }
  const { values } = parseArgs({
    args: rawArgs.slice(1),
    ...cliParser(subcommand),
  });
  scaffoldPreset({
    name: presetName,
    projectRoot: resolve(values.project),
    outputDir: values.output,
    dryRun: values["dry-run"],
  });
  process.exit(0);
}

// ── add-vendor ─────────────────────────────────────────────────────────────────
if (subcommand === "add-vendor") {
  const tag = rawArgs[0];
  if (!tag) {
    console.error(
      "[wl-ui add-vendor] 请提供 vendor 标签名，例如：wl-ui add-vendor jh-upload --family jh",
    );
    process.exit(1);
  }
  const { values } = parseArgs({
    args: rawArgs.slice(1),
    ...cliParser(subcommand),
  });
  const family = values.family || inferVendorFamily(tag);
  scaffoldVendor({ tag, family, dryRun: values["dry-run"] });
  process.exit(0);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 工具函数
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** 工具函数 */

function loadEditorTargets() {
  const configPath = join(
    PKG_ROOT,
    "skills",
    "_meta",
    "_compat",
    "editors.json",
  );
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  return Object.fromEntries(
    config.editors.map((editor) => [
      editor.id,
      {
        dir: normalizeInstallDir(editor.installPath),
        ext: editor.ext || ".md",
        singleFile: editor.singleFile,
        headerFile: editor.headerFile,
      },
    ]),
  );
}

function normalizeInstallDir(installPath) {
  const normalized = installPath.replace(/\\/g, "/").replace(/\/+$/, "");
  return normalized === "." || normalized === "" ? "." : normalized;
}

function expandedEditors(hosts) {
  const aliases = { codex: "agents-generic", zcode: "agents-generic", kilo: "agents-generic", roo: "agents-generic", claude: "claude-code", copilot: "github-copilot" };
  return [...new Set(hosts.map((host) => aliases[host] || host))].filter((editor) => EDITOR_TARGETS[editor]);
}

function resolveEntryFile(projectRoot, rel) {
  return rel === ".clinerules" && existsSync(join(projectRoot, rel)) && statSync(join(projectRoot, rel)).isDirectory() ? ".clinerules/wl-skills-ui.md" : rel;
}

function legacyHeaderForEntry(rel) {
  const editor = Object.values(EDITOR_TARGETS).find((target) => target.singleFile === rel);
  const file = editor?.headerFile && join(PKG_ROOT, "skills/_meta/_compat", editor.headerFile);
  return file && existsSync(file) ? readFileSync(file, "utf8").trim() : "";
}

function compactRouter(profile, skill) {
  return [MANAGED_BLOCK_START, `已接入的 PC Vue 管理端（${profile.id}）表单、表格、弹窗、主题、日期留白、双滚动条读 \`${skill}\`。排除纯业务操作。`,
    "咨询用 route。检查用本地 wl-ui task 或已连接的 wl_ui_task，按 notice 报技能与待检项。实查后用同一 runId 查 status。",
    MANAGED_BLOCK_END].join("\n");
}

function installPaths({ projectRoot, editors, entryFiles, gatewayPaths, mode, profile, skillsOnly, policy, mcpPlan }) {
  const paths = [MANIFEST_NAME, ".wl-skills/state/.gitignore", ...gatewayPaths, ...entryFiles, ".wl-ui-profile.json", relative(projectRoot, policy.configPath || join(projectRoot, "package.json"))];
  paths.push(...mcpPlan.files.map((item) => item.path));
  if (policy.integration === "expanded") {
    paths.push(".github/wl-skills-ui/TRIGGER_PROMPTS.md", ".github/wl-skills-ui/README.md");
    const skills = selectedSkills(mode, profile);
    for (const editor of editors) {
      const target = EDITOR_TARGETS[editor];
      if (target.singleFile) paths.push(singleFilePath(projectRoot, target));
      else paths.push(...skills.map((skill) => join(target.dir, skill.path.replace(/\//g, "-") + target.ext)));
    }
  }
  if (!skillsOnly) paths.push(...["index.html", "public/index.html"].filter((rel) => existsSync(join(projectRoot, rel))));
  return [...new Set(paths)];
}

function retireContributions({ projectRoot, desired, state, dryRun }) {
  for (const rel of Object.keys(state.old.files || {})) {
    if (desired.has(rel)) continue;
    const removed = removeFileContribution(projectRoot, rel, state.old, dryRun, state);
    if (!removed) { console.warn(`  保留旧贡献 ${rel}：本地修改或所有权不明`); continue; }
    for (const key of ["files", "managedBlocks", "blockAffixes", "managedJson", "managedJsonText", "references"]) delete state[key][rel];
  }
}

/** 读取 skills/ 目录下所有 SKILL.md 文件 */
function collectSkills(skillsDir) {
  const skills = [];
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory() && !entry.name.startsWith("_")) {
        walk(full);
      } else if (entry.name === "SKILL.md") {
        const rel = relative(skillsDir, dir).replace(/\\/g, "/");
        const content = readFileSync(full, "utf8");
        skills.push({ path: rel, content, full });
      }
    }
  }
  walk(skillsDir);
  return skills;
}

/** 读取编辑器 frontmatter 模板 */
function getHeaderTemplate(editor) {
  const target = EDITOR_TARGETS[editor];
  const headerFile = target?.headerFile;
  const headerPath = join(
    PKG_ROOT,
    "skills",
    "_meta",
    "_compat",
    headerFile || join("headers", `${editor}.txt`),
  );
  if (existsSync(headerPath)) return readFileSync(headerPath, "utf8");
  return "";
}

/** 从 SKILL.md 内容中提取 frontmatter 字段 */
function parseSkillFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return { description: "", applyTo: "**/*.vue" };
  const fm = match[1];
  const descMatch = fm.match(/description:\s*\|\n([\s\S]*?)(?=\n\w|$)/);
  const applyToMatch = fm.match(/applyTo:\s*"?([^"\n]+)"?/);
  return {
    description: descMatch ? descMatch[1].replace(/^ {2}/gm, "").trim() : "",
    applyTo: applyToMatch ? applyToMatch[1].trim() : "**/*.vue",
  };
}

/** 把 SKILL.md 内容（去掉原有 frontmatter）转为目标编辑器格式 */
function transformForEditor(content, editor) {
  // 去掉原有 frontmatter
  const body = content.replace(/^---\n[\s\S]*?\n---\n\n?/, "");
  const { description, applyTo } = parseSkillFrontmatter(content);
  const headerTemplate = getHeaderTemplate(editor);

  if (!headerTemplate) return body;

  const header = headerTemplate
    .replace("{SKILL_DESCRIPTION}", `仅用于自身已接入UI包的PC Vue管理端，排除移动端和未接入项目。${description.split("\n")[0]}`)
    .replace("{APPLY_GLOB}", applyTo)
    .replace(
      "{SKILL_NAME}",
      body
        .split("\n")
        .find((l) => l.startsWith("# "))
        ?.slice(2) || "Skill",
    );

  return header + "\nOnly apply these rules inside a PC Vue admin project with its own UI manifest/direct dependency or explicit scope opt-in. Parent installations and Vue files do not adopt a project; mobile and unadopted projects receive no UI rules.\n\nStart each task with local `wl-ui task \"<task>\" --target <path>`. Before editing visibly show the returned notice: actual package/version, decision, Skill or baseline, rule IDs/names, targets, runId and unexecuted checks. Report local command failures/version drift. Read only the selected Skill. Finish actual tools with the same `--run-id` and report `wl-ui status`; model declarations do not prove verification.\n\n" + body;
}

function selectedSkills(mode, profile) {
  let skills = collectSkills(join(PKG_ROOT, "skills"));

  // skin 模式：过滤掉 runtime/ 和 layouts/ （避免干扰老项目布局）
  if (mode === "skin") {
    skills = skills.filter(
      (s) => !s.path.startsWith("runtime/") && !s.path.startsWith("layouts/"),
    );
  }
  return skills.filter(skill => supportsSkill(profile, skill.path));
}

function singleFilePath(projectRoot, target) {
  return target.singleFile === ".clinerules" && existsSync(join(projectRoot, ".clinerules")) && statSync(join(projectRoot, ".clinerules")).isDirectory()
    ? ".clinerules/wl-skills-ui.md" : target.singleFile;
}

/** 安装 skills 到目标项目（按 mode 过滤）*/
function installSkills({ projectRoot, editor, mode = "native", profile, dryRun, state }) {
  const target = EDITOR_TARGETS[editor] || EDITOR_TARGETS["github-copilot"];
  const targetDir = join(projectRoot, target.dir);
  const skillsDir = join(PKG_ROOT, "skills");

  console.log(`[wl-ui init] 安装 Skills → ${target.dir}`);

  const skills = selectedSkills(mode, profile);

  if (target.singleFile) {
    const rel = singleFilePath(projectRoot, target);
    const managedBlock = buildSingleFileRouter(skills, profile);
    const legacyHeader = target.headerFile
      ? readFileSync(join(skillsDir, "_meta", "_compat", target.headerFile), "utf8").trim()
      : "";
    writeRouter({ root: projectRoot, rel, block: managedBlock, state, dryRun, legacyHeader });
  } else {
    for (const skill of skills) {
      const fileName = skill.path.replace(/\//g, "-") + target.ext;
      const outPath = join(targetDir, fileName);
      const rel = relative(projectRoot, outPath).replace(/\\/g, "/");
      const transformed = transformForEditor(skill.content, editor);
      writeOwnedFile({ root: projectRoot, rel, content: transformed, state, dryRun });
    }
  }

  console.log(`\n  本次匹配 ${skills.length} 项技能\n`);
}

function buildSingleFileRouter(skills, profile) {
  const lines = [
    MANAGED_BLOCK_START,
    "# wl-skills-ui managed router",
    "",
    `> Managed by \`${profile?.mode === "audit" ? "bun run" : "npx"} wl-ui update\`. Keep project-specific instructions outside this block.`,
    `> Active profile: \`${profile?.id || "native-element"}\`.`,
    "",
    "Use the package router first, then open only the relevant Skill:",
    "Start each task with local `wl-ui task \"<task>\" --target <path>`; before editing visibly show notice (actual package/version, decision, Skill or baseline, rule IDs/names, targets, runId, unexecuted checks), including gaps and local command/version failures; read only the selected canonical Skill. Finish actual checks with the same `--run-id`, then report `wl-ui status --run-id <id>`. Routing/model declarations do not prove execution or validation. Native discovery: `.agents/skills/wl-skills-ui/SKILL.md`.",
    "Reuse one `--run-id` / `WL_TASK_RUN_ID` across installed applicable packages for this user task; do not install unused sibling packages.",
    "",
    "- `node_modules/@agile-team/wl-skills-ui/SKILL.md`",
    "",
    "Available Skills:",
    "",
  ];
  for (const skill of skills.sort((a, b) => a.path.localeCompare(b.path))) {
    const description = parseSkillFrontmatter(skill.content).description
      .replace(/\s+/g, " ")
      .slice(0, 120);
    lines.push(
      `- \`${skill.path}\`: ${description || "Open when this capability matches the task."} ` +
        `([source](node_modules/@agile-team/wl-skills-ui/skills/${skill.path}/SKILL.md))`,
    );
  }
  lines.push(MANAGED_BLOCK_END);
  return lines.join("\n");
}

function extractManagedBlock(content) {
  const start = content.indexOf(MANAGED_BLOCK_START);
  const end = content.indexOf(MANAGED_BLOCK_END, start);
  if (start < 0 || end < 0) return "";
  return content.slice(start, end + MANAGED_BLOCK_END.length);
}

function installProfileConfig({ projectRoot, role, profile, source, owned, dryRun, state }) {
  const rel = ".wl-ui-profile.json";
  let outPath;
  try { outPath = safeFile(projectRoot, rel); } catch (error) {
    console.warn(`  保留 ${rel}：${error.message}`);
    return [];
  }
  if (existsSync(outPath)) {
    let config;
    try {
      config = JSON.parse(readFileSync(outPath, "utf8"));
      if (!config || typeof config !== "object" || Array.isArray(config)) {
        throw new TypeError("root must be an object");
      }
    } catch {
      console.warn(`  ⚠ 跳过 ${rel}：现有文件不是有效 JSON，未覆盖用户内容`);
      return [];
    }
    // 只有用户显式 --profile 才允许改写已声明的 profile；
    // 自动识别结果不落盘，避免把猜测固化为严格校验依据。
    if (owned && state.old.files?.[rel] && fileHash(outPath) !== state.old.files[rel]) {
      state.files[rel] = state.old.files[rel];
      console.warn(`  保留 ${rel}：本地修改`);
      return [];
    }
    if (config.profile !== profile.id && source === "argument") {
      const updated = `${JSON.stringify({ ...config, schema: 1, profile: profile.id }, null, 2)}\n`;
      if (dryRun) console.log(`  [dry-run] 更新 ${rel} → ${profile.id}`);
      else {
        atomicWriteFile(outPath, updated);
        console.log(`  ✔ 更新 ${rel} → ${profile.id}`);
      }
    }
    if (owned) state.files[rel] = fileHash(outPath);
    else state.references[rel] = "project-owned";
    return owned ? [rel] : [];
  }
  if (source === "wlSkills" || source === "kit") {
    console.log(`  ✔ 使用 wlSkills.${source === "kit" ? "kit" : "ui"}.profile 预设 ${profile.id}，无需生成 ${rel}`);
    return [];
  }
  if (source !== "argument") {
    if (role) return [];
    console.log(
      `  ℹ️ 检测到疑似 ${profile.id} 形态（${source}），未写入 ${rel}。` +
        `如需显式绑定：${profile.mode === "audit" ? "bun run" : "npx"} wl-ui init --profile ${profile.id}`,
    );
    return [];
  }
  writeOwnedFile({ root: projectRoot, rel, content: `${JSON.stringify({ schema: 1, profile: profile.id }, null, 2)}\n`, state, dryRun });
  return [rel];
}

/** 接入配置引导（tokens.css + styles import）按 mode 推荐不同 presets */
function installStyleSetup({ projectRoot, mode = "native", profile, dryRun, state, nativeProfile, theme, updating }) {
  console.log("[wl-ui init] 检查样式接入配置...\n");

  const entry = inspectThemeEntries(projectRoot);
  const diagnosis = themeDiagnosis(entry);
  if (diagnosis) {
    console.log("  " + diagnosis.description, diagnosis.suggestion);
    console.log("  保留现有入口，跳过旧版令牌与主题锁接入。请用 wl-ui check 复核。");
    return;
  }
  if (updating) {
    console.log(entry.lock || entry.legacy
      ? "  保留华新兼容入口。请用 wl-ui check 核对运行时和样式。"
      : "  更新保留现状，不新增主题链接。独立应用可用 wl-ui init 首次接入。");
    return;
  }
  // 不能只看 main.ts，模板经常在另一个启动模块中装载主题。
  const graph = inspectThemeOwnership({ projectRoot, role: "standalone" });
  if (graph.entries.some(e => e.native.length || e.legacy.tokens || e.legacy.lock) ||
      graph.findings.some(f => /_(?:OLD|CONFLICT|PATH|UNVERIFIED)$/.test(f.code))) {
    console.log("  检测到既有主题或入口待核验，保留现状。运行 wl-ui check --role standalone 复核。");
    return;
  }
  const native = nativeProfile && !entry.lock && !entry.legacy && !entry.styles.length;
  const tokensHref = "/node_modules/@agile-team/wl-skills-ui/" +
    (native ? "dist/themes/" + theme + ".css" : "design/tokens/base.css");
  const stylesEntry = `@agile-team/wl-skills-ui/${
    profile?.stylePreset || "styles/presets/native-element"
  }`;

  // 检查 index.html
  const htmlFiles = [
    join(projectRoot, "index.html"),
    join(projectRoot, "public", "index.html"),
  ].filter((f) => existsSync(f));

  let inserted = false;
  for (const htmlFile of htmlFiles) {
    if (native && htmlFile !== join(projectRoot, "index.html")) continue;
    const content = readFileSync(htmlFile, "utf8");
    const rel = relative(projectRoot, htmlFile).replace(/\\/g, "/");
    if (!validMarkers(content, HTML_START, HTML_END)) {
      console.warn(`  保留 ${rel}：tokens 托管标记损坏`);
      continue;
    }
    const current = extractManagedHtml(content);
    const oldContribution = state.old.contributions?.[rel];
    if (current) {
      if (oldContribution) state.contributions[rel] = oldContribution;
      else state.references[rel] = "existing-tokens-block";
      console.log(`  ✅ tokens 已存在 → ${rel}`);
      continue;
    }
    // Historical unmarked imports have no ownership proof: keep them as project setup.
    if (content.includes("wl-skills-ui") || !content.includes("</head>")) {
      state.references[rel] = "project-owned-tokens";
      continue;
    }
    const block = `${HTML_START}\n    <link rel="stylesheet" href="${tokensHref}" />\n    ${HTML_END}`;
    const updated = content.replace("</head>", `${block}\n  </head>`);
    if (dryRun) console.log(`  [dry-run] 追加 tokens link → ${rel}`);
    else atomicWriteFile(safeFile(projectRoot, rel), updated);
    inserted = true;
    state.contributions[rel] = { kind: "html-tokens", installedHash: contentHash(block), suffix: "\n  " };
  }

  if (native) {
    console.log(inserted
      ? "  根入口已选择" + (theme === "walsin" ? "华新 walsin" : "标准 base") + "，构建后请核对页面与产物路径。"
      : "  未自动写入主题。独立工程可在应用入口引入 @agile-team/wl-skills-ui/theme/" + theme + ".css，已有基座时直接继承。");
    return;
  }

  console.log("  华新兼容主题沿用 design/tokens/base.css，请勿叠加第二套全局主题。");
  // 提示 SCSS 接入（不自动修改，避免破坏现有样式顺序）
  console.log(`
  ⚠️  请手动在全局 SCSS 入口（main.scss 或 index.scss）添加：
     @use '${stylesEntry}' as *;
${
  mode === "native"
    ? `
  ⚠️  请手动在 src/main.ts 添加：
     import '@agile-team/wl-skills-ui/${profile?.runtimePreset || "runtime/profiles/native-element"}';
`
    : `
  ⚠️  请手动在 src/main.ts 添加包级保护（不接管页面布局 / 业务列定义）：
     import '@agile-team/wl-skills-ui/${profile?.runtimePreset || "runtime/profiles/legacy-jh-element"}';
`
}`);
}

/** 脚手架新预设文件 */
function scaffoldPreset({ name, projectRoot, outputDir, dryRun }) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) {
    console.error("[wl-ui add-preset] 名称必须是小写 kebab-case");
    process.exit(1);
  }
  const outPath = resolve(projectRoot, outputDir, `${name}.ts`);
  const relPath = relative(projectRoot, outPath);
  if (relPath.startsWith("..") || isAbsolute(relPath)) {
    console.error("[wl-ui add-preset] 输出目录必须位于目标项目内");
    process.exit(1);
  }
  if (existsSync(outPath)) {
    console.error(`[wl-ui add-preset] 文件已存在：${outPath}`);
    process.exit(1);
  }
  const symbol = toPascalCase(name);
  const template = `/**
 * ${relPath.replace(/\\/g, "/")} — ${name} 业务预设
 * 使用：import { install${symbol}Preset } from '@/wl-ui/presets/${name}';
 */
import type { TagMapItem } from '@agile-team/wl-skills-ui/runtime';
import { registerColumnAutoMaps, renderTagNode } from '@agile-team/wl-skills-ui/runtime';

// ── 状态映射 ──────────────────────────────────────────────────────────────────
export const MY_STATUS_MAP: Record<string | number, TagMapItem> = {
  "0": { label: "待处理", type: "info" },
  "1": { label: "处理中", type: "primary" },
  "2": { label: "已完成", type: "success" },
  "3": { label: "已驳回", type: "danger" },
};

export const renderMyStatus = (v: string | number | null | undefined) =>
  renderTagNode(v, MY_STATUS_MAP);

// ── 安装 ──────────────────────────────────────────────────────────────────────
export function install${symbol}Preset(): void {
  registerColumnAutoMaps({
    myStatus: {
      width: 90,
      fixed: "right",
      defaultNode: ({ row }) => renderMyStatus(row.myStatus),
    },
  });
}
`;
  if (dryRun) {
    console.log(`[wl-ui add-preset] [DRY-RUN] 将创建：${outPath}`);
    return;
  }
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, template, "utf8");
  console.log(`[wl-ui add-preset] ✔ 创建预设文件：${outPath}`);
  console.log(`  在 main.ts 中引入并调用：install${symbol}Preset()`);
}

function toPascalCase(value) {
  return value
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

/** 根据 tag 名推断 vendor family（jh / base / c / ag-grid / custom） */
function inferVendorFamily(tag) {
  if (/^jh-/i.test(tag)) return "jh";
  if (/^Base[A-Z]|^base-/.test(tag)) return "base";
  if (/^C_|^c-/.test(tag)) return "c";
  if (/ag[-_]?grid/i.test(tag)) return "ag-grid";
  return "custom";
}

/** 脚手架新 vendor 专项覆盖：生成 SCSS、scanner 规则草稿、Skill 基线追加 */
function scaffoldVendor({ tag, family, dryRun }) {
  const safe = tag.replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase();
  const VENDORS_JSON = join(
    PKG_ROOT,
    "skills",
    "_meta",
    "_compat",
    "vendors.json",
  );
  const SCSS_PATH = join(PKG_ROOT, "styles", "vendors", `_${safe}.scss`);
  const VENDORS_INDEX = join(PKG_ROOT, "styles", "vendors", "index.scss");
  const SKILL_DIR = join(
    PKG_ROOT,
    "skills",
    "vendors",
    family === "jh" ? "jh-components" : `${family}-components`,
  );
  const SKILL_FILE = join(SKILL_DIR, "SKILL.md");

  const actions = [];

  // 1) SCSS 模板
  if (existsSync(SCSS_PATH)) {
    console.warn(`[wl-ui add-vendor] 已存在，跳过：${SCSS_PATH}`);
  } else {
    const scss = `// styles/vendors/_${safe}.scss — ${tag} 专项视觉覆盖
// family: ${family}
//
// 准入条件（详见 standards/architecture/01-layer-boundaries.md）：
//   - 复杂 DOM / 多 Element Plus 组合
//   - 默认样式偏离 tokens（颜色/间距/圆角/密度）
//   - 高频出现于核心页面
//   - scanner 反复反馈或 AI 修复不稳定
//
// 约束：
//   - 仅使用 design/tokens/base.css 中的 CSS 变量
//   - 不写死颜色/间距/圆角；不污染全局选择器
//   - 选择器范围必须收敛到 .${safe}__root 或 ${tag} 标签

.${safe},
${tag} {
  // TODO: 用 var(--el-*) / var(--wl-*) tokens 替换硬编码
}
`;
    actions.push({ type: "create", path: SCSS_PATH, content: scss });
  }

  // 2) styles/vendors/index.scss 追加 @forward
  const idx = readFileSync(VENDORS_INDEX, "utf8");
  if (!idx.includes(`'./_${safe}'`) && !idx.includes(`"./_${safe}"`)) {
    const insertLine = `@forward './_${safe}';            // ${tag} 专项覆盖（${family}）\n`;
    const anchor = "@forward './_base-table';";
    const next = idx.includes(anchor)
      ? idx.replace(anchor, insertLine + anchor)
      : idx + "\n" + insertLine;
    actions.push({ type: "update", path: VENDORS_INDEX, content: next });
  }

  // 3) vendors.json baseline 追加
  const reg = JSON.parse(readFileSync(VENDORS_JSON, "utf8"));
  const entry = reg.vendors.find((v) => v.id === family);
  if (entry && !entry.baseline.includes(tag)) {
    entry.baseline.push(tag);
    if (!entry.styles.includes(`_${safe}.scss`))
      entry.styles.push(`_${safe}.scss`);
    actions.push({
      type: "update",
      path: VENDORS_JSON,
      content: JSON.stringify(reg, null, 2) + "\n",
    });
  }

  // 4) Skill 文档代表性基线追加（仅 jh family 自动追加，其它给提示）
  if (family === "jh" && existsSync(SKILL_FILE)) {
    const skill = readFileSync(SKILL_FILE, "utf8");
    if (!skill.includes(tag)) {
      const hint = `\n<!-- add-vendor: 建议在「代表性基线」表中补充一行 ${tag} -->\n`;
      actions.push({ type: "update", path: SKILL_FILE, content: skill + hint });
    }
  }

  // 5) scanner 规则草稿（仅生成模板，不强制注册）
  const RULE_PATH = join(
    PKG_ROOT,
    "scanner",
    "rules",
    `vendor-${safe}.draft.mjs`,
  );
  if (!existsSync(RULE_PATH)) {
    const rule = `/**
 * scanner/rules/vendor-${safe}.draft.mjs — ${tag} 专项规则草稿
 *
 * 启用方式：
 *   1) 改名为 vendor-${safe}.mjs
 *   2) 在 scanner/rules/index.mjs 中 import 并 push 到 BUILT_IN_RULES
 */
export const ${safe.replace(/-/g, "_")}Rules = [
  {
    id: "V-${safe.toUpperCase()}-001",
    category: "vendor",
    severity: "warning",
    description: "${tag} 视觉应统一覆盖到 tokens（草稿规则）",
    check(ctx) {
      // ctx: { file, content, addIssue(...) }
      // TODO: 实现检测逻辑
      return [];
    },
  },
];
`;
    actions.push({ type: "create", path: RULE_PATH, content: rule });
  }

  // 执行 / 预览
  for (const act of actions) {
    const rel = relative(PKG_ROOT, act.path).replace(/\\/g, "/");
    if (dryRun) {
      console.log(`[dry-run] ${act.type}: ${rel}`);
    } else {
      writeFileSync(act.path, act.content, "utf8");
      console.log(`[wl-ui add-vendor] ${act.type}: ${rel}`);
    }
  }
  if (actions.length === 0) {
    console.log("[wl-ui add-vendor] 无变更（已存在）");
  } else if (!dryRun) {
    console.log("\n下一步：");
    console.log(`  1. 编辑 styles/vendors/_${safe}.scss 用 tokens 覆盖样式`);
    console.log("  2. 如需检测规则，把 vendor-*.draft.mjs 改名并在 rules/index.mjs 注册");
    console.log("  3. 运行 npm run docs:check && npm run lint && npm run build");
  }
}

function installSupportFiles({ projectRoot, dryRun, state, profile }) {
  const files = [
    {
      rel: ".github/wl-skills-ui/TRIGGER_PROMPTS.md",
      content: triggerPrompts(profile),
    },
    {
      rel: ".github/wl-skills-ui/README.md",
      content: installReadme(profile),
    },

  ];
  for (const f of files) {
    writeOwnedFile({ root: projectRoot, rel: f.rel, content: f.content, state, dryRun });
  }
}

function triggerPrompts(profile) {
  if (profile?.mode === "audit") {
    return [
      "# " + profile.description,
      "示例：检查保存按钮的图标和亮暗主题下的配色，保留当前页面使用的组件。",
      "先用 bun run wl-ui task 建立任务，按回执读取技能；用同一 runId 扫描、复核并查询 status。",
      "页面实际显示和交互另行验证。",
    ].join("\n\n");
  }
  return `# wl-skills-ui Skill 触发提示

## 核心原则

- wl-skills-ui 按 Profile 组合 Element、Base/jh/C/custom 与可选 AG adapter；不要因 BaseTable 存在而推断 AG Grid
- 不管是否使用 wl-skills-kit，wl-skills-ui 都要先保证视觉统一，再按需引导规范化重构

## 组合流程

- 新项目：用 wl-ui 的 new-project-init 流程接入统一 UI 风格
- 老项目：用 wl-ui 的 legacy-skin-align 流程做老项目化妆对齐
- 全量审计：用 wl-ui 的 full-audit 流程扫描当前项目，不修改代码
- 渐进迁移：用 wl-ui 的 progressive-migrate 流程从 skin 迁移到 runtime

## 智能触发

- 用户说"样式乱 / 不统一 / 老项目化妆"时，先用 wl_ui_route 判定。只问原因就解释，实际检查用 wl_ui_task 建立记录，按检查范围用同一 runId 调用 wl_ui_scan 和 wl_ui_status
- 用户说"卡片 / Tab / 详情 / 树 / 抽屉 / 上传 / 步骤条 / 更多操作"：触发对应 Element Plus 组件族 skill
- summary 返回后先判断 recommendedSkills/next；只有需要逐条明细时再请求 compact-v2 分页

## 单点触发

- 用 wl-ui 的 vendors/base-table skill 检查当前文件
- 用 wl-ui 的 vendors/jh-components skill 检查当前文件
- 用 wl-ui 的 element/el-table skill 检查当前文件
- 用 wl-ui 的 element 组件族 skill 检查 card/tabs/descriptions/tree/drawer/upload/steps/overlay/navigation/feedback
- 用 wl-ui 的 runtime/design-tokens skill 检查硬编码颜色

## 分工边界

- wl-skills-ui：视觉一致性、化妆层、设计令牌、Runtime 渲染、UI 扫描修复
- wl-skills-kit：编码规范、页面生成、菜单/字典/权限同步、通用 Agent Pipeline

## 执行约束

- 扫描只读，修复前必须等待用户确认
- legacy Profile 只处理 L0/L1/L2，不改业务布局；AG 能力只在 legacy-jh-ag 开启
- fix 前必须 dry-run；CLI 应使用同一 profile/only/skip 与 planHash 应用
- 涉及 BaseTable render-type/cid、renderOps 或页面结构规范时，视觉统一后再桥接 wl-skills-kit validate-page / doctor-ui
`;
}

function installReadme(profile) {
  return `# wl-skills-ui 已安装

- 触发提示：.github/wl-skills-ui/TRIGGER_PROMPTS.md
- MCP 服务 wl-skills-ui 默认接入所选客户端。用 wl-ui doctor 核对本地配置，在客户端核对实际连接
- 用 wl-ui profiles --project . 检查当前预设
- 更新命令：${profile?.mode === "audit" ? "bun run" : "npx"} wl-ui update

先用 wl_ui_route 或 wl-ui route 区分询问与检查。实际检查先建立任务，再按需读取推荐技能并扫描，使用同一 runId 核对结果。

wl-skills-kit 可选安装，两者分工独立、不强耦合。
`;
}

function readManifest(projectRoot) {
  const manifestPath = [MANIFEST_NAME, LEGACY_MANIFEST_NAME].map((rel) => join(projectRoot, rel)).find((file) => existsSync(file));
  if (!manifestPath) return null;
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (!manifest || !manifest.files || typeof manifest.files !== "object" || Array.isArray(manifest.files)) return null;
    for (const rel of [...Object.keys(manifest.files), ...Object.keys(manifest.contributions || {})]) {
      if (safeFile(projectRoot, rel, { manifestRecord: true }) === null) {
        delete manifest.files[rel];
        delete manifest.managedBlocks?.[rel];
        delete manifest.blockAffixes?.[rel];
        delete manifest.contributions?.[rel];
      }
    }
    Object.defineProperty(manifest, MANIFEST_SOURCE, { value: { path: manifestPath, hash: fileHash(manifestPath) } });
    return manifest;
  } catch {
    return null;
  }
}

function writeManifest(projectRoot, data) {
  const full = safeFile(projectRoot, MANIFEST_NAME);
  const files = Object.keys(data.files);
  data.createdDirs = data.createdDirs.filter(dir => files.some(rel => rel.startsWith(dir + "/")));
  // Task evidence includes this file. An identical update must not invalidate it.
  if (existsSync(full)) {
    const previous = JSON.parse(readFileSync(full, "utf8"));
    if (JSON.stringify(previous) === JSON.stringify({ ...data, installedAt: previous.installedAt })) return;
  }
  mkdirSync(dirname(full), { recursive: true });
  atomicWriteFile(full, `${JSON.stringify(data, null, 2)}\n`);
}

function retireLegacyManifest(projectRoot, manifest) {
  const source = manifest?.[MANIFEST_SOURCE];
  const legacy = safeFile(projectRoot, LEGACY_MANIFEST_NAME);
  if (source?.path === legacy && existsSync(legacy) && fileHash(legacy) === source.hash) unlinkSync(legacy);
}

function fileHash(filePath) {
  if (!existsSync(filePath)) return "";
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function contentHash(content) {
  return createHash("sha256").update(content).digest("hex");
}

function runDiff(projectRoot) {
  const manifest = prepareMcpManifest(projectRoot, readManifest(projectRoot));
  if (!manifest) {
    console.log(
      `\n[wl-ui diff] 未找到 ${MANIFEST_NAME}，请先执行 wl-ui init。\n`,
    );
    return;
  }
  const changed = [];
  const missing = [];
  const same = [];
  const preserved = [];
  const policy = integrationPolicy.resolveIntegration({ packageKey: "ui", projectRoot, recorded: manifest });
  const mcpPlan = planMcpInstall(projectRoot, policy, manifest);
  const mcpPaths = new Set(mcpPlan.files.map((item) => item.path));
  for (const [rel, hash] of Object.entries(manifest.files || {})) {
    if (mcpPaths.has(rel)) continue;
    const full = join(projectRoot, rel);
    if (!existsSync(full)) missing.push(rel);
    else if (manifest.managedBlocks?.[rel]) {
      const current = extractManagedBlock(readFileSync(full, "utf8"));
      if (contentHash(current) !== manifest.managedBlocks[rel]) changed.push(rel);
      else same.push(rel);
    } else if (fileHash(full) !== hash) changed.push(rel);
    else same.push(rel);
  }
  for (const item of mcpPlan.files) {
    if (item.action === "preserve") preserved.push(item.path);
    else if (item.action === "write" && item.before === null) missing.push(item.path);
    else if (["write", "remove"].includes(item.action)) changed.push(item.path);
    else same.push(item.path);
  }
  for (const [rel, contribution] of Object.entries(manifest.contributions || {})) {
    const full = join(projectRoot, rel);
    if (!existsSync(full)) missing.push(rel);
    else if (contentHash(extractManagedHtml(readFileSync(full, "utf8"))) !== contribution.installedHash) changed.push(rel);
    else same.push(rel);
  }
  console.log(`\n[wl-ui diff] manifest: v${manifest.version}`);
  console.log(`缺失: ${missing.length}`);
  console.log(`内容不同: ${changed.length}`);
  console.log(`相同: ${same.length}\n`);
  console.log(`MCP 本地保留: ${preserved.length}`);
  printList("缺失文件", missing);
  printList("内容不同", changed);
  printList("MCP 本地保留", preserved);
}

function extractManagedHtml(content) {
  const start = content.indexOf(HTML_START);
  const end = content.indexOf(HTML_END, start);
  return start < 0 || end < 0 ? "" : content.slice(start, end + HTML_END.length);
}

function removeFileContribution(projectRoot, rel, manifest, dryRun, state) {
  const full = safeFile(projectRoot, rel);
  if (!existsSync(full)) return true;
  // Native shared files are removed by the planner, never as whole owned files.
  if (manifest.managedMcp?.records?.[rel]) return true;
  const content = readFileSync(full, "utf8");
  const blockHash = manifest.managedBlocks?.[rel];
  if (blockHash) {
    const block = extractManagedBlock(content);
    if (!validMarkers(content) || contentHash(block) !== blockHash) return false;
    if (dryRun) console.log(`  移除托管区块 ${rel}`);
    else {
      const remaining = removeRouter(content, manifest.blockAffixes?.[rel]);
      if (remaining.length || manifest.blockAffixes?.[rel]?.keepFile) atomicWriteFile(full, remaining);
      else removeOwnedFile(projectRoot, full, state);
    }
    return true;
  }
  if (rel === ".mcp.json") {
    return false;
  }
  if (contentHash(content) !== manifest.files[rel]) return false;
  if (dryRun) console.log(`  删除 ${rel}`);
  else removeOwnedFile(projectRoot, full, state);
  return true;
}

function removeHtmlContribution(projectRoot, rel, contribution, dryRun) {
  const full = safeFile(projectRoot, rel);
  if (!existsSync(full)) return true;
  const content = readFileSync(full, "utf8");
  const block = extractManagedHtml(content);
  if (!block) return true;
  if (!validMarkers(content, HTML_START, HTML_END) || contentHash(block) !== contribution.installedHash) return false;
  if (dryRun) console.log(`  移除 tokens 接入 ${rel}`);
  else {
    const inserted = contribution.suffix && content.includes(block + contribution.suffix) ? block + contribution.suffix : block;
    atomicWriteFile(full, content.replace(inserted, ""));
  }
  return true;
}

function runClean(projectRoot, dryRun) {
  const manifest = prepareMcpManifest(projectRoot, readManifest(projectRoot));
  if (!manifest) {
    console.log(`\n[wl-ui clean] 未找到有效 ${MANIFEST_NAME}，无需清理。\n`);
    return;
  }
  const policy = integrationPolicy.resolveIntegration({ packageKey: "ui", projectRoot, recorded: manifest });
  const mcpPlan = planMcpInstall(projectRoot, policy, manifest, true);
  const transaction = dryRun ? null : beginInstallTransaction(projectRoot, [...Object.keys(manifest.files), ...Object.keys(manifest.contributions || {}), ...mcpPlan.files.map((item) => item.path), MANIFEST_NAME, LEGACY_MANIFEST_NAME]);
  try {
  const retained = createState({ createdDirs: manifest.createdDirs });
  for (const rel of Object.keys(manifest.files)) {
    let removed = false;
    try { removed = removeFileContribution(projectRoot, rel, manifest, dryRun, retained); }
    catch (error) { console.warn(`  保留 ${rel}：${error.message}`); }
    if (removed) continue;
    console.warn(`  保留 ${rel}：本地修改或所有权不明`);
    retained.files[rel] = manifest.files[rel];
    if (manifest.managedBlocks?.[rel]) retained.managedBlocks[rel] = manifest.managedBlocks[rel];
    if (manifest.blockAffixes?.[rel]) retained.blockAffixes[rel] = manifest.blockAffixes[rel];
    if (manifest.managedJson?.[rel]) retained.managedJson[rel] = manifest.managedJson[rel];
    if (manifest.managedJsonText?.[rel]) retained.managedJsonText[rel] = manifest.managedJsonText[rel];
  }
  for (const [rel, contribution] of Object.entries(manifest.contributions || {})) {
    let removed = false;
    try { removed = removeHtmlContribution(projectRoot, rel, contribution, dryRun); }
    catch (error) { console.warn(`  保留 ${rel}：${error.message}`); }
    if (!removed) {
      retained.contributions[rel] = contribution;
      console.warn(`  保留 ${rel}：tokens 托管区块有本地修改`);
    }
  }
  applyMcpInstall(projectRoot, mcpPlan, retained, dryRun);
  if (!dryRun) {
    if (Object.keys(retained.files).length || Object.keys(retained.contributions).length) {
      writeManifest(projectRoot, { ...manifest, createdDirs: [...retained.createdDirs], files: retained.files, managedBlocks: retained.managedBlocks, blockAffixes: retained.blockAffixes, managedJson: retained.managedJson, managedJsonText: retained.managedJsonText, managedMcp: retained.managedMcp, contributions: retained.contributions });
      retireLegacyManifest(projectRoot, manifest);
    } else {
      const source = manifest[MANIFEST_SOURCE];
      if (source && fileHash(source.path) === source.hash) unlinkSync(source.path);
    }
  }
  transaction?.commit();
  } catch (error) { transaction?.rollback(); throw error; }
  console.log(dryRun ? "\n[DRY-RUN] 未实际删除。\n" : "\n✅ 已清理本包未修改的安装贡献。\n");
}

async function printOverrides(projectRoot) {
  const { profile } = resolveProjectProfile({ projectRoot });
  if (profile.mode === "audit") {
    console.log(profile.description);
    return;
  }
  const pkgPath = join(projectRoot, "package.json");
  if (!existsSync(pkgPath)) {
    console.error(`[wl-ui doctor] 未找到 ${pkgPath}`);
    process.exit(1);
  }
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const loader = await import("../skills/_meta/_compat/loader.mjs");
  const vendors = loader.listCompatVendors();
  const evaluations = vendors
    .map((c) => loader.evaluateVendor(c, deps))
    .filter((e) => e.verdict !== "not-applicable");
  if (evaluations.length === 0) {
    console.log(
      "[wl-ui doctor] 当前项目未命中任何 vendor 适配矩阵，无需 overrides",
    );
    return;
  }
  const snippet = loader.buildOverridesSnippet(evaluations);
  if (!snippet) {
    console.log("[wl-ui doctor] 当前项目所有 vendor 配对已命中推荐组合 ✓");
    return;
  }
  console.log(
    "\n[wl-ui doctor --print-overrides] 检测到 vendor 版本偏离，复制以下片段到 package.json：\n",
  );
  console.log("// pnpm");
  console.log(JSON.stringify(snippet.pnpm, null, 2));
  console.log("\n// npm / yarn");
  console.log(JSON.stringify(snippet.npmYarn, null, 2));
  console.log("\n复制后执行：pnpm install（或对应包管理器的 install 命令）\n");
}

function runDoctor(projectRoot) {
  const pkgPath = join(projectRoot, "package.json");
  let pkg = null;
  if (existsSync(pkgPath)) {
    try {
      pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    } catch {
      pkg = null;
    }
  }
  const deps = pkg ? { ...pkg.dependencies, ...pkg.devDependencies } : {};
  console.log("\n[wl-ui doctor]\n");
  console.log(`${pkg ? "✔" : "⚠"} package.json — ${pkg ? "存在" : "缺失"}`);
  const manifest = readManifest(projectRoot);
  console.log(`${manifest ? "✔" : "⚠"} wl-skills-ui manifest — ${manifest?.version || "未安装"}`);
  const policy = integrationPolicy.resolveIntegration({ packageKey: "ui", projectRoot, recorded: manifest });
  console.log(`✔ 接入配置 — ${policy.integration}；${policy.hosts.join(", ")}`);
  for (const rel of hostProfiles.gatewayInstallPaths(PKG.name, policy)) {
    console.log(`${existsSync(join(projectRoot, rel)) ? "✔" : "⚠"} 技能发现入口 — ${rel}（宿主加载仍需实测）`);
  }
  printMcpStatus(projectRoot, policy, manifest?.managedMcp?.records);
  console.log(
    `${deps["@agile-team/wl-skills-kit"] || existsSync(join(projectRoot, ".wl-skills-manifest.json")) ? "✔" : "ℹ"} wl-skills-kit bridge — 可选，不强耦合`,
  );
  console.log(
    `${hasGitStandards(projectRoot, pkg) ? "✔" : "⚠"} git-standards — 建议接入 @robot-admin/git-standards\n`,
  );
}

function hasGitStandards(projectRoot, pkg) {
  return Boolean(
    existsSync(join(projectRoot, "eslint.config.ts")) ||
    existsSync(join(projectRoot, ".prettierrc.js")) ||
    existsSync(join(projectRoot, ".husky")) ||
    pkg?.scripts?.["standards:init"],
  );
}

function printMcpStatus(projectRoot, policy, previous) {
  if (!policy.mcp) {
    console.log("ℹ MCP — 项目已关闭自动配置。执行 wl-ui update --mcp 可恢复。");
    return;
  }
  const selected = integrationPolicy.selectedMcpHosts(policy);
  const excluded = policy.hosts.filter(host => !selected.includes(host));
  if (excluded.length) console.log(`ℹ MCP — ${excluded.join(", ")} 未列入 wlSkills.mcpHosts，保留项目选择。`);
  for (const host of selected) {
    const { status, files } = inspectMcpInstall(projectRoot, host, previous);
    const hint = {
      configured: "已配置，重载客户端后核对工具列表",
      "runtime-missing": "请核对本项目安装的 @agile-team/wl-skills-ui",
      "unsupported-manual": "请在客户端手动接入 wl-ui-mcp",
      "managed-project-relocated": "目录已移动，运行 wl-ui update 更新路径",
      missing: "缺少配置文件，运行 wl-ui update 补齐",
      "missing-server": "缺少本包服务，运行 wl-ui update 补齐",
      disabled: "客户端配置已禁用此服务，保留现有设置",
    }[status] || `请运行 wl-ui doctor-host --host ${host} --json 核对配置`;
    console.log(`${status === "configured" ? "✔" : "⚠"} MCP ${host} — ${hint} (${status}) ${files.join(", ")}，连接未验证`);
  }
}

function printInstallSummary({ projectRoot, mode, profile, policy, role }) {
  if (!existsSync(join(projectRoot, "node_modules", PKG.name, "package.json"))) {
    console.log(`⚠ 入口已生成，但本项目尚未安装本包依赖；请先执行 ${mode === "audit" ? "bun" : "pnpm"} add ${PKG.name}@${PKG.version}。任务与样式接入仍待验证，不自动下载 latest。`);
  }
  console.log("已安装能力：");
  console.log(`  - 编辑器规则：${policy.hosts.join(", ")}`);
  console.log(
    `  - UI Skill：${mode === "audit" ? "静态审计" : mode === "skin" ? "skin 模式" : "native 全量模式"}`,
  );
  console.log(`  - UI Profile：${profile}`);
  printMcpStatus(projectRoot, policy);
  if (mode === "audit") {
    console.log("  - 静态检查项目组件与主题。保留原有样式与运行时，实际显示需在页面验证。");
    return;
  }
  if (role) return;
  console.log("  - 使用提示：wl-ui prompts；技能正文按需读取 npm 包");
  if (existsSync(join(projectRoot, ".wl-skills-manifest.json"))) {
    console.log("  - 桥接提醒：检测到 wl-skills-kit，两包独立分工，可组合使用");
  } else {
    console.log(
      "  - 桥接提醒：如需编码规范/页面生成/菜单字典权限，可选安装 wl-skills-kit",
    );
  }
  if (!hasGitStandards(projectRoot, null)) {
    console.log("  - 规范插件：建议执行 npx @robot-admin/git-standards init");
  }
}

function printList(title, list) {
  if (!list.length) return;
  console.log(`${title}:`);
  for (const item of list) console.log(`  - ${item}`);
  console.log("");
}

// ── 帮助信息 ──────────────────────────────────────────────────────────────────
function printHelp() {
  console.log(`
wl-ui — @agile-team/wl-skills-ui 统一 CLI v${PKG.version}

用法：
  wl-ui task|route|explain "任务" --target <path> [--run-id <id>] [--skill <id>] [--json]
                task 保存计划；route/explain 只读判定；未发布的显式 Skill 报告缺口
  wl-ui status [--run-id <id> [--event-id <id>]] [--json]
                查看本包实际执行、验证、检查范围和过期状态
  wl-ui doctor-host [--host codex|gemini|zcode|claude|copilot|cursor] [--json]
                静态入口诊断；宿主发现与读取仍须宿主证据
  wl-ui protocol describe --json | wl-ui protocol request --input-file <request.json> --json
                公开集成协议：能力目录与统一判定/状态 JSON 信封
  wl-ui init   [--role <职责>] [--theme <标识>] [--project <path>] [--editor <editor>] [--profile <id>]
                [--dry-run] [--skills-only]
                首次接入可选业务应用（自动识别 JH）、平台基座、组件库或更多方式，默认华新。
                --role auto|host|library|child|standalone|legacy|scoped。继承方 child、library 不指定 --theme。
                默认 compact，为选定宿主写入短入口和 MCP 配置，技能正文保留在 npm 包
  wl-ui update [--project <path>] [--editor <editor|all>] [--force] [--dry-run]
                更新已安装编辑器 rules / MCP / 触发提示
  wl-ui diff   [--project <path>]
                对比已安装文件与 manifest
  wl-ui clean  [--project <path>] [--dry-run]
                清理 wl-skills-ui 安装文件
  wl-ui doctor [--project <path>] [--print-overrides]
                检查安装状态 / MCP / 桥接 / 规范插件；
                --print-overrides 时输出 vendor 版本偏离的 pnpm/npm/yarn overrides 修复片段
  wl-ui prompts
                打印 AI 触发提示词

  wl-ui scan   --target <src> [--layer L0,L1,L2] [--vendor base-table,jh]
                              [--profile <id>] [--output summary|compact-v2|json|markdown]
                              [--changed --changed-fallback error|full]
                              [--exempt <config.json>]
  wl-ui audit  --target <src> [--output json] [--refresh-baseline]
                scan 的只读审计别名；可显式刷新项目问题基线
  wl-ui check  --project <项目根目录>
  wl-ui fix    --target <src目录> [--profile <id>] [--only R001,R043]
               [--dry-run] [--plan-hash <hash>] [--no-snapshot]
  wl-ui all    --project <项目根目录> [--outFile report.md]

  wl-ui snapshot list     [--project .]           列出所有快照
  wl-ui snapshot rollback [--id <id>] [--dry-run]  回退到快照（默认最新）
  wl-ui snapshot diff     [--id <id>]              查看快照与当前差异
  wl-ui snapshot clean    [--keep <N>]             清理旧快照
  wl-ui drift --baseline <基线.json> --current <当前.json> [--fail-on-error]
  wl-ui exempt init --project . --target src        生成豁免候选，需人工确认

  wl-ui contract extract --path <page.vue> --domain <domain> [--scenario <name>]
  wl-ui contract validate --input <ui-contract.json>
  wl-ui contract match --input <ui-contract.json> --library <directory>
                提取、校验和匹配不含源码/接口/业务文案的 UI 语义契约

  wl-ui rules list | wl-ui rules describe <R-id>  查询规则事实源
  wl-ui profiles                                   列出能力组合

${themeHelp()}

  wl-ui add-preset <name> [--project .] [--output src/wl-ui/presets] [--dry-run]
                           在消费项目内脚手架业务预设文件
  wl-ui add-vendor <tag> [--family <id>] [--dry-run]
                           脚手架新 vendor 专项覆盖（SCSS + scanner 草稿 + vendors.json 注册）

参数：
  --project       项目根目录（默认 .）
  --hosts         选择实际宿主（逗号分隔）；优先于 --editor；默认 codex
                  Gemini CLI、ZCode 等共用 .agents/skills，MCP 按所选宿主和 wlSkills.mcpHosts 范围启用
  --editor        --hosts 的兼容别名；all 必须显式指定
  --integration   compact（默认）| expanded（显式旧式叶技能副本）
  --mcp           恢复项目 MCP 自动配置（默认开启），--no-mcp 关闭自动配置
  --role          init 直接按提示选择。自动 auto、平台 host、组件库 library、子应用 child、
                  独立 standalone、兼容 legacy、局部 scoped
  --theme         首次接入默认华新 walsin，可选标准 base 或已登记企业主题。check 只核对声明。
  --profile       native-element | legacy-jh-element | legacy-jh-ag | native-jh-ag | robot-admin
  --mode          兼容别名；新接入请使用 --profile
  --layer         scan 过滤：L0/L1/L2/L3/L4（逗号分隔）
  --vendor        scan 过滤：element/base-table/jh-components/...（逗号分隔）
  --parser        scan/contract: auto(默认) | fast | sfc
  --exempt        豁免配置文件路径（默认 .wl-exempt.json）
  --dry-run       预览模式，不实际写入文件
  --no-snapshot   fix 时跳过快照创建
  --skills-only   跳过样式接入，后续 update 沿用此选择，重新 init 可恢复。保留技能和 MCP。只接入技能可加 --no-mcp
  --force         update 时强制覆盖同版本安装

示例：
  npx wl-ui init
  npx wl-ui update --force
  npx wl-ui update --hosts codex,zcode,kilo --force
  npx wl-ui doctor
  npx wl-ui prompts
  npx wl-ui init --profile legacy-jh-element --project /path/to/legacy-project
  npx wl-ui scan --target src --profile legacy-jh-element --output summary
  npx wl-ui scan --target src --output compact-v2 --limit 50
  npx wl-ui scan --target src --layer L0,L1
  npx wl-ui fix --target src --dry-run --output json
  npx wl-ui snapshot rollback                     # 一键回退最近修复
  npx wl-ui add-preset my-biz

规范插件：
  npx @robot-admin/git-standards init
`);
}
