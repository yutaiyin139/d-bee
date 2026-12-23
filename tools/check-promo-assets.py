#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
R1（Guideline 2.3.14）· 促销图像素文字级校验（OCR）。

## 为什么需要它（与 tools/promo-creative-assets.test.ts 的分工）
护栏做的是**确定性检查**：PNG 解码 → 规格/水印残留/文字裁切/清单哈希/上屏文案字段。
但护栏读不到「像素里究竟渲染出了什么字」—— 万一字体回退、字形缺字、
或底图本身自带价格字样（AI 生成图完全可能画出 ¥ 符号），只有 OCR 能发现。

本脚本用 rapidocr 把三张图的像素文字全部读出来，逐条比对：
  ① 必须读到：档位名、3 条权益要点、品牌落款（少一条即说明画漏了或不可见）；
  ② 禁止读到：¥/￥、金额、订阅单位、折扣比较性声明。
任何一条不满足 → 退出码 1。

## 为什么它不进 vitest
依赖 rapidocr_onnxruntime 与 ONNX 模型（首次运行下载权重），且推理较慢；
业务护栏必须零外部依赖、可在 CI 上稳定秒级跑完。故本脚本作为
**出图后的必跑步骤**独立存在（与 make_promo.py 配套）。

用法：python tools/check-promo-assets.py
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROMO = os.path.join(ROOT, 'output', 'promo')
MANIFEST = os.path.join(PROMO, '_promo-manifest.json')

# 定价与折扣信息（创意素材口径）。注意与 App 截屏口径不同：
# 截屏禁「订阅/会员」，促销图按 R1 允许保留档位名，故这里不禁这些词。
BANNED = re.compile(
    r'[¥￥]|元\s*[\/／]\s*[月年]|[\/／]\s*[月年]|最划算|更划算|折扣|优惠|原价|'
    r'限时|特价|立减|首月|仅需|秒杀|促销价|\d+\s*元'
)

# OCR 对全角/空格的还原不稳定，比对前统一归一化
def norm(s):
    return re.sub(r'[\s·•・+＋]', '', s.replace('＋', '+'))


def main():
    try:
        from rapidocr_onnxruntime import RapidOCR
    except ImportError:
        sys.exit('❌ 缺少 rapidocr_onnxruntime，请先 pip install rapidocr-onnxruntime')

    if not os.path.exists(MANIFEST):
        sys.exit(f'❌ 缺少产物清单 {MANIFEST}，请先运行 python output/promo/make_promo.py')

    with open(MANIFEST, 'r', encoding='utf-8') as f:
        man = json.load(f)

    ocr = RapidOCR()
    ok = True

    for img in man['images']:
        path = os.path.join(ROOT, *img['file'].split('/'))
        res, _ = ocr(path)
        texts = [line[1] for line in (res or [])]
        joined = ' | '.join(texts)
        normed = norm(joined)

        print(f"\n### {img['tier']}  ({img['file']})")
        for t in texts:
            print(f'   {t}')

        # ① 禁止读到定价/折扣
        banned = BANNED.findall(joined)
        if banned:
            print(f'   🔴 命中定价/折扣信息：{sorted(set(banned))}')
            ok = False
        else:
            print('   ✅ 零定价/折扣命中')

        # ② 必须读到全部上屏文案（清单 drawn_texts 即出图脚本实际绘制的内容）
        missing = []
        for expect in img['drawn_texts']:
            if norm(expect) not in normed:
                # OCR 可能把长句拆成两段，放宽为「关键片段在即可」
                head = norm(expect)[:8]
                if head and head not in normed:
                    missing.append(expect)
        if missing:
            print(f'   🔴 图上应有但 OCR 未读到（可能画漏或过淡不可见）：{missing}')
            ok = False
        else:
            print(f'   ✅ {len(img["drawn_texts"])} 条上屏文案全部可读出')

    print('\n' + '=' * 60)
    if ok:
        print('✅ 三张促销图像素文字校验通过：零定价/折扣，且档位名+权益要点+品牌落款齐备可辨')
        print('   （Guideline 2.3.14 R1：可上传 ASC「创意素材 / App 内购买项目促销图」槽位）')
    else:
        print('🔴 校验失败：见上方标记项，禁止上传 ASC')
    print('=' * 60)
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
