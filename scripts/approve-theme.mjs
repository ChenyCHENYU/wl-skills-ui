// 维护者只确认本次实际评审的一个 ID。新增品牌必须显式决定公开，私有资产默认不随包发布。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brandDir, checkId, packageRoot, registered } from "../bin/theme-catalog.mjs";
import { fingerprint } from "../bin/theme-checks.mjs";
import atomic from "../bin/atomic-write.cjs";

const [id, consent, extra] = process.argv.slice(2);
checkId(id);
if (extra || (consent && consent !== "--public")) throw new Error("请一次只确认一个已评审的主题");
const entry = join(packageRoot, "package.json");
const target = join(packageRoot, "standards/theme-baseline.json");
const lock = JSON.parse(readFileSync(target, "utf8"));
const digest = fingerprint(packageRoot, id);
const save = (file,data) => atomic.atomicWriteFile(file, JSON.stringify(data, null, 2) + "\n");
if (!registered.includes(id)) {
  if (consent !== "--public") throw new Error("该品牌尚未列入公开包。已获公开授权时，在命令末尾加 --public。");
  const pkg = JSON.parse(readFileSync(entry, "utf8"));
  pkg.files.push(brandDir + "/" + id + ".json");
  save(entry, pkg);
}
console.log(id, lock[id] ?? "新增", "→", digest);
lock[id] = digest;
save(target, lock);
