import assert from "node:assert/strict";
import { test } from "node:test";
import { colorRules } from "../rules/color.mjs";
import { parseVueSfc } from "../sfc-parser.mjs";

const rule = colorRules.find(({ id }) => id === "R017");
const check = (template, lineOffset = 0) => rule.check(template, "Example.vue", lineOffset);

test("R017 多行动态样式只报一次，行号定位到颜色而非属性", () => {
  const source = [
    "<script setup>const value = true</script>",
    "<template>",
    "  <Avatar",
    '    :style="{',
    "      backgroundColor: value ? '#1890ff' : '#f0f0f0',",
    "      color: value ? '#fff' : '#999',",
    '    }"',
    "  />",
    "</template>",
  ].join("\r\n");
  const { template } = parseVueSfc(source, { mode: "fast" });
  const issues = check(template.text, template.lineOffset);
  assert.deepEqual(issues.map(({ line }) => line), [5]);
  assert.match(issues[0].description, /#1890ff/);
});

test("R017 每个实际颜色值单独定位，首个值未映射时也继续检查", () => {
  const template = `<Box :style='{ color: n > 0 ? "#fff" : "#409EFF",
    borderColor: "#f56c6c" }' />
  <Box style="color:#409eff; border-color:#409eff" />`;
  const issues = check(template, 10);
  assert.deepEqual(issues.map(({ line }) => line), [11, 12, 13, 13]);
  assert.match(issues[0].suggestion, /--el-color-primary/);
  assert.match(issues[1].suggestion, /--el-color-danger/);
});

test("R017 支持静态 color、style 及 v-bind 写法，忽略非属性文本和未映射的颜色", () => {
  const template = `<Icon color="#1890ff" /><Icon color='#409eff' />
  <Box style='background:#52c41a' />
  <Box v-bind:style="{ color: '#f5222d' }" />
  <!-- <Box style="color:#1890ff" /> -->
  <Box title='style="color:#1890ff"'>color="#409eff"</Box>
  <Box style="color:#409eff80; background:var(--theme-accent)" />`;
  assert.deepEqual(check(template).map(({ line }) => line), [1, 1, 2, 3]);
});
