# -*- coding: utf-8 -*-
"""生成两份用印指引：①签章页填写与用印指引 ②营业执照副本复印件粘贴指引。
注意：本脚本生成的均为「准备/核对指引」，不是签章页本体，也不是营业执照本体。
签章页必须从版权中心系统在线填报后打印；营业执照必须用真实执照。"""
import os
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

SOFTWARE = "自律蜜蜂健康习惯追踪管理软件"
VERSION = "V1.0.1"
OWNER = "北京迪蜂科技有限公司"
EDIT_DATE = "2026 年 12 月 6 日"
RED = (0xB0, 0x20, 0x20)
CN_BODY, CN_TITLE, ASCII_FONT = "宋体", "黑体", "Calibri"


def _font(run, cn=CN_BODY, ascii_font=ASCII_FONT, size=11, bold=False, color=None):
    run.font.name = ascii_font
    run.font.size = Pt(size)
    run.font.bold = bold
    run._element.rPr.rFonts.set(qn("w:eastAsia"), cn)
    if color:
        run.font.color.rgb = RGBColor(*color)


def para(doc, text="", size=11, bold=False, color=None, align=None, space_after=6, line=1.3):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.line_spacing = line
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
    for i, hd in enumerate(headers):
        c = t.rows[0].cells[i]
        c.width = Cm(widths[i])
        c.text = ""
        _font(c.paragraphs[0].add_run(hd), cn=CN_TITLE, size=10, bold=True)
    for row in rows:
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cells[i].width = Cm(widths[i])
            cells[i].text = ""
            _font(cells[i].paragraphs[0].add_run(str(v)), size=9.5)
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
    s.left_margin = s.right_margin = Cm(2.4)
    st = doc.styles["Normal"]
    st.font.name = ASCII_FONT
    st.font.size = Pt(11)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), CN_BODY)


def title_page(doc, subtitle):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(4)
    _font(p.add_run("软件著作权补正 · 用印准备指引"), cn=CN_TITLE, size=18, bold=True)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(12)
    _font(p.add_run(subtitle), size=11)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(14)
    _font(p.add_run(f"{SOFTWARE} {VERSION}　|　著作权人：{OWNER}　|　{EDIT_DATE}"), size=10.5)


# ============================================================ 文档 A：签章页
def build_signature_guide():
    doc = Document()
    setup(doc)
    title_page(doc, "之一：签章页填写与用印指引（非签章页本体）")

    para(doc, "重要边界：本文件不是签章页，也不能替代签章页提交。签章页必须由申请人在中国版权保护中心登记系统在线填报、提交后由系统生成并打印，"
              "带系统流水号/校验信息。本指引只把「怎么填、怎么签、怎么盖章、抄什么」讲清楚，供你在系统打印件上一次做对。",
         size=11, bold=True, color=RED)

    h1(doc, "一、签章页从哪里来")
    para(doc, "签章页没有独立下载入口，它依附于本次补正申请。获取路径：")
    for i, s in enumerate([
        "用原申请账号登录登记系统（register.ccopyright.com.cn）→ 用户中心 → 我的申请，找到状态为「待补正」的这条申请。",
        "点「去补正」。如已电话确认可在补正时同步改申请表，先在系统内更正「软件主要功能」（补至 19 项）与「源程序量」（改 46,394 行）两栏。",
        "按系统要求上传材料 → 保存 → 进入「确认/预览」环节 → 系统生成申请表确认签章页 → 在线打印。",
        "打印要求见下节。打印后本人才可签字、盖章、手抄承诺，再扫描为 PDF 作为补正附件上传。",
    ], 1):
        para(doc, f"{i}. {s}", size=10.5)

    h1(doc, "二、打印要求（打印错就要重打）")
    table(doc, ["项目", "要求", "错了会怎样"], [
        ("纸张", "A4 纵向，单面打印", "双面或异形纸可能不被受理"),
        ("缩放", "按 100% 实际大小，不勾选「适应纸张」「缩放打印」", "比例失真会导致条码/校验信息无法识读"),
        ("完整性", "整页完整打印，含页眉页脚、系统流水号/校验码、二维码", "缺任一要素视为非系统生成件"),
        ("内容", "不得修改、增删、重排系统生成的任何文字与格式", "改动即失效"),
        ("份数", "建议打印 2 份（1 份正式签署、1 份备用）", "抄错或盖章歪了无法覆盖重来"),
    ], [2.6, 8.6, 4.8])

    h1(doc, "三、逐项填写对照")
    table(doc, ["签章页栏目", "填写内容", "依据/注意"], [
        ("著作权人", OWNER, "与营业执照名称逐字一致，不得简称"),
        ("软件全称", SOFTWARE, "与说明书封面、页眉、源程序页眉一致"),
        ("版本号", VERSION, "按审核意见统一写作 V1.0.1，与全套材料逐字一致"),
        ("软件主要功能", "按更正后的 19 项版本", "须与说明书 19 节对应；如未获准改表，按系统现有值"),
        ("源程序量", "46,394 行", "与源程序鉴别材料、说明书完全一致"),
        ("法定代表人（签字）", "法人本人黑色中性笔亲笔签名", "不得电子签、印章签、他人代签"),
        ("单位公章", "加盖公司鲜章", "压单位名称，清晰可辨，不得覆盖关键信息"),
        ("经办人（签名）", "经办人本人黑色中性笔亲笔签名", "2026 新版新增项，必须与身份证一致"),
        ("身份证号码", "经办人本人完整身份证号", "2026 新版新增项，缺项会被退回"),
        ("日期", "实际签署日期", "与承诺抄写日期一致"),
    ], [4.0, 5.4, 6.6])

    h1(doc, "四、诚信承诺：原文与手抄要求")
    para(doc, "2026 年 3 月 15 日起启用的新版申请表，在签章页「申请人须知及承诺」中新增了手抄承诺、经办人签名与身份证号。"
              "下表为公布的承诺原文，供识别抄写范围；实际抄写时必须以你系统打印件上的文字为准，逐字照抄。",
         size=10.5)
    para(doc, "承诺原文（须手抄的部分，以系统打印件划线处为准）：", size=10.5, bold=True)
    commitment = ("申请人认真阅读了登记指南，确认并声明本软件确系本人的独立开发，未使用AI开发编写代码、撰写文档或生成登记申请材料。"
                  "申请表中填写的软件功能和技术特点的相关内容与本软件实际情况相符，提交的全部申请材料内容真实。"
                  "本软件实现功能不存在违规违法内容，本软件在传播和使用中将遵守相关法律法规要求。"
                  "申请人承诺以上信息真实。如有失实或欺骗，自愿承担列入版权登记失信名单及个人征信记录，并承担由此引发的法律责任及后果。")
    para(doc, commitment, size=10.5, space_after=10, line=1.5)
    table(doc, ["要求", "说明"], [
        ("书写工具", "黑色中性笔（签字笔），不得用铅笔、圆珠笔、可擦笔"),
        ("抄写方式", "本人逐字照抄，含标点符号；不得打印、不得由他人代抄"),
        ("不得涂改", "抄错、写错字须换用备用打印件重写，不得刮擦、覆盖、贴纸修改"),
        ("字迹", "清晰可辨，能被扫描识别；过于潦草会被要求重抄"),
        ("范围", "只抄系统打印件划线/指定的承诺段落，不是整页抄写"),
        ("一致性", "承诺抄写日期、签名日期、身份证号之间不得矛盾"),
    ], [3.4, 12.6])

    h1(doc, "五、签章页用印前核对清单", )
    for s in [
        "□ 签章页为系统在线填报后打印，流水号/校验码/二维码完整、比例 100%。",
        "□ 著作权人、软件全称、版本号与说明书/源程序/申请表逐字一致。",
        "□ 主要功能 19 项、源程序量 46,394 行已与所交材料对齐（若获准改表）。",
        "□ 法定代表人亲笔签名 + 公司鲜章，章面清晰、未遮挡关键信息。",
        "□ 经办人亲笔签名 + 完整身份证号（2026 新版必填）。",
        "□ 诚信承诺为本人手抄、无涂改、标点与原文一致。",
        "□ 彩色扫描，300 dpi 以上，四角完整、无阴影无反光，存为 PDF。",
    ]:
        para(doc, s, size=10.5)

    h1(doc, "六、必须知情的风险提示：AI 声明与本次材料的矛盾")
    para(doc, "这一节请务必读完再签字。", size=11, bold=True, color=RED)
    para(doc, "新版承诺原文含「未使用AI开发编写代码、撰写文档或生成登记申请材料」一句。而本次补正所交的说明书、源程序鉴别材料、"
              "补正说明等，是由你借助 AI 工具辅助整理、排版和生成的（截图本身为 Web 生产环境真实采集，源程序取自工程真实源文件）。"
              "这与承诺文字的字面含义存在张力，属于你签字前必须自己判断并承担的事项。", size=10.5)
    para(doc, "需要分清的三层事实：", size=10.5, bold=True)
    for s in [
        "① 软件本身：代码由项目开发形成，非 AI 一次性生成——如属实，这一层与承诺并不冲突。",
        "② 材料内容：截图真实、数据真实、功能描述与源程序一致——内容真实性这一层有据可查。",
        "③ 材料生成方式：本次文档由 AI 辅助撰写整理——这一层与承诺「未使用AI生成登记申请材料」字面不符。",
    ]:
        para(doc, s, size=10.5)
    para(doc, "AI 只是起草与排版工具，最终文字与截图内容均须由你本人逐条核实、确认真实后才签字。签字意味着你对全部内容承担真实性责任。",
         size=10.5)
    para(doc, "本指引不替你作承诺、也不代签。如你对「辅助整理是否属于承诺所称『使用AI生成申请材料』」拿不准，"
              "最稳妥的做法是签字前致电版权中心软件登记业务 010-61090099 咨询口径，并以官方答复为准。", size=10.5, color=RED)

    h1(doc, "七、常见退回原因")
    table(doc, ["退回原因", "怎么避免"], [
        ("承诺为打印体或他人代抄", "本人在系统打印件划线处用黑色中性笔逐字手抄"),
        ("缺经办人签名或身份证号", "2026 新版两项必填，缺一即退"),
        ("法人签字用印章或电子签", "必须本人黑色中性笔亲笔签"),
        ("未盖公章或盖成骑缝覆盖文字", "压单位名称盖鲜章，避开关键信息"),
        ("签章页非系统生成 / 比例失真", "从系统打印，100% 比例，A4 单面"),
        ("扫描件模糊、缺角、有阴影", "300 dpi 彩色扫描，四角完整"),
    ], [6.6, 9.4])

    return doc


# ============================================================ 文档 B：营业执照
def build_license_guide():
    doc = Document()
    setup(doc)
    title_page(doc, "之二：营业执照副本复印件粘贴指引（非营业执照本体）")

    para(doc, "重要边界：本文件不是营业执照，也不能替代营业执照。提交的必须是公司真实、有效的营业执照副本复印件并加盖公章。"
              "任何伪造、变造、PS 执照的行为均违法，且会被系统核验识破。本指引只提供粘贴衬页与核对清单，帮你一次做对。",
         size=11, bold=True, color=RED)

    h1(doc, "一、要交的是什么")
    for i, s in enumerate([
        "营业执照「副本」复印件一份（正本亦可，但通常用副本），须加载统一社会信用代码。",
        "复印件上加盖公司公章（鲜章）；多页时每页都要盖，或盖骑缝章。",
        "彩色扫描为 PDF，清晰、完整、可辨，作为补正附件上传。",
        "本指引的衬页仅作粘贴/装订与核对用，是否随执照一起扫描由你决定——关键是执照本体清晰、章清楚。",
    ], 1):
        para(doc, f"{i}. {s}", size=10.5)

    h1(doc, "二、粘贴衬页模板（A4，可打印后把执照复印件贴上）")
    para(doc, "（下方区域为示意，打印后请将真实营业执照副本复印件粘贴于框内，再在右下角盖章）", size=10, color=RED)
    t = doc.add_table(rows=5, cols=2)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for r in range(5):
        t.rows[r].cells[0].width = Cm(13.0)
        t.rows[r].cells[1].width = Cm(3.0)
    t.rows[0].cells[0].text = ""
    t.rows[0].cells[0].paragraphs[0].add_run("〔此处粘贴营业执照副本复印件 · 真实件〕").font.size = Pt(10)
    t.rows[4].cells[1].text = ""
    t.rows[4].cells[1].paragraphs[0].add_run("〔公章〕").font.size = Pt(10)
    grid = t._tbl.find(qn("w:tblGrid"))
    if grid is None:
        grid = OxmlElement("w:tblGrid")
        t._tbl.insert(0, grid)
    for g in list(grid):
        grid.remove(g)
    for w in (13.0, 3.0):
        gc = OxmlElement("w:gridCol")
        gc.set(qn("w:w"), str(int(w * 567)))
        grid.append(gc)

    h1(doc, "三、执照信息核对清单（与申请表逐字一致）")
    table(doc, ["核对项", "应为 / 怎么核对", "一致否"], [
        ("名称", OWNER, "□"),
        ("统一社会信用代码", "按执照原件抄录，填入申请表「证件号码」栏", "□"),
        ("类型", "有限责任公司（以执照为准）", "□"),
        ("法定代表人", "与签章页法人签字人为同一人", "□"),
        ("住所", "与执照一致；如法律文档需披露经营者地址，据此填写", "□"),
        ("经营范围", "应含软件开发/信息技术服务等与本申请相关项", "□"),
        ("登记状态", "存续/在业，且在有效期内", "□"),
        ("发证机关及日期", "清晰可辨", "□"),
    ], [4.2, 9.6, 2.2])
    para(doc, "说明：项目资料中未保存统一社会信用代码、法定代表人姓名与执照扫描件，这些须由你按执照原件填写，本指引不作编造。",
         size=10.5, color=RED)

    h1(doc, "四、盖章与扫描要求")
    table(doc, ["项目", "要求"], [
        ("盖章位置", "压在执照复印件上、靠近单位名称处；不得遮住统一社会信用代码、名称、有效期等关键字段"),
        ("章面", "公司公章鲜章，清晰完整、边缘可辨；电子章一般不被受理，用实物章"),
        ("多页处理", "每页盖章或盖骑缝章，确保每页都能对应到本公司"),
        ("扫描", "彩色 300 dpi 以上，A4 幅面，四角完整、无倾斜、无阴影反光"),
        ("格式", "PDF，文件名含公司名称与「营业执照」，便于审核员识别"),
        ("一致性", "执照上的名称必须与申请表著作权人、签章页公章单位逐字一致"),
    ], [3.4, 12.6])

    h1(doc, "五、常见退回原因")
    table(doc, ["退回原因", "怎么避免"], [
        ("执照模糊或关键字段被遮挡", "高分辨率彩色扫描，盖章避开统一社会信用代码与名称"),
        ("未盖公章或章不清", "压单位名称盖鲜章，章面清晰"),
        ("名称与申请表不一致", "逐字核对，简称、繁简体、括号都不能差"),
        ("复印件为翻拍件", "用扫描件，不用手机翻拍屏幕或倾斜拍摄"),
        ("执照过期或状态异常", "使用在有效期内的最新副本"),
    ], [6.6, 9.4])

    return doc


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_dir = os.path.join(root, "docs", "软著材料")
    jobs = [
        (f"签章页填写与用印指引-自律蜜蜂健康习惯追踪管理软件{VERSION}.docx", build_signature_guide),
        (f"营业执照副本复印件粘贴指引-自律蜜蜂健康习惯追踪管理软件{VERSION}.docx", build_license_guide),
    ]
    for name, fn in jobs:
        out = os.path.join(out_dir, name)
        fn().save(out)
        print("OK", out, os.path.getsize(out))


if __name__ == "__main__":
    main()
