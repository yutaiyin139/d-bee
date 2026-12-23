# -*- coding: utf-8 -*-
"""生成小红书推广图文（合规口径）。

合规红线（见 docs/产品能力与运营现状梳理-2026-11-27.md）：
- 禁医疗诊断/治疗/减肥疗效/筛查，禁「N天瘦X斤」
- 禁宣传食谱数量/名称（合规清洗未拍板）
- 禁 BMI 诊断色带、燃脂心率区间
- 数值均为参考估算值，不构成医疗建议
- 不展示价格硬广（小红书对硬广敏感）
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, "output", "xhs-promo")
os.makedirs(OUT, exist_ok=True)

W, H = 1080, 1440
BG_TOP = (255, 251, 240)
BG_BOT = (252, 232, 186)
HONEY = (240, 160, 30)
HONEY_D = (198, 122, 12)
DEEP = (92, 58, 8)
BROWN = (122, 80, 20)
COMB = (243, 214, 150)
WHITE = (255, 255, 255)

FB = "C:/Windows/Fonts/msyhbd.ttc"
FR = "C:/Windows/Fonts/msyh.ttc"


def font(size, bold=True):
    return ImageFont.truetype(FB if bold else FR, size)


def gradient():
    img = Image.new("RGB", (W, H))
    px = img.load()
    for y in range(H):
        t = y / H
        c = tuple(int(BG_TOP[i] + (BG_BOT[i] - BG_TOP[i]) * t) for i in range(3))
        for x in range(W):
            px[x, y] = c
    return img


def hexpts(cx, cy, r):
    return [(cx + r * math.cos(math.radians(60 * i - 30)),
             cy + r * math.sin(math.radians(60 * i - 30))) for i in range(6)]


def honeycomb(img, alpha=40, r=64):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    dx, dy = 1.5 * r, math.sqrt(3) * r
    col = 0
    x = -r
    while x < W + r:
        y = -r + (col % 2) * (dy / 2)
        row = 0
        while y < H + r:
            pts = hexpts(x, y, r)
            d.line(pts + [pts[0]], fill=(*HONEY_D, alpha), width=2)
            y += dy
            row += 1
        x += dx
        col += 1
    img.paste(Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB"))


def text(d, xy, s, f, fill, anchor=None):
    d.text(xy, s, font=f, fill=fill, anchor=anchor)


def wrap(d, s, f, maxw):
    lines, cur = [], ""
    for ch in s:
        if ch == "\n":
            lines.append(cur); cur = ""
            continue
        t = cur + ch
        if d.textlength(t, font=f) <= maxw:
            cur = t
        else:
            lines.append(cur); cur = ch
    if cur:
        lines.append(cur)
    return lines


def paragraph(d, xy, s, f, fill, maxw, lh):
    x, y = xy
    for ln in wrap(d, s, f, maxw):
        text(d, (x, y), ln, f, fill)
        y += lh
    return y


def pill(d, xy, s, f, fg, bg, padx=26, pady=14):
    x, y = xy
    w = d.textlength(s, font=f) + padx * 2
    h = f.size + pady * 2
    d.rounded_rectangle([x, y, x + w, y + h], radius=h // 2, fill=bg)
    text(d, (x + w / 2, y + h / 2), s, f, fg, anchor="mm")
    return x + w


def brand_bar(d):
    d.rounded_rectangle([56, 52, 430, 118], radius=33, fill=(255, 255, 255))
    d.ellipse([74, 66, 104, 96], fill=HONEY)
    text(d, (120, 68), "D-Bee 自律蜜蜂", font(24), DEEP)


def disclaimer(d, y=H - 92):
    text(d, (W / 2, y), "营养数值为参考估算值 · 不构成医疗建议", font(21, False), BROWN, anchor="mm")


def cover():
    img = gradient(); honeycomb(img)
    d = ImageDraw.Draw(img)
    # 顶部品牌
    d.rounded_rectangle([60, 56, 470, 128], radius=36, fill=(255, 255, 255))
    d.ellipse([82, 70, 116, 104], fill=HONEY)
    text(d, (134, 70), "D-Bee 自律蜜蜂", font(28), DEEP)
    # 主标题
    text(d, (W / 2, 400), "让每一口", font(112), DEEP, anchor="mm")
    text(d, (W / 2, 540), "都吃得明白", font(112), HONEY_D, anchor="mm")
    # 副标题
    text(d, (W / 2, 690), "AI 智能饮食记录 · 拍照即识别", font(38, False), BROWN, anchor="mm")
    # 三个卖点胶囊
    y = 900
    x = 132; x = pill(d, (x, y), "拍照识别", font(30), WHITE, HONEY, 30, 18) + 20
    x = pill(d, (x, y), "条码扫描免费", font(30), WHITE, HONEY, 30, 18)
    y2 = 990
    x = 210; x = pill(d, (x, y2), "卡路里追踪", font(30), WHITE, HONEY, 30, 18) + 20
    x = pill(d, (x, y2), "打卡激励", font(30), WHITE, HONEY, 30, 18)
    # 底部
    text(d, (W / 2, 1260), "官网 d-bee.cn/download 下载安卓版", font(30, False), BROWN, anchor="mm")
    text(d, (W / 2, 1340), "本工具仅作饮食记录，非医疗器械，不提供医疗建议", font(21, False), BROWN, anchor="mm")
    img.save(os.path.join(OUT, "01-封面.png"))
    return img


def feature(title, lines, src, crop_y, filename, tag):
    img = gradient(); honeycomb(img, alpha=32)
    d = ImageDraw.Draw(img)
    brand_bar(d)
    text(d, (60, 158), title, font(58), DEEP)
    y = 268
    for line in lines:
        y = paragraph(d, (60, y), line, font(30, False), BROWN, W - 120, 46) + 14
    # 截图卡片
    shot = Image.open(src).convert("RGB")
    cw, ch = 940, 720
    top, bottom = crop_y[0], crop_y[1]
    shot = shot.crop((0, top, shot.width, bottom))
    scale = cw / shot.width
    shot = shot.resize((cw, int(shot.height * scale)), Image.LANCZOS)
    if shot.height > ch:
        shot = shot.crop((0, 0, cw, ch))
    else:
        pad = Image.new("RGB", (cw, ch), WHITE)
        pad.paste(shot, (0, (ch - shot.height) // 2))
        shot = pad
    mask = Image.new("L", (cw, ch), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, cw - 1, ch - 1], radius=28, fill=255)
    card = Image.new("RGB", (cw + 12, ch + 12), (255, 255, 255))
    x0, y0 = (W - cw) // 2, y + 24
    card.paste(shot, (6, 6), mask)
    d.rounded_rectangle([x0 - 6, y0 - 6, x0 + cw + 6, y0 + ch + 6], radius=34, outline=COMB, width=3)
    img.paste(card, (x0 - 6, y0 - 6))
    d = ImageDraw.Draw(img)
    pill(d, (60, H - 170), tag, font(26), WHITE, HONEY_D, 24, 12)
    disclaimer(d)
    img.save(os.path.join(OUT, filename))


def download_page():
    img = gradient(); honeycomb(img, alpha=36)
    d = ImageDraw.Draw(img)
    brand_bar(d)
    text(d, (60, 170), "免费版就能用", font(64), DEEP)
    text(d, (60, 268), "不用先付费，也不用被广告打扰", font(34, False), BROWN)
    items = [
        ("A", "每日免费 AI 识别", "拍照记一餐，识别失败还退还次数"),
        ("B", "条码扫描不限次", "包装食品营养标签，永久免费"),
        ("C", "7 天饮食趋势", "看得见的记录，帮忙复盘每一餐"),
    ]
    y = 380
    for icon, t, sub in items:
        d.rounded_rectangle([60, y, W - 60, y + 210], radius=30, fill=(255, 255, 255))
        text(d, (110, y + 66), icon, font(56), HONEY_D)
        text(d, (215, y + 52), t, font(38), DEEP)
        text(d, (215, y + 118), sub, font(26, False), BROWN)
        y += 232
    d.rounded_rectangle([60, 1130, W - 60, 1290], radius=34, fill=HONEY)
    text(d, (W / 2, 1180), "安卓下载：d-bee.cn/download", font(40), WHITE, anchor="mm")
    text(d, (W / 2, 1244), "应用商店 / 官网搜索「自律蜜蜂」", font(28, False), WHITE, anchor="mm")
    text(d, (W / 2, 1350), "本工具仅作饮食记录，非医疗器械，不提供医疗建议", font(21, False), BROWN, anchor="mm")
    img.save(os.path.join(OUT, "06-下载.png"))


if __name__ == "__main__":
    cover()
    v5 = os.path.join(BASE, "output", "review-assets", "v5")
    feature("拍一张，自动算好热量", [
        "对着餐盘拍照，AI 自动识别菜名与分量，",
        "热量、蛋白质、碳水、脂肪一起算好。",
        "识别失败不扣次数，也能文字描述或手动记。",
    ], os.path.join(v5, "iphone-6.1__02-logmeal.png"), (800, 2500),
        "02-拍照识别.png", "拍照识别 · AI 估算")
    feature("一餐一记，账本很清晰", [
        "今日热量进度、三大营养素配比一眼看清，",
        "卡路里追踪给下一餐的建议，记录这件事变简单。",
    ], os.path.join(v5, "iphone-6.1__01-today.png"), (200, 2000),
        "03-今日账本.png", "记录 · 复盘")
    feature("食物库随手查，省去重复输入", [
        "最近吃过一点就记上，复用不扣次数；",
        "按主食、肉类、蔬菜等分类查找，手动录入永久免费。",
    ], os.path.join(v5, "iphone-6.1__03-foodlib.png"), (800, 2500),
        "04-食物库.png", "食物库 · 免费")
    download_page()
    print("done ->", OUT)
    for f in sorted(os.listdir(OUT)):
        print(" ", f, os.path.getsize(os.path.join(OUT, f)))
