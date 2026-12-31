import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { isLocalStyle } from "./style-dependencies.mjs";
import { createProjectBoundary } from "./project-boundary.mjs";

function gitPaths(projectRoot, args) {
  const result = spawnSync("git", args, {
    cwd: projectRoot,
    encoding: "utf8",
    shell: false,
  });
  if (result.status !== 0) {
    return { ok: false, reason: (result.stderr || result.stdout || "git 执行失败").trim() };
  }
  return {
    ok: true,
    // Git 默认会转义非 ASCII 路径；使用 -z 后按原始 NUL 分隔读取，中文、空格
    // 和特殊字符文件名都不会因引号/反斜杠转义而被漏扫。
    paths: result.stdout.split("\0").filter(Boolean),
  };
}

/**
 * 收集相对指定 base、新工作区和未跟踪文件中的 Vue 变更。
 * Git 不可用或 base 无效时返回 fallback=true，调用方必须退回全量扫描，避免漏检。
 */
export function collectChangedVueFiles({
  projectRoot, targetDir, base = "HEAD", extensions = [".vue"], layoutStyles = false,
  projectBoundary = createProjectBoundary(projectRoot),
}) {
  const targetRoot = resolve(targetDir);
  if (existsSync(targetRoot)) projectBoundary.includes(targetRoot, { directory: statSync(targetRoot).isDirectory(), explicit: true });
  const commands = [];
  const changes = ["diff", "--relative", "--name-only", layoutStyles ? "--diff-filter=ACDMR" : "--diff-filter=ACMR", "-z"];
  if (layoutStyles) changes.push("--no-renames");
  if (base && base !== "HEAD") {
    commands.push([...changes, `${base}...HEAD`]);
  }
  commands.push([...changes, "HEAD"]);
  commands.push(["ls-files", "--others", "--exclude-standard", "-z"]);

  const relativePaths = new Set();
  for (const args of commands) {
    const result = gitPaths(projectRoot, args);
    if (!result.ok) return { files: null, fallback: true, reason: result.reason };
    for (const file of result.paths) relativePaths.add(file);
  }

  const files = new Set();
  const styles = [];
  for (const file of relativePaths) {
    const absolute = resolve(projectRoot, file);
    const rel = relative(targetRoot, absolute);
    const source = (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) &&
      extensions.some(extension => file.toLowerCase().endsWith(extension)) && !/\.d\.[cm]?ts$/i.test(file);
    const style = layoutStyles && isLocalStyle(file);
    if (!source && !style) continue;
    if (!existsSync(absolute)) {
      // 已删除的样式仍要追踪使用方，归属按最近仍存在的目录判定。
      if (style) {
        let dir = dirname(absolute);
        while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir);
        if (projectBoundary.includes(dir, { directory: true })) styles.push(absolute);
      }
      continue;
    }
    if (!projectBoundary.includes(absolute)) continue;
    if (style) styles.push(absolute);
    if (source) files.add(absolute);
  }
  return { files, styles, fallback: false, reason: "", separatedProjects: projectBoundary.summary() };
}
