# 企业集群的装载、切换与验收

适用于 1.25.0 及以上。平台维护品牌选择，包维护令牌含义和组件映射。私有设计资产留在企业的受控服务。业务只消费已批准的变量。

## 1　先判断同一页面上谁负责主题

| 当前条件 | 主入口 | 子应用和组件库 |
| --- | --- | --- |
| 能改平台 | 主应用用 `host`，只装载一次 | 组件库用 `library`，系统设置及业务模块用 `child` |
| 主应用已改、组件库尚未改完 | 主应用继续装载 | 组件库按扫描结果逐项改为引用变量。不要再叠加旧的全局锁 |
| 不能改平台，旧项目独占文档 | 保留 `legacy` 及华新兼容皮肤 | 按实际运行入口检查是否都加载完整 |
| 不能改平台，业务模块和其他应用同页 | 使用 `scoped` 只接管自己的容器 | 弹层必须跟随容器。已经有旧全局皮肤时用独立文档隔离 |
| 新模板需要独立运行和联邦运行 | `standalone` 在独立启动入口装载 | 联邦入口按 `child` 检查，从宿主继承 |

按浏览器文档判断职责。系统管理模块如果从主应用联邦加载，设置页面只调用主应用实例。它独立启动时可由独立入口持有实例。iframe 是另一份文档，须自行装载。独立应用同页使用不同主题时需要相同版本的变量映射。

### 模板一次选定职责

在模板已有的 package.json 中合并一个字段，保留已有的其他配置。以继承平台的业务应用为例。

```json
{ "wlSkills": { "ui": { "themeRole": "child" } } }
```

`themeRole` 管装载职责，`profile` 管技术栈。职责不存放客户色值。指定非 legacy 职责后，`wl-ui init` 和 `update` 不会另写全局主题链接。入口由模板维护者按下文接一次。旧工程先检查已有入口，别直接覆盖。未绑定时可用 `check --role` 做只读预检，确认后把职责固化在模板或受保护的 CI 命令。CI 指定角色与项目声明冲突时拒绝检查；仅有项目配置不能替代 CI 约束。

## 2　平台、系统设置和登录

主应用在组件库基础样式之后、挂载 Vue 之前执行一次。省略 `theme` 时默认华新 `walsin`。以下配置在本基座只允许华新，其他站点独立选择。

```ts
import { installPlatformTheme } from '@agile-team/wl-skills-ui/theme'

export const appearance = installPlatformTheme({ theme: 'walsin', allowedThemes: ['walsin'] })
```

默认值决定首次显示，`allowedThemes` 限制本实例可用的 ID。只允许华新时，设置页切换、登录恢复和企业品牌注册都不能绕过清单。若允许切换，可写 `allowedThemes: ['walsin', 'base', 'factory-green']`，企业主题须先登记。未传清单时，内置与已登记主题都可用。约束生效范围为当前装载实例，不能远程控制独立安装者的源码。

主应用复用现有的请求函数和登录时机。将旧的逐个设置颜色逻辑替换为以下调用。不要同时执行旧的 `updateElementPlusTheme`、`body.style.setProperty` 或旧版品牌锁。

```ts
await appearance.refresh(async () => {
  const { data } = await getAction('/system/theme/list')
  return data
})
```

已有数据可调用 `appearance.applyPlatformThemes(rows)`。优先使用唯一的已选记录（useFlag 为 true、1 或 "1"），其次取唯一的默认记录（themeType 为 0 或 "0"）。无匹配时用初始主题。依次识别记录的 `themeId`、JSON 内容 `content.themeId` 和基座配置的旧 ID 映射。只有颜色的记录不能推断出整套设计。可在初始化选项中传 `mapping: { "7": "walsin" }`，其中 7 仅为示例，需对应实际主题记录。

下面示例适用于允许两套主题的基座。系统设置页面与主应用同文档时直接复用。用户偏好仍由平台保存，包不写全局本地缓存，也不自行请求接口。

```ts
import { getPlatformTheme } from '@agile-team/wl-skills-ui/theme'

const appearance = getPlatformTheme()
appearance.setTheme('base')
appearance.setTheme('walsin')
console.log(appearance.verify()) // 对比选择的 ID、实际样式 ID 和主色映射
```

登录返回晚于用户切换、下一次请求或实例卸载时，旧返回被忽略，refresh 返回 false。接口异常、未知 ID、重复选择、资源校验失败由调用方捕获并展示，当前主题不变。用户保存失败时可切回保存前的 ID。只在整个基座卸载时调用 `appearance.dispose()`，普通菜单离开不销毁宿主。

### 从旧设置页迁移，保留用户的其他偏好

1. 核对主入口、登录恢复、切换、保存和恢复默认的调用链。JH 项目常见的是公共库中的主题仓库与 systemApp 的主题设置页分别调用 `updateElementPlusTheme`。两处都要迁移，单改主入口仍会被下一次登录或保存覆盖。
2. 平台将已批准的主题 ID 写入原设置对象的 `content.themeId`，保留布局、菜单、引导等其他字段。已有稳定记录 ID 的项目也可在基座提供 `mapping`，无需让子项目各配一份。旧记录只有色值且没有对应关系时，先由平台维护者登记品牌。
3. 设置页拿到登记过的 ID 后调用 `setTheme`。取消预览或保存失败时恢复原 ID。登录、保存成功、菜单切回后都复查主色和实际控件。旧的按色写入函数应随迁移退出这些路径。

检查器识别从 JH 公共库 `src/util/color` 或 `lib/util/color` 导入的直接调用和别名，以及继承方页面内的独立装载。动态拼接、二次封装、预编译依赖仍需查实际实现。权限控制和资产审批由平台承担，前端扫描无法代替服务端授权。

## 3　私有组件库和业务页面

组件库消费设计变量，不能创建第二个全局实例。按集团已确认的尺寸迁移，保留原值作无主题时的回退。例如默认密度的表头可这样写。

```scss
.el-table--default .el-table__header-wrapper th {
  height: var(--wl-table-header-height, 36px);
  font-size: var(--wl-font-size-body, 14px);
}
```

原生与兼容样式共用默认表头与行高映射，small 和 large 保留各自密度。组件库需要同时复核其他硬编码、内联样式、组件自己的局部变量和高优先级规则。业务代码可以读取已有变量，不要重新定义品牌令牌。新增局部变量使用业务自己的命名。例外尺寸、业务状态色先按语义复核。

`child` 无需再导入全局皮肤或预设。保留表格居中、交互与页面质量检查。仅需交互能力时按需调用 `installUiRuntimeGuards({ themeLock: false })`，不要用带全局品牌锁的兼容入口。原生和历史的接入示例见[设计体系](design-system.md)。

## 4　平台暂不改，如何让子项目先用起来

**旧项目独占文档**。保留原有华新入口，核对兼容预设是否带令牌，并在真实启动路径加载运行时。以下是采用 AG Grid 的示例。

```scss
@use '@agile-team/wl-skills-ui/styles/presets/legacy-jh-ag' as *;
```

```ts
import '@agile-team/wl-skills-ui/runtime/profiles/legacy-jh-ag'
```

联邦模式可能不执行独立的 main.ts。检查远程样式入口，不能只加载 AG 的局部样式。若共享页面已由宿主接管，按 child 或 scoped 路径接入，勿在远程模块重复启动全局锁。旧锁固定华新，不能和动态装载器叠加。跨路径升级先移除旧入口并完整刷新。

**仅当前模块换肤**。在挂载后创建局部实例，保留实例供当前模块使用。

```ts
import { installPlatformTheme } from '@agile-team/wl-skills-ui/theme'

const scope = document.querySelector<HTMLElement>('#purchase')
if (!scope) throw new Error('采购模块尚未挂载')
const local = installPlatformTheme({ scope, theme: 'walsin' })
local.setTheme('base')
// 模块卸载时执行 local.dispose()
```

弹层按组件版本使用 append-to 或禁用跨容器传送，并核对定位与裁切。容器可以隔离继承的颜色，无法隔离第三方随意写入的全局 CSS。相互冲突的旧皮肤使用独立文档。

## 5　新增品牌与发版边界

企业平台维护者在权限受控的资源服务中存放已审批的 JSON，业务仓不保存全量色板。下列示例沿用标准设计，仅覆盖四项。

```json
{
  "schema": 1,
  "id": "factory-green",
  "base": "base",
  "tokens": {
    "color-primary": "#16685a",
    "radius-control": "10px",
    "form-height": "34px",
    "table-header-height": "48px"
  }
}
```

基座通过自己的鉴权接口取得数据。可在启动时传 `brands: [asset]`，也可在运行中先登记再切换。

```ts
// 如限制了 allowedThemes，请先在基座允许该品牌 ID
const id = appearance.registerBrand(asset)
appearance.setTheme(id)
```

同一实例的 ID 不能重复。修订使用新标识并保留上一版供回滚。只允许 base 或 walsin 作为基础，指定已登记的令牌实值。品牌主色及功能色使用六位十六进制颜色，色阶、关联变量自动派生。不允许脚本、任意样式、URL、未登记键或覆盖派生色阶。校验只判断数据格式，资产访问与审批由企业服务负责。已下发的浏览器样式对用户可见。

包维护者可在包源码运行 `npm run theme:preview -- /path/to/brand.json` 生成离线试色页与变化清单。动态切换已登记品牌、增发符合现有契约的企业资源均不要求发布 UI 包。若资源直接编译在应用中，更新它仍需重新构建该应用。新增令牌类型、渲染逻辑或修改内置基线需要升级 UI 包。

## 6　验收与回滚

```sh
npx wl-ui check --role host --theme walsin --fail-on-error
npx wl-ui check --role library --entry src/element-plus/index.scss --fail-on-error
npx wl-ui check --role standalone --remote-entry src/views/purchase/style/index.vue --output json --fail-on-error
```

业务工程的任务与复验可共用一个编号。以下示例在已绑定 child 的项目执行，路径换成待检查页面。

```sh
npx wl-ui task "检查企业主题的业务越权改色" --target src/Test.vue --run-id theme-trial
npx wl-ui check --role child --fail-on-error --run-id theme-trial
npx wl-ui scan --target src/Test.vue --run-id theme-trial
npx wl-ui status --run-id theme-trial
```

例如检查定位到 `src/business.css` 直接覆盖 `--el-color-primary`，先确认该处语义，移除覆盖并改用 `color: var(--wl-color-primary)` 等合适的引用。修改后用同一编号从 task 再执行一次。检查失败或证据过期时不要沿用之前的通过结果。不同任务各自使用新编号。

上述命令按角色分别在对应项目运行。已绑定职责可省略角色。默认识别常用入口以及 src/views 下的 style/index.vue。自定义构建入口使用 `--entry` 和 `--remote-entry` 指向实际文件。MCP 的 `wl_ui_check` 对应参数为 role、theme、entry、remoteEntry。`--theme` 只核对装载入口声明的内置初始主题。继承方无需传这个参数，动态外部品牌在运行后核验。检查主入口及联邦入口的加载链、源码中的受管变量写入、硬编码与明确冲突。普通建议合并为类别，明确冲突返回文件和行。I001 标为 unverified 时继续补证，不能将命令退出码为零当作现场验收。

| 时机 | 要做的验证 |
| --- | --- |
| 提交前 | 检查 I001 的 theme.entries、theme.findings。入口越权、源码回写等 error 用 --fail-on-error 阻断。页面另跑 wl-ui scan |
| 登录和切换后 | 检查 verify().ok，并量取真实按钮、表头、选择列、行高、日期弹层。verify 验证主题 ID 和主色映射 |
| 菜单往返及联邦加载 | 分别在独立与宿主页面复测，确认筛选保留、弹层归属和另一项目颜色不变 |
| 异常和回滚 | 模拟延迟、无效主题、重复进入与卸载。恢复上一品牌 ID，跨装载方式迁移时恢复上一入口和依赖锁 |

入口图是静态证据。条件加载、构建插件、动态别名以及生命周期中的真实挂载需要浏览器验证。扫描遇到文件上限、解析失败或其他工程边界时不能宣称完整覆盖。工具不自动改动平台、登录接口、私有组件库或业务目录。
