// 发布前复验随包选型单与版本图，避免文档指回旧示例或交付物夹带填写数据。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import yauzl from "yauzl";
import { importForm } from "../bin/theme-office.mjs";
import { packageRoot, registered } from "../bin/theme-catalog.mjs";
import { verifyThemes } from "../bin/theme-checks.mjs";

const read = name => readFileSync(join(packageRoot, name));
const { version } = JSON.parse(read("package.json"));
const policy = JSON.parse(read("standards/profiles.json"));
assert.equal(policy.defaultTheme, "walsin", "不可通过新增品牌改变默认华新");
verifyThemes(packageRoot);

for (const doc of ["README.md", "docs/design-system.md"]) {
  const urls = [...read(doc).toString().matchAll(/wl-skills-ui\/(v[^/]+)\/docs\/images\/theme-[\w-]+\.png/g)];
  for (const [, tag] of urls) assert.equal(tag, "v" + version, doc + " 仍引用旧版主题图");
}

const overviews = ["base","walsin"].map(id => [id, read("docs/images/theme-" + id + ".png")]);
async function compareImage(zip, entry, missing) {
  const bytes = await buffer(await zip.openReadStreamPromise(entry));
  for (const [name, image] of missing) {
    if (bytes.equals(image)) missing.delete(name);
  }
}

async function checkForm(ext) {
  const file = join(packageRoot, "assets/theme-forms/base." + ext);
  const asset = await importForm(file, "blank-form", {requireCurrent:true});
  assert.equal(asset.base, "base", "填写表首次示例选择标准版");
  assert.equal(Object.keys(asset.tokens).length, 0, "公开模板中不应预填企业值");
  const missing = new Map(overviews);
  const zip = await yauzl.fromBufferPromise(readFileSync(file));
  try {
    for await (const entry of zip.eachEntry()) {
      if (!/^(?:word|xl)\/media\/.+\.png$/.test(entry.fileName)) continue;
      if (overviews.some(([,image]) => image.length === entry.uncompressedSize)) {
        await compareImage(zip, entry, missing);
      }
    }
  } finally { zip.close(); }
  assert.equal(missing.size, 0, ext + " 缺少本版实拍 " + [...missing.keys()].join("、"));
}

await Promise.all(["xlsx","docx"].map(checkForm));
console.log("已复核 Word、Excel、版本图与品牌基线 · " + registered.join("、"));
