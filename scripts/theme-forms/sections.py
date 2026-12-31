"""一份字段清单同时支持客户填写、技术对照和两种文档。"""
import json
import os
from pathlib import Path

base = Path(os.environ["WL_UI_ROOT"])
def read(path):
    return json.loads((base / path).read_text(encoding="utf-8"))

fields = read("standards/theme-form.json")
standard = read("dist/themes/base.json")
walsin = read("dist/themes/walsin.json")
definitions = fields["fields"]
tokens = [key[5:] for key in standard if key.startswith("--wl-")]

def display(key, value):
    if key == "font-family-sans":
        return "系统字体"
    if key.startswith("shadow"):
        return "默认"
    return value

def entry(key):
    name, advice, *bounds = definitions[key]
    if bounds:
        advice = f"{bounds[0]}–{bounds[1]}  {advice}"
    return [key, name, display(key, standard["--wl-" + key]), display(key, walsin["--wl-" + key]), advice]

quick = [entry(k) for k in fields["quick"]]

def group(image, title, keys):
    return dict(image=image, title=title, rows=[entry(key) for key in keys.split()])

def page(title, help_text, check, *groups):
    return dict(title=title, help=help_text, check=check, groups=list(groups))

pages = [
    page("页面布局与导航", "左侧菜单太窄或内容太挤时再调整。尺寸填数字，单位为像素。", "检查长菜单名是否完整，缩窄窗口后能否操作。",
        group("nav", "侧栏和菜单", "sidebar-bg sidebar-bg-active sidebar-width menu-item-font-size menu-item-height"),
        group("panel", "卡片和页面", "surface-page surface-panel panel-radius"),
        group("pad", "内容与边界", "padding padding-large padding-small")),
    page("状态色与文字", "状态色建议保留。确需调整时填写六位颜色代码，如 #16685a。", "按钮可辨识，成功和失败都有文字说明。表头、数据均居中。",
        group("status", "成功、提醒与风险", "color-success color-warning color-danger"),
        group("text", "标题与输入提示", "text-primary text-regular text-secondary text-placeholder text-disabled"),
        group("fill", "表头与列表", "fill-color fill-color-light fill-color-lighter fill-color-dark fill-color-darker fill-color-blank")),
    page("字体与粗细", "通常保留系统字体。字号填数字，粗细填整百数，数值越大越粗。", "重点数字、标题和正文层次清楚，常用电脑上没有缺字。",
        group("type", "标题与正文", "font-family-sans font-size-extra-large font-size-large font-size-medium font-size-small font-size-extra-small"),
        group("weight", "文字粗细", "font-weight-primary font-weight-light font-weight-regular font-weight-medium font-weight-semi")),
    page("文字行高与控件", "各档文字行高建议保留，只有现有组件已区分档位才分别调整。", "多行文字不被遮挡，按钮排列整齐。",
        group("line", "多行文字", " ".join("line-height-" + str(i) for i in range(1,10))),
        group("size", "按钮大小", "component-size-small component-size-default component-size-large"),
        group("radius", "控件形状", "border-radius-small border-radius-round")),
    page("查询与翻页", "输入框、分类、表头和列表行高在首页调整。这里仅细调间距和字号。", "确认较长标签和报错信息可见，切换分类、翻页时看得清选中项。",
        group("form", "查询工具栏", "form-font-size form-gap form-label-gap toolbar-gap"),
        group("tree", "分类选择", "tree-radius"),
        group("table", "表格与翻页", "pagination-font-size jh-pagination-height")),
    page("边线与浮层", "建议保留。只有需要对齐已有设计规范时，才由设计人员调整。", "打开弹窗核对遮罩与层级，关闭后列表仍可操作。",
        group("border", "控件边线", "border-color border-color-light border-color-lighter border-color-extra-light border-color-dark border-color-darker"),
        group("shade", "弹窗遮罩", "mask-color mask-color-extra-light"),
        group("shadow", "阴影层级", "shadow shadow-light shadow-lighter shadow-dark"))
]
ed = [r[0] for r in quick] + [r[0] for p in pages for g in p["groups"] for r in g["rows"]]
ro = [k for k in tokens if k not in ed]
if len(set(ed)) != len(ed) or set(ed) != set(definitions) or len(ro) != 82:
    raise ValueError("参数重复或遗漏，请核对主题定义")
appendix = []
def add(title, rows):
    appendix.append(dict(title=title, rows=[[k, label, standard["--wl-"+k], walsin["--wl-"+k]] for k,label in rows]))

add("常用项目", [row[:2] for row in quick])
for p in pages:
    add(p["title"], [row[:2] for g in p["groups"] for row in g["rows"]])
add("固定比例", [("border-radius-circle", "正圆比例")])
for key, label in [("primary","主色"), ("success","成功色"), ("warning","提醒色"), ("danger","危险色"), ("error","错误色"), ("info","信息色")]:
    names = [("color-"+key, label+"基准")] if key in ("error","info") else []
    for tone, desc, n in [("light","浅",9), ("dark","深",4)]:
        names.extend((f"color-{key}-{tone}-{i}",f"{label} {desc}{i}") for i in range(1,n+1))
    if key == "primary":
        names.append(("color-primary-rgb","主色 RGB"))
    add(label, names)
if sorted(row[0] for g in appendix for row in g["rows"]) != sorted(tokens):
    raise ValueError("技术附录参数不完整")
