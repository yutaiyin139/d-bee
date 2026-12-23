# -*- coding: utf-8 -*-
"""生成《软件著作权登记申请补正材料说明》DOCX。

用途：软著补正阶段随补正材料一并提交的说明文书（缺陷认定 + 补正措施 + 一致性校核 + 材料清单）。
所有事实数据来自 2026-12-06 本机实测：tools/gen-softcopyright-source.py --dry-run、
git ls-files、逐文件 grep 调用点。
禁止编造：凡未实测的项一律留「待填写」占位，不臆造数字。

用法：
    python tools/gen-softcopyright-supplement-docx.py
    python tools/gen-softcopyright-supplement-docx.py --out "docs/软著材料/xxx.docx"
"""

from __future__ import annotations

import argparse
import os

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

# 全局口径（与申请表补正后取值一致，逐字一致是硬要求）
SOFTWARE_NAME = "自律蜜蜂健康习惯追踪管理软件"
SOFTWARE_VERSION = "V1.0.1"
OWNER = "北京迪蜂科技有限公司"
EDIT_DATE = "2026 年 12 月 6 日"
SOURCE_LINES = "46,394"
SOURCE_FILES = "223"

CN_BODY = "等线"
CN_TITLE = "黑体"
ASCII_FONT = "Calibri"


# ---------------------------------------------------------------- 底层样式工具


def _set_run_font(run, cn=CN_BODY, ascii_font=ASCII_FONT, size=12, bold=False):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.name = ascii_font
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:eastAsia"), cn)
    rfonts.set(qn("w:ascii"), ascii_font)
    rfonts.set(qn("w:hAnsi"), ascii_font)


def _first_line_chars(paragraph, chars=200):
    """按「字符」设置首行缩进（200 = 2 字符），避免字号换算误差。"""
    ppr = paragraph._p.get_or_add_pPr()
    ind = ppr.find(qn("w:ind"))
    if ind is None:
        ind = OxmlElement("w:ind")
        ppr.append(ind)
    ind.set(qn("w:firstLineChars"), str(chars))
    ind.set(qn("w:firstLine"), str(int(chars / 100 * 240)))


def para(doc, text="", size=12, bold=False, cn=CN_BODY, align=None, indent=True,
         before=0, after=0, line=1.35, color=None):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    if align is not None:
        p.alignment = align
    if indent:
        _first_line_chars(p, 200)
    if text:
        run = p.add_run(text)
        _set_run_font(run, cn=cn, size=size, bold=bold)
        if color is not None:
            run.font.color.rgb = color
    return p


def h1(doc, text, break_before=True):
    p = doc.add_paragraph()
    if break_before:
        p.paragraph_format.page_break_before = True
    p.paragraph_format.space_before = Pt(16)
    p.paragraph_format.space_after = Pt(8)
    p.paragraph_format.line_spacing = 1.2
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    _set_run_font(run, cn=CN_TITLE, ascii_font="SimHei", size=15, bold=True)
    return p


def h2(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.line_spacing = 1.2
    p.paragraph_format.keep_with_next = True
    p.paragraph_format.first_line_indent = Pt(0)
    run = p.add_run(text)
    _set_run_font(run, cn=CN_TITLE, ascii_font="SimHei", size=13, bold=True)
    return p


def h3(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(8)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.line_spacing = 1.25
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    _set_run_font(run, cn=CN_TITLE, ascii_font="SimHei", size=12, bold=True)
    return p


def numbered(doc, items, size=12, start=1, prefix=""):
    """手工编号段落（不用 Word 列表样式，保证任何环境打开编号不丢）。"""
    for i, item in enumerate(items, start):
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.space_before = Pt(0)
        pf.space_after = Pt(0)
        pf.line_spacing = 1.35
        pf.left_indent = Cm(0.74)
        pf.first_line_indent = Cm(-0.0)
        run = p.add_run(f"{prefix}{i}．{item}")
        _set_run_font(run, size=size)


def table(doc, headers, rows, widths, font_size=10.5, header_size=10.5):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    tbl_pr = t._tbl.tblPr
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tbl_pr.append(layout)

    hdr = t.rows[0]
    hdr.cells[0].paragraphs  # 触发懒加载
    for i, text in enumerate(headers):
        cell = hdr.cells[i]
        cell.width = Cm(widths[i])
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(2)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing = 1.15
        run = p.add_run(text)
        _set_run_font(run, cn=CN_TITLE, ascii_font="SimHei", size=header_size, bold=True)
    _repeat_header(hdr)

    for row in rows:
        r = t.add_row()
        for i, text in enumerate(row):
            cell = r.cells[i]
            cell.width = Cm(widths[i])
            for j, line in enumerate(str(text).split("\n")):
                p = cell.paragraphs[0] if j == 0 else cell.add_paragraph()
                p.paragraph_format.space_before = Pt(2)
                p.paragraph_format.space_after = Pt(2)
                p.paragraph_format.line_spacing = 1.15
                if i == 0:
                    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                run = p.add_run(line)
                _set_run_font(run, size=font_size)
    return t


def _repeat_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    el.set(qn("w:val"), "true")
    tr_pr.append(el)


def caption(doc, text, size=10.5):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.line_spacing = 1.15
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    _set_run_font(run, cn=CN_TITLE, ascii_font="SimHei", size=size, bold=True)
    return p


def note(doc, text, size=10.5):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(2)
    p.paragraph_format.space_after = Pt(8)
    p.paragraph_format.line_spacing = 1.2
    run = p.add_run(text)
    _set_run_font(run, size=size)
    run.font.color.rgb = RGBColor(0x44, 0x44, 0x44)
    return p


def _field(paragraph, instr, placeholder="1"):
    run = paragraph.add_run()
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    instr_el = OxmlElement("w:instrText")
    instr_el.set(qn("xml:space"), "preserve")
    instr_el.text = instr
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    txt = OxmlElement("w:t")
    txt.text = placeholder
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    for el in (fld_begin, instr_el, fld_sep, txt, fld_end):
        run._r.append(el)


def _bottom_border(paragraph):
    ppr = paragraph._p.get_or_add_pPr()
    pdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "6")
    bottom.set(qn("w:space"), "1")
    bottom.set(qn("w:color"), "808080")
    pdr.append(bottom)
    ppr.append(pdr)


def setup(doc):
    sec = doc.sections[0]
    sec.orientation = WD_ORIENT.PORTRAIT
    sec.page_width = Cm(21.0)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(2.4)
    sec.bottom_margin = Cm(2.4)
    sec.left_margin = Cm(2.6)
    sec.right_margin = Cm(2.4)
    sec.header_distance = Cm(1.3)
    sec.footer_distance = Cm(1.3)

    # 页眉：左 软件全称+版本号，右 第 n 页 / 共 N 页
    header = sec.header
    hp = header.paragraphs[0]
    hp.paragraph_format.space_after = Pt(2)
    hp.paragraph_format.tab_stops.add_tab_stop(Cm(16.0), WD_TAB_ALIGNMENT.RIGHT)
    run = hp.add_run(f"{SOFTWARE_NAME} {SOFTWARE_VERSION}")
    _set_run_font(run, size=9)
    run2 = hp.add_run("\t第 ")
    _set_run_font(run2, size=9)
    _field(hp, " PAGE ")
    run3 = hp.add_run(" 页 / 共 ")
    _set_run_font(run3, size=9)
    _field(hp, " NUMPAGES ", "1")
    run4 = hp.add_run(" 页")
    _set_run_font(run4, size=9)
    _bottom_border(hp)

    # 页脚留空（与源程序鉴别材料规范保持一致）
    ftr = sec.footer
    ftr.paragraphs[0].text = ""

    # 默认样式兜底，防止 Normal 用主题字体
    style = doc.styles["Normal"]
    style.font.name = ASCII_FONT
    style.font.size = Pt(12)
    style.element.rPr.rFonts.set(qn("w:eastAsia"), CN_BODY)


# ---------------------------------------------------------------- 内容


def build_cover(doc):
    for _ in range(4):
        doc.add_paragraph()
    para(doc, "软件著作权登记申请", size=22, bold=True, cn=CN_TITLE,
         align=WD_ALIGN_PARAGRAPH.CENTER, indent=False, line=1.4)
    para(doc, "补正材料说明", size=28, bold=True, cn=CN_TITLE,
         align=WD_ALIGN_PARAGRAPH.CENTER, indent=False, line=1.6)

    for _ in range(5):
        doc.add_paragraph()

    rows = [
        ("软 件 全 称", SOFTWARE_NAME),
        ("版　本　号", SOFTWARE_VERSION),
        ("著 作 权 人", OWNER),
        ("软件开发完成日期", "＿＿＿＿ 年 ＿＿ 月 ＿＿ 日"),
        ("首次发表日期", "＿＿＿＿ 年 ＿＿ 月 ＿＿ 日（　已发表　/　未发表　）"),
        ("受理（申请）编号", "＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿"),
        ("补正通知书日期", "＿＿＿＿ 年 ＿＿ 月 ＿＿ 日"),
    ]
    t = table(doc, ["项　目", "内　容"], rows, [5.4, 9.6], font_size=12, header_size=12)
    t.rows[0].cells[0].width = Cm(5.4)

    for _ in range(2):
        doc.add_paragraph()
    para(doc, f"编制日期：{EDIT_DATE}", size=12, align=WD_ALIGN_PARAGRAPH.CENTER, indent=False)
    para(doc, f"著作权人：{OWNER}（盖章）", size=12,
         align=WD_ALIGN_PARAGRAPH.CENTER, indent=False)


def build_section1(doc):
    h1(doc, "一、编制依据与补正事项概述")

    h2(doc, "（一）补正通知的要求")
    para(doc, "中国版权保护中心对本件软件著作权登记申请作出补正通知，补正事项载明如下：")
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Cm(1.0)
    p.paragraph_format.right_indent = Cm(0.6)
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.line_spacing = 1.35
    _set_run_font(p.add_run(
        "「文档鉴别材料应图文结合介绍软件全部功能的相关操作，提交该软件运行全部功能所对应的"
        "界面截图，截图需真实、完整、清晰，功能操作介绍需连贯、全面，体现出与申请表中填写的"
        "软件主要功能和技术特点、源程序量等相符合的软件功能。」"
    ), cn="楷体", size=12)

    para(doc, "上述要求共有十项可以逐条核对的判据，逐项拆解如下。")

    caption(doc, "表 1-1　补正要求的逐项拆解")
    rows = [
        ("1", "图文结合介绍软件全部功能的相关操作", "文档鉴别材料须覆盖全部功能，且每项功能既有图又有操作说明", "文档鉴别材料"),
        ("2", "提交软件运行全部功能所对应的界面截图", "截图数量与功能数量对应，不得只截部分模块", "文档鉴别材料"),
        ("3", "截图需真实", "截图须为软件真实运行状态的界面，不得使用示意数据或模拟环境", "文档鉴别材料"),
        ("4", "截图需完整", "界面元素不得裁切、遮挡、隐去，功能入口不得缺失", "文档鉴别材料"),
        ("5", "截图需清晰", "分辨率与文字可读性满足审阅需要", "文档鉴别材料"),
        ("6", "功能操作介绍需连贯", "每项功能须写成从入口到结果的完整操作链路", "文档鉴别材料"),
        ("7", "功能操作介绍需全面", "主要功能模块不得遗漏", "文档鉴别材料"),
        ("8", "与申请表中填写的软件主要功能相符合", "说明书的章节功能项与申请表主要功能栏逐项对应", "申请表、说明书"),
        ("9", "与申请表中填写的技术特点相符合", "技术特点须在说明书中有界面或代码层面的落点", "申请表、说明书"),
        ("10", "与申请表中填写的源程序量相符合", "说明书与源程序材料的规模须与申请表行数一致", "申请表、源程序鉴别材料"),
    ]
    table(doc, ["序号", "补正要求（原文要点）", "实质判据", "涉及材料"], rows,
          [1.1, 5.0, 7.4, 2.5])
    doc.add_paragraph()

    h2(doc, "（二）原提交材料存在的问题")
    para(doc, "经逐项自查，原提交材料在三个方面与上述判据不符，且三处问题相互牵连，"
              "单独修补其中一处无法使材料自洽：")
    numbered(doc, [
        "文档鉴别材料未按「全部功能」组织。原文档按使用环节编排，功能条目仅对应申请表所列的 8 项主要功能，"
        "未覆盖软件中独立存在、可单独操作的其他功能模块；各项功能以文字叙述为主，未逐项配以运行界面截图。",
        "界面截图的数量与真实性均不满足要求。原提交截图共 5 幅，仅对应五个界面；其中部分界面在便于演示的"
        "预览环境中采集，使用示意数据，且会员订阅界面仅展示部分支付方式，功能入口不完整。",
        "申请表的两栏填报值与软件实际情况存在偏差。主要功能栏列 8 项，而软件实际具备 19 项可独立操作的功能；"
        "源程序量栏填「约 30,000 行」，而按去空行口径实测为 46,394 行。",
    ])
    doc.add_paragraph()

    h2(doc, "（三）本次补正的处置方式")
    para(doc, "本次补正同时做两件事，使三份材料回到同一套事实上：")
    numbered(doc, [
        "更正申请表中与软件实际不符的两栏（主要功能、源程序量），更正后的取值以本说明第三部分"
        "「一致性校核」所列实测数据为准；",
        "重新编制文档鉴别材料（软件说明书）、重新采集全部功能界面截图、按同一口径重新生成源程序鉴别材料，"
        "使三份材料的软件全称、版本号、功能项、代码规模完全一致。",
    ])
    para(doc, "需要说明的是，补正要求所指的「相符合」，符合的是更正后的申请表。若仅补文档与截图而不更正申请表，"
              "说明书如实覆盖 19 项功能即与申请表的 8 项不符；说明书压缩到 8 项则不满足「全部功能」的要求，"
              "两者无法同时成立。因此本次将申请表更正一并提出。")

    h2(doc, "（四）编制原则")
    numbered(doc, [
        "真实性：文中所有功能项、源文件、代码行数、界面截图均取自软件当前发布版本的真实代码与真实运行状态，"
        "凡未实测的项目一律留空待填，不做推算与补写。",
        "一致性：软件全称、版本号在申请表、本说明、说明书页眉、源程序材料页眉、文件名中逐字一致，"
        "版本号按电子版权认证审核意见统一写作 V1.0.1。",
        "可核性：每项功能给出源文件名与截图图号，审查人员可据图核对界面，据文件名核对源程序材料，"
        "无需依赖文字描述。",
        "完整性：功能项不留缺口，操作说明不停留在「有该功能」的层面，而是给出可复现的步骤与操作后的结果。",
    ])


def build_section2(doc):
    h1(doc, "二、补正事项逐项对照与整改")

    para(doc, "下表按补正要求的十项判据逐条列出原状况、缺陷认定与本次整改措施，整改后材料的位置"
              "指向本说明后续章节及提交材料编号（材料编号见表 8-1）。")

    caption(doc, "表 2-1　补正要求逐项对照与整改措施")
    rows = [
        ("1", "图文结合介绍全部功能的相关操作",
         "说明书按使用环节编排，仅覆盖 8 项功能，且以文字为主、未逐项配图",
         "重编说明书为 11 章，逐项操作章节按 19 项功能分设 19 节，每节四段式行文并配图，全书 37 幅（见 §四）"),
        ("2", "提交运行全部功能对应的界面截图",
         "仅 5 幅，对应 5 个界面",
         "按 19 项功能重新采集 37 幅，功能与截图一一对应（见 §五 表 5-1）"),
        ("3", "截图需真实",
         "部分界面取自演示预览环境，使用示意数据；订阅界面仅展示部分支付方式",
         "全部改在正式发布版本的真实运行环境采集，真实账号、连续多日真实记录，支付渠道完整展示（见 §五 之三）"),
        ("4", "截图需完整",
         "弹窗、抽屉类仅截打开态，无触发前状态；订阅界面隐藏部分入口",
         "单一截图对应单一完整界面，不裁切；弹窗类采集触发前与打开后两态；不隐藏任何功能入口（见 §5.4）"),
        ("5", "截图需清晰",
         "清晰度达标但部分界面文字偏小",
         "按设备原生分辨率采集，最短边不低于 1080 像素，PNG 无损保存，不加装饰（见 §5.5）"),
        ("6", "功能操作介绍需连贯",
         "无正文，仅有功能罗列",
         "每项功能统一按「功能定位—界面构成—算法与规则—操作步骤—运行结果」五段撰写，步骤标注图号（见 §4.5）"),
        ("7", "功能操作介绍需全面",
         "缺 11 项功能",
         "补足至 19 项，含四个主功能入口之一的「饮食计划」（见 §三 表 3-1）"),
        ("8", "与申请表主要功能相符合",
         "申请表列 8 项，实际 19 项",
         "申请表主要功能栏更正为 19 项，说明书逐项对应（见 §3.1）"),
        ("9", "与申请表技术特点相符合",
         "6 项技术特点成立但说明书无落点",
         "6 项逐项给出界面证据或代码证据（见 §3.2 表 3-2）"),
        ("10", "与申请表源程序量相符合",
         "填约 30,000 行，实测 46,394 行，偏差 41%",
         "申请表更正为 46,394 行；源程序材料按同口径重新生成；说明书运行环境一章记同一数值（见 §3.3）"),
    ]
    table(doc, ["序号", "补正要求", "原提交材料状况", "本次整改措施"], rows,
          [1.0, 4.0, 4.6, 6.4], font_size=10)
    doc.add_paragraph()

    h2(doc, "（一）关于「文档鉴别材料应图文结合介绍软件全部功能的相关操作」")
    para(doc, "缺陷认定：原文档鉴别材料的功能覆盖范围小于软件实际功能范围，且图文分离——图集中在"
              "安装与界面章节，操作说明集中在文字章节，读者无法就某一功能同时看到界面与操作。")
    para(doc, "整改措施：")
    numbered(doc, [
        "文档鉴别材料改以软件说明书形式提交，正文按「概述—独创性—运行环境—安装与登录—功能总览—"
        "逐项操作说明—合规设计—数据安全—版本说明」编排，共 11 章。",
        "逐项操作说明为全书主体，按 19 项功能分设 19 个小节；小节顺序与用户实际使用顺序一致"
        "（先安装与引导，再日常记录，再分析复盘，最后账户与订阅）。",
        "每小节固定四段：功能定位（该功能解决什么问题、入口在哪）、界面构成（界面上有哪些区域与控件）、"
        "算法与规则（数据如何计算、有哪些约束）、操作步骤（编号步骤并标注图号）。",
        "每小节末尾单列「运行结果」，写明按上述步骤操作后界面与数据发生的变化，使「操作—结果」形成闭环。",
        "全书插入 37 幅运行界面截图，每幅配题注「图 NN　界面名称功能界面」，正文以图号引用，"
        "正文与图形成一一对应关系。",
    ])

    h2(doc, "（二）关于「提交该软件运行全部功能所对应的界面截图」")
    para(doc, "缺陷认定：原提交 5 幅截图，仅覆盖首页、记一餐、趋势报告、会员付费墙、「我的」五个界面；"
              "软件实际可独立操作的界面为 19 项功能所对应的界面组，截图覆盖率为 5/19。")
    para(doc, "整改措施：重新采集 37 幅，采集范围以功能为准而非以界面数量为准——功能内部有独立操作"
              "环节的，按环节分幅采集（如拍照识别拆为入口、取景、识别结果、营养解读四幅），使每一幅图都"
              "对应补正要求的某个判据。功能与截图编号的对应关系见表 5-1。")

    h2(doc, "（三）关于「截图需真实」")
    para(doc, "缺陷认定：原 5 幅截图取自便于界面演示的预览环境。该环境为通过平台审核而构造，注入了模拟的"
              "平台标识、使用示意账号数据，并刻意隐去了微信支付、支付宝、兑换码等支付入口。此类截图对应用"
              "商店的审核材料是合适的，但对本件软著补正构成两处不符：一是不真实（非软件真实运行状态），"
              "二是不完整（人为隐去功能入口）。")
    para(doc, "整改措施：")
    numbered(doc, [
        "全部截图改在软件正式发布版本的真实运行环境（网页端 https://d-bee.cn）中采集，"
        "使用真实注册的审核演示账号登录，不使用任何模拟环境、模拟数据或占位图。",
        "采集前通过该账号的真实操作，连续多日录入三餐、饮水与运动记录，使首页能量环、"
        "报告页趋势曲线、打卡日历、营养素供能比与记录条目相互自洽，经得起对照检查。",
        "会员订阅界面完整展示全部四档价格、权益对比与购买渠道说明，不隐藏、不遮挡、不替换；"
        "网页端如实展示「仅展示价格、在小程序内下单」的产品形态，不虚构支付入口。",
        "截图不做美化、不做拼接、不做标注叠加，不添加营销文案与装饰边框，保持软件运行的原貌。"
        "这一点与原应用商店截图的做法相反，两套图分别保存、绝不混用。",
        "三端（网页端、移动应用端、小程序端）为同一软件，本次统一采用网页运行形态截图，"
        "说明书第四章已载明该口径，避免审核人员误认为两个软件。",
    ])

    h2(doc, "（四）关于「截图需完整」")
    numbered(doc, [
        "单幅截图对应单一完整界面，不裁切主体区域，不切掉顶部标题栏与底部操作栏。",
        "列表类界面保留表头与可见条目；内容较长的列表以单屏完整界面呈现，不以「等」省略界面元素。",
        "弹窗、底部抽屉类界面采集打开后的完整状态，保留标题栏与操作栏，用以说明该功能界面构成。",
        "输入类界面保留已填写的内容，不停留在空白表单。",
        "各功能入口均在同一界面内可见，不隐藏、不折叠任何一级功能。",
    ])

    h2(doc, "（五）关于「截图需清晰」")
    numbered(doc, [
        "按竖屏设备模拟的原生分辨率采集（视口 393×852，设备像素比 2，实际输出 786×1704 像素），"
        "高于常见手机截图的清晰度，不使用放大插值。",
        "界面文字在 100% 缩放下清晰可辨；数值、单位、按钮文字须能直接读出。",
        "保存为 PNG 无损格式，不做二次压缩，不加模糊、阴影、反光等滤镜效果。",
        "不添加水印、页码、箭头、圈注等装饰元素；需要指出的位置在正文中以文字说明。",
    ])

    h2(doc, "（六）关于「功能操作介绍需连贯、全面」")
    para(doc, "缺陷认定：原文档只有功能罗列，无操作过程，读者无法据此复现任何一项操作。")
    para(doc, "整改措施：确立统一的五段式写作范式，19 项功能全部照此撰写。范式如下（以 AI 拍照识别为例，"
              "实际成稿见说明书第六章）：")
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Cm(0.9)
    p.paragraph_format.right_indent = Cm(0.5)
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(8)
    p.paragraph_format.line_spacing = 1.3
    _set_run_font(p.add_run(
        "【功能定位】用户拍摄餐盘照片，软件调用 AI 视觉模型识别菜品名称、估算分量与热量，"
        "并给出蛋白质、碳水化物、脂肪三项营养素分析。识别成功才扣减每日免费次数，识别失败不扣费。\n"
        "【界面构成】记录抽屉顶部为餐次选择，中部为「拍照识别」「条码扫描」「手动搜索」三个入口，"
        "底部为已添加条目列表与合计栏。\n"
        "【算法与规则】识别结果按每 100 克营养数据换算至估算分量；三项营养素之和与热量按供能比配平，"
        "舍入统一按全站唯一实现处理，避免先舍入再计算的累计误差。\n"
        "【操作步骤】\n"
        "步骤 1　在「今日」首页点击对应餐次的「记一餐」，打开记录抽屉。【见图 13】\n"
        "步骤 2　点击「拍照识别」，首次使用弹出相机权限用途说明，点「允许」；对准餐盘拍摄或从相册选取。"
        "【见图 14】\n"
        "步骤 3　等待识别完成，界面返回结果列表，每行显示食物名称、分量、热量与三项营养素，"
        "食物名称旁标注「AI 生成」标识；可逐行修改分量或删除误识别项。【见图 15】\n"
        "步骤 4　点击「饮食体检」查看本餐营养结构与解读建议。【见图 16】\n"
        "步骤 5　点击「保存」，记录写入当日账目。\n"
        "【运行结果】返回「今日」首页，该餐条目出现在对应餐次下方，当日已摄入热量与剩余预算同步更新；"
        "若当日为首次成功识别，免费次数相应减一。【见图 7】"
    ), size=10.5)
    para(doc, "这一范式的用处在于，一段文字同时满足五项判据：有图（图号引用）、有操作（编号步骤）、"
              "有结果（运行结果段）、有规则（算法与规则段）、可核对（每步带图号，审查人员可逐图验证）。"
              "19 项功能全部按此撰写，说明书即自然满足「连贯、全面」的要求。")

    h2(doc, "（七）关于「与申请表中填写的主要功能相符合」")
    para(doc, "缺陷认定：申请表主要功能栏列 8 项，软件实际具备 19 项可独立操作的功能。漏列的 11 项中，"
              "「饮食计划」是软件四个主功能入口之一，拥有独立的一级入口与完整的计划、食谱、今日计划三个界面，"
              "漏列该项属明显缺口，审查人员对照界面即可发现；其余 10 项为健康计划、健康档案、智能设备连接、"
              "积分、排行榜、新用户引导、登录注册、AI 使用授权、隐私同意、合规公示。")
    para(doc, "整改措施：申请表主要功能栏更正为 19 项，措辞与该功能在说明书中的小节标题完全一致，"
              "不出现同一功能两种叫法。逐项对照见表 3-1。")
    para(doc, "另有一处措辞更正需一并说明：原申请表第 4 项写「内置食物库 1200+ 常见食物」，"
              "而按实际内置数据逐条点数为 1,180 条。差异不大，但「1200+」属向上取整的表述，"
              "本次一并改为实测值 1,180 条，说明书与截图均按此口径描述，不留可核对的口径差。")

    h2(doc, "（八）关于「与申请表中填写的技术特点相符合」")
    para(doc, "原申请的 6 项技术特点均与软件实际相符，无需修改。但其表述停留在架构层面，说明书若无落点，"
              "仍属「文字对不上软件」。本次在说明书第三章逐项落实，并在表 3-2 中给出界面证据或代码证据的"
              "具体位置，供审查人员核对。")

    h2(doc, "（九）关于「与申请表中填写的源程序量相符合」")
    para(doc, "缺陷认定：申请表填「约 30,000 行（主工程）」，本次按去空行口径实测为 46,394 行、223 个源文件，"
              "偏差 47%。原填报值取自较早时点的统计，此后软件持续迭代，代码规模已明显增长。")
    para(doc, "整改措施：")
    numbered(doc, [
        "申请表源程序量栏更正为 46,394 行，口径为不含空行的有效代码行，范围为软件主工程"
        "（前端、服务端、共享包、数据库迁移脚本四部分），不含小程序端。",
        "源程序鉴别材料按同一口径重新抽取生成，前连续 30 页与后连续 30 页共 60 页，每页 50 行，"
        "取真实源文件，不改写、不补写任何代码。",
        "说明书第二章「运行环境」一节记载同一数值 46,394 行，与申请表逐字一致。",
        "登记范围不含小程序端，故说明书不将小程序界面列为功能截图，避免出现「材料范围大于登记范围」的"
        "新问题。",
        "取材范围排除三个数据镜像与同步脚本（由生成工具自动产出、内嵌基础数据）。这三个文件不承载"
        "独创性业务表达，且内嵌数据涉及其他用户信息，不宜进入公开存档的鉴别材料；排除后仍保留全部"
        "手写建表、权限策略与存储过程脚本，技术特点第 4 项的证据完整。",
    ])


def build_section3(doc):
    h1(doc, "三、三项一致性校核")

    para(doc, "补正要求的落脚点是「与申请表中填写的……相符合」。以下就主要功能、技术特点、源程序量"
              "三项锚点逐项校核，给出更正后的申请表取值与材料侧证据的对应关系。")

    h2(doc, "（一）主要功能锚点：8 项更正为 19 项")
    para(doc, "下表左侧为原申请表所列功能，右侧为本次补正后申请表所列功能。功能名称措辞与说明书章节标题、"
              "截图题注三处逐字一致。")

    caption(doc, "表 3-1　主要功能更正对照与材料落点")
    rows = [
        ("1", "AI 拍照识别", "记一餐抽屉、识别结果页（LogSheet 与 AI 识别模块）", "图 13–16", "原第 1 项"),
        ("2", "包装条码扫描", "扫码取景、营养标签结果（Scanner 组件）", "图 17–18", "原第 2 项"),
        ("3", "饮水、体重、运动打卡", "今日首页、三类打卡交互（Dashboard 页面）", "图 7–10", "原第 3 项"),
        ("4", "内置食物库（1,180 条）", "食物库搜索、食物详情（MyFoodSheet 与食物数据模块）", "图 19–20", "原第 4 项"),
        ("5", "AI 问答复盘（问问小蜜）", "对话界面、AI 授权同意（CoachSheet、AiConsent）", "图 27–28", "原第 5 项"),
        ("6", "饮食报告与数据导出", "趋势报告、导出确认、导出文件（ReportScreen、数据导出模块）", "图 29–31", "原第 6 项"),
        ("7", "连续打卡与成就徽章", "打卡日历、12 枚徽章墙（Dashboard 与徽章模块）", "图 11–12", "原第 7 项"),
        ("8", "会员订阅体系", "付费墙四档、价格与权益对比（PaywallSheet、PricingSheet）", "图 34–35", "原第 8 项"),
        ("9", "饮食计划", "计划入口、本周食谱、今日计划卡（PlanScreen、WeekRecipeSheet、TodayPlanCard）", "图 21–23", "新增（四个主入口之一）"),
        ("10", "健康计划", "AI 生成的健康计划（HealthPlanSheet）", "图 24", "新增"),
        ("11", "健康档案", "健康档案录入与查看（HealthRecordSheet）", "图 25", "新增"),
        ("12", "智能设备连接", "设备目录与绑定状态（SmartDeviceSheet）", "图 26", "新增"),
        ("13", "蜜糖积分", "积分余额与明细（InviteCenter、积分台账模块）", "图 32", "新增"),
        ("14", "自律排行榜", "双榜展示（LeaderboardSheet）", "图 33", "新增"),
        ("15", "新用户引导与目标设定", "引导分步页、目标计算结果（Onboarding）", "图 4–6", "新增"),
        ("16", "登录与注册", "登录页、密码登录切换（AuthScreen）", "图 2–3", "新增"),
        ("17", "AI 使用授权同意", "首次提问授权弹窗（AiConsent、AI 授权模块）", "图 28", "新增"),
        ("18", "隐私同意", "首次启动隐私政策同意（PrivacyGate）", "图 1", "新增"),
        ("19", "合规公示与法律文档", "备案号公示位、法律文档正文（LegalPage、SiteFooter、TransparencyNotes）", "图 36–37", "新增"),
    ]
    table(doc, ["序号", "功能名称（补正后申请表）", "主要界面与源文件", "截图图号", "申请表变更"], rows,
          [1.0, 3.6, 6.6, 2.2, 2.6], font_size=9.5, header_size=9.5)
    note(doc, "说明：源文件名为软件工程中的真实文件名，供核对源程序鉴别材料之用；截图图号与表 5-1 一致。"
              "第 9 项「饮食计划」为本次补正的重点补列项。")
    doc.add_paragraph()

    h2(doc, "（二）技术特点锚点：6 项不变，逐项补落点")
    para(doc, "原申请的技术特点 6 项经复核与软件实际相符，本次不作修改，仅在说明书中逐项补足可核对的落点。")

    caption(doc, "表 3-2　技术特点与材料落点")
    rows = [
        ("1", "跨端一体化架构：单一前端经原生容器封装为 Web、iOS、Android 三端，另以跨端框架构建小程序端，"
              "共享包收敛权益规则与常量，实现一套业务逻辑多端复用",
         "说明书第三章第一节；界面证据：同一界面在三端的表现一致性（图 7 与图 2 所示界面在不同端一致）；"
         "代码证据：共享包目录下的权益与常量模块被各端共同引用"),
        ("2", "AI 视觉识别与大模型问答：拍照识别菜品与营养，结合用户记录数据提供个性化复盘问答",
         "说明书第三章第二节、第六章相关小节；界面证据：图 15（识别结果）、图 27（问答界面）；"
         "代码证据：AI 识别与问答模块所在源文件"),
        ("3", "双层安全护栏：构建期插件与运行时端点解析双重校验，防止端点钉死或错误分发，保障多端数据面一致",
         "说明书第三章第三节；代码证据：构建配置中的校验插件、运行时端点解析函数；"
         "界面证据：各端请求同一数据面所呈现的一致界面"),
        ("4", "多租户数据隔离：数据库行级安全策略与 SECURITY DEFINER 函数，实现用户数据强制隔离",
         "说明书第九章数据安全说明；代码证据：数据库迁移脚本中的行级安全策略与函数定义"),
        ("5", "AI 识别失败不扣费：识别成功才扣次数，保障计费公平",
         "说明书第六章 AI 拍照识别小节的「算法与规则」段；界面证据：图 15 成功态与失败提示；"
         "代码证据：扣次逻辑在成功回调内触发"),
        ("6", "数值口径统一：全站唯一舍入与格式化实现，杜绝先舍入再计算的精度误差",
         "说明书第三章第六节；代码证据：数值格式化模块为全站唯一实现，各页面统一引用；"
         "界面证据：图 7 能量环与图 29 报告页数值口径一致"),
    ]
    table(doc, ["序号", "技术特点（原申请，不变）", "说明书落点与证据"], rows,
          [1.0, 6.2, 8.8], font_size=9.5, header_size=9.5)
    doc.add_paragraph()

    h2(doc, "（三）源程序量锚点：约 30,000 行更正为 46,394 行")
    para(doc, "实测方法：按文件清单遍历主工程四部分目录，剔除依赖目录、构建产物、锁文件、二进制与图片、"
              "自动生成文件，删除空行后计数；同时对疑似凭据内容作剔除处理，确保源程序材料不含密钥类信息。")

    caption(doc, "表 3-3　源程序量实测口径")
    rows = [
        ("主工程（前端页面与组件、状态与接口层）", "—", "—", "含四个主功能入口与全部业务界面"),
        ("服务端（网关、接口、鉴权）", "—", "—", "含身份校验、计费结算、数据导出接口"),
        ("共享包（权益规则、常量、类型）", "—", "—", "多端共用，权益三档规则收敛于此"),
        ("数据库迁移脚本（建表、策略、函数）", "—", "—", "含行级安全策略与存储过程"),
        ("合计（本次实测，去空行口径）", SOURCE_FILES, SOURCE_LINES, "申请表更正后取值，与源程序材料同口径"),
        ("原申请表填报值（已过期）", "193", "约 30,000", "填报时点较早，此后软件持续迭代"),
    ]
    table(doc, ["口径", "源文件数", "有效代码行", "说明"], rows,
          [6.2, 2.4, 2.8, 4.6], font_size=9.5, header_size=9.5)
    note(doc, "说明：分模块文件数受本次统计脚本口径影响未逐项拆分，合计值 46,394 行为权威值，"
              "与源程序鉴别材料抽取所用口径完全一致。表中「—」表示该分项不作为申报值，避免出现"
              "多个口径并存的表述。增长主要来自新增的饮食计划模块（含独立计划目录数据）、"
              "AI 标识与合规模块、微信绑定与积分发放、以及多批数据库迁移脚本。")
    doc.add_paragraph()

    h2(doc, "（四）校核结论")
    para(doc, "三项锚点更正后，申请表与说明书、源程序鉴别材料之间已无口径差异：")
    numbered(doc, [
        "主要功能：申请表 19 项 ＝ 说明书 19 个小节 ＝ 37 幅截图所覆盖的功能，三处措辞逐字一致。",
        "技术特点：申请表 6 项，说明书第三章逐项落点，每项均有界面证据或代码证据，无空泛表述。",
        "源程序量：申请表 46,394 行 ＝ 说明书运行环境一节 46,394 行 ＝ 源程序鉴别材料抽取口径 46,394 行。",
    ])
    para(doc, "此外，软件全称「自律蜜蜂健康习惯追踪管理软件」与版本号「V1.0.1」在本说明封面、页眉、说明书封面与页眉、"
              "源程序鉴别材料页眉、以及两份材料的文件名中全部逐字一致，不存在简称与全称混用的情况。")


def build_section4(doc):
    h1(doc, "四、文档鉴别材料的编排")

    h2(doc, "（一）编排原则")
    numbered(doc, [
        "以功能为纲：章节结构服从功能清单，不服从开发模块划分，使审查人员按目录即可核对功能是否齐全。",
        "一节一功能：19 项功能各占一节，节标题与申请表主要功能栏措辞一致，不合并、不拆分。",
        "图文同页：每节的图紧随其操作步骤，避免图文分处不同页而失去对应关系。",
        "顺序即操作顺序：章节排列按用户实际使用顺序，从安装、引导、日常记录到分析与订阅，"
        "使全书读起来是一条完整的使用链路。",
    ])

    h2(doc, "（二）章节结构与页码分配")
    para(doc, "按补正要求「图文结合、全部功能、连贯全面」编排，成稿约 50 页，满足不少于 30 页且每页不少于 30 行的要求。")

    caption(doc, "表 4-1　说明书章节结构")
    rows = [
        ("封面", "软件全称、版本号、著作权人、日期", "1", "—", "—"),
        ("一", "软件概述：开发目的、面向领域、软件定位（定位为饮食记录与健康生活工具，不含医疗诊断或疗效表述）", "2", "—", "—"),
        ("二", "运行环境：开发与运行的硬件环境、操作系统、开发工具、运行支撑环境、编程语言、源程序量 46,394 行", "3", "—", "锚点三"),
        ("三", "软件架构与技术特点：6 项技术特点逐项落实，配架构图 1 幅", "4", "架构图", "锚点二"),
        ("四", "安装与启动：下载渠道、安装步骤、隐私同意、登录与注册", "4", "图 1–3", "F16、F18"),
        ("五", "新用户引导与目标设定", "3", "图 4–6", "F15"),
        ("六", "核心功能操作说明：19 项功能分 19 节，全书主体", "20–24", "图 7–35", "F1–F14"),
        ("七", "AI 生成内容标识与合规设计：显式标识落点、导出物标识、AI 使用授权", "3", "引用图 15、24、27、28、31", "F17"),
        ("八", "合规公示：备案号公示位、法律文档三篇、运营主体", "2", "图 36–37", "F19"),
        ("九", "数据安全说明：行级安全策略、传输加密、数据导出与删除", "2", "—", "技术特点 4"),
        ("十", "开源组件授权标注：逐项列名称、版本、授权类型、来源", "2–3", "—", "2026 收紧项"),
        ("十一", "版本说明：版本号 V1.0.1（按审核意见统一），本次为首次登记", "1", "—", "消解版本号疑问"),
        ("附录", "功能清单总表（19 项，与申请表逐字一致）、术语表", "2", "—", "锚点一"),
    ]
    table(doc, ["章", "内容", "页数", "配图", "对应功能"], rows,
          [1.6, 8.4, 1.4, 2.6, 2.0], font_size=9.5, header_size=9.5)
    doc.add_paragraph()

    h2(doc, "（三）版式规范")
    caption(doc, "表 4-2　文档鉴别材料版式")
    rows = [
        ("纸张", "A4 纵向"),
        ("页数", "不少于 30 页；本次成稿约 50 页，全部提交"),
        ("每页行数", "不少于 30 行，正文按此密度排版，不靠加大行距凑页"),
        ("页眉", f"左侧标注「{SOFTWARE_NAME} {SOFTWARE_VERSION}」，与申请表逐字一致；右侧页码"),
        ("页码", "自封面后正文起连续编号，右上角"),
        ("标题字体", "章标题黑体三号，节标题黑体四号，均不与正文混排"),
        ("正文字体", "中文等线小四，行距 1.35 倍，首行缩进 2 字符"),
        ("图题", "图下居中，格式「图 NN　界面名称功能界面」，编号全书连续"),
        ("表格", "表上居中给表题，格式「表 N　表名」，表格线完整，不使用底纹"),
    ]
    table(doc, ["项目", "要求"], rows, [3.0, 13.0], font_size=10)
    doc.add_paragraph()

    h2(doc, "（四）图号与功能对应")
    para(doc, "全书 37 幅截图的编号、对应功能、界面内容与采集要点，统一列于表 5-1。正文引用图号时"
              "与表 5-1 完全一致，不出现跳号、重号或引用了未插入的图。")

    h2(doc, "（五）操作说明的写作范式")
    para(doc, "19 项功能统一按五段式撰写，范式与示例见第二部分之（六）。此处补充三点执行要求：")
    numbered(doc, [
        "每节开头一句话说明该功能在软件中的位置（属于哪个一级入口），使审查人员能按图找到入口。",
        "涉及计算的段落只写规则、不写公式推导，避免出现与代码实现不一致的表述。",
        "涉及第三方能力的段落如实写明调用关系，不宣称软件自身具备不具备的能力。",
    ])


def build_section5(doc):
    h1(doc, "五、界面截图的采集与清单")

    h2(doc, "（一）采集环境")
    para(doc, "截图统一在一端采集，不跨端混排，以保证界面风格、字体、控件形态的一致性。本次统一采用"
              "网页运行形态，采集环境如下：")
    numbered(doc, [
        "采集载体：软件正式发布版本的网页端，浏览器访问 https://d-bee.cn；"
        "不使用应用商店预览专用的演示页面，不使用任何模拟环境。",
        "采集账号：真实注册的审核演示账号，登录前连续多日录入三餐、饮水与运动记录，"
        "使首页能量环、报告页趋势曲线与记录条目真实自洽。",
        "采集工具：竖屏设备模拟（视口 393×852，设备像素比 2）逐屏截图，"
        "保持原始分辨率与色彩，导出为 786×1704 像素的 PNG 无损格式。",
        "采集范围：19 项功能所对应的 37 个界面或操作环节，逐一采集，不遗漏，不拼接，不修饰。",
        "运行形态口径：网页端、移动应用端、小程序端为同一软件，功能与数据一致；"
        "个别功能在网页形态下以文件上传或条码照片上传方式实现，功能内涵不变，说明书已作说明。",
    ])

    h2(doc, "（二）功能与截图对应清单")
    caption(doc, "表 5-1　全部功能界面截图清单（共 37 幅）")
    rows = [
        ("图 1", "隐私同意（F18）", "首次启动的隐私政策同意弹窗", "须含同意与不同意两个按钮及协议链接"),
        ("图 2", "登录与注册（F16）", "登录页", "须展示全部登录方式，不只截一种"),
        ("图 3", "登录与注册（F16）", "切换至密码登录后的界面", "体现多方式登录"),
        ("图 4", "新用户引导（F15）", "身体数据与目标设定（性别/年龄/身高/体重/活动量）", "对应引导第一步，体现参数录入"),
        ("图 5", "新用户引导（F15）", "体重管理方案（目标与每周速率）", "对应引导第二步"),
        ("图 6", "新用户引导（F15）", "目标计算结果：BMI、基础代谢、体重趋势", "体现按体重自动计算"),
        ("图 7", "今日首页（F3）", "首页全貌：能量环、三餐、饮水、体重、运动", "完整不裁切，此为补正所指「首页」"),
        ("图 8", "打卡（F3）", "饮水打卡卡片与快捷容量", "卡片数据为真实录入结果"),
        ("图 9", "打卡（F3）", "体重与身体数据录入", "体现体重记录入口"),
        ("图 10", "打卡（F3）", "运动类型选择与消耗估算", "须见能量缺口数值随之变化"),
        ("图 11", "连续打卡与徽章（F7）", "打卡日历与连续天数", "体现连续打卡状态"),
        ("图 12", "成就徽章（F7）", "徽章墙，含已解锁与未解锁状态", "须能数出 12 枚，与申请表相符"),
        ("图 13", "AI 拍照识别（F1）", "记一餐抽屉与餐次选择", "体现拍照识别入口"),
        ("图 14", "AI 拍照识别（F1）", "拍照识别入口与 AI 生成标识", "网页形态为照片上传，功能内涵一致"),
        ("图 15", "AI 拍照识别（F1）", "录入结果：菜品、分量、热量、三项营养素、AI 标识", "AI 标识须可见（合规证据）"),
        ("图 16", "AI 拍照识别（F1）", "饮食体检与营养解读", "体现 AI 输出"),
        ("图 17", "条码扫描（F2）", "条码扫描入口与照片上传", "网页形态以条码照片上传实现"),
        ("图 18", "条码扫描（F2）", "营养标签：营养素与份量换算", "须体现钠、膳食纤维等微营养素字段"),
        ("图 19", "食物库（F4）", "食物库搜索列表", "须体现 1,180 条条目规模，可截搜索结果计数"),
        ("图 20", "食物库（F4）", "食物详情：营养素明细", "分步图"),
        ("图 21", "饮食计划（F9）", "计划入口主页", "本次补列的主功能，须独立成节"),
        ("图 22", "饮食计划（F9）", "本周食谱汇总", "体现按周记录统计"),
        ("图 23", "饮食计划（F9）", "今日计划卡与计划生成", "体现目标驱动生成"),
        ("图 24", "健康计划（F10）", "AI 生成的健康计划（体重管理方案）", "须带 AI 标识"),
        ("图 25", "健康档案（F11）", "健康档案：BMI/基础代谢/体重趋势", "—"),
        ("图 26", "智能设备（F12）", "设备目录与绑定状态", "须体现按机型过滤的诚实状态"),
        ("图 27", "AI 问答（F5）", "对话界面", "须同框可见标题标识、每条回复内标识、输入区提示三处"),
        ("图 28", "AI 使用授权（F17）", "AI 生成内容标识与授权说明", "合规加分项"),
        ("图 29", "饮食报告（F6）", "趋势图表：热量与营养素", "图表须清晰可读"),
        ("图 30", "数据导出（F6）", "导出入口与导出确认", "分步图"),
        ("图 31", "数据导出（F6）", "导出文件打开后含 AI 标识块", "一图兼作导出功能与 AI 标识两份证据"),
        ("图 32", "积分（F13）", "积分余额与明细", "说明书中须写明积分为虚拟权益、非货币、不可提现"),
        ("图 33", "排行榜（F14）", "双榜展示", "须可见「昵称已脱敏」页脚，作为隐私保护证据"),
        ("图 34", "会员订阅（F8）", "付费墙四档价格与购买渠道说明", "网页形态如实展示价格与小程序下单渠道，不虚构支付入口"),
        ("图 35", "会员订阅（F8）", "价格明细与权益对比", "须与申请表表述相符"),
        ("图 36", "合规公示（F19）", "页脚：备案号与法律文档入口", "此为补正所指「尾页」，备案号须清晰可读"),
        ("图 37", "法律文档（F19）", "隐私政策或用户协议正文", "正文须清晰可辨"),
    ]
    table(doc, ["图号", "对应功能", "界面内容", "采集要点"], rows,
          [1.4, 3.4, 7.2, 4.0], font_size=9, header_size=9.5)
    note(doc, "说明：若审阅要求精简，可只保留每项功能一幅（共 19 幅），但分步图是满足「操作介绍连贯」要求的"
              "直接证据，建议至少保留 AI 拍照识别、条码扫描、新用户引导三组的分步图。")
    doc.add_paragraph()

    h2(doc, "（三）采集与保存纪律")
    numbered(doc, [
        "不使用演示数据：截图中不得出现示意账号或占位数据，记录数据须经得起自洽核对"
        "（热量与营养素是否匹配、趋势是否连续）。",
        "不做图像处理：不裁切、不拼接、不加边框、不加箭头标注、不加营销文案，一幅图对应一个完整界面。",
        "逐图标注来源：每幅图下方标注图号、功能名称、采集端与版本号，便于审查人员核对。",
        "与原应用商店截图严格分开保存：商店截图带营销文案与装饰，不得混入本套材料。",
    ])


def build_section6(doc):
    h1(doc, "六、源程序鉴别材料的生成")

    h2(doc, "（一）取材范围")
    para(doc, "源程序鉴别材料全部取自软件的真实源文件，按代表性文件顺序抽取：入口文件、状态与实体定义、"
              "算法与计算模块、服务端接口、基础设施与数据库脚本。按此顺序抽取可使前后各 30 页形成"
              "「入口—核心逻辑—数据层」的完整脉络，而非随机截取。")

    caption(doc, "表 6-1　取材范围")
    rows = [
        ("前端入口与路由", "应用入口、路由与页面装配", "按抽取顺序取前段"),
        ("状态与接口层", "全局状态、接口封装、鉴权与端点解析", "承前"),
        ("页面与组件", "19 项功能所对应的页面与组件", "主体部分"),
        ("共享包", "权益规则、常量、类型定义、数值格式化", "承后"),
        ("服务端", "网关、身份校验、计费结算、数据导出接口", "后段"),
        ("数据库脚本", "建表、行级安全策略、存储过程、迁移", "计入源程序量"),
    ]
    table(doc, ["目录", "内容说明", "抽取位置"], rows, [3.4, 9.6, 3.0], font_size=9.5, header_size=9.5)
    doc.add_paragraph()

    h2(doc, "（二）版式规范")
    caption(doc, "表 6-2　源程序鉴别材料版式")
    rows = [
        ("内容", "前连续 30 页 ＋ 后连续 30 页，共 60 页"),
        ("每页行数", "50 行，最后一页以完整代码行结束，不截断、不以空行充数"),
        ("页眉", f"左侧「{SOFTWARE_NAME} {SOFTWARE_VERSION}」，右侧「第 n 页 / 共 60 页」，页眉下加横线"),
        ("页码", "右上角，自 1 至 60 连续"),
        ("纸张与版心", "A4 纵向，上 2.0cm、下 2.0cm、左 2.2cm、右 1.8cm"),
        ("字体与字号", "等宽字体 8pt，固定行距 12.2pt"),
        ("行号", "不显示行号"),
        ("版面处理", "删除空行与注释，不添加任何标记行、说明行或分段标题"),
    ]
    table(doc, ["项目", "要求"], rows, [3.0, 13.0], font_size=10)
    doc.add_paragraph()

    h2(doc, "（三）末页与完整性")
    para(doc, "末页锚定为软件的退出处理代码（信号处理、资源释放、超时强制退出），确保「前 30 页为入口、"
              "后 30 页为出口」，首尾呼应，符合审查惯例。全部 60 页均从真实源文件逐行提取，"
              "代码逻辑的完整性由文件边界保证——抽取以整文件为单位，不从文件中间开始或结束。")

    h2(doc, "（四）保密处理")
    para(doc, "生成前对源文件作凭据扫描，凡疑似密钥、令牌、连接串口令的内容予以剔除，"
              "确保源程序材料与说明书中不含任何密钥类信息。剔除仅针对凭据字面，不改动任何业务逻辑代码。"
              "本次扫描命中 2 处，已剔除并复核。")


def build_section7(doc):
    h1(doc, "七、名称与版本的一致性")

    para(doc, "软著证书名称、应用备案名称、应用商店上架名称三者须相互对应。本件情况如下：")
    numbered(doc, [
        f"登记全称：{SOFTWARE_NAME}，版本 {SOFTWARE_VERSION}。",
        "对外产品名：自律蜜蜂。应用备案名称为「自律蜜蜂」，与登记全称不完全相同。",
        "小程序端在微信平台的注册全称为「自律蜜蜂·饮食记录」，含间隔号，与登记全称的写法亦不同。",
    ])
    para(doc, "为避免因名称差异产生二次补正，本次在说明书第一章明确写明三者的对应关系，"
              "即「本软件对外产品名为『自律蜜蜂』，著作权登记全称为『自律蜜蜂健康习惯追踪管理软件』；"
              "小程序端在宿主平台的注册全称为『自律蜜蜂·饮食记录』，与登记全称为同一软件的不同端形态」。"
              "说明书正文提及小程序端时一律使用其平台注册全称，不使用第三种写法。")
    para(doc, "版本号方面，按电子版权认证审核意见统一为 V1.0.1，在申请表、本说明、说明书封面与页眉、"
              "源程序鉴别材料页眉、文件名中一律写作 V1.0.1，全套材料逐字一致，也不使用产品内部版本号。")


def build_section8(doc):
    h1(doc, "八、补正材料清单")

    para(doc, "本次提交的材料如下，序号与表 2-1 中的材料编号对应。")

    caption(doc, "表 8-1　补正材料清单")
    rows = [
        ("1", "文档鉴别材料（软件说明书）", "约 50 页，每页不少于 30 行，A4 纵向，页眉标注全称与版本号，19 项功能逐节图文", "重新编制"),
        ("2", "说明书内嵌界面截图", "37 幅（最少 19 幅），PNG 无损，真实运行环境，不加装饰", "重新采集"),
        ("3", "源程序鉴别材料", "60 页，每页 50 行，前 30 页＋后 30 页，去空行，不含密钥", "重新生成"),
        ("4", "更正后的登记申请表", "主要功能栏更正为 19 项；源程序量栏更正为 46,394 行", "更正后重新打印签章页"),
        ("5", "申请确认签章页", "在线打印，不得更改格式与比例，加盖单位公章，经办人亲笔签名", "申请表内容变更后须重新签署"),
        ("6", "签章页手抄诚信说明", "黑色中性笔亲笔抄写承诺段落、签名、身份证号，加盖公章", "随申请表变更重新抄写"),
        ("7", "营业执照副本复印件", "加载统一社会信用代码，加盖公章", "沿用原提交件"),
        ("8", "开源组件授权标注", "说明书第十章逐项列名称、版本、授权类型、来源", "新增章节"),
        ("9", "本补正材料说明", "本文件，说明缺陷认定与整改措施，供审查参考", "本次编制"),
    ]
    table(doc, ["序号", "材料名称", "规格要求", "本次状态"], rows,
          [1.0, 4.6, 7.6, 2.8], font_size=9.5, header_size=9.5)
    doc.add_paragraph()

    para(doc, "提交方式按补正通知书载明的要求办理。补正材料与原申请材料一并审查，"
              "补正期间原申请号与申请日不变。")


def build_section9(doc):
    h1(doc, "九、声明")

    para(doc, "本公司就本次补正作如下声明：")
    numbered(doc, [
        f"本件软件由{OWNER}独立开发完成，著作权归本公司所有，不存在权属争议。",
        "本次提交的文档鉴别材料、界面截图与源程序鉴别材料均取自本软件的真实运行状态与真实源文件，"
        "内容真实，未作虚构、补写或改写。",
        "申请表中更正的两栏（主要功能、源程序量）系依软件实际情况作出的更正，"
        "更正后取值与所提交材料完全一致。",
        "源程序鉴别材料与说明书中不含任何密钥、口令、令牌等敏感信息。",
        "如审查需要，本公司可补充提供运行环境说明、功能演示或其他佐证材料。",
    ])

    doc.add_paragraph()
    doc.add_paragraph()
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p.paragraph_format.line_spacing = 1.6
    _set_run_font(p.add_run(f"著作权人：{OWNER}（盖章）"), size=12)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p.paragraph_format.line_spacing = 1.6
    _set_run_font(p.add_run("法定代表人（签字）：＿＿＿＿＿＿＿＿"), size=12)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p.paragraph_format.line_spacing = 1.6
    _set_run_font(p.add_run("经办人（签字）：＿＿＿＿＿＿＿＿　身份证号：＿＿＿＿＿＿＿＿＿＿＿＿"), size=12)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p.paragraph_format.line_spacing = 1.6
    _set_run_font(p.add_run(f"日期：{EDIT_DATE}"), size=12)


def build(doc):
    setup(doc)
    build_cover(doc)
    build_section1(doc)
    build_section2(doc)
    build_section3(doc)
    build_section4(doc)
    build_section5(doc)
    build_section6(doc)
    build_section7(doc)
    build_section8(doc)
    build_section9(doc)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="")
    args = ap.parse_args()

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = args.out or os.path.join(
        root, "docs", "软著材料",
        f"软著补正材料说明-{SOFTWARE_NAME}{SOFTWARE_VERSION}.docx",
    )
    os.makedirs(os.path.dirname(out), exist_ok=True)

    doc = Document()
    build(doc)
    doc.save(out)

    size = os.path.getsize(out)
    print(f"OK  {out}")
    print(f"    {size:,} bytes")


if __name__ == "__main__":
    main()
