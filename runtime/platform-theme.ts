import { resolveEnterpriseBrand } from "./enterprise-brand.ts";
import { verifyTheme } from "./theme-verification.ts";
import { defaultTheme, themes } from "./generated/theme-css.ts";
import type { DesignSystemOptions, DesignTheme } from "./theme.ts";

export interface PlatformThemeOptions extends Omit<DesignSystemOptions, "theme"> {
  /** 默认华新。需要标准主题时明确传入 base。 */
  theme?: string;
  brands?: readonly unknown[];
  /** 可选。基座限定允许选择的 ID，同时作用于登录、注册和手动切换。 */
  allowedThemes?: readonly string[];
  /** 仅当平台的主题记录尚无 themeId 时，提供旧记录 ID 到主题 ID 的映射。 */
  mapping?: Readonly<Record<string, string>>;
}

type Brand = ReturnType<typeof resolveEnterpriseBrand>;
type Install = (options: DesignSystemOptions) => { setTheme(theme: DesignTheme): void; dispose(): void };
const controller = Symbol.for("@agile-team/wl-skills-ui/platform-controller");
const sequence = Symbol.for("@agile-team/wl-skills-ui/platform-sequence");
type Target = HTMLElement & { [controller]?: PlatformTheme };
type Host = Document & { [sequence]?: number };

function brandCatalog(assets: readonly unknown[], allowedThemes?: readonly string[]) {
  if (!Array.isArray(assets)) throw new Error("brands 需要企业主题列表。");
  if (allowedThemes !== undefined && (!Array.isArray(allowedThemes) || !allowedThemes.length ||
    allowedThemes.some(id => typeof id !== "string" || !/^[a-z][a-z0-9-]{0,47}$/.test(id)))) {
    throw new Error("allowedThemes 需要非空的主题标识列表");
  }
  const allowed = allowedThemes && new Set(allowedThemes);
  const authorize = (id: string) => {
    if (allowed && !allowed.has(id)) throw new Error("该主题未获当前平台允许，请核对基座主题清单。");
  };
  const catalog = new Map<string, Brand>();
  for (const id of themes) catalog.set(id, { id, base: id, variables: {} });
  const register = (asset: unknown) => {
    const brand = resolveEnterpriseBrand(asset);
    authorize(brand.id);
    if (catalog.has(brand.id)) throw new Error("重复的主题标识 " + brand.id);
    catalog.set(brand.id, brand);
    return brand.id;
  };
  for (const asset of assets) register(asset);
  const lookup = (id: string) => {
    authorize(id);
    const brand = catalog.get(id);
    if (!brand) throw new Error("主题未登记，请先核对平台配置及企业资源。");
    return brand;
  };
  return { register, lookup };
}

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function preference(rows: unknown, mapping: PlatformThemeOptions["mapping"], fallback: string) {
  if (!Array.isArray(rows) || !rows.every(record)) throw new Error("主题列表格式无效，请传入接口返回的 data 数组。");
  const active = rows.filter(r => r.useFlag === true || r.useFlag === 1 || r.useFlag === "1");
  const choices = active.length ? active : rows.filter(r => r.themeType === 0 || r.themeType === "0");
  if (choices.length > 1) throw new Error("存在多条已选或默认主题，请先在平台确认唯一主题。");
  const row = choices[0];
  if (!row) return fallback;
  if (typeof row.themeId === "string") return row.themeId;
  const content: unknown = typeof row.content === "string" ? JSON.parse(row.content) : row.content;
  if (record(content) && typeof content.themeId === "string") return content.themeId;
  const {id} = row;
  if (mapping && (typeof id === "string" || typeof id === "number") && Object.prototype.hasOwnProperty.call(mapping, id)) return mapping[id];
  throw new Error("平台主题缺少 themeId，请在基座映射旧记录 ID，不能由单个色值猜测品牌。");
}

// 同名资产在不同容器内可以有不同值。选择器只包含本地生成的整数。
function assetSheet(doc: Host, target: HTMLElement, scoped: boolean, nonce?: string) {
  const key = String(doc[sequence] = (doc[sequence] || 0) + 1);
  const attr = "data-wl-theme-asset";
  const selector = scoped ? `[data-wl-theme-scope][${attr}="${key}"]`
    : `:root[data-wl-theme-host][${attr}="${key}"]`;
  let style: HTMLStyleElement | undefined;
  return (brand?: Brand) => {
    const overrides = brand && brand.id !== brand.base ? { ...brand.variables, "--wl-theme-id": brand.id } : {};
    const declarations = Object.entries(overrides).map(([name, value]) => name + ":" + value).join(";");
    if (declarations) {
      const next = doc.createElement("style");
      if (nonce) next.nonce = nonce;
      next.textContent = (scoped ? selector : selector + ", " + selector + " body") + "{" + declarations + "}";
      doc.head.appendChild(next);
      target.setAttribute(attr, key);
      style?.remove();
      style = next;
    } else if (style) {
      if (target.getAttribute(attr) === key) target.removeAttribute(attr);
      style.remove();
      style = undefined;
    }
  };
}

export function createPlatformTheme(options: PlatformThemeOptions, install: Install) {
  const { theme = defaultTheme, brands = [], allowedThemes, mapping, ...mount } = options;
  const { register, lookup } = brandCatalog(brands, allowedThemes);
  const initial = lookup(theme);
  const doc = mount.document ?? mount.scope?.ownerDocument ?? (typeof document === "undefined" ? undefined : document);
  if (!doc) throw new Error("请在浏览器挂载后装载平台主题。");
  const target = (mount.scope ?? doc.documentElement) as Target;
  const system = install({ ...mount, theme: initial.base });
  const apply = assetSheet(doc, target, Boolean(mount.scope), mount.nonce);
  try { apply(initial); } catch (error) { system.dispose(); throw error; }
  let current = initial;
  let revision = 0;
  const assertAlive = () => {
    if (target[controller] !== api) throw new Error("平台主题已卸载。");
  };
  const api = {
    get theme() { return current.id; },
    registerBrand(value: unknown) {
      assertAlive();
      return register(value);
    },
    setTheme(id: string) {
      assertAlive();
      const next = lookup(id);
      revision++;
      if (current === next) return;
      apply(next);
      system.setTheme(next.base);
      current = next;
    },
    applyPlatformThemes(rows: unknown) {
      api.setTheme(preference(rows, mapping, theme));
    },
    async refresh(load: () => Promise<unknown>) {
      assertAlive();
      const request = ++revision;
      const rows = await load();
      if (revision !== request) return false;
      api.applyPlatformThemes(rows);
      return true;
    },
    /** 无参核对当前根节点。指定业务容器时另核实实际按钮、单行表单和表头。 */
    verify(element?: Element) {
      assertAlive();
      return verifyTheme(current, target, element);
    },
    matchesBrand(asset: unknown) {
      assertAlive();
      const brand = resolveEnterpriseBrand(asset);
      return brand.id === current.id && brand.base === current.base &&
        Object.keys(brand.variables).length === Object.keys(current.variables).length &&
        Object.entries(brand.variables).every(([k, v]) => current.variables[k] === v);
    },
    dispose() {
      if (target[controller] !== api) return;
      revision++;
      apply();
      system.dispose();
      delete target[controller];
    },
  };
  target[controller] = api;
  return api;
}

export type PlatformTheme = ReturnType<typeof createPlatformTheme>;

// 继承也必须完整校验清单。不能因首个同名资源匹配，就忽略后续重复项或非法值。
export function checkPlatformBinding(owner: PlatformTheme, options: PlatformThemeOptions) {
  const { theme, brands = [], allowedThemes } = options;
  if (options.brands !== undefined || allowedThemes !== undefined) brandCatalog(brands, allowedThemes);
  if ((theme !== undefined && theme !== owner.theme) || (allowedThemes && !allowedThemes.includes(owner.theme))) {
    throw new Error(`当前页面使用 ${owner.theme}，与工程指定的主题不一致。请核对项目绑定或使用独立容器。`);
  }
  if (brands.length && !themes.some(id => id === owner.theme) && (!owner.matchesBrand || !brands.some(owner.matchesBrand))) {
    throw new Error(`主题 ${owner.theme} 的企业资源与当前页面不一致。请统一品牌版本。`);
  }
}

/** 用于同文档的设置页或远程模块；不创建第二个装载器。 */
export function findPlatformTheme(target: HTMLElement | Document) {
  const host = ("documentElement" in target ? target.documentElement : target) as Target;
  return host[controller];
}

export function getPlatformTheme(target: HTMLElement | Document = document): PlatformTheme {
  const current = findPlatformTheme(target);
  if (!current) throw new Error("请先在基座或当前独立容器中调用 installPlatformTheme。");
  return current;
}
