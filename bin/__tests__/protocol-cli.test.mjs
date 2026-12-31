/**
 * protocol-cli.test.mjs — ui 公开集成协议统一信封与接线测试
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs, { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { protocol, runOperation } = await import("../protocol-cli.mjs");
const pkg = require("../../package.json");
const BIN = path.join(here, "..", "wl-ui.js");

function tempRoot() {
  const root = mkdtempSync(path.join(tmpdir(), "wl-ui-protocol-"));
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ devDependencies: { "@agile-team/wl-skills-ui": "*" } }));
  return root;
}

test("describe 返回协议版本、能力目录与六个统一操作", () => {
  const described = protocol.describe();
  assert.equal(described.protocolVersion, 1);
  assert.equal(described.package, pkg.name);
  assert.ok(Array.isArray(described.capabilities) && described.capabilities.length > 0);
  assert.deepEqual(described.operations.map((operation) => operation.id), ["route", "explain", "task", "status", "doctor-host", "execute"]);
  assert.ok(described.features.includes("executor-invoke-v1"));
  assert.ok(described.errorCodes.includes("unsupported-protocol"));
});

test("route 只读判定返回六类状态之一", () => {
  const envelope = protocol.request({ operation: "route", projectRoot: tempRoot(), task: "统一这个页面的表格视觉" }, runOperation);
  assert.equal(envelope.ok, true);
  const status = envelope.result.decision ? envelope.result.decision.status : envelope.result.status;
  assert.ok(["matched", "baseline", "ambiguous", "gap", "not-applicable", "needs-context"].includes(status));
});

test("task 持久化返回 runId 且 status 可回查", () => {
  const root = tempRoot();
  const planned = protocol.request({ operation: "task", projectRoot: root, task: "扫描 src/views 视觉问题" }, runOperation);
  assert.equal(planned.ok, true);
  assert.ok(planned.result.runId);
  const status = protocol.request({ operation: "status", projectRoot: root, runId: planned.result.runId }, runOperation);
  assert.equal(status.ok, true);
  assert.equal(status.result.runId, planned.result.runId);
  assert.equal(status.result.executionStatus, "not-executed");
});

test("doctor-host 按指定 host 诊断", () => {
  const envelope = protocol.request({ operation: "doctor-host", projectRoot: tempRoot(), host: "claude" }, runOperation);
  assert.equal(envelope.ok, true);
  assert.equal(envelope.result.host, "claude");
});

test("协议错误码：missing-input / unknown-operation / invalid-input / unsupported-protocol", () => {
  assert.equal(protocol.request({ operation: "route" }, runOperation).error.code, "missing-input");
  assert.equal(protocol.request({ operation: "skin" }, runOperation).error.code, "unknown-operation");
  assert.equal(protocol.request(42, runOperation).error.code, "invalid-input");
  assert.equal(protocol.request({ protocolVersion: 3, operation: "route", task: "x" }, runOperation).error.code, "unsupported-protocol");
});

test("边界输入校验：非法类型在触达执行器前判 invalid-input（独立复验缺陷回归）", () => {
  const invalidPayloads = [
    { operation: "task", task: true },
    { operation: "task", task: { text: "bad" } },
    { operation: "task", task: "检查目标", targets: [null, 42, {}] },
    { operation: "route", task: "检查目标", projectRoot: 42 },
    { operation: "task", task: "检查目标", runId: {} },
  ];
  for (const payload of invalidPayloads) {
    const envelope = protocol.request(payload, () => { throw new Error("不应触达执行器"); });
    assert.equal(envelope.ok, false);
    assert.equal(envelope.error.code, "invalid-input");
    assert.ok(envelope.error.field);
  }
});

test("CLI 缺 --input-file 时 stdout 输出 missing-input JSON 信封", () => {
  const run = spawnSync(process.execPath, [BIN, "protocol", "request"], { encoding: "utf8" });
  assert.equal(run.status, 2);
  const envelope = JSON.parse(run.stdout);
  assert.equal(envelope.ok, false);
  assert.equal(envelope.error.code, "missing-input");
  assert.equal(envelope.error.field, "input-file");
});

test("CLI protocol describe / request 全链路", () => {
  const describe = spawnSync(process.execPath, [BIN, "protocol", "describe"], { encoding: "utf8" });
  assert.equal(describe.status, 0);
  assert.equal(JSON.parse(describe.stdout).package, "@agile-team/wl-skills-ui");
  const root = tempRoot();
  const file = path.join(root, "req.json");
  const { writeFileSync } = require("node:fs");
  writeFileSync(file, JSON.stringify({ operation: "doctor-host", projectRoot: root, host: "copilot" }));
  const request = spawnSync(process.execPath, [BIN, "protocol", "request", "--input-file", file], { encoding: "utf8" });
  assert.equal(request.status, 0);
  assert.equal(JSON.parse(request.stdout).result.host, "copilot");
});


test("context null 判 invalid-input 且零写入（CLI 回归）", () => {
  const root = tempRoot();
  const file = path.join(root, "req.json");
  const { writeFileSync, readdirSync } = require("node:fs");
  writeFileSync(file, JSON.stringify({ operation: "task", projectRoot: root, task: "扫描 src/views 视觉问题", runId: "ctx-null", context: null }));
  const run = spawnSync(process.execPath, [BIN, "protocol", "request", "--input-file", file], { encoding: "utf8" });
  assert.equal(run.status, 2);
  const envelope = JSON.parse(run.stdout);
  assert.equal(envelope.ok, false);
  assert.equal(envelope.error.code, "invalid-input");
  assert.equal(envelope.error.field, "context");
  assert.equal(readdirSync(root).filter((name) => name.startsWith(".")).length, 0, "不得写入任何任务记录");
});

test("targets 空数组与 Schema 一致（运行时接受空范围）", () => {
  const root = tempRoot();
  const envelope = protocol.request({ operation: "route", projectRoot: root, task: "扫描 src/views 视觉问题", targets: [] }, runOperation);
  assert.equal(envelope.ok, true);
  const described = protocol.describe();
  assert.equal(described.schemas.request.properties.targets.minItems, undefined, "Schema 不得要求非空 targets");
});


test("公开 inventory 的所有 Skill 声明当前包绝对 resourcePath，不读取调用项目 override", t => {
  const packageRoot = fs.realpathSync(path.resolve(here, "../.."));
  const described = protocol.describe();
  const skills = described.inventory.skills;
  assert.deepEqual(described.inventory.loadErrors, []);
  assert.equal(skills.length, 23);
  assert.ok(skills.some(skill => skill.id === "projects/robot-admin"));
  for (const skill of skills) {
    assert.ok(path.isAbsolute(skill.resourcePath), skill.id);
    assert.ok(fs.realpathSync(skill.resourcePath).startsWith(packageRoot + path.sep), skill.id);
    assert.ok(fs.statSync(skill.resourcePath).isFile(), skill.id);
    assert.equal(skill.resourceId, skill.entry, "logical entry remains a stable resource identifier");
  }
  const caller = fs.mkdtempSync(path.join(tmpdir(), "wl-public-inventory-caller-"));
  t.after(() => fs.rmSync(caller, { recursive: true, force: true }));
  const override = path.join(caller, skills[0].entry);
  fs.mkdirSync(path.dirname(override), { recursive: true });
  fs.writeFileSync(override, "# Caller override must not replace package-owned public inventory\n");
  const cli = spawnSync(process.execPath, [BIN, "protocol", "describe", "--json"], { cwd: caller, encoding: "utf8" });
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout).inventory.skills, skills);
});
