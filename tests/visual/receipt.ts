import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";

export function browserProject(source: string) {
  const root = resolve(import.meta.dirname, "../..");
  const projectRoot = mkdtempSync(join(tmpdir(), "wl-render-receipt-"));
  const runId = "layout-round-trip";

  const target = "src/Orders.vue";
  const cli = (...args: string[]) => execFileSync(process.execPath, [join(root, "bin/wl-ui.js"), ...args, "--run-id", runId],
    { cwd: projectRoot, encoding: "utf8" });
  function status() {
    const message = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "wl_ui_status", arguments: { project: ".", runId } } };
    const response = execFileSync(process.execPath, [join(root, "mcp/server.js")], {
      cwd: projectRoot, encoding: "utf8", env: { ...process.env, WL_PROJECT_ROOT: projectRoot }, input: JSON.stringify(message) + "\n",
    });
    return JSON.parse(response).result.structuredContent;
  }
  try {
    mkdirSync(join(projectRoot, "src"));
    mkdirSync(join(projectRoot, "node_modules/@agile-team"), { recursive: true });
    symlinkSync(root, join(projectRoot, "node_modules/@agile-team/wl-skills-ui"), "junction");
    writeFileSync(join(projectRoot, "package.json"), JSON.stringify({ dependencies: { "@agile-team/wl-skills-ui": "*", vue: "3" } }));
    writeFileSync(join(projectRoot, target), source);
    return { projectRoot, runId, target, cli, status, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
  function dispose() {
    rmSync(projectRoot, { recursive: true, force: true });
  }
}
