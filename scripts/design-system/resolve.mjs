// 主题的维护源只在包仓库。按语义名校验、展开引用，最后才映射至组件库。
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
function rgb(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`色板需要六位十六进制颜色，收到 ${hex}`);
  return hex.slice(1).match(/../g).map(n => parseInt(n, 16));
}

function palette(colors) {
  const result = {};
  for (const [name, color] of Object.entries(colors)) {
    const values = rgb(color);
    const key = "color-" + name;
    result[key] = color;
    for (const [tone, count, end] of [["light", 9, 255], ["dark", 4, 0]]) {
      for (let i = 1; i <= count; i++) {
        result[`${key}-${tone}-${i}`] = "#" + values.map(n =>
          Math.round((n * (10 - i) + end * i) / 10).toString(16).padStart(2, "0")).join("");
      }
    }
  }
  return result;
}

function checkKeys(source, schema) {
  if (!source || typeof source !== "object" || Array.isArray(source)) throw new Error("令牌需要键值对象");
  for (const key of Object.keys(source)) {
    if (!own(schema, key) || !/^[a-z][a-z0-9-]*$/.test(key)) throw new Error("未登记的令牌 " + key);
  }
}

function valid(key, value) {
  if (typeof value !== "string" || /[;<>{}!\\\n]|url\s*\(|\/\*/i.test(value)) return false;
  if (key === "font-family-sans") return /^[\p{L}\d ,."'-]+$/u.test(value);
  if (key.startsWith("font-weight-")) return /^[1-9]00$/.test(value);
  if (key.startsWith("shadow")) return value.split(/,\s*(?=-?\d+(?:\.\d+)?px)/).every(layer => {
    const parts = /^-?\d+(?:\.\d+)?px +-?\d+(?:\.\d+)?px +\d+(?:\.\d+)?px(?: +-?\d+(?:\.\d+)?px)? +(.+)$/.exec(layer);
    return parts && valid("color-shadow", parts[1]);
  });
  if (/^(color-|text-|border-color|fill-color|mask-color|surface-|sidebar-bg)/.test(key)) {
    if (/^#[0-9a-f]{6}$/i.test(value)) return true;
    const match = /^rgba\((\d+), *(\d+), *(\d+), *(0(?:\.\d+)?|1)\)$/.exec(value);
    return match && match.slice(1, 4).every(n => Number(n) <= 255);
  }
  if (key === "border-radius-circle") return value === "100%";
  return /^\d+(?:\.\d+)?px$/.test(value) && (parseFloat(value) > 0 || /radius|gap|padding/.test(key));
}

export function resolveTheme(base, delta = {}) {
  checkKeys(base, { colors: true, tokens: true });
  checkKeys(base.colors, base.colors);
  checkKeys(base.tokens, base.tokens);
  checkKeys(delta, { colors: true, tokens: true });
  const { colors = {}, tokens = {} } = delta;
  checkKeys(colors, base.colors);
  for (const name of Object.keys(base.colors)) {
    if (own(tokens, "color-" + name)) throw new Error("请在 colors 中定义主色和功能色 " + name);
  }
  const shades = palette({ ...base.colors, ...colors });
  const defaults = { ...base.tokens, ...shades };
  checkKeys(tokens, defaults);
  const raw = { ...defaults, ...tokens };
  const output = Object.create(null);
  const visiting = new Set();
  function get(key) {
    if (own(output, key)) return output[key];
    if (!own(raw, key)) throw new Error("令牌引用不存在 " + key);
    if (visiting.has(key)) throw new Error("令牌循环引用 " + key);
    visiting.add(key);
    const input = raw[key];
    const value = typeof input === "string" && input.startsWith("$") ? get(input.slice(1)) : input;
    if (!valid(key, value)) throw new Error(`令牌 ${key} 的类型或单位无效 ${value}`);
    visiting.delete(key);
    output[key] = value;
    return value;
  }
  for (const key of Object.keys(raw)) get(key);
  output["color-primary-rgb"] = rgb(output["color-primary"]).join(", ");
  return output;
}

const aliases = {
  "radius-control": "border-radius-base",
  "font-size-body": "font-size-base",
};

// 保留历史变量名，业务和自研组件以 --wl-* 作为稳定接口。
export function elementName(key) {
  if (key === "font-family-sans") return "--wk-font-family-sans";
  if (/^(jh|form|tree|pagination|panel|surface|toolbar|table)-/.test(key)) return null;
  return "--el-" + (aliases[key] ?? key.replace(/^text-/, "text-color-").replace(/^shadow/, "box-shadow"));
}

export function variables(tokens) {
  const result = {};
  for (const [key, value] of Object.entries(tokens)) {
    result["--wl-" + key] = value;
    const mapped = elementName(key);
    if (mapped) result[mapped] = value;
  }
  return result;
}
