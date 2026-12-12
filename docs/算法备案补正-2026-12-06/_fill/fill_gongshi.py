# -*- coding: utf-8 -*-
"""按官方模板填写《公示算法机制机理内容》6 行表格。

模板结构：标题段 + 6 行 2 列表格（col0 标签／col1 值），标签列为
算法名称／算法基本原理／算法运行机制／算法应用场景／算法目的意图／
算法公示情况（选填）。内容与《算法安全自评估报告》口径逐字一致
（对应审核意见第 2 项：算法领域须与应用领域、使用场景一致）。

值列逐自然段构建（每段独立，含段间距），统一刷为仿宋_GB2312/
Times New Roman 12pt、两端对齐、1.5 倍行距、首行缩进 2 字；以【开头
的段加粗（待补提示）。标签列保持模板原样不动。
中文正文全部在 gongshi.md 中。
"""
import os
import re
import sys
import time

from tencent_docx import Document
from tencent_docx.shared import Pt
from tencent_docx.enum.text import WD_ALIGN_PARAGRAPH

HERE = os.path.dirname(os.path.abspath(__file__))
DOC = os.path.normpath(os.path.join(HERE, "..", "公示算法机制机理内容-补正版V2.docx"))

VAL_CN = "仿宋_GB2312"
VAL_ASCII = "Times New Roman"
VAL_SIZE = 12

# 6 行表格 col1 依次对应的 gongshi.md 键
ROW_KEYS = ["name", "principle", "mechanism", "scene", "purpose", "publicity"]


def parse_keys(path):
    with open(path, encoding="utf-8") as f:
        txt = f.read()
    out = {}
    cur = None
    buf = []
    for line in txt.split("\n"):
        m = re.match(r"^===KEY:(\w+)===\s*$", line.strip())
        if m:
            if cur is not None:
                out[cur] = "\n".join(buf).strip("\n")
            cur = m.group(1)
            buf = []
            continue
        if line.strip() == "===END===":
            break
        if cur is not None:
            buf.append(line.rstrip())
    if cur is not None:
        out[cur] = "\n".join(buf).strip("\n")
    return out


def fmt_para(p, bold=False):
    p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    p.paragraph_format.first_line_indent = Pt(VAL_SIZE * 2)
    p.paragraph_format.line_spacing = 1.5
    for r in p.runs:
        r.font.name = VAL_ASCII
        r.font.east_asia_name = VAL_CN
        r.font.size = Pt(VAL_SIZE)
        if bold:
            r.font.bold = True


def fill_cell(cell, value):
    """清空单元格后按自然段逐段写入并刷格式。"""
    segs = [s.strip() for s in value.split("\n") if s.strip()]
    if not segs:
        return
    cell.text = ""  # 清空，保留一个空段
    paras = cell.paragraphs
    first = paras[0]
    first.text = segs[0]
    fmt_para(first, bold=segs[0].startswith("【"))
    for s in segs[1:]:
        p = cell.add_paragraph(s)
        fmt_para(p, bold=s.startswith("【"))


def main():
    t0 = time.time()
    doc_path = sys.argv[1] if len(sys.argv) > 1 else DOC
    print("目标文档：", doc_path, flush=True)
    doc = Document(doc_path)

    data = parse_keys(os.path.join(HERE, "gongshi.md"))
    for k in ROW_KEYS:
        if k not in data:
            print("gongshi.md 缺少键：", k, file=sys.stderr)
            sys.exit(1)

    tbl = None
    for o in doc.iter_inner_content():
        if type(o).__name__ == "Table" and len(o.rows) == 6 and len(o.columns) == 2:
            tbl = o
            break
    if tbl is None:
        print("未找到 6x2 公示表格", file=sys.stderr)
        sys.exit(1)

    # 校验标签列，确保行序与预期一致
    expect_labels = ["算法名称", "算法基本原理", "算法运行机制",
                     "算法应用场景", "算法目的意图", "算法公示情况"]
    for ri in range(6):
        lab = tbl.cell(ri, 0).text.strip()
        if not lab.startswith(expect_labels[ri]):
            print("  [警告] r%d 标签列=%r，预期以 %r 开头" % (ri, lab, expect_labels[ri]), flush=True)

    for ri, key in enumerate(ROW_KEYS):
        fill_cell(tbl.cell(ri, 1), data[key])
        print("  已填 r%d (%s)  (t=%.0fs)" % (ri, key, time.time() - t0), flush=True)

    doc.save()
    print("完成，总耗时=%.0fs" % (time.time() - t0))


if __name__ == "__main__":
    main()
