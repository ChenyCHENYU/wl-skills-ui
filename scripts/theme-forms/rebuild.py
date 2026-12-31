"""Generate editable UI forms in a separate directory using trusted source files."""
import argparse
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
from zipfile import ZipFile

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
NODE = os.getenv("NODE", "node")
parser = argparse.ArgumentParser(description="离线重建 UI 主题填写模板")
mode = parser.add_mutually_exclusive_group()
mode.add_argument("--check", action="store_true", help="仅检查已有模板及编译环境")
mode.add_argument("--capture", action="store_true", help="重新拍摄浏览器截图")
parser.add_argument("--out", type=Path, default=Path("theme-forms-out"), help="空白输出目录")
args = parser.parse_args()
root = Path(os.environ.get("WL_UI_ROOT", HERE.parent.parent)).expanduser().resolve()
os.environ["WL_UI_ROOT"] = str(root)
source = root / "assets/theme-forms"
if not (root / "dist/themes/base.json").is_file() or not (root / "scripts/design-system/base.json").is_file():
    parser.error("缺少标准版源码或构建结果，请检查 WL_UI_ROOT。")

from docx import Document
from sections import quick, pages, appendix, ed, ro

overviews = {"theme-base.png", "theme-walsin.png"}
names = overviews | {g["image"] + ".png" for p in pages for g in p["groups"]}

def node(script, *paths, cwd=None):
    subprocess.run([NODE, HERE / script, *paths], cwd=cwd, check=True)

def check_forms(folder):
    files = [folder / "base.docx", folder / "base.xlsx"]
    node("check.mjs", *files)
    for path in files:
        with ZipFile(path) as z:
            count = sum("/media/" in n and n.endswith(".png") for n in z.namelist())
            if count != len(names):
                raise ValueError(f"{path.name} 图例数量不符，实际 {count}，预期 {len(names)}")
    print(f"{len(ed)} 项主参数，{len(ro)} 项核对值，每份 {len(names)} 张图例。")

def images_from_master():
    # Use the semantic image name stored by python-docx. Never extract arbitrary ZIP paths.
    doc = Document(source / "base.docx")
    pictures = {}
    for shape in doc.inline_shapes:
        pic = shape._inline.graphic.graphicData.pic
        name = pic.nvPicPr.cNvPr.name
        if name not in names or name in pictures:
            raise ValueError(f"图例标识异常 {name}，请核对原版或重新截图。")
        data = doc.part.related_parts[pic.blipFill.blip.embed].blob
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError(f"图例不是 PNG 文件 {name}")
        pictures[name] = data
    if set(pictures) != names:
        raise ValueError(f"缺少图例 {names - set(pictures)}")
    return pictures

def dump(folder, name, value):
    (folder / name).write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")

def main():
    # Confirm authoring dependencies without launching a browser or producing documents.
    compile((HERE / "word.py").read_bytes(), "word.py", "exec")
    for script in ("excel.mjs", "samples.cjs"):
        subprocess.run([NODE, "--check", HERE / script], check=True)
    if not args.capture:
        check_forms(source)
        pictures = images_from_master()
        if args.check:
            print("已确认可以复用全部具名 PNG。未构建、未启动浏览器。")
            return

    subprocess.run([NODE, "-e", "require.resolve('@oai/artifact-tool')"], cwd=HERE, check=True)
    target = args.out.resolve()
    if target.is_relative_to(root):
        parser.error("请将 --out 设在 UI 包源码目录以外。")
    target.mkdir(parents=True, exist_ok=True)
    if any(target.iterdir()):
        parser.error("输出目录已有文件，请另选空白目录。")
    dump(target, "sections.json", {"quick": quick, "pages": pages, "appendix": appendix})
    if args.capture:
        node("samples.cjs", cwd=target)
        for name in overviews:
            shutil.copyfile(root / "docs/images" / name, target / name)
    else:
        sizes = {}
        for name, data in pictures.items():
            (target / name).write_bytes(data)
            sizes[Path(name).stem] = struct.unpack(">II", data[16:24])
        dump(target, "shots.json", sizes)

    subprocess.run([sys.executable, "-B", HERE / "word.py"], cwd=target, check=True)
    node("excel.mjs", cwd=target)
    check_forms(target)
    print("生成完成，请核对图文后手动接收", target)

if __name__ == "__main__":
    main()
