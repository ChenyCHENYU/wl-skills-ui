import { elementName } from "../scripts/design-system/resolve.mjs";
import { baselineTokens } from "./enterprise-brand.ts";
import { checkPlatformBinding, findPlatformTheme, type PlatformTheme, type PlatformThemeOptions } from "./platform-theme.ts";

const roles = ["auto", "host", "child", "standalone", "library", "scoped", "legacy"] as const;
type Role = typeof roles[number];
export interface ProjectThemeOptions extends PlatformThemeOptions {
  /** auto 优先复用同文档基座，没有基座才独立启动。 */
  role?: Role;
  /** JH 项目独立运行时接管旧登录逻辑的配色；联邦挂载时由基座决定。 */
  compatibility?: boolean;
}

// 同文档内的多个远程包可以来自不同的构建。只共享自动创建的实例，子应用不能释放基座。
const shared = Symbol.for("@agile-team/wl-skills-ui/project-lease");
type Shared = PlatformTheme & { [shared]?: { users: number } };
type Install = (options: PlatformThemeOptions) => PlatformTheme;

// 旧平台登录会向 body 写入普通行内颜色。兼容层仅提高已映射变量的优先级，
// 保持引用关系，切换企业色时不必重新写入或监听整个页面。
function protectAliases(doc: Document, nonce?: string) {
  const sheet = doc.createElement("style");
  if (nonce) sheet.nonce = nonce;
  const rules = Object.keys(baselineTokens("base")).flatMap(key => {
    const name = elementName(key);
    return name && /^--el-(color-(primary|success|warning|danger|error)(-|$)|border-radius-)/.test(name)
      ? [name + ":var(--wl-" + key + ") !important"] : [];
  });
  const selector = "html[data-wl-theme-compat]";
  sheet.textContent = selector + "," + selector + " body{" + rules.join(";") + "}";
  doc.head.appendChild(sheet);
  doc.documentElement.setAttribute("data-wl-theme-compat", "");
  return () => {
    sheet.remove();
    doc.documentElement.removeAttribute("data-wl-theme-compat");
  };
}

function handle(mode: "host" | "inherited" | "standalone" | "legacy" | "scoped", owner: Shared) {
  const lease = owner[shared];
  if (lease) lease.users++;
  let disposed = false;
  return {
    mode,
    get theme() { return owner.theme; },
    verify(element?: Element) {
      if (disposed) throw new Error("当前工程已卸载。");
      if (element && !owner.matchesBrand) throw new Error("基座版本不支持子应用控件验收，请升级基座的 UI 包。");
      return owner.verify(element);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (lease ? --lease.users === 0 : mode !== "inherited") owner.dispose();
    },
  };
}

function createShared(install: Install, doc: Document, options: PlatformThemeOptions, legacy: boolean) {
  const owner: Shared = install(options);
  const {dispose} = owner;
  let cleanup;
  try { cleanup = legacy ? protectAliases(doc, options.nonce) : undefined; }
  catch (error) { dispose(); throw error; }
  owner[shared] = { users: 0 };
  owner.dispose = () => {
    if (findPlatformTheme(doc) !== owner) return;
    cleanup?.();
    dispose();
  };
  return handle(legacy ? "legacy" : "standalone", owner);
}

function consumer(doc?: Document) {
  let disposed = false;
  return {
    mode: "library" as const,
    get theme() { return !disposed && doc ? findPlatformTheme(doc)?.theme : undefined; },
    verify(element?: Element) {
      if (disposed) throw new Error("组件库已卸载。");
      const scope = element?.closest<HTMLElement>("[data-wl-theme-scope]");
      const host = doc && findPlatformTheme(scope?.ownerDocument === doc ? scope : doc);
      if (!host) throw new Error("组件库不装载全局主题。请在主应用中验证组件。");
      if (element && !host.matchesBrand) throw new Error("基座版本不支持子应用控件验收，请升级基座的 UI 包。");
      return host.verify(element);
    },
    dispose() { disposed = true; },
  };
}

export function createProjectTheme(input: ProjectThemeOptions, install: Install, checkSource: (doc: Document) => void) {
  const { role = "auto", compatibility, ...options } = input;
  if (!roles.includes(role)) throw new Error("未知主题职责，请检查项目绑定。");
  const doc = options.document ?? options.scope?.ownerDocument ?? (typeof document === "undefined" ? undefined : document);
  if (role === "library") return consumer(doc);
  if (!doc) throw new Error("请在浏览器挂载后装载项目主题。");
  if (role === "scoped" || "scope" in options) {
    if (!options.scope || (role !== "scoped" && role !== "auto")) {
      throw new Error("局部主题需要指定挂载容器，并选择 scoped 或 auto。");
    }
    return handle("scoped", install(options));
  }
  if (role === "host") return handle("host", install(options));
  const owner: Shared | undefined = findPlatformTheme(doc);
  if (owner) {
    checkSource(doc);
    checkPlatformBinding(owner, options);
    return handle("inherited", owner);
  }
  if (role === "child") throw new Error("未发现基座主题，请先启动主应用。需要独立运行时请选择自动接入。");
  return createShared(install, doc, options, role === "legacy" || compatibility === true);
}
