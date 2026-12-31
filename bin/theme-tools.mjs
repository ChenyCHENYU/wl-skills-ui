import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { cliParser } from "./cli-catalog.mjs";
import { brandDirectory, checkId, getBrand, listThemes, packageRoot, registered, resolveAsset, resolvedTokens } from "./theme-catalog.mjs";
import { fieldLabel, reviewChoices } from "./theme-decisions.mjs";
import { changes, themeCss, verifyThemes } from "./theme-checks.mjs";

const forms = ["base.xlsx", "base.docx"];
const options = { list: [], verify: ["all"], export: ["out"], import: ["id"], create: ["from"], diff: ["from"], preview: ["out"] };
const arity = new Set(["import", "create", "diff", "preview"]);
const usage = "请选择 theme export、import <文件> --id <新标识>、create <标识>、preview <标识>、diff <标识>、list 或 verify。";

function parse(args) {
  const { values, positionals } = parseArgs({ args, ...cliParser("theme"), allowPositionals: true });
  const [action, subject] = positionals;
  if (!Object.hasOwn(options, action) || positionals.length !== (arity.has(action) ? 2 : 1)) throw Error(usage);
  const allowed = ["json", "project", "dry-run", ...options[action]];
  for (const key of Object.keys(values)) {
    if (!allowed.includes(key)) throw Error(action + " 不接受 --" + key);
  }
  if (subject && action !== "import") checkId(subject);
  return { action, subject, values };
}

// 先准备全部文件，目标已存在时保留原件，失败只回收本次创建的产物。
export function writeNew(dir, entries, dryRun) {
  const files = Object.keys(entries).map(file => join(dir, file));
  for (const file of files) if (existsSync(file)) throw Error("已有同名文件，请改用新标识或新目录：" + file);
  if (dryRun) return files;
  mkdirSync(dir, { recursive: true });
  const scratch = mkdtempSync(join(dir, ".wl-ui-"));
  const created = [];
  try {
    for (const [file, data] of Object.entries(entries)) writeFileSync(join(scratch, file), data);
    for (const file of Object.keys(entries)) {
      linkSync(join(scratch, file), join(dir, file));
      created.push(join(dir, file));
    }
  } catch (err) {
    for (const file of created) rmSync(file, { force: true });
    throw err;
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  return files;
}

function exportForms(root, values) {
  const dir = resolve(root, values.out || "wl-ui-forms");
  const entries = Object.fromEntries(forms.map(name => [name, readFileSync(join(packageRoot, "assets/theme-forms", name))]));
  const files = writeNew(dir, entries, values["dry-run"]);
  return { files, message: "任选一份，首页选标准版或华新版。只填想改的项目，留空跟随所选方案。\n保存后运行 wl-ui theme import " + JSON.stringify(files[0]) + " --id walsin-green，Word 使用上方 .docx 路径。" };
}

function createFrom(root, id, from) {
  const source = getBrand(root, checkId(from));
  return source ? { ...source, id } : { schema: 1, id, base: from, tokens: {} };
}

async function addBrand(root, action, subject, values) {
  if (action === "import" && !values.id) throw Error("请为新主题指定标识，例如 --id factory-green。");
  const id = checkId(action === "import" ? values.id : subject);
  if (listThemes(root).includes(id)) throw Error("主题 " + id + " 已存在，请使用新的主题标识。");
  let asset;
  if (action === "create") asset = createFrom(root, id, values.from ?? "base");
  else {
    const file = resolve(root, subject);
    if (!existsSync(file) && forms.includes(subject) && existsSync(join(root, "wl-ui-forms", subject))) {
      throw Error("当前目录没有该文件。使用默认导出目录时，请指定 wl-ui-forms/" + subject + "。");
    }
    asset = await (await import("./theme-office.mjs")).importForm(file, id);
  }
  const { variables } = resolveAsset(asset);
  const direct = Object.keys(asset.tokens).length;
  const warnings = reviewChoices(asset);
  const files = writeNew(brandDirectory(root), { [id + ".json"]: JSON.stringify(asset, null, 2) + "\n" }, values["dry-run"]);
  const label = asset.base === "walsin" ? "华新版" : "标准版";
  const message = id + " 采用" + label + "，填写 " + direct + " 项，含联动共 " + Object.keys(variables).length +
    " 项变化。没有切换当前项目。" + (values["dry-run"] ? "" : "可运行 wl-ui theme preview " + id + " 查看效果。");
  return { id, base:asset.base, files, direct, changes: variables, warnings, message };
}

function decisionSummary(root, id, tokens) {
  const asset = getBrand(root, id);
  const reference = asset?.base || id;
  const original = resolvedTokens(root, reference);
  const label = reference === "walsin" ? "华新版" : "标准版";
  const edits = Object.keys(asset?.tokens ?? {});
  const total = changes(original, tokens).length;
  const warnings = asset ? reviewChoices(asset) : [];
  const lines = edits.map(key => {
    const next = original[key] === tokens[key] ? "保留 " + tokens[key] : original[key] + " → " + tokens[key];
    return "<li>" + fieldLabel(key) + "　" + next + "</li>";
  });
  const note = lines.length ? "<ul>" + lines.join("") + "</ul>" : "";
  return "<section><h2>采用" + label + (total ? " · 含联动共 " + total + " 项变化" : " · 沿用原样") +
    "</h2>" + note + warnings.map(text => "<p>建议核对　" + text + "</p>").join("") + "</section>";
}

function preview(root, id, values) {
  const tokens = resolvedTokens(root, id);
  const css = themeCss(root, id);
  const html = readFileSync(join(packageRoot, "assets/theme-forms/preview.html"), "utf8")
    .replaceAll("{{id}}", id).replace("{{css}}", () => css)
    .replace("{{summary}}", () => decisionSummary(root, id, tokens))
    .replace("{{tokens}}", () => Object.entries(tokens).map(([key, value]) =>
      "<tr><td>" + key + "</td><td>" + value + "</td></tr>").join(""));
  const files = writeNew(resolve(root, values.out || "wl-ui-preview"), { [id + ".html"]: html }, values["dry-run"]);
  return { files, message: "用浏览器打开主题核对单，核对色板和参数变化。请在实际页面验收组件。" };
}

async function run(root, { action, subject, values }) {
  if (action === "create" || action === "import") return addBrand(root, action, subject, values);
  if (action === "export") return exportForms(root, values);
  if (action === "preview") return preview(root, subject, values);
  if (action === "verify") {
    const ids = verifyThemes(root);
    return { ids, message: "内置主题基线与企业资产校验通过 · " + ids.join("、") };
  }
  if (action === "list") {
    const ids = listThemes(root);
    return { ids, message: ids.map(id => id + (registered.includes(id) ? " · 包内" : " · 本地")).join("\n") };
  }
  const from = values.from || getBrand(root, subject)?.base || "base";
  const diff = changes(resolvedTokens(root, from), resolvedTokens(root, subject));
  return { from, to: subject, diff, message: from + " → " + subject + "，" + diff.length + " 项变化" };
}

export async function runThemeTools(args, root) {
  const request = parse(args);
  const result = await run(root, request);
  const dryRun = Boolean(request.values["dry-run"]);
  if (request.values.json) console.log(JSON.stringify({ ...result, dryRun }));
  else {
    if (dryRun) console.log("仅预览，未写入文件");
    for (const file of result.files ?? []) console.log(file);
    console.log(result.message);
    for (const warning of result.warnings ?? []) console.log("建议核对  " + warning);
    for (const row of result.diff ?? []) console.log(fieldLabel(row.key), row.before, "→", row.after);
  }
  return 0;
}
