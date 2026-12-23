# -*- coding: utf-8 -*-
"""把真实截图插入《软件说明书》，替换 37 个「［图 NN 位置］」占位框。

用户操作：
  1. 按《界面截图拍摄脚本》拍好 37 张，命名 fig01.png … fig37.png
  2. 全部放入 docs/软著材料/图/
  3. 运行本脚本

脚本行为：
  - 逐段扫描说明书，命中「［图 NN 位置］开头的段落」时，删除该段的虚线边框，
    清空其文字，改为插入对应 PNG，并按图片原始比例缩放到版心以内；
  - 图题段落（「图 NN　名称功能界面」）原样保留，编号不变；
  - 缺图的占位框保持原样并汇总提示，不中断整体替换；
  - 输出另存为新文件（不覆盖文字版），便于两者并存。

用法：
    python tools/insert-manual-figures.py
    python tools/insert-manual-figures.py --img-dir docs/软著材料/图 --out 某某.docx
"""

from __future__ import annotations

import argparse
import os
import re

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Cm

MAX_W_CM = 7.0      # 单张截图最大宽度（版心 16.2cm，居中留白）
MAX_H_CM = 14.0     # 单张截图最大高度：控制在 14cm 以内，使图题＋后续文字能同页排下，
                    # 37 张图合计不把总页数推过 60 页上限（2026-12-06 实测标定）
FALLBACK_RATIO = 9 / 19.5   # 读不到尺寸时按手机竖屏比例


def image_size(path: str) -> tuple[int, int]:
    try:
        from PIL import Image
        with Image.open(path) as im:
            return im.size
    except Exception:
        return (1179, 2556)


def main() -> int:
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ap = argparse.ArgumentParser()
    ap.add_argument("--docx", default=os.path.join(
        root, "docs", "软著材料", "软件说明书-自律蜜蜂健康习惯追踪管理软件V1.0.1.docx"))
    ap.add_argument("--img-dir", default=os.path.join(root, "docs", "软著材料", "图"))
    ap.add_argument("--out", default="")
    args = ap.parse_args()

    if not os.path.exists(args.docx):
        print(f"!! 找不到说明书：{args.docx}")
        return 2
    if not os.path.isdir(args.img_dir):
        print(f"!! 找不到图目录：{args.img_dir}\n   请先创建并把 fig01.png…fig37.png 放进去")
        return 2

    out = args.out or args.docx.replace(".docx", "-含截图.docx")

    doc = Document(args.docx)
    slots: list[int] = []
    replaced: list[int] = []
    missing: list[int] = []

    for p in doc.paragraphs:
        text = p.text.strip()
        m = re.match(r"^［图\s*(\d{2})\s*位置］", text)
        if not m:
            continue
        no = int(m.group(1))
        slots.append(no)

        path = ""
        for ext in (".png", ".PNG", ".jpg", ".jpeg"):
            cand = os.path.join(args.img_dir, f"fig{no:02d}{ext}")
            if os.path.exists(cand):
                path = cand
                break
        if not path:
            missing.append(no)
            continue

        # 去掉虚线边框，避免图片被框住
        ppr = p._p.pPr
        if ppr is not None:
            for bdr in ppr.findall(qn("w:pBdr")):
                ppr.remove(bdr)

        w_px, h_px = image_size(path)
        ratio = h_px / w_px if w_px else FALLBACK_RATIO
        width_cm = min(MAX_W_CM, MAX_H_CM / ratio)

        p.clear()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        pf = p.paragraph_format
        from docx.shared import Pt
        pf.space_before = Pt(6)
        pf.space_after = Pt(2)
        p.add_run().add_picture(path, width=Cm(round(width_cm, 2)))
        replaced.append(no)

    doc.save(out)

    print(f"说明书：{os.path.basename(args.docx)}")
    print(f"图目录：{args.img_dir}")
    print(f"占位框共 {len(slots)} 个 → 已替换 {len(replaced)} 个，缺图 {len(missing)} 个")
    if missing:
        print("缺图图号：" + "、".join(f"{n:02d}" for n in missing))
        print("  → 这些位置仍保留占位框，补齐后可重跑（会基于原始文字版重新生成，不会重复插入）")
    print(f"输出：{out}")
    print("  ⚠️ 下一步请用 Word 打开检查：①图片是否完整不跨页 ②图题与图片是否相邻 "
          "③总页数是否超过 60（超过须取前 30 页＋后 30 页）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
