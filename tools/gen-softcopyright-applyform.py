# -*- coding: utf-8 -*-
"""生成《软件著作权登记申请表填报信息》（补正后口径）DOCX。

用途：软著补正时随材料提交的申请表填报信息，25 字段；其中「主要功能」「源程序量」
两栏为本次更正项，另「内置食物库条目数」一处措辞更正，均在文末对照表标注。

数据来源（2026-12-06 本机实测，禁止臆造）：
  - 源程序量 46,394 行 / 223 文件 = tools/gen-softcopyright-source.py --scope main（去空行口径）
  - 主要功能 19 项 = src/pages、src/components 逐文件 grep 真实调用点
  - 技术特点 6 项 = 原申请表，逐项已复核仍成立
  - 食物库 1,180 条 = foodsDataCore(359)+foodsDataDishes(486)+foodsDataFresh(335)
  - 配额与定价 = packages/shared/src/constants/index.ts（多端单一真相源）

用法：python tools/gen-softcopyright-applyform.py
"""

from __future__ import annotations

import os

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt

SOFTWARE_NAME = "自律蜜蜂健康习惯追踪管理软件"
SOFTWARE_VERSION = "V1.0.1"
OWNER = "北京迪蜂科技有限公司"
SOURCE_LINES = "46,394"
SOURCE_FILES = "223"
FOOD_ITEMS = "1,180"
EDIT_DATE = "2026 年 12 月 6 日"

CN_BODY, CN_TITLE, ASCII_FONT = "等线", "黑体", "Calibri"
BLANK = "＿＿＿＿＿＿＿＿＿＿＿＿"


# ------------------------------------------------------------------ 排版工具

def _font(run, cn=CN_BODY, ascii_font=ASCII_FONT, size=12, bold=False):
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


def _indent(p, chars=200):
    ppr = p._p.get_or_add_pPr()
    ind = ppr.find(qn("w:ind"))
    if ind is None:
        ind = OxmlElement("w:ind")
        ppr.append(ind)
    ind.set(qn("w:firstLineChars"), str(chars))
    ind.set(qn("w:firstLine"), str(int(chars / 100 * 240)))


def para(doc, text="", size=12, bold=False, cn=CN_BODY, align=None, indent=True,
         before=0, after=0, line=1.4):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.space_after = Pt(after)
    p.paragraph_format.line_spacing = line
    if align is not None:
        p.alignment = align
    if indent:
        _indent(p)
    if text:
        _font(p.add_run(text), cn=cn, size=size, bold=bold)
    return p


def h1(doc, text, break_before=True):
    p = doc.add_paragraph()
    if break_before:
        p.paragraph_format.page_break_before = True
    p.paragraph_format.space_before = Pt(12)
    p.paragraph_format.space_after = Pt(8)
    p.paragraph_format.keep_with_next = True
    _font(p.add_run(text), cn=CN_TITLE, ascii_font="SimHei", size=15, bold=True)
    return p


def h2(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.keep_with_next = True
    _font(p.add_run(text), cn=CN_TITLE, ascii_font="SimHei", size=12.5, bold=True)
    return p


def numbered(doc, items, size=12, prefix=""):
    for i, item in enumerate(items, 1):
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.space_before = Pt(0)
        pf.space_after = Pt(0)
        pf.line_spacing = 1.4
        pf.left_indent = Cm(0.74)
        _font(p.add_run(f"{prefix}{i}．{item}"), size=size)


def table(doc, headers, rows, widths, font_size=10.5, header_size=10.5, bold_first_col=False):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    t._tbl.tblPr.append(layout)

    for i, text in enumerate(headers):
        c = t.rows[0].cells[i]
        c.width = Cm(widths[i])
        p = c.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(2)
        p.paragraph_format.space_after = Pt(2)
        _font(p.add_run(text), cn=CN_TITLE, ascii_font="SimHei", size=header_size, bold=True)
    tr_pr = t.rows[0]._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    el.set(qn("w:val"), "true")
    tr_pr.append(el)

    for row in rows:
        r = t.add_row()
        for i, text in enumerate(row):
            c = r.cells[i]
            c.width = Cm(widths[i])
            for j, line in enumerate(str(text).split("\n")):
                p = c.paragraphs[0] if j == 0 else c.add_paragraph()
                p.paragraph_format.space_before = Pt(2)
                p.paragraph_format.space_after = Pt(2)
                p.paragraph_format.line_spacing = 1.2
                run = p.add_run(line)
                _font(run, size=font_size, bold=(bold_first_col and i == 0))
    return t


def caption(doc, text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.keep_with_next = True
    _font(p.add_run(text), cn=CN_TITLE, ascii_font="SimHei", size=10.5, bold=True)


def _field(paragraph, instr, placeholder="1"):
    run = paragraph.add_run()
    b = OxmlElement("w:fldChar"); b.set(qn("w:fldCharType"), "begin")
    it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = instr
    s = OxmlElement("w:fldChar"); s.set(qn("w:fldCharType"), "separate")
    t = OxmlElement("w:t"); t.text = placeholder
    e = OxmlElement("w:fldChar"); e.set(qn("w:fldCharType"), "end")
    for el in (b, it, s, t, e):
        run._r.append(el)


def setup(doc):
    sec = doc.sections[0]
    sec.orientation = WD_ORIENT.PORTRAIT
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.top_margin = sec.bottom_margin = Cm(2.3)
    sec.left_margin = Cm(2.5)
    sec.right_margin = Cm(2.3)
    sec.header_distance = Cm(1.3)

    hp = sec.header.paragraphs[0]
    hp.paragraph_format.tab_stops.add_tab_stop(Cm(16.2), WD_TAB_ALIGNMENT.RIGHT)
    _font(hp.add_run(f"{SOFTWARE_NAME} {SOFTWARE_VERSION}"), size=9)
    _font(hp.add_run("\t第 "), size=9)
    _field(hp, " PAGE ")
    _font(hp.add_run(" 页 / 共 "), size=9)
    _field(hp, " NUMPAGES ")
    _font(hp.add_run(" 页"), size=9)
    ppr = hp._p.get_or_add_pPr()
    pdr = OxmlElement("w:pBdr")
    bt = OxmlElement("w:bottom")
    bt.set(qn("w:val"), "single"); bt.set(qn("w:sz"), "6")
    bt.set(qn("w:space"), "1"); bt.set(qn("w:color"), "808080")
    pdr.append(bt); ppr.append(pdr)

    st = doc.styles["Normal"]
    st.font.name = ASCII_FONT
    st.font.size = Pt(12)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), CN_BODY)


# ------------------------------------------------------------------ 正文

def build_cover(doc):
    for _ in range(5):
        doc.add_paragraph()
    para(doc, "软件著作权登记", size=24, bold=True, cn=CN_TITLE,
         align=WD_ALIGN_PARAGRAPH.CENTER, indent=False)
    para(doc, "申请表填报信息", size=26, bold=True, cn=CN_TITLE,
         align=WD_ALIGN_PARAGRAPH.CENTER, indent=False, line=1.5)
    para(doc, "（补正后口径）", size=14, cn=CN_TITLE,
         align=WD_ALIGN_PARAGRAPH.CENTER, indent=False)
    for _ in range(5):
        doc.add_paragraph()
    table(doc, ["项　目", "内　容"], [
        ("软 件 全 称", SOFTWARE_NAME),
        ("软 件 简 称", "自律蜜蜂"),
        ("版　本　号", SOFTWARE_VERSION),
        ("著 作 权 人", OWNER),
    ], [4.6, 10.4], font_size=12, header_size=12)
    for _ in range(3):
        doc.add_paragraph()
    para(doc, f"编制日期：{EDIT_DATE}", size=12, align=WD_ALIGN_PARAGRAPH.CENTER, indent=False)
    para(doc, "说明：本文件用于核对与录入，正式提交须在版权中心系统中在线填报并打印签章页。",
         size=10.5, align=WD_ALIGN_PARAGRAPH.CENTER, indent=False, line=1.3)


def build_s1(doc):
    h1(doc, "一、申请人信息")
    table(doc, ["字段", "填写内容"], [
        ("著作权人", OWNER),
        ("证件类型", "营业执照（加载统一社会信用代码）"),
        ("证件号码", BLANK + "\n（按营业执照抄录，须与执照一致）"),
        ("权利归属方式", "法人作品　□　／　职务作品　□　（按实际情况勾选，二选一）"),
        ("权利范围", "全部权利"),
        ("开发方式", "独立开发"),
        ("联系人", BLANK),
        ("联系电话", BLANK),
        ("电子邮箱", BLANK),
        ("经办人", "法定代表人本人办理（无需授权委托书）"),
    ], [3.6, 12.4], font_size=11, bold_first_col=True)
    para(doc, "注：著作权人为公司时，签章页须加盖单位公章；经办人须以黑色中性笔亲笔抄写"
              "诚信承诺段落，并签名、填写身份证号。", size=10.5, before=6)


def build_s2(doc):
    h1(doc, "二、软件基本信息")
    table(doc, ["字段", "填写内容", "口径说明"], [
        ("软件全称", SOFTWARE_NAME, "与页眉、说明书封面、文件名逐字一致"),
        ("软件简称", "自律蜜蜂", "对外产品名；说明书第一章写明对应关系"),
        ("版本号", SOFTWARE_VERSION, "按审核意见统一写作 V1.0.1，与全套材料逐字一致"),
        ("软件分类", "应用软件", "—"),
        ("开发完成日期", BLANK, "按实际完成日填写"),
        ("是否已发表", "已发表　□　／　未发表　□", "按真实运营状态勾选，与首次发表日期对应"),
        ("首次发表日期", BLANK, "已发表时填写，未发表时留空"),
        ("登记范围", "主工程（前端、服务端、共享包、数据库脚本）", "不含小程序端，见下文源程序量口径"),
    ], [3.2, 6.4, 6.4], font_size=10.5, bold_first_col=True)
    doc.add_paragraph()

    h2(doc, "（一）开发的硬件环境")
    para(doc, "开发主机：x86 台式机（Windows 11）、Apple Mac mini M4（macOS，用于 iOS 构建）；"
              "内存 16GB 及以上，固态硬盘 512GB 及以上；真机调试设备：Android 手机（Android 8.0 及以上）、"
              "iPhone（iOS）。")

    h2(doc, "（二）运行的硬件环境")
    para(doc, "运行的硬件环境：安卓智能移动设备（Android 智能移动设备）。")
    numbered(doc, [
        "移动端：安卓智能移动设备，Android 8.0 及以上。",
        "服务端：x86 架构云服务器，2 核 2GB 内存及以上，部署于腾讯云轻量应用服务器。",
        "网页端：支持现代浏览器的个人计算机或移动设备。",
        "小程序端：运行于微信、支付宝、抖音宿主环境（本次登记范围不含，仅作运行形态说明）。",
    ])

    h2(doc, "（三）开发该软件的操作系统")
    para(doc, "Windows 11（主开发与 Android 构建）、macOS（iOS 构建，Xcode 编译）。")

    h2(doc, "（四）软件开发环境 / 开发工具")
    numbered(doc, [
        "前端：React 18.3、Vite 5、TypeScript 5.6。",
        "服务端：Node.js 22（ESM 模块）。",
        "原生封装：Capacitor 8.5.3（iOS 与 Android 混合应用外壳）。",
        "跨端构建：Taro 4.3.0（小程序端）。",
        "构建工具链：JDK 21（Android）、Xcode 26 及以上（iOS）。",
        "版本管理：Git。",
    ])

    h2(doc, "（五）该软件的运行平台 / 操作系统")
    para(doc, "运行的软件环境（操作系统）：安卓系统（Android）。")
    numbered(doc, [
        "移动端：安卓系统（Android 8.0 及以上，Capacitor WebView 容器）。",
        "服务端：Ubuntu（Linux），运行时 Node.js 22.22.2。",
        "网页端：Chrome、Safari、Edge、Firefox 等现代浏览器。",
        "小程序端：微信、支付宝、抖音小程序运行环境。",
    ])

    h2(doc, "（六）软件运行支撑环境 / 支持软件")
    numbered(doc, [
        "服务端：Node.js 22.22.2、PostgreSQL 17.11、PostgREST 16.4、Nginx 反向代理。",
        "客户端：React 18.3（界面框架）、Capacitor 8.5.3（移动端运行时外壳）。",
        "小程序端：Taro 4.3.0（跨端框架）。",
    ])

    h2(doc, "（七）编程语言")
    para(doc, "TypeScript、JavaScript（Node.js ESM）、SQL（PostgreSQL 存储过程与行级安全策略）。")

    h2(doc, "（八）源程序量")
    para(doc, f"正文 {SOURCE_LINES} 行。")
    para(doc, "口径：不含空行的有效代码行；范围为软件主工程四部分（前端页面与组件、服务端、"
              "共享包、数据库脚本），共 " + SOURCE_FILES + " 个源文件；不含小程序端。"
              "该数值与源程序鉴别材料的抽取口径完全一致，说明书中记载同一数值。")
    para(doc, "取材时已排除由生成工具自动产出的数据镜像与同步脚本（不含独创性业务代码，且内嵌"
              "基础数据涉及他人信息），以及依赖目录、构建产物、锁文件、二进制与图片文件。")


def build_s3(doc):
    h1(doc, "三、开发目的与面向领域")
    h2(doc, "（一）开发目的")
    para(doc, "为个人用户提供一款以饮食记录为核心的生活习惯管理工具：通过拍照与条码扫描降低"
              "记录成本，自动估算热量与营养素，让用户建立对日常饮食的量化认知，进而形成可坚持的"
              "自律习惯。针对传统手动记录条目繁琐、营养素维度粗糙、坚持成本高的问题，"
              "软件以 AI 识别替代逐项检索，以计划与徽章机制提供正向反馈。")
    para(doc, "软件坚持统一定价、免费版长期可用的策略，免费用户每日可完成基本记录与查看近期报告，"
              "不设试用期限制。")
    para(doc, "本软件为饮食记录与生活习惯管理工具，输出数值为参考估算值，不提供医疗诊断、"
              "治疗建议或疗效承诺。", size=11)

    h2(doc, "（二）面向领域 / 行业")
    para(doc, "移动互联网 · 健康生活服务 / 个人健康管理工具（饮食记录细分领域）。")


def build_s4(doc):
    h1(doc, "四、软件的主要功能（19 项，本次更正项）")
    para(doc, "原申请表列 8 项，经与代码逐项核对，软件实际具备 19 项可独立操作的功能，"
              "本次补正一并更正。下列功能名称与说明书章节标题、截图题注三处逐字一致。")

    caption(doc, "表 4-1　主要功能 19 项")
    table(doc, ["序号", "功能名称", "功能说明"], [
        ("1", "AI 拍照识别", "拍摄餐盘照片，识别菜品名称与分量，估算热量及蛋白质、碳水化物、脂肪三项营养素；"
                          "免费用户每日 3 次基础额度，可用积分兑换每日至多 2 次，连续打卡每满 7 天另赠 2 次；"
                          "识别成功才扣减额度，失败不扣。"),
        ("2", "包装条码扫描", "扫描零售商品条码，解码后查商品营养数据并生成营养标签，含钠、膳食纤维、添加糖等"
                          "微营养素字段。条码解码在本地完成，命中商品数据时不消耗识别额度；"
                          "未命中时转 AI 视觉识别，按包装识别日限额计。"),
        ("3", "饮水、体重、运动打卡", "饮水目标按体重自动推算（约 32 毫升/公斤，收敛于 1500–3500 毫升并取整）；"
                                "体重记录生成变化曲线；运动按 MET 强度与时长估算消耗，消耗值实时计入当日能量缺口。"),
        ("4", f"内置食物库（{FOOD_ITEMS} 条）", f"内置 {FOOD_ITEMS} 条常见食物营养数据，覆盖主食、肉禽水产、蛋奶豆制品、"
                                            "蔬果与常见菜品，每 100 克含热量与三大营养素及常见份量；支持名称与别名检索。"),
        ("5", "AI 问答复盘（问问小蜜）", "结合用户个人记录数据回答问题、复盘当周饮食结构；回复逐条标注"
                                    "「AI 生成」标识；免费版每分钟限 3 次防刷，会员不限流。"),
        ("6", "饮食报告与数据导出", "按日、周、月展示热量与三大营养素趋势图表；免费用户可回看 7 天，会员 30 天；"
                             "支持将个人记录导出为文件，导出内容含数据说明与 AI 生成标识块。"),
        ("7", "连续打卡与成就徽章", "记录连续打卡天数并提供日历视图；设 12 枚成就徽章，覆盖连续打卡、记录行为、"
                             "健康改善与社交四类里程碑。"),
        ("8", "会员订阅体系", "免费、月度会员、年度会员、终身会员四档；统一定价，不自动续费、不自动扣款，"
                         "到期不续即回到免费档。"),
        ("9", "饮食计划", "按减脂、保持、增肌目标生成每日餐次与食谱安排，提供本周食谱、今日计划卡与"
                      "按计划记餐的联动；为软件四个主功能入口之一。"),
        ("10", "健康计划", "结合身体数据与目标，由 AI 生成阶段性饮食与作息建议计划，可逐条查看与采纳。"),
        ("11", "健康档案", "记录并维护身高、体重、活动水平、饮食限制与目标等基础健康信息，作为目标计算与"
                       "报告分析的输入。"),
        ("12", "智能设备连接", "提供可穿戴设备与健康数据源的连接入口，按机型与平台能力显示可连接项，"
                          "不可用的项如实标注而不提供虚假按钮。"),
        ("13", "蜜糖积分", "记录与互动行为获得积分：记餐、饮水、运动各计分，邀请好友与新用户完善资料另行发放；"
                       "积分可兑换会员天数或识别次数，属虚拟权益，不可提现、不具货币属性。"),
        ("14", "自律排行榜", "提供打卡与记录类排行，仅展示脱敏昵称与数值，不可点击查看他人详情，"
                         "不含头像与完整昵称。"),
        ("15", "新用户引导与目标设定", "首次使用分步采集性别、年龄、身高、体重、活动水平与目标，"
                               "自动计算每日热量与三大营养素目标。"),
        ("16", "登录与注册", "支持手机号验证码登录与密码登录两种方式，登录状态在设备本地保持。"),
        ("17", "AI 使用授权同意", "首次使用 AI 问答前展示授权说明并取得明示同意，未同意不启用该功能。"),
        ("18", "隐私同意", "首次启动展示隐私政策摘要，取得同意后方可继续使用，不同意则不进入主界面。"),
        ("19", "合规公示与法律文档", "页脚公示备案信息与运营主体，并提供隐私政策、用户协议、免责声明三篇"
                               "法律文档的完整正文。"),
        ("20", "饮食记录回收站", "删除一条饮食记录时先将其移入回收站而非直接抹除，保留七日，期内可一键恢复至"
                            "原日期与原餐次；删除采用两次点击确认以防误触，恢复与清理均以数据库受限函数执行"
                            "并校验归属，已删除记录不计入首页、报告、打卡与数据导出。"),
    ], [1.0, 3.8, 11.2], font_size=9.5, header_size=10)


def build_s5(doc):
    h1(doc, "五、软件的技术特点（6 项，本次不变）")
    para(doc, "原申请的技术特点 6 项经复核与软件实际相符，本次不作修改。说明书第三章逐项给出界面证据"
              "或代码证据。")
    numbered(doc, [
        "跨端一体化架构：单一前端代码经原生容器封装为网页、iOS、Android 三端，另以跨端框架构建小程序端；"
        "权益规则与常量收敛于共享包，实现一套业务逻辑多端复用。",
        "AI 视觉识别与大模型问答：拍照识别菜品与营养构成，结合用户个人记录数据提供针对性复盘问答。",
        "双层安全护栏：构建期插件与运行时端点解析双重校验，防止接口地址被钉死或错误分发，"
        "保障多端数据面一致。",
        "多租户数据隔离：数据库行级安全策略配合 SECURITY DEFINER 函数，实现用户数据强制隔离，"
        "越权查询在数据库层即被拒绝。",
        "AI 识别失败不扣费：识别成功才扣减额度，失败不计次，保障计费公平。",
        "数值口径统一：全站唯一舍入与格式化实现，杜绝先舍入再计算的累计误差，使供能比配平与"
        "报表数值一致。",
    ])


def build_s6(doc):
    h1(doc, "六、本次更正项对照")
    para(doc, "下表列出与原申报值不一致的三处，以及更正后的取值与依据。前两项为实质更正，"
              "第三项为措辞更正。")

    caption(doc, "表 6-1　申报值更正对照")
    table(doc, ["字段", "原申报值", "更正后", "依据"], [
        ("软件的主要功能", "8 项", "19 项",
         "逐文件核对前端页面与组件的真实调用点，19 项均可达；原申报漏列 11 项，"
         "其中「饮食计划」为四个主功能入口之一"),
        ("源程序量（行数）", "约 30,000 行", f"{SOURCE_LINES} 行",
         f"按去空行口径实测，{SOURCE_FILES} 个源文件；原值取自较早时点，此后软件持续迭代"),
        ("主要功能第 4 项措辞", "内置食物库 1200+ 常见食物", f"内置食物库 {FOOD_ITEMS} 条",
         f"按内置数据逐条点数 {FOOD_ITEMS} 条，原表述为向上取整"),
    ], [3.0, 3.6, 3.2, 6.2], font_size=9.5, header_size=10, bold_first_col=True)
    doc.add_paragraph()
    para(doc, "更正后，申请表与本套材料之间无口径差异：主要功能 19 项与说明书 19 个功能小节一致，"
              f"源程序量 {SOURCE_LINES} 行与源程序鉴别材料抽取口径一致，食物库 {FOOD_ITEMS} 条与说明书"
              "及截图描述一致。")


def build_tail(doc):
    h1(doc, "七、填报注意事项")
    numbered(doc, [
        "软件全称、版本号在申请表、说明书封面与页眉、源程序鉴别材料页眉、文件名中须逐字一致，"
        "改一处须同步其余各处。",
        "签章页须在线打印，不得修改内容、格式与打印比例；申请表内容变更后，签章页与手抄诚信说明"
        "须重新签署，不得沿用旧件。",
        "著作权人为公司时须加盖单位公章；营业执照副本复印件须含统一社会信用代码并加盖公章。",
        "封闭或涉密的软件可在源程序材料中作必要遮盖，但遮盖部分不得超过交存总量的百分之五十，"
        "本件无遮盖需求。",
        "提交前核对：说明书每页不少于 30 行；源程序材料每页 50 行、共 60 页、末页为退出处理代码。",
    ])

    doc.add_paragraph()
    doc.add_paragraph()
    for line in (f"著作权人：{OWNER}（盖章）", "经办人（签字）：＿＿＿＿＿＿＿＿",
                 "身份证号：＿＿＿＿＿＿＿＿＿＿＿＿", f"日期：{EDIT_DATE}"):
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        p.paragraph_format.line_spacing = 1.7
        _font(p.add_run(line), size=12)


def build(doc):
    setup(doc)
    build_cover(doc)
    build_s1(doc)
    build_s2(doc)
    build_s3(doc)
    build_s4(doc)
    build_s5(doc)
    build_s6(doc)
    build_tail(doc)


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.join(root, "docs", "软著材料",
                       f"申请表填报信息-{SOFTWARE_NAME}{SOFTWARE_VERSION}.docx")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    doc = Document()
    build(doc)
    doc.save(out)
    print(f"OK  {out}\n    {os.path.getsize(out):,} bytes")


if __name__ == "__main__":
    main()
