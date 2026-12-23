# -*- coding: utf-8 -*-
"""生成《软著补正提交操作单》：一次成稿对照表 + 仍需手填项 + 提交顺序。"""
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

SOFTWARE = "自律蜜蜂健康习惯追踪管理软件"
VERSION = "V1.0.1"
CN_BODY = "宋体"
CN_TITLE = "黑体"
ASCII_FONT = "Calibri"

def _font(run, cn=CN_BODY, ascii_font=ASCII_FONT, size=11, bold=False, color=None):
    run.font.name = ascii_font
    run.font.size = Pt(size)
    run.font.bold = bold
    run._element.rPr.rFonts.set(qn("w:eastAsia"), cn)
    if color:
        run.font.color.rgb = RGBColor(*color)

def para(doc, text="", size=11, bold=False, color=None, align=None, space_after=6):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.line_spacing = 1.3
    if align:
        p.alignment = align
    _font(p.add_run(text), size=size, bold=bold, color=color)
    return p

def h1(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(8)
    _font(p.add_run(text), cn=CN_TITLE, size=14, bold=True)
    return p

def h2(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.space_after = Pt(5)
    _font(p.add_run(text), cn=CN_TITLE, size=12, bold=True)
    return p

def table(doc, headers, rows, widths):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(headers):
        c = t.rows[0].cells[i]
        c.width = Cm(widths[i])
        c.text = ""
        _font(c.paragraphs[0].add_run(h), cn=CN_TITLE, size=10, bold=True)
    for row in rows:
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cells[i].width = Cm(widths[i])
            cells[i].text = ""
            _font(cells[i].paragraphs[0].add_run(str(v)), size=9.5)
    # 显式 tblGrid（防 Word 均分）
    tbl = t._tbl
    grid = tbl.find(qn("w:tblGrid"))
    if grid is None:
        grid = OxmlElement("w:tblGrid")
        tbl.insert(0, grid)
    for g in list(grid):
        grid.remove(g)
    for w in widths:
        gc = OxmlElement("w:gridCol")
        gc.set(qn("w:w"), str(int(w * 567)))
        grid.append(gc)
    return t

def setup(doc):
    s = doc.sections[0]
    s.top_margin = s.bottom_margin = Cm(2.2)
    s.left_margin = s.right_margin = Cm(2.5)
    st = doc.styles["Normal"]
    st.font.name = ASCII_FONT
    st.font.size = Pt(11)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), CN_BODY)

def build():
    doc = Document()
    setup(doc)
    # 封面标题
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(4)
    _font(p.add_run("软件著作权补正 · 提交操作单"), cn=CN_TITLE, size=18, bold=True)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(14)
    _font(p.add_run(f"{SOFTWARE} {VERSION}　|　补正材料 Web 真实环境成稿　|　2026-12-06"), size=10.5)

    para(doc, "本单说明本次补正材料的成稿状态、提交前仍需人工补填的少量字段、以及上传顺序。"
              "除下列「仍需手填」项外，其余内容已按补正要求一次成稿，可直接使用。", size=10.5)

    h1(doc, "一、成稿状态总览（5 类材料）")
    table(doc,
          ["#", "材料", "文件（docs/软著材料/）", "格式", "状态"],
          [
              ("1", "文档鉴别材料（说明书·图文）", "软件说明书-…-含截图.doc / .docx / .pdf", "doc/pdf", "✅ 已含 37 张真实截图，53 页，页眉版本号一致"),
              ("2", "源程序鉴别材料", "源程序鉴别材料-….doc / .docx / .pdf", "doc/pdf", "✅ 60 页×50 行，46,394 行口径"),
              ("3", "全功能界面截图（原图）", "图/fig01.png … fig37.png + manifest.json", "PNG", "✅ 37 张，786×1704，Web 真实账号"),
              ("4", "补正材料说明", "软著补正材料说明-….doc / .docx / .pdf", "doc/pdf", "✅ 22 页，10 项判据逐条对应"),
              ("5", "申请表（更正后）+ 签章页", "申请表填报信息-….doc（底稿）", "doc", "🟠 底稿已备，须在版权中心系统更正后重打签章页"),
          ],
          [0.8, 4.2, 5.6, 1.8, 3.6])

    h1(doc, "二、提交前仍需人工补填的 4 项（少量，其余已成稿）")
    table(doc,
          ["#", "待补项", "怎么填", "为何必须手填"],
          [
              ("1", "补正通知书受理编号 / 日期", "在补正说明封面与首页对应空位，填入通知书上的编号与发出日期", "每案唯一，系统生成，不可预填"),
              ("2", "签章页亲笔签名 + 公章", "打印申请表确认签章页，法定代表人签字、加盖公司公章，扫描为 PDF", "须与营业执照主体逐字一致，不可电子签替代"),
              ("3", "诚信说明手写抄录", "按签章页提示，由法定代表人亲笔抄写承诺文字", "2026 收紧项，印刷无效"),
              ("4", "申请表两栏更正", "主要功能补至 19 项、源程序量改 46,394 行——须先电话确认补正能否同步改申请表", "决定走「补正」还是「撤回重报」，周期差 30–60 工作日"),
          ],
          [0.8, 3.6, 6.4, 5.2])

    h1(doc, "三、一次成稿已覆盖的补正判据（对照检查用）")
    table(doc,
          ["补正要求", "成稿落点", "自查结论"],
          [
              ("图文结合介绍全部功能", "说明书 19 项功能各一节，五段式（定位/构成/规则/步骤/结果）", "✅ 全覆盖"),
              ("全部功能对应截图", "37 张图，图号与正文引用一一对应，无跳号", "✅ 全覆盖"),
              ("截图真实", "Web 生产环境真实账号，连续 7 日真实录入数据", "✅ 无模拟数据"),
              ("截图完整", "单屏完整界面，含标题栏、功能入口、页脚备案", "✅ 不裁切不隐藏"),
              ("截图清晰", "786×1704 PNG 无损，文字数值可读", "✅ 达标"),
              ("操作连贯全面", "每功能 3–5 步可复现操作链", "✅ 连贯"),
              ("与主要功能相符", "申请表 19 项 = 说明书 19 节 = 截图覆盖功能", "🟠 待申请表同步更正"),
              ("与技术特点相符", "说明书第三章逐项落到界面/代码证据", "✅ 6 项均落点"),
              ("与源程序量相符", "说明书/源程序材料均记 46,394 行", "🟠 待申请表同步更正"),
              ("文档格式规范", "页眉全称+版本号、右上角页码、前连续 30 页", "✅ 合规"),
          ],
          [4.0, 8.4, 3.6])

    h1(doc, "四、提交顺序（照此执行）")
    for i, s in enumerate([
        "电话确认：补正可否同时修改申请表主要功能与源程序量（010-61090099）——决定后续走哪条路。",
        "若可改：在版权中心系统更正申请表两栏 → 在线打印新签章页 → 手签+盖章+抄承诺 → 扫描 PDF。",
        "上传四份 PDF 成稿：①含截图说明书 ②源程序鉴别材料 ③补正材料说明 ④签章页扫描件。",
        "截图原图 fig01–fig37 打包 ZIP，按系统是否提供额外附件入口决定随附或备用。",
        "提交后记录回执，30 日内留意审核意见；过审后按通知领取登记证书。",
    ], 1):
        para(doc, f"{i}. {s}", size=10.5)

    h1(doc, "五、两套截图的用途隔离（切勿混用）")
    para(doc, "本次软著提交的是 docs/软著材料/图/ 下的 37 张 Web 真实截图。"
              "deploy/screenshots/store/ 下此前生成的 iPhone/iPad 商店图，是为 Apple App Store 准备的："
              "含模拟数据、刻意隐藏第三方支付入口，只适用于商店页，绝不可用于软著补正。"
              "两套图文件名、目录、用途均不同，提交前核对上传的是软著目录。", size=10.5, color=(0xA0, 0x30, 0x30))

    return doc

def main():
    import os
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.join(root, "docs", "软著材料", f"补正提交操作单-自律蜜蜂健康习惯追踪管理软件{VERSION}.docx")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    build().save(out)
    print("OK", out, os.path.getsize(out))

if __name__ == "__main__":
    main()
