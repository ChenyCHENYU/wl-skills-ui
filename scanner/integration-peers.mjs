import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { evaluateVendor, listCompatVendors } from "../skills/_meta/_compat/loader.mjs";

const REQUIRED_PEERS = ["vue", "element-plus"];
const VERSION = /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/;

function objectMetadata(path) {
  const data = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Expected object metadata");
  return data;
}

function installedPeer(projectRoot, name, declared) {
  // Search local node_modules and workspace hoists. Reading the manifest directly also
  // works with PNPM links and packages whose exports hide the package.json subpath.
  const expectedName = declared?.match(/^npm:((?:@[^/]+\/)?[^@]+)@/)?.[1] || name;
  for (let directory = projectRoot; ; directory = dirname(directory)) {
    const installation = join(directory, "node_modules", name);
    if (existsSync(installation)) {
      const candidate = join(installation, "package.json");
      const metadataPath = relative(projectRoot, candidate).replaceAll("\\", "/");
      const evidence = { name, declared, metadataPath };
      try {
        const metadata = objectMetadata(candidate);
        if (metadata.name === expectedName && typeof metadata.version === "string" && VERSION.test(metadata.version)) {
          return { ...evidence, resolution: "resolved", installedVersion: metadata.version };
        }
      } catch { /* Cannot prove package identity or version from invalid metadata. */ }
      return { ...evidence, resolution: "invalid-metadata", installedVersion: null };
    }
    if (directory === dirname(directory)) break;
  }
  return { name, declared, resolution: "unresolved", installedVersion: null };
}

function unavailableManifest(reason, required) {
  return [
    { id: "I004", severity: "error", ok: false, status: "failed", description: reason,
      suggestion: "确认项目根目录及 package.json，再核对依赖声明 " + required.join("、"),
      evidence: { manifest: "unavailable", peers: [] } },
    { id: "I005", severity: "warning", ok: false, status: "unverified",
      description: "项目依赖清单不可用，尚未判定组件版本配对。",
      suggestion: "恢复可读取的项目依赖清单后重新检查。" },
  ];
}

export function checkIntegrationPeers(root, required = REQUIRED_PEERS) {
  const projectRoot = realpathSync(root);
  const manifest = join(projectRoot, "package.json");
  if (!existsSync(manifest)) return unavailableManifest("未找到项目 package.json，无法核对 peer 依赖声明。", required);

  let pkg;
  try { pkg = objectMetadata(manifest); }
  catch { return unavailableManifest("项目 package.json 无法解析，无法核对 peer 依赖声明。", required); }
  const deps = { ...pkg.peerDependencies, ...pkg.devDependencies, ...pkg.dependencies, ...pkg.optionalDependencies };
  const declared = (name) => typeof deps[name] === "string" && deps[name].trim() ? deps[name] : null;
  const peerCache = new Map();
  const peer = (name) => {
    if (!peerCache.has(name)) peerCache.set(name, installedPeer(projectRoot, name, declared(name)));
    return peerCache.get(name);
  };
  const peers = required.map(peer);
  const missing = peers.filter((item) => !item.declared).map(({ name }) => name);
  const unresolved = peers.filter((item) => item.resolution !== "resolved").map(({ name, resolution }) =>
    resolution === "invalid-metadata" ? `${name}（元数据无效）` : name);
  const versions = peers.filter(({ installedVersion }) => installedVersion).map(({ name, installedVersion }) => `${name} ${installedVersion}`).join("，");
  const peerStatus = missing.length ? "failed" : unresolved.length ? "unverified" : "passed";
  const description = missing.length ? `项目缺少 peer 依赖声明（${missing.join("、")}）`
    : unresolved.length ? `peer 依赖已声明，尚未确认本地安装（${unresolved.join("、")}）`
    : `已解析本地 peer 版本（${versions}）`;
  const checks = [{
    id: "I004", severity: peerStatus === "passed" ? "info" : "warning", ok: !missing.length,
    status: peerStatus, description, evidence: { manifest: "package.json", peers },
    suggestion: missing.length ? "核对当前预设与项目依赖声明 " + missing.join("、")
      : unresolved.length ? "按项目锁文件安装或修复依赖，再重新检查本地版本。" : "",
  }];

  if (!required.includes("element-plus")) return checks;
  for (const compat of listCompatVendors()) {
    const declaration = evaluateVendor(compat, Object.fromEntries(Object.keys(compat.peers).map((name) => [name, declared(name)])));
    if (declaration.verdict === "not-applicable") continue;
    const versions = declaration.peers.map(({ name, expected }) => ({ ...peer(name), expected }));
    const mismatch = versions.some(({ installedVersion, expected }) => installedVersion !== null && installedVersion !== expected);
    const pending = versions.some(({ resolution }) => resolution !== "resolved");
    const actualStatus = mismatch ? "mismatch" : pending ? "unresolved" : "match";
    const ok = declaration.verdict === "match" && !mismatch;
    const status = !ok ? "failed" : pending ? "unverified" : "passed";
    const actual = versions.map(({ name, installedVersion }) => `${name} ${installedVersion || "未解析"}`).join("，");
    const declarations = versions.map(({ name, declared }) => `${name} ${declared || "未声明"}`).join("，");
    const recommended = versions.map(({ name, expected }) => `${name}@${expected}`).join(" + ");
    checks.push({
      id: `I005:${compat.vendorId}`, severity: status === "passed" ? "info" : "warning", ok, status,
      description: !ok ? `${compat.vendorId} ${mismatch ? "本地安装版本" : "声明版本"}偏离推荐组合（${mismatch ? actual : declarations}）`
        : pending ? `${compat.vendorId} 声明命中推荐组合，尚未确认本地版本（${actual}）`
        : `${compat.vendorId} 本地版本命中推荐组合（${actual}）`,
      suggestion: !ok ? `核对锁文件与安装版本。推荐组合 ${recommended}。`
        : pending ? "按项目锁文件安装依赖后重新检查实际版本。" : "",
      evidence: { declaredStatus: declaration.verdict, actualStatus, peers: versions },
    });
  }
  if (checks.length === 1) checks.push({ id: "I005", severity: "info", ok: true, status: "not-applicable",
    description: "项目未声明有配对约束的组件包。", suggestion: "" });
  return checks;
}
