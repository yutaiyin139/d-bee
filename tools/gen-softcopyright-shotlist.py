# -*- coding: utf-8 -*-
"""生成《界面截图拍摄脚本》DOCX —— 37 张逐图作业单。

用途：用户拿一台真机照此点一遍即可完成全部截图，不用翻长文档。
每图给出：入口路径、操作动作、必须拍到的内容、保存文件名。

保存文件名约定 figNN.png（NN 为图号），放入 docs/软著材料/图/，
然后运行 tools/insert-manual-figures.py 自动替换说明书里的 37 个占位框。

用法：python tools/gen-softcopyright-shotlist.py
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

# (图号, 功能, 入口路径, 操作, 必须拍到, 文件名)
SHOTS = [
    (1, "隐私同意", "首次安装后打开软件", "阅读提示页，暂不点同意", "同意与不同意两个按钮、协议链接", "fig01.png"),
    (2, "登录注册", "隐私同意后进入", "停在登录页，不填内容", "手机号框、验证码框、获取验证码、全部登录方式", "fig02.png"),
    (3, "密码登录", "登录页 →「点此用密码登录」", "点击切换，不填密码", "密码输入框与切换后的界面", "fig03.png"),
    (4, "引导第一步", "首次登录后自动进入", "停在第一步", "性别、出生年份、身高", "fig04.png"),
    (5, "引导第二步", "第一步 →「下一步」", "停在第二步", "当前体重、活动水平五档", "fig05.png"),
    (6, "目标计算结果", "第二步 →「下一步」→ 第三步完成", "填目标与速率后点完成", "每日热量目标与三大营养素目标数值", "fig06.png"),
    (7, "今日首页", "底部导航「今日」", "停留首页，不弹窗", "能量环、三餐列表、饮水/体重/运动卡、底部导航", "fig07.png"),
    (8, "饮水打卡", "首页 → 饮水卡片", "点一个容量快捷按钮后可再点开自定义", "已饮毫升、目标值、进度条、容量按钮", "fig08.png"),
    (9, "体重记录", "首页 → 体重卡片", "弹出录入后填一个数值", "体重输入、上次记录与变化量", "fig09.png"),
    (10, "运动记录", "首页 → 运动卡片", "选一项运动并填时长", "运动类型、时长、估算消耗、缺口变化", "fig10.png"),
    (11, "打卡日历", "首页顶部 → 连续打卡天数", "进入日历，停在当月", "打卡高亮格、连续天数", "fig11.png"),
    (12, "成就徽章", "「我的」→ 成就徽章", "进入徽章墙，可点一枚未解锁", "12 枚徽章、解锁与未解锁状态、条件说明", "fig12.png"),
    (13, "记一餐入口", "首页 → 某餐次「记一餐」", "打开记录抽屉", "餐次选择、三个入口、条目区、合计栏", "fig13.png"),
    (14, "相机取景", "记一餐 →「拍照识别」", "首次会弹权限说明，允许；对准餐盘或选相册", "权限说明弹窗或取景画面（二选一，优先权限弹窗）", "fig14.png"),
    (15, "识别结果", "拍照后等待识别完成", "停在结果列表，勿改动", "食物名、分量、热量、三营养素、「AI 生成」标识", "fig15.png"),
    (16, "营养解读", "结果页 →「营养解读」/「饮食体检」", "打开解读面板", "解读文案与 AI 标识", "fig16.png"),
    (17, "扫码取景", "记一餐 →「扫码」", "对准包装条码", "对焦框、手电筒、手动输入入口", "fig17.png"),
    (18, "营养标签", "扫码识别成功后自动跳转", "停在标签页", "营养成分表，含钠/膳食纤维/添加糖", "fig18.png"),
    (19, "食物库列表", "记一餐 →「手动搜索」", "进入食物库，可搜一个词", "搜索框、分类滑条、列表条目与每份热量", "fig19.png"),
    (20, "食物详情", "食物库 → 点任一食物", "停在详情页", "每 100 克营养、常见份量、份量调整", "fig20.png"),
    (21, "计划主页", "底部导航「计划」", "进入计划主页", "目标、今日计划卡、本周食谱入口", "fig21.png"),
    (22, "本周食谱", "计划主页 →「本周食谱」", "停在本周视图", "七天排列与各餐次菜品", "fig22.png"),
    (23, "今日计划卡", "计划主页中部", "停在此卡", "今日三餐与加餐建议内容", "fig23.png"),
    (24, "健康计划", "「我的」→ 健康计划", "打开并展开一条建议", "身体数据摘要、建议条目、「AI 生成」标识、采纳按钮", "fig24.png"),
    (25, "健康档案", "「我的」→ 健康档案", "停在档案页", "基本信息、身体数据、活动水平、目标、饮食限制", "fig25.png"),
    (26, "智能设备", "「我的」→ 智能设备连接", "停在设备列表", "设备项、支持状态、连接按钮与不可用说明", "fig26.png"),
    (27, "AI 问答", "首页悬浮入口 → 打开面板", "问一个问题并等到回复", "标题 AI 标识、回复气泡底部标识、输入区上方提示（同框）", "fig27.png"),
    (28, "AI 授权", "首次点击问答入口", "弹出授权说明，暂不点同意", "说明段落、同意与暂不使用两个按钮", "fig28.png"),
    (29, "趋势报告", "底部导航「报告」", "停在报告页", "时间范围切换、热量趋势图与目标线、供能比", "fig29.png"),
    (30, "导出入口", "「我的」→ 数据管理区", "点击「导出全部数据」后可停在确认说明", "导出按钮与确认说明（含范围与格式）", "fig30.png"),
    (31, "导出文件内容", "导出后在文件管理器打开该文件", "打开文本/JSON 查看器", "按类别分组的记录 + 末尾 AI 标识块（同一张图要能看到标识块）", "fig31.png"),
    (32, "蜜糖积分", "「我的」→ 蜜糖积分", "停在积分页", "余额、兑换区三项、明细列表", "fig32.png"),
    (33, "排行榜", "「我的」→ 排行榜", "停在榜单，可切到另一榜", "名次、脱敏昵称、本人高亮、底部「昵称已脱敏」", "fig33.png"),
    (34, "付费墙四档", "「我的」→ 会员，或触及受限功能时自动弹出", "停在付费墙", "四档价格、全部支付渠道（不得隐藏）、不自动续费说明", "fig34.png"),
    (35, "价格与权益对比", "付费墙 → 展开权益对比", "展开对比表", "免费与会员逐项差异、价格明细", "fig35.png"),
    (36, "页脚备案信息", "「我的」→ 滑动到页面最底", "停住不动", "运营主体、ICP 备案号、公安备案号、法律文档入口（号须清晰可读）", "fig36.png"),
    (37, "法律文档正文", "页脚 → 隐私政策（或用户协议）", "打开正文", "文档标题与正文，字迹清晰", "fig37.png"),
]


def _font(run, cn="等线", ascii_font="Calibri", size=11, bold=False):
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


def para(doc, text="", size=11, bold=False, cn="等线", indent=True, before=0, after=2, line=1.3):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.space_after = Pt(after)
    p.paragraph_format.line_spacing = line
    if indent:
        _indent(p)
    _font(p.add_run(text), cn=cn, size=size, bold=bold)
    return p


def numbered(doc, items, size=11):
    for i, item in enumerate(items, 1):
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.space_before = Pt(0)
        pf.space_after = Pt(0)
        pf.line_spacing = 1.3
        pf.left_indent = Cm(0.74)
        _font(p.add_run(f"{i}．{item}"), size=size)


def h1(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(12)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.keep_with_next = True
    _font(p.add_run(text), cn="黑体", ascii_font="SimHei", size=14, bold=True)


def table(doc, headers, rows, widths, font_size=9, header_size=9.5):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    t._tbl.tblPr.append(layout)
    for i, h in enumerate(headers):
        c = t.rows[0].cells[i]
        c.width = Cm(widths[i])
        p = c.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(1)
        p.paragraph_format.space_after = Pt(1)
        p.paragraph_format.line_spacing = 1.1
        _font(p.add_run(h), cn="黑体", ascii_font="SimHei", size=header_size, bold=True)
    tr = t.rows[0]._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    el.set(qn("w:val"), "true")
    tr.append(el)
    for row in rows:
        r = t.add_row()
        for i, v in enumerate(row):
            c = r.cells[i]
            c.width = Cm(widths[i])
            for j, line in enumerate(str(v).split("\n")):
                p = c.paragraphs[0] if j == 0 else c.add_paragraph()
                p.paragraph_format.space_before = Pt(1)
                p.paragraph_format.space_after = Pt(1)
                p.paragraph_format.line_spacing = 1.1
                if i == 0:
                    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                _font(p.add_run(line), size=font_size)
    return t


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
    sec.orientation = WD_ORIENT.LANDSCAPE
    sec.page_width, sec.page_height = Cm(29.7), Cm(21)
    sec.top_margin = sec.bottom_margin = Cm(1.8)
    sec.left_margin = Cm(1.8)
    sec.right_margin = Cm(1.6)

    hp = sec.header.paragraphs[0]
    hp.paragraph_format.tab_stops.add_tab_stop(Cm(26.3), WD_TAB_ALIGNMENT.RIGHT)
    _font(hp.add_run(f"{SOFTWARE_NAME} {SOFTWARE_VERSION}　界面截图拍摄脚本"), size=9)
    _font(hp.add_run("\t第 "), size=9)
    _field(hp, " PAGE ")
    _font(hp.add_run(" 页 / 共 "), size=9)
    _field(hp, " NUMPAGES ")
    _font(hp.add_run(" 页"), size=9)

    st = doc.styles["Normal"]
    st.font.name = "Calibri"
    st.font.size = Pt(11)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), "等线")


def build(doc):
    setup(doc)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(4)
    _font(p.add_run("界面截图拍摄脚本（37 张）"), cn="黑体", ascii_font="SimHei", size=18, bold=True)
    para(doc, "用途：软著补正材料中的全部功能界面截图。本表按界面顺序排列，照此点一遍即可完成采集；"
              "拍完把文件命名为下方「保存文件名」列的名称，全部放入 docs/软著材料/图/ 目录，"
              "再运行插图工具，说明书中的 37 个占位框会被自动替换为真实截图。",
         size=10.5, after=8)

    h1(doc, "一、开拍前的四条纪律")
    numbered(doc, [
        "用正式发布的版本，安装在真实设备上操作。不使用网页预览环境、不使用模拟器、不使用演示页面。",
        "用真实注册账号，事先连续记录几天饮食与打卡，让首页与报告页的趋势是真实数据，经得起对照。",
        "截图用设备原生截屏，保存为 PNG，不解码转 JPG、不二次压缩、不缩放。",
        "不裁切、不拼接、不加边框、不加箭头标注、不加营销文案。一张图对应一个完整界面。",
    ], size=10.5)
    para(doc, "说明：本套截图与提交应用商店的商店截图是两套材料，商店截图带营销文案与装饰，不得混入本套。",
         size=10, before=4, after=8)

    h1(doc, "二、37 张逐图作业单")
    table(doc, ["图号", "功能", "从哪进入", "怎么操作", "必须拍到（否则重拍）", "保存文件名"],
          [(f"{no:02d}", fn, entry, act, must, fname) for no, fn, entry, act, must, fname in SHOTS],
          [1.1, 2.6, 5.4, 5.0, 8.2, 2.2], font_size=8.5, header_size=9)

    h1(doc, "三、拍完后的两步收尾")
    numbered(doc, [
        "把 37 个 PNG 放进 docs/软著材料/图/，文件名严格为 fig01.png 至 fig37.png。",
        "运行 python tools/insert-manual-figures.py，脚本会把说明书中的占位框替换为对应截图并保持图题编号；"
        "随后用 Word 打开说明书，检查图片宽度与分页，必要时微调。",
    ], size=10.5)

    h1(doc, "四、常见退件原因（对照自查）")
    numbered(doc, [
        "截图里出现演示数据或占位文字（如「小蜜蜂」「示例」），审查时会被认定为非真实运行状态。",
        "付费墙隐藏了部分支付渠道。为过应用商店审核可以隐藏，为软著补正必须完整展示。",
        "弹窗类只截了打开态，没有触发前的界面，导致无法说明该功能如何进入。",
        "截图分辨率过低，营养成分表或备案号读不清。",
        "同一功能用了不同端的截图，界面风格混杂，无法证明是同一版本的软件。",
    ], size=10.5)


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.join(root, "docs", "软著材料",
                       f"界面截图拍摄脚本-{SOFTWARE_NAME}{SOFTWARE_VERSION}.docx")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    doc = Document()
    build(doc)
    doc.save(out)
    print(f"OK  {out}\n    {os.path.getsize(out):,} bytes")


if __name__ == "__main__":
    main()
