// @ts-check
/**
 * Passed directly to Playwright locator.evaluate(). Keep self-contained.
 * No node references, user content, URLs, selectors, or form values escape.
 * @type {typeof import("./browser.mjs").measureLayout}
 */
export function measureLayout(element) {
  const doc = element.ownerDocument;
  const view = doc.defaultView;
  if (!view) throw new Error("目标文档未关联窗口");
  const root = doc.scrollingElement || doc.documentElement;
  const style = view.getComputedStyle(element);
  const box = element.getBoundingClientRect();
  // Closing a dialog can leave scrolling disabled even when all sizes match.
  /** @type {string[]} */
  const locks = [];
  /** @param {string} name @param {CSSStyleDeclaration} css */
  function trackLocks(name, css) {
    if (/^(hidden|clip)$/.test(css.overflowX)) locks.push(name + ".scrollXLocked");
    if (/^(hidden|clip)$/.test(css.overflowY)) locks.push(name + ".scrollYLocked");
  }
  trackLocks("html", view.getComputedStyle(doc.documentElement));
  if (doc.body) trackLocks("body", view.getComputedStyle(doc.body));
  if (element !== doc.body && element !== doc.documentElement) trackLocks("target", style);
  const scrollParents = [];
  let depth = 0;
  for (let node = element.parentElement; node && node !== root; node = node.parentElement) {
    depth++;
    const css = view.getComputedStyle(node);
    const scroll = /^(auto|scroll|overlay)$/;
    const overflowX = scroll.test(css.overflowX) ? node.scrollWidth - node.clientWidth : 0;
    const overflowY = scroll.test(css.overflowY) ? node.scrollHeight - node.clientHeight : 0;
    if (overflowX > 0 || overflowY > 0) scrollParents.push({ depth, overflowX, overflowY });
  }
  return {
    rendered: element.isConnected && box.width > 0 && box.height > 0 && style.visibility === "visible"
      && (element.checkVisibility?.({ opacityProperty: true, contentVisibilityAuto: true }) ?? true),
    locks,
    viewport: { width: view.innerWidth, height: view.innerHeight },
    target: { width: element.clientWidth, height: element.clientHeight, scrollWidth: element.scrollWidth, scrollHeight: element.scrollHeight },
    document: { overflowX: root.scrollWidth - root.clientWidth, overflowY: root.scrollHeight - root.clientHeight },
    scrollParents,
  };
}

/**
 * Compare the same locator, at the same viewport and application state.
 * @type {typeof import("./browser.mjs").compareLayout}
 */
export function compareLayout(before, after, tolerance = 1) {
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new RangeError("容差须为非负像素值");
  if (!before.rendered || !after.rendered || before.viewport.width !== after.viewport.width || before.viewport.height !== after.viewport.height) {
    return { status: "incomparable", reason: "请在相同窗口尺寸下等待目标可见后重新采样" };
  }
  /** @type {{ field: string; before: number; after: number }[]} */
  const changes = [];
  // Flags, not dimensions. Pixel tolerance cannot suppress a leaked scroll lock.
  for (const field of new Set([...before.locks, ...after.locks])) {
    const a = Number(before.locks.includes(field));
    const b = Number(after.locks.includes(field));
    if (a !== b) changes.push({ field, before: a, after: b });
  }
  /** @param {string} field @param {number} a @param {number} b */
  function compare(field, a, b) {
    if (Math.abs(b - a) > tolerance) changes.push({ field, before: a, after: b });
  }
  for (const key of /** @type {const} */ (["width", "height", "scrollWidth", "scrollHeight"])) {
    compare("target." + key, before.target[key], after.target[key]);
  }
  /** @param {ReturnType<typeof measureLayout>} sample */
  const parents = (sample) => new Map(sample.scrollParents.map(node => [node.depth, node]));
  const a = parents(before);
  const b = parents(after);
  for (const key of /** @type {const} */ (["overflowX", "overflowY"])) {
    compare("document." + key, before.document[key], after.document[key]);
    for (const depth of new Set([...a.keys(), ...b.keys()])) {
      compare("parent[" + depth + "]." + key, a.get(depth)?.[key] ?? 0, b.get(depth)?.[key] ?? 0);
    }
  }
  return { status: changes.length ? "changed" : "stable", changes };
}
