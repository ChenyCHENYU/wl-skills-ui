import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { resolveThemeColors } from "./theme-colors.mjs";
import { getRules, normalizeIssue } from "./rules/index.mjs";
import {
  createCoverageCollector,
  filterCoverageForProfile,
  recommendFlows,
} from "./coverage.mjs";
import { loadExemptConfig } from "./exempt.mjs";
import { collectChangedVueFiles } from "./changed.mjs";
import { parseVueSfc, SFC_PARSER_MODES } from "./sfc-parser.mjs";
import { createStyleResolver, styleDependencyExtensions, traceChangedStyles } from "./style-dependencies.mjs";
import { resolveProjectProfile } from "../standards/profiles-loader.mjs";
import { expandRuleSelector, selectRuleCallbacks } from "./rule-selector.mjs";
import { createProjectBoundary, pathPreview } from "./project-boundary.mjs";

export function expandRuleRange(input = "", projectRoot) {
  return input === "" ? new Set() : expandRuleSelector(input, getRules({ projectRoot }).map(rule => rule.id));
}

/**
 * 递归收集 .vue 文件（目录名排序稳定遍历；target 为单个 .vue 文件时直接返回）。
 * 扫描与修复共用，保证两边看到同一文件集合。
 */
export function sourceExtensions(rules) { return [...new Set([".vue", ...rules.flatMap(rule => rule.sourceExtensions || [])])]; }

const IMPACT_STYLE_LIMIT = 128;

export function collectChangedScanScope({ projectRoot, targetDir, base, rules, excludeDirs }) {
  const projectBoundary = createProjectBoundary(projectRoot);
  const result = collectChangedVueFiles({
    projectRoot, targetDir, base, projectBoundary, extensions: sourceExtensions(rules),
    layoutStyles: rules.some((rule) => rule.id === "R046"),
  });
  result.projectBoundary = projectBoundary;
  if (result.fallback || !result.styles.length) return result;
  const root = realpathSync(projectRoot);
  const target = resolve(root, relative(projectRoot, targetDir));
  const label = (path) => relative(root, path).replaceAll("\\", "/");
  const styles = result.styles.map((path) => relative(projectRoot, path))
    .filter((path) => !path.split(sep).slice(0, -1).some(part => excludeDirs.includes(part)))
    .map((path) => resolve(root, path));
  if (!styles.length) return result;
  const pages = new Set(), components = new Set(), layoutOnly = new Set();
  const scope = styles.length > IMPACT_STYLE_LIMIT ? { impact: new Map(), limitReached: true } :
    traceChangedStyles({
      files: walkSourceFiles(root, excludeDirs, root, styleDependencyExtensions, null, projectBoundary),
      projectRoot: root, styles,
    });
  function addOwners(impact) {
    if (!impact) return false;
    let outsideTarget = false;
    for (const path of [...impact.components, ...impact.pages]) {
      if (path !== target && !path.startsWith(target + sep)) {
        outsideTarget = true;
        continue;
      }
      const name = label(path);
      const file = resolve(projectRoot, name);
      (impact.components.has(path) ? components : pages).add(name);
      if (impact.owners.has(path)) result.files.add(file);
      else layoutOnly.add(file);
    }
    return outsideTarget;
  }
  let tracedOwners = false;
  const unresolved = [];
  for (const style of styles) {
    const impact = scope.impact.get(style);
    const outsideTarget = addOwners(impact);
    if (impact?.indirect) tracedOwners = true;
    if (scope.limitReached || !impact || impact.unresolved || outsideTarget) unresolved.push(style);
  }
  // Existing direct owners keep the normal checks. Additional consumers of a
  // shared component only need R046 unless also changed in their own right.
  for (const file of layoutOnly) {
    if (result.files.has(file)) layoutOnly.delete(file);
    else result.files.add(file);
  }
  return {
    ...result,
    separatedProjects: projectBoundary.summary(),
    layoutOnly,
    layoutImpact: {
      status: unresolved.length ? "unverified" : tracedOwners ? "traced-owners-found" : "direct-owners-found",
      pages: pathPreview([...pages]),
      pageCount: pages.size,
      components: pathPreview([...components]),
      componentCount: components.size,
      unresolvedStyles: pathPreview(unresolved.map(label)),
      unresolvedCount: unresolved.length,
      limitReached: scope.limitReached,
      ...(unresolved.length ? { next: "将可能受影响的 Vue 目录纳入扫描，并对全局样式和间接引入执行浏览器验证。" } : {}),
    },
  };
}

export function* walkVue(target, excludes, projectRoot) { yield* walkSourceFiles(target, excludes, projectRoot); }

export function* walkSourceFiles(target, excludes, projectRoot, extensions = [".vue"], fileFilter = null, projectBoundary) {
  if (!existsSync(target)) throw new Error(`扫描目标不存在：${target}`);
  const file = statSync(target).isFile();
  const supported = path => extensions.some(extension => path.endsWith(extension)) && !/\.d\.[cm]?ts$/.test(path);
  const scope = projectBoundary || createProjectBoundary(projectRoot || (file ? dirname(target) : target));
  scope.includes(target, { directory: !file, explicit: true });
  if (file) {
    if ((!fileFilter || fileFilter.has(resolve(target))) && supported(target)) yield target;
    return;
  }
  // The impact pass has already enumerated the source tree. Recheck only
  // selected files, preserving the same target, exclusions and realpath checks.
  if (fileFilter) {
    const base = resolve(target);
    for (const path of [...fileFilter].sort((a, b) => a.localeCompare(b))) {
      if (!path.startsWith(base + sep) || relative(base, path).split(sep).slice(0, -1).some(part => excludes.includes(part))) continue;
      if (!supported(path)) continue;
      if (scope.includes(path) && statSync(path).isFile()) yield path;
    }
    return;
  }
  function* walk(dir) {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!excludes.includes(entry.name) && scope.includes(full, { directory: true })) yield* walk(full);
      } else if (supported(entry.name) && scope.includes(full)) {
        if (!entry.isSymbolicLink() || statSync(full).isFile()) yield full;
      }
    }
  }
  yield* walk(target);
}

function executeRule(rule, method, text, relPath, offset, executions, context) {
  const issues = rule[method](text, relPath, offset, context).map(normalizeIssue);
  const record = executions.get(rule.id);
  record.calls += 1;
  record.issues += issues.length;
  record.errors += issues.filter((issue) => issue.severity === "error").length;
  return issues;
}

function parseScanSource(filePath, { styles, projectRoot, parser }) {
  const content = styles?.styles.get(resolve(filePath))?.text ?? readFileSync(filePath, "utf8");
  // 报告、豁免和 changed-only 必须共享“项目根相对路径”。以 target 为基准时，
  // `--target src` 无法命中 `src/**` 豁免，扫描单文件还会得到空文件名。
  const relPath = relative(resolve(projectRoot), filePath).replace(/\\/g, "/");
  const extension = extname(filePath);
  const isVue = extension === ".vue";
  const isStyle = [".css", ".scss"].includes(extension);
  const parsed = isVue ? parseVueSfc(content, {
    filename: relPath,
    mode: parser,
    projectRoot,
  }) : {
    parser: isStyle ? "style" : "script",
    template: { text: "", lineOffset: 0 },
    styles: isStyle ? [{ text: content, lineOffset: 0, scoped: false }] : [],
    scripts: [], warnings: [], errors: [],
  };
  const { text, lineOffset } = parsed.template;
  // 保留注释所占行列，避免把示例标签当成页面节点或改变定位。
  const template = text.replace(/<!--[\s\S]*?-->/g, comment => comment.replace(/[^\r\n]/g, " "));
  return { content, relPath, extension, isVue, isStyle, parsed, template, lineOffset };
}

function runFileRules(source, fileRules, context, executions) {
  const { isVue, extension, template, content, relPath, lineOffset, parsed } = source;
  const fileIssues = [];
  for (const rule of fileRules) {
    if (isVue && typeof rule.check === "function") {
      if (rule.requiresTemplateAst && (!parsed.template.ast || rule.canCheckTemplate?.(parsed) === false)) {
        const record = executions.get(rule.id);
        record.skippedTemplates = (record.skippedTemplates || 0) + 1;
        continue;
      }
      fileIssues.push(
        ...executeRule(rule, "check", template, relPath, lineOffset, executions, context),
      );
    }
    if (!isVue && !source.isStyle && rule.checkScript && rule.sourceExtensions?.includes(extension)) {
      fileIssues.push(...executeRule(rule, "checkScript", content, relPath, 0, executions, context));
    }
    if (typeof rule.checkSource === "function" && (isVue || rule.sourceExtensions?.includes(extension))) {
      fileIssues.push(...executeRule(rule, "checkSource", content, relPath, 0, executions, isVue ? context : undefined));
    }
  }
  runBlockRules(source, fileRules, context, executions, fileIssues);
  return fileIssues;
}

function runBlockRules(source, fileRules, context, executions, fileIssues) {
  const { isVue, extension, relPath, parsed } = source;
  for (const styleBlock of parsed.styles) {
    if (styleBlock.src && !styleBlock.text.trim()) continue;
    for (const rule of fileRules) {
      if (typeof rule.checkStyle === "function" && (isVue || rule.sourceExtensions?.includes(extension))) {
        fileIssues.push(
          ...executeRule(rule, "checkStyle", styleBlock.text, relPath, styleBlock.lineOffset, executions, rule.id === "R016" ? context : styleBlock),
        );
      }
    }
  }
  for (const scriptBlock of parsed.scripts) {
    for (const rule of fileRules) {
      if (typeof rule.checkScript === "function") {
        fileIssues.push(
          ...executeRule(rule, "checkScript", scriptBlock.text, relPath, scriptBlock.lineOffset, executions, context),
        );
      }
    }
  }
}

export function scanFiles({
  targetDir,
  excludeDirs = ["node_modules", "dist", ".git"],
  exemptConfig,
  fileFilter = null,
  layoutOnly,
  parser = "auto",
  projectRoot = ".",
  projectBoundary = createProjectBoundary(projectRoot),
  rules,
  profile,
}) {
  if (!SFC_PARSER_MODES.includes(parser)) {
    throw new Error(`--parser 仅支持 ${SFC_PARSER_MODES.join(" / ")}，当前为 ${parser}`);
  }
  const allIssues = [];
  const exemptedIssues = [];
  let fileCount = 0;
  let exemptFileCount = 0;
  const exempt = exemptConfig || { isExempt: () => false, exemptPaths: [] };
  const coverage = createCoverageCollector();
  const parserCounts = { fast: 0, sfc: 0, script: 0, style: 0 };
  const parserWarnings = new Set();
  const parserErrors = [];
  const checkedFiles = [];
  const executions = new Map(rules.map((rule) => [rule.id, { id: rule.id, calls: 0, issues: 0, errors: 0 }]));
  const styles = rules.some(rule => rule.id === "R046" || rule.sourceExtensions?.some(ext => [".scss", ".css"].includes(ext)))
    ? createStyleResolver(projectRoot, excludeDirs, exempt, projectBoundary) : null;
  const scannedStyles = new Set(), sourceStyles = new Set();
  const layoutRules = rules.filter(rule => rule.id === "R046");
  const colors = rules.some(rule => ["R016", "R017", "R018"].includes(rule.id)) ? resolveThemeColors(projectRoot) : null;
  function recordIssue(issue) {
    if (exempt.isExempt(issue.file, issue.rule)) exemptedIssues.push({ ...issue, exempted: true });
    else allIssues.push(issue);
  }

  function scanSource(filePath) {
    fileCount++;
    const source = parseScanSource(filePath, { styles, parser, projectRoot });
    const { isVue, isStyle, parsed, relPath, template, content } = source;
    parserCounts[parsed.parser] += 1;
    for (const warning of parsed.warnings) parserWarnings.add(warning);
    if (isVue) coverage.addFile(relPath, template, content);

    if (exempt.isExempt(relPath)) {
      exemptFileCount++;
      return;
    }
    checkedFiles.push(relPath);
    if (isStyle) scannedStyles.add(resolve(filePath));
    for (const error of parsed.errors || []) {
      parserErrors.push({ file: relPath, ...error });
      allIssues.push({ rule: "SFC_PARSE", file: relPath, line: error.line, severity: "error", category: "parser", layer: "L0", description: error.message, suggestion: "Fix the actual Vue SFC parsing error before treating the UI scan as verified" });
    }
    const indirect = layoutOnly?.has(resolve(filePath));
    const fileRules = indirect ? layoutRules : rules;
    const linkedStyles = isVue && styles ? styles.forPage(filePath, parsed) : [];
    if (layoutOnly?.size && !indirect) for (const style of linkedStyles) sourceStyles.add(style.path);
    const context = { parsed, profile, projectRoot, linkedStyles, colors };
    for (const issue of runFileRules(source, fileRules, context, executions)) recordIssue(issue);
  }

  function scanLinkedStyles() {
    // 目录扫描与外链可能指向同一份源码。按实际文件去重，外链本身不能扩大自动修复范围。
    for (const style of styles?.styles.values() || []) {
      if (scannedStyles.has(style.path)) continue;
      const file = relative(resolve(projectRoot), style.path).replaceAll("\\", "/");
      checkedFiles.push(file);
      fileCount++;
      parserCounts.style++;
      // Bind each layout dependency to the receipt even when its other rules
      // are out of scope. A later change must invalidate this measurement.
      if (layoutOnly?.size && !sourceStyles.has(style.path)) continue;
      for (const rule of rules) {
        if (!rule.checkStyle || !rule.sourceExtensions?.includes(extname(style.path))) continue;
        for (const issue of executeRule(rule, "checkStyle", style.text, file, 0, executions, style)) recordIssue(issue);
      }
    }
  }

  for (const filePath of walkSourceFiles(targetDir, excludeDirs, projectRoot, sourceExtensions(rules), fileFilter, projectBoundary)) {
    scanSource(filePath);
  }
  scanLinkedStyles();
  if (styles?.pending.size) parserWarnings.add("部分外部样式无法核验。请确认引用路径、项目范围和构建别名，再复查弹层与滚动高度。");
  const separatedProjects = projectBoundary.summary();
  if (separatedProjects) parserWarnings.add(`已跳过 ${separatedProjects.count} 个独立项目。${separatedProjects.next}`);

  return {
    allIssues,
    exemptedIssues,
    fileCount,
    exemptFileCount,
    checkedFiles,
    ruleExecutions: [...executions.values()],
    coverage: filterCoverageForProfile(coverage.result(), profile),
    parsing: {
      requested: parser,
      used: parserCounts,
      warnings: [...parserWarnings],
      errors: parserErrors,
      ...(separatedProjects ? { separatedProjects } : {}),
      ...(styles?.pending.size ? { unresolvedStyles: { count: styles.pending.size, samples: pathPreview([...styles.pending]) } } : {}),
    },
  };
}

export function filterIssues(issues, { layer, vendor, mode, only, skip, projectRoot } = {}) {
  let output = issues;
  if (layer) {
    const allowed = new Set(layer.split(",").map((value) => value.trim()));
    output = output.filter((issue) => allowed.has(issue.layer));
  }
  if (vendor) {
    const allowed = new Set(vendor.split(",").map((value) => value.trim()));
    output = output.filter(
      (issue) => issue.vendor && allowed.has(issue.vendor),
    );
  }
  if (mode === "skin") {
    output = output.filter((issue) => ["L0", "L1", "L2"].includes(issue.layer));
  }
  if (only) {
    const allowed = expandRuleRange(only, projectRoot);
    output = output.filter((issue) => allowed.has(issue.rule));
  }
  if (skip) {
    const denied = expandRuleRange(skip, projectRoot);
    output = output.filter((issue) => !denied.has(issue.rule));
  }
  return [...new Set([...output, ...issues.filter((issue) => issue.rule === "SFC_PARSE")])];
}

export function scanProject(options = {}) {
  // CLI and MCP share the same selector boundary; never scan first and discard errors later.
  const projectRoot = resolve(options.projectRoot || options.project || ".");
  const targetDir = resolve(projectRoot, options.target || "src");
  const changedFallback = options.changedFallback || "error";
  if (!["error", "full"].includes(changedFallback)) {
    throw new Error(`changedFallback 仅支持 error / full，当前为 ${changedFallback}`);
  }
  const profileResolution = resolveProjectProfile({
    projectRoot,
    profile: options.profile,
    mode: options.mode,
  });
  const profile = profileResolution.profile;
  const rules = selectRuleCallbacks(getRules({ projectRoot, profile: profile.id }), options, getRules({ projectRoot }).map(rule => rule.id));
  let fileFilter = null;
  let projectBoundary;
  let layoutOnly;
  let changed = { requested: false, fallback: false };
  if (options.changedOnly || options.changed) {
    const result = collectChangedScanScope({
      projectRoot,
      targetDir,
      base: options.base || "HEAD",
      rules,
      excludeDirs: options.excludeDirs || ["node_modules", "dist", ".git"],
    });
    if (result.fallback) {
      changed = { requested: true, fallback: true, reason: result.reason };
      if (changedFallback === "error") {
        throw new Error(`增量范围解析失败：${result.reason}`);
      }
    } else {
      projectBoundary = result.projectBoundary;
      fileFilter = result.files;
      layoutOnly = result.layoutOnly;
      changed = {
        requested: true,
        fallback: false,
        files: result.files.size,
        base: options.base || "HEAD",
        ...(result.layoutImpact ? { layoutImpact: result.layoutImpact } : {}),
      };
    }
  }
  const scanned = scanFiles({
    targetDir,
    excludeDirs: options.excludeDirs || ["node_modules", "dist", ".git"],
    exemptConfig: loadExemptConfig(projectRoot, options.exempt),
    projectBoundary,
    fileFilter,
    layoutOnly,
    parser: options.parser || "auto",
    projectRoot,
    rules,
    profile,
  });
  const issues = filterIssues(scanned.allIssues, options);
  return {
    ...scanned,
    issues,
    targetDir,
    projectRoot,
    profile,
    profileSource: profileResolution.source,
    changed,
    recommendations: recommendFlows({
      issues,
      coverage: scanned.coverage,
      profile,
    }),
  };
}
