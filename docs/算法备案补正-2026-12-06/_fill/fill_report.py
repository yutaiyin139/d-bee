# -*- coding: utf-8 -*-
"""按网信办驳回意见填写《算法安全自评估报告（生成合成类-服务提供者）》。

性能要点（实测：insert_paragraph_before≈0.28s/次，add_paragraph≈0.18s/次）：
- 模板 Normal 样式已自带「仿宋_GB2312/Times New Roman 16pt·两端对齐·
  首行缩进2字·1.5倍行距」，Heading 1/2/3 亦自带黑体/楷体/仿宋格式，
  故新段一律不刷字体，直接继承样式；
- 需加粗的行（【…】提示行与次级小标题）只设 run.bold，一次 patch；
- 正文重建用 doc.add_paragraph（追加至文末），保留表格后一个空段
  紧随表格（Word 规范：表格后须有段落），新段依次落在其后。

步骤：
1. 删除「填报说明」页的说明文字段（只删文本命中的段，保留全部空段——
   分节符可能挂在空段上，宁保守勿破坏分页）；
2. 按 cover2.md 填写封面表格 7 个值单元格（r2/r3/r4/r5/r6/r7/r9 的
   第 1 列，这些行 col1 为横向合并单元格）；
3. 删除封面表格之后的全部模板正文段（保留最后一个段清空作占位）；
4. 按 body.md 的 ===S|H1/H2/H3|标题=== 线性大纲用 add_paragraph 重建
   正文，章节编号已硬写进标题文字（二、服务情况／三、风险研判／
   四、风险防控情况），不依赖 list 自动编号。
中文正文全部在内容文件中，脚本仅含少量中文常量。
"""
import os
import re
import sys
import time

from tencent_docx import Document
from tencent_docx.shared import Pt

HERE = os.path.dirname(os.path.abspath(__file__))
DOC = os.path.normpath(os.path.join(HERE, "..", "算法安全自评估报告（生成合成类-服务提供者）-补正版V2.docx"))

CELL_CN = "仿宋_GB2312"
CELL_ASCII = "Times New Roman"
STYLE_MAP = {"H1": "Heading 1", "H2": "Heading 2", "H3": "Heading 3", "P": None}

# 填报说明页要删除的段（按文本前缀命中；空段一律不删）
DROP_PREFIXES = ("填报说明", "模板中", "自评估报告中部分内容", "请不要删除", "请删除当前")

# 正文中的次级小标题（如「（1）模态适用性说明」「一、算法打压机制」
# 「1. 第三方模型接入合规核验机制」），加粗以突出层级。
# 仅命中「短行 + 编号前缀」，已扫描确认不误伤正文（正文列举用「一是/二是」，
# 不带顿号；长段落超过字数上限）。
SUBHEAD_RE = re.compile(r"^(?:（\d+）|\d+\.\s|[一二三四五六七八九十]+、)")
SUBHEAD_MAX_LEN = 32


def parse(path):
    """body.md：返回 [(style, heading, [段落...]), ...]"""
    with open(path, encoding="utf-8") as f:
        txt = f.read()
    out = []
    cur = None
    for line in txt.split("\n"):
        m = re.match(r"^===S\|(H1|H2|H3|P)\|?(.*?)===\s*$", line.strip())
        if m:
            cur = [m.group(1), m.group(2).strip(), []]
            out.append(cur)
            continue
        if line.strip() == "===END===":
            break
        if cur is not None and line.strip():
            cur[2].append(line.rstrip())
    return out


def parse_keys(path):
    """cover2.md 为 ===KEY:name=== 格式，返回 {name: 多行文本}。"""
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


def set_bold(p):
    """正文段加粗（不刷字体，样式已继承 Normal 的仿宋16pt格式）。"""
    for r in p.runs:
        r.bold = True


def main():
    t_start = time.time()
    doc_path = sys.argv[1] if len(sys.argv) > 1 else DOC
    print("目标文档：", doc_path, flush=True)
    doc = Document(doc_path)
    items = list(doc.iter_inner_content())

    # ── 1. 定位封面表格 ────────────────────────────────────
    tbl = None
    tbl_at = None
    for i, o in enumerate(items):
        if type(o).__name__ == "Table" and len(o.rows) == 13:
            tbl, tbl_at = o, i
            break
    if tbl is None:
        print("未找到封面表格", file=sys.stderr)
        sys.exit(1)

    # ── 2. 删除「填报说明」页文字段（保留空段，防分节符丢失）──
    dropped = 0
    for o in items[:tbl_at]:
        if type(o).__name__ == "Paragraph":
            t = o.text.strip()
            if t and any(t.startswith(p) for p in DROP_PREFIXES):
                o.delete()
                dropped += 1
    print("已删除填报说明段：%d  (t=%.0fs)" % (dropped, time.time() - t_start), flush=True)

    # ── 3. 填写封面表格 ────────────────────────────────────
    cover = parse_keys(os.path.join(HERE, "cover2.md"))
    need = ("field_area", "field_scene", "field_online", "field_time",
            "field_intro", "field_filing_type", "field_desc")
    for k in need:
        if k not in cover:
            print("cover2.md 缺少键：", k, file=sys.stderr)
            sys.exit(1)

    def set_cell(row, col, value, size=12):
        c = tbl.cell(row, col)
        c.text = value
        for p in c.paragraphs:
            for r in p.runs:
                r.font.name = CELL_ASCII
                r.font.east_asia_name = CELL_CN
                r.font.size = Pt(size)

    set_cell(2, 1, cover["field_area"])
    set_cell(3, 1, cover["field_scene"])
    set_cell(4, 1, cover["field_online"])
    set_cell(5, 1, cover["field_time"])
    set_cell(6, 1, cover["field_intro"])
    set_cell(7, 1, cover["field_filing_type"])
    set_cell(9, 1, cover["field_desc"], size=11)
    print("封面表格已填写：r2/r3/r4/r5/r6/r7/r9  (t=%.0fs)" % (time.time() - t_start), flush=True)

    # ── 4. 删除表格之后的全部模板段，保留最后一个段（清空）──
    tail = [o for o in items[tbl_at + 1:] if type(o).__name__ == "Paragraph"]
    if not tail:
        print("表格后无段落", file=sys.stderr)
        sys.exit(1)
    keeper = tail[-1]
    n = 0
    for o in tail[:-1]:
        o.delete()
        n += 1
    keeper.text = ""
    print("已清除模板正文段：%d  (t=%.0fs)" % (n, time.time() - t_start), flush=True)

    # ── 5. 按大纲重建正文（add_paragraph 追加至文末）────────
    sections = parse(os.path.join(HERE, "body.md"))
    styles = set(s.name for s in doc.styles if s.name)
    emitted = {"H1": 0, "H2": 0, "H3": 0, "P": 0}
    total = sum(1 + len(paras) for _s, _h, paras in sections if True) + sum(1 for _s, h, _p in sections if h)
    done = 0
    for style, heading, paras in sections:
        if heading:
            st = STYLE_MAP[style]
            if st and st not in styles:
                print("  [警告] 样式不存在，降级为正文：", st, flush=True)
                st = None
            doc.add_paragraph(heading, style=st)
            emitted[style] += 1
        for line in paras:
            s = line.strip()
            p = doc.add_paragraph(s)
            if s.startswith("【") or (len(s) <= SUBHEAD_MAX_LEN and SUBHEAD_RE.match(s)):
                set_bold(p)
            emitted["P"] += 1
        done += 1
        if done % 8 == 0:
            print("  进度 %d/%d 节  (t=%.0fs)" % (done, len(sections), time.time() - t_start), flush=True)

    doc.save()
    print("完成：H1=%d H2=%d H3=%d 正文段=%d  总耗时=%.0fs"
          % (emitted["H1"], emitted["H2"], emitted["H3"], emitted["P"], time.time() - t_start))


if __name__ == "__main__":
    main()
