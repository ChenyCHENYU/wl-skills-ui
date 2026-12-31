# 多编辑器兼容指南

wl-skills-ui 的 Skills 可通过 `wl-ui init/update` 安装到不同 AI 编辑器。兼容层只负责“把同一套 Skill 知识转换成编辑器可识别的规则文件”，不绑定任何具体业务项目。

默认 compact 为所选客户端接入共享技能或原生短入口，并自动配置 MCP。只有显式指定 `--integration expanded` 才生成下列兼容文件。

## 扩展模式下的编辑器

| 编辑器 | 安装路径 | 形式 | 说明 |
|---|---|---|---|
| GitHub Copilot | `.github/instructions/wk-skills/*.instructions.md` | 多文件 | 使用 `applyTo` frontmatter |
| Cursor | `.cursor/rules/*.mdc` | 多文件 | 使用 mdc frontmatter |
| Devin Desktop | `AGENTS.md`、`.agents/skills/wl-skills-ui/SKILL.md` | 共用入口 | 兼容旧 `windsurf` 参数 |
| Kiro | `.kiro/steering/*.md` | 多文件 | steering 文档 |
| Trae | `.trae/rules/*.md` | 多文件 | description frontmatter |
| Claude Code | `CLAUDE.md` | 单文件 | 合并全部 Skill，适合 Claude Code 自动加载 |
| Cline | `.clinerules` | 单文件 | 合并全部 Skill |
| Generic Agents | `AGENTS.md` | 单文件 | 通用 Agent 协议 |
| Qoder | `.qoder/rules/*.md` | 多文件 | Qoder 项目规则 |

## 常用命令

```bash
# 默认安装通用入口，按项目配置更新
npx wl-ui init --project .

# 指定编辑器
npx wl-ui init --project . --editor github-copilot
npx wl-ui init --project . --editor claude-code
npx wl-ui init --project . --editor cline
npx wl-ui init --project . --editor agents-generic
npx wl-ui init --project . --editor qoder

# 更新已有接入；或显式启用需要叶规则的宿主
npx wl-ui update --project .
npx wl-ui update --project . --hosts cursor --integration expanded

# 对比 / 清理
npx wl-ui diff --project .
npx wl-ui clean --project . --dry-run
```

宿主按显式参数、项目配置和安装清单选择。Devin Desktop 始终使用共用入口。旧 `.windsurf/rules/` 仅在更新时移除安装清单中仍与原版本一致的文件，保留项目文件及本地修改。

## 按接入方式写入

- `.github/wl-skills-ui/TRIGGER_PROMPTS.md` 和 `.github/wl-skills-ui/README.md` 在 expanded 模式生成。
- MCP 自动跟随所选客户端，保留已有 `wlSkills.mcpHosts` 范围。旧项目保存过关闭设置可用 `wl-ui update --mcp` 恢复。
- `.wl-skills/state/ui/manifest.json` 记录本包安装贡献，供 `update/diff/clean/doctor` 使用。

## 格式模板

各编辑器的头模板位于 `headers/`。`wl-ui init/update` 会读取对应 `headers/*.txt`，再拼接 Skill 主体内容生成目标文件。新增编辑器时只需增加 header 并在 CLI/注册表中声明安装路径。
