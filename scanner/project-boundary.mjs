import { existsSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { boundary, nearestRoot } from "../bin/project-scope.cjs";

export function pathPreview(paths) {
  const preview = [];
  let bytes = 0;
  for (const path of paths.sort()) {
    bytes += Buffer.byteLength(JSON.stringify(path)) + 1;
    if (bytes > 960 || preview.length >= 12) break;
    preview.push(path);
  }
  return preview;
}

// 每轮扫描只判断一次目录归属。不能跨任务缓存，新增 package.json 后下一轮须立即生效。
export function createProjectBoundary(projectRoot) {
  const base = resolve(projectRoot), root = realpathSync(base);
  const owners = new Map([[root, root]]);
  const separated = new Set();
  const inside = (dir, path) => path === dir || path.startsWith(dir.endsWith(sep) ? dir : dir + sep);
  const next = "请切换到对应项目根目录单独检查。";

  function owner(dir) {
    if (owners.has(dir)) return owners.get(dir);
    let project = owner(dirname(dir));
    if (project === root) {
      if (boundary(dir)) project = dir;
      else if (existsSync(join(dir, "pom.xml"))) project = nearestRoot(dir, root);
    }
    owners.set(dir, project);
    return project;
  }

  function includes(file, { directory = false, explicit = false, actual = realpathSync(file) } = {}) {
    const path = resolve(file);
    const local = inside(base, path) ? resolve(root, relative(base, path)) : path;
    if (!inside(root, actual) || !inside(root, local)) {
      throw new Error(`Vue 文件或目录必须位于项目根目录内（含符号链接）：${file}`);
    }
    // 名称以 .vue 结尾的目录链接也可能指向项目根，不可沿它向上查找。
    if (!directory && (actual === root || local === root)) return false;
    // 链接不能把独立项目的文件带入当前扫描，也不能借其反向链接绕过路径归属。
    // 指定文件可能隔了多层工程，应直接提示切到最近的一层。
    const locate = location => explicit ? nearestRoot(location, root) : owner(directory ? location : dirname(location));
    let project = locate(actual);
    if (project === root && actual !== local) project = locate(local);
    if (project === root) return true;
    const label = relative(root, project).replaceAll("\\", "/");
    if (explicit) throw new Error(`目标属于独立项目「${label}」。${next}`);
    separated.add(label);
    return false;
  }

  function summary() {
    return separated.size ? { count: separated.size, samples: pathPreview([...separated]), next } : undefined;
  }

  return { includes, summary };
}
