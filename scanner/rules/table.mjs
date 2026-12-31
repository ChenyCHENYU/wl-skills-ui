/** scanner/rules/table.mjs — 表格相关规则：R001 R002 R003 R014 R021 R022 R039 */
import { lineOf, issue, findTags } from "./_shared.mjs";
import { checkColumns, checkScriptColumns } from "./column-centering.mjs";

export const tableRules = [
  {
    id: "R001",
    category: "table",
    severity: "error",
    name: "表格数据单元格统一居中",
    check: (template, file, offset) => checkColumns(template, file, offset, "R001"),
    checkScript: (script, file, offset) => checkScriptColumns(script, file, offset, "R001"),
  },

  // R039: 原生 el-table 普通数据列必须支持超长省略与悬停完整提示
  {
    id: "R039",
    category: "table",
    severity: "warning",
    name: "el-table 普通数据列缺少 show-overflow-tooltip",
    check(template, file, lineOffset) {
      const issues = [];
      for (const tag of findTags(template, "el-table-column")) {
        if (!/(?:^|\s):?prop\s*=/.test(tag.text)) continue;
        if (
          /(?:^|\s)type\s*=\s*["'](?:selection|index|expand)["']/.test(
            tag.text,
          )
        ) {
          continue;
        }
        if (/(?:^|\s):?show-overflow-tooltip(?:\s|=|\/?>)/.test(tag.text))
          continue;
        issues.push(
          issue(
            file,
            lineOf(template, tag.index, lineOffset),
            "R039",
            "table",
            "warning",
            "普通数据列缺少超长省略与悬停完整内容提示",
            "为当前列添加 show-overflow-tooltip，并验证超长文本可悬停查看",
          ),
        );
      }
      return issues;
    },
  },

  // R002: el-table 缺少 empty-text
  {
    id: "R002",
    category: "table",
    severity: "warning",
    name: 'el-table 缺少 empty-text="暂无数据"',
    check(template, file, lineOffset) {
      const issues = [];
      for (const tag of findTags(template, "el-table")) {
        if (!tag.text.includes("empty-text="))
          issues.push(
            issue(
              file,
              lineOf(template, tag.index, lineOffset),
              "R002",
              "table",
              "warning",
              "缺少 empty-text 属性",
              '添加 empty-text="暂无数据"',
            ),
          );
      }
      return issues;
    },
  },

  // R003: BaseTable 缺少 empty-text
  {
    id: "R003",
    category: "table",
    severity: "warning",
    name: 'BaseTable 缺少 empty-text="暂无数据"',
    check(template, file, lineOffset) {
      const issues = [];
      for (const tag of findTags(template, "BaseTable")) {
        if (!tag.text.includes("empty-text="))
          issues.push(
            issue(
              file,
              lineOf(template, tag.index, lineOffset),
              "R003",
              "table",
              "warning",
              "BaseTable 缺少 empty-text 属性",
              '添加 empty-text="暂无数据"',
            ),
          );
      }
      return issues;
    },
  },

  {
    id: "R014",
    category: "table",
    severity: "warning",
    name: "表头与数据单元格统一居中",
    check: (template, file, offset) => checkColumns(template, file, offset, "R014"),
    checkScript: (script, file, offset) => checkScriptColumns(script, file, offset, "R014"),
  },

  // R021: BaseTable 必须使用 AGGrid 渲染模式
  {
    id: "R021",
    category: "table",
    severity: "error",
    name: 'BaseTable 缺少 render-type="agGrid"',
    check(template, file, lineOffset) {
      const issues = [];
      for (const tag of findTags(template, "BaseTable")) {
        if (!/render-type\s*=\s*["']agGrid["']/.test(tag.text))
          issues.push(
            issue(
              file,
              lineOf(template, tag.index, lineOffset),
              "R021",
              "table",
              "error",
              'BaseTable 必须显式配置 render-type="agGrid"',
              '添加 render-type="agGrid"',
            ),
          );
      }
      return issues;
    },
  },

  // R022: BaseTable 必须有唯一 cid
  {
    id: "R022",
    category: "table",
    severity: "error",
    name: "BaseTable 缺少 cid/:cid",
    check(template, file, lineOffset) {
      const issues = [];
      for (const tag of findTags(template, "BaseTable")) {
        if (!/(^|\s)(:cid|cid)\s*=/.test(tag.text))
          issues.push(
            issue(
              file,
              lineOf(template, tag.index, lineOffset),
              "R022",
              "table",
              "error",
              "BaseTable 必须配置全局唯一 cid",
              '添加 cid="页面缩写-唯一后缀" 或 :cid="TABLE_CID"',
            ),
          );
      }
      return issues;
    },
  },
];
