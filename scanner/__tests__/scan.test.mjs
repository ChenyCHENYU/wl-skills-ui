/**
 * scanner/__tests__/scan.test.mjs — scanner 规则 fixture 测试
 *
 * 用法：node --test scanner/__tests__/scan.test.mjs
 *
 * 约定：fixtures/<ruleId>-pass.vue → 0 violations of that rule
 *       fixtures/<ruleId>-fail.vue → ≥1 violations of that rule
 *
 * 每条测试只断言对应 rule 的命中数，不受其他规则干扰。
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getRules } from "../rules/index.mjs";
import { scanProject } from "../engine.mjs";
import { decideTask, scanFacts } from "../../bin/task-integration.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(__dirname, "fixtures");
const rules = getRules();

/**
 * 简易单文件扫描：跑所有规则，返回 issues 数组
 */
function scanFixture(filename) {
  const content = readFileSync(join(FIXTURES, filename), "utf8");
  const issues = [];

  // extract template
  const tmplMatch = content.match(/(<template[^>]*>)([\s\S]*?)(<\/template>)/);
  const template = tmplMatch ? tmplMatch[0] : content;
  const tmplOffset = tmplMatch
    ? content.slice(0, content.indexOf(tmplMatch[0])).split("\n").length - 1
    : 0;

  // extract style
  const styleMatch = content.match(/<style[^>]*>([\s\S]*?)<\/style>/);
  const styleBlock = styleMatch ? styleMatch[1] : null;
  const styleOffset = styleMatch
    ? content.slice(0, content.indexOf(styleMatch[0])).split("\n").length
    : 0;

  // extract script
  const scriptMatch = content.match(/<script[^>]*>([\s\S]*?)<\/script>/);
  const scriptBlock = scriptMatch ? scriptMatch[1] : null;
  const scriptOffset = scriptMatch
    ? content.slice(0, content.indexOf(scriptMatch[0])).split("\n").length
    : 0;

  for (const rule of rules) {
    if (typeof rule.check === "function") {
      issues.push(...rule.check(template, filename, tmplOffset));
    }
    if (styleBlock && typeof rule.checkStyle === "function") {
      issues.push(...rule.checkStyle(styleBlock, filename, styleOffset));
    }
    if (scriptBlock && typeof rule.checkScript === "function") {
      issues.push(...rule.checkScript(scriptBlock, filename, scriptOffset));
    }
  }
  return issues;
}

// ── 自动发现 fixtures 并生成测试 ────────────────────────────────────────────
const fixtureFiles = readdirSync(FIXTURES).filter((f) => f.endsWith(".vue"));
const grouped = new Map(); // ruleId → { pass: [], fail: [] }

for (const f of fixtureFiles) {
  const m = f.match(/^(r\d+)-(pass|fail)\.vue$/i);
  if (!m) continue;
  const ruleId = m[1].toUpperCase();
  const kind = m[2]; // pass | fail
  if (!grouped.has(ruleId)) grouped.set(ruleId, { pass: [], fail: [] });
  grouped.get(ruleId)[kind].push(f);
}

for (const [ruleId, { pass, fail }] of grouped) {
  describe(ruleId, () => {
    for (const f of pass) {
      it(`${f} → 0 violations`, () => {
        const issues = scanFixture(f).filter((i) => i.rule === ruleId);
        assert.equal(
          issues.length,
          0,
          `Expected 0 ${ruleId} issues but got ${issues.length}: ${JSON.stringify(issues, null, 2)}`,
        );
      });
    }
    for (const f of fail) {
      it(`${f} → ≥1 violations`, () => {
        const issues = scanFixture(f).filter((i) => i.rule === ruleId);
        assert.ok(issues.length > 0, `Expected ≥1 ${ruleId} issues but got 0`);
      });
    }
  });
}

describe("R042 选择器分支边界", () => {
  const rule = rules.find((item) => item.id === "R042");

  it("安全 popper 分支不能掩盖并列的危险输入分支", () => {
    const issues = rule.checkStyle(
      `.el-picker__popper .el-date-picker,\n.form .el-date-picker { width: 100dvw; }`,
      "mixed.vue",
      0,
    );
    assert.equal(issues.length, 1);
  });

  it("所有 date-picker 分支都限定在 popper 内时不报告", () => {
    const issues = rule.checkStyle(
      `.el-picker__popper .el-date-picker,\n.el-picker__popper.is-light .el-date-picker { width: auto; }`,
      "safe.vue",
      0,
    );
    assert.equal(issues.length, 0);
  });

  it("函数尺寸区分全宽下界、条件回退和明确上限，不改写用户样式", () => {
    const risk = (value, property = "width", selector = ".el-date-picker") => {
      const issues = rule.checkStyle(`${selector} {\n${property}: ${value}; }`, "picker.scss", 0);
      for (const item of issues) {
        assert.equal(item.line, 2);
        assert.equal(item.fixable, false);
        assert.equal(item.manualReview, item.severity === "review");
      }
      return issues[0]?.severity;
    };
    for (const value of ["max(100%, 100vw)", "max(var(--panel), 100dvw) !important", "calc(100vw - 0px)",
      "min(100vw, 100%)", "clamp(100vw, 75%, 760px)", "calc(max(320px, 100vw))"]) {
      assert.equal(risk(value), "error", value);
    }
    for (const value of ["var(--panel-w, 100vw)", "var(--panel-w, max(100%, 100vw))", "var(--panel-w)",
      "max(var(--panel, 100vw), 450px)", "calc(100vw - 20px)", "min(100vw, var(--cap))"]) {
      assert.equal(risk(value), "review", value);
    }
    for (const value of ["auto", "fit-content", "min(100vw, 760px)", "min(40rem, max(100%, 100vw))",
      "clamp(20rem, 100%, 40rem)"]) assert.equal(risk(value), undefined, value);
    assert.equal(risk("max(100%, 100vw)", "width", ".el-date-editor"), undefined);
    assert.equal(risk("max(100%, 100vw)", "inline-size", ".el-date-range-picker"), "error");
    assert.equal(risk("max(320px, 100svh)", "block-size", ".el-month-range-picker"), "error");
    assert.equal(risk("max(100%, 100vw)", "width", ".el-picker__popper .el-date-picker"), "review");
    assert.equal(risk("max(100%, 100vw)", "max-width"), undefined);
    assert.equal(risk("min(".repeat(1000) + "100vw" + ")".repeat(1000)), "review");
  });

  it("日期选择器自带弹窗归表单，独立弹窗仍需分开确认", () => {
    const route = task => decideTask({ task, profile: "native-element" });
    for (const task of ["修复日期范围和单日历弹窗右侧留白", "检查日期选择器的弹窗和双日历弹窗右侧空白", "检查日历弹窗", "日期范围弹窗不显示"]) {
      const result = route(task);
      assert.deepEqual(result.selectedSkills, ["element/el-form"]);
      assert.ok(result.requiredRules.includes("R042"));
    }
    assert.equal(route("检查日期选择器弹窗，同时修复另一个弹窗").status, "ambiguous");
    assert.equal(route("检查弹窗和单日历").status, "ambiguous");
    assert.deepEqual(route("检查订单弹窗").selectedSkills, ["element/el-dialog"]);
  });

  it("读取真实 CSS/SCSS 声明，并区分输入与嵌套单/双日历弹层", (t) => {
    const project = mkdtempSync(join(tmpdir(), "wl-picker-style-"));
    t.after(() => rmSync(project, { recursive: true, force: true }));
    mkdirSync(join(project, "src"));
    writeFileSync(join(project, "src", "input.css"), `
/* .el-date-picker { width: 100vw; } */
.el-date-editor:not(.el-date-picker) { width: 100%; }
.el-date-picker .el-date-table { width: 100%; }
[title=".el-date-picker"] { width: 100%; }
.el-picker__popper > :is(.el-date-picker, .el-date-range-picker) { width: min-content; }
`);
    writeFileSync(join(project, "src", "legacy.scss"), `
// .el-date-picker { width: 100vw; }
.legacy-host {
  @media (min-width: 800px) {
    :is(.el-date-picker, .el-date-range-picker) {
      inline-size: 100dvw !important;
    }
  }
  .el-month-range-picker { min-width: 640px; }
  .el-picker__popper > .el-date-picker { width: 100%; }
}
`);
    writeFileSync(join(project, "src", "page.vue"), '<template><div /></template>');
    const report = scanProject({ project, profile: "legacy-jh-ag", target: "src", only: "R042,R045", parser: "fast" });
    assert.deepEqual(report.issues.map(({ file, line, severity }) => [file, line, severity]), [
      ["src/legacy.scss", 6, "error"],
      ["src/legacy.scss", 9, "review"],
      ["src/legacy.scss", 10, "review"],
    ]);
    assert.equal(report.parsing.used.style, 2);
    assert.equal(report.ruleExecutions.find(({ id }) => id === "R042").calls, 2);
    assert.equal(report.ruleExecutions.find(({ id }) => id === "R045").calls, 1);
    const clean = scanProject({ project, target: "src/input.css", only: "R042" });
    assert.equal(scanFacts(clean).validationStatus, "passed");
    assert.equal(scanFacts(clean).checks.find(({ id }) => id === "sfc-parse").status, "not-applicable");
    const noStyle = scanProject({ project, target: "src/page.vue", only: "R042" });
    assert.equal(scanFacts(noStyle).validationStatus, "unverified");
    assert.equal(scanFacts(noStyle).checks.find(({ id }) => id === "R042").status, "skipped");
  });

  it("准确匹配实际用户反馈到 R042", () => {
    const decision = decideTask({ task: "日期选择器弹出后右侧大片空白，单日历和双日历都要修", target: "src/assets/element.scss" });
    assert.deepEqual(decision.selectedSkills, ["element/el-form"]);
    assert.ok(decision.requiredRules.includes("R042"));
  });
});

describe("R015 弹窗操作列作用域", () => {
  const rule = rules.find((item) => item.id === "R015");

  it("不跨按钮或列边界，识别前置普通按钮后的实际 link 操作", () => {
    const template = `<el-button>新增</el-button>
<el-table-column label="操作"><template #default>
  <el-button :link="true">编辑</el-button>
  <el-button :link="false">删除</el-button>
  <el-button link>确认</el-button>
</template></el-table-column>
<el-button link>关闭窗口</el-button>
<el-button link>查看帮助</el-button>`;
    assert.deepEqual(rule.check(template, "edit.modal.vue", 0).map((finding) => finding.line), [3]);
    assert.deepEqual(rule.check(template, "ordinary.vue", 0), []);
  });
});

// ── drift 模块测试 ──────────────────────────────────────────────────────────
const { drift } = await import("../drift.mjs");

describe("drift", () => {
  it("identical → 0 gained, 0 fixed", () => {
    const data = { issues: [{ file: "a.vue", rule: "R001" }] };
    const r = drift(data, data);
    assert.equal(r.gained.count, 0);
    assert.equal(r.fixed.count, 0);
    assert.equal(r.netDelta, 0);
  });

  it("new issues → gained > 0", () => {
    const base = { issues: [] };
    const cur = { issues: [{ file: "a.vue", rule: "R001" }] };
    const r = drift(base, cur);
    assert.equal(r.gained.count, 1);
    assert.equal(r.fixed.count, 0);
  });

  it("removed issues → fixed > 0", () => {
    const base = { issues: [{ file: "a.vue", rule: "R001" }] };
    const cur = { issues: [] };
    const r = drift(base, cur);
    assert.equal(r.gained.count, 0);
    assert.equal(r.fixed.count, 1);
  });

  it("mixed → both gained and fixed", () => {
    const base = {
      issues: [
        { file: "a.vue", rule: "R001" },
        { file: "a.vue", rule: "R001" },
        { file: "b.vue", rule: "R016" },
      ],
    };
    const cur = {
      issues: [
        { file: "a.vue", rule: "R001" },
        { file: "c.vue", rule: "R017" },
        { file: "c.vue", rule: "R017" },
      ],
    };
    const r = drift(base, cur);
    assert.equal(r.gained.count, 2); // c.vue R017 ×2
    assert.equal(r.fixed.count, 2); // a.vue R001 ×1 + b.vue R016 ×1
  });
});
