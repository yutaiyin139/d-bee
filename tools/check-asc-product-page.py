#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
App Store 产品页（iPhone / 中国区）填报包 · 真源对账 + 字数实测 + 文档同步校验

用法：
    python tools/check-asc-product-page.py            # 全量校验（exit 0 = 可照抄填 ASC）
    python tools/check-asc-product-page.py --print    # 额外打印各字段定稿（供复制进 ASC / 同步进 md）
    python tools/check-asc-product-page.py --json     # 机器可读输出（供 tools/asc-copy-consistency.test.ts 消费）

────────────────────────────────────────────────────────────────────────────
为什么这个脚本要「组装」文案，而不是把定稿写死在这里（2026-12-22 改写）
────────────────────────────────────────────────────────────────────────────
改写前，本脚本的 FIELDS 里是一份**人工撰写的完整 ASC 描述副本**，
docs/AppStore产品页-填报包-2026-10-28.md §三 里还有第二份。两份副本都已漂出事故：

  🔴 描述把 3 条**已从代码里撤销**的能力当成 Pro 权益在卖：
     · 「个性化完整膳食计划与长期规划」
     · 「宏量营养素深度分析」
     · 免费版「完善资料可再领拍照次数」
     `src/content/membership.ts` 的注释逐条记载了删除原因（2026-11-03 / 2026-11-13）：
     注册引导里的 generatePlan 对免费用户也跑一次、App 内**没有**独立的长期规划入口、
     宏量数字在免费报告里已展示（不是 Pro 专属）、完善资料实际发的是**蜜糖积分**
     而不是拍照次数（`src/state/plan.tsx` 的 `grantHoney`）。
     → 商店元数据宣称 App 里没有的能力 = Guideline 2.3.1（元数据与实际不符）
       + 《广告法》第 4 条虚假宣传，是本次拒审整改最不该留的一类问题。
  🔴 描述与 IAP 描述里写死 ¥ 金额（¥18 / ¥128 / ¥298 / 「约 ¥10.7/月」）。
     `packages/shared/src/rules/index.ts` 早已把这条纪律写成注释：iOS 分支
     「绝不回退硬编码价」，只用 App Store 拉到的真实价；写死一份 = 又多一个价格副本，
     调价/换区/汇率变动后就是「商店价与文案价不符」。

修法与本项目其余护栏同一条纪律（单一真源）：
  真源 `src/content/membership.ts` + `packages/shared`（配额常量 / PRODUCTS 档位名）
    ──node tools/export-membership-copy.mjs──▶ tools/membership-copy.json
    ──本脚本按「挑选规则」逐字取条目──▶ 组装出 ASC 各字段定稿
    ──本脚本再反向校验──▶ docs/*.md 里的代码块必须与定稿**逐字一致**

于是权益条目、档位名、所有数字都只有**一份**来源；md 从「第二份副本」降级为
「定稿的可读快照」，一旦落后就报红并给出修法。

📌 编辑取舍仍然存在（哪些免费权益上商店页、段落怎么组织），但取舍只挑**真源原文**，
   不改写文字、不重写数字 —— 挑选规则见 FREE_PICKS / IAP_PICKS，命中数不等于 1 即报红。

历史护栏（保留）：
  11-07 法务 URL 护栏。原 IP 深链 http://150.158.51.106/legal/* 今日实测 404，
  照抄填 ASC 会触发 Guideline 2.1 拒审；三条必须为 HTTPS + d-bee.cn + 带尾斜杠。
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COPY_JSON = ROOT / "tools" / "membership-copy.json"
# 🔴 会被照抄进 ASC 的**全部**文档载体都要对账，少一份就多一份会漂的副本
DOC_MDS = (
    ROOT / "docs" / "AppStore产品页-填报包-2026-10-28.md",
    ROOT / "docs" / "ASC表单填报答案-2026-11-07.md",
    ROOT / "docs" / "ASC配置-建App与配商品-操作清单-2026-10-25.md",
)

LIMITS = {
    "App 名称": 30,
    "副标题": 30,
    "关键词": 100,
    "推广文本": 170,
    "描述": 4000,
    "版权": 200,
    "IAP 月订阅描述": 45,
    "IAP 年订阅描述": 45,
    "IAP 终身买断描述": 45,
    "IAP 月订阅显示名": 30,
    "IAP 年订阅显示名": 30,
    "IAP 终身买断显示名": 30,
}

LEGAL_URLS = (
    "https://d-bee.cn/legal/privacy/",
    "https://d-bee.cn/legal/terms/",
    "https://d-bee.cn/legal/disclaimer/",
)

# Apple Guideline 3.1.2 要求的订阅披露六要素（缺一即可能被判「订阅信息不完整」）
REVIEW_ESSENTIALS = ("自动续订", "恢复购买", "管理或取消", "24 小时", "隐私政策", "用户协议")

# ── 对外文案里绝不允许出现的定价 / 折扣信息 ─────────────────────────────
# 口径与 output/promo（IAP 促销图）一致：价格由 App Store 按用户所在区实时展示，
# 元数据里写死金额 = 制造第二份价格副本 + 与实际展示价不符（Guideline 2.3.1）。
# 📌 不 ban「免费」：免费版说明是必要信息，Apple 也要求如实披露。
# 📌 不用 `\b` 收尾：Python 的 `\b` 按 Unicode `\w` 判边界，中文字符也是 `\w`，
#    「10.7/月，」这类写法后面接中文标点时 `\b` 不成立 → 会漏。直接匹配字面模式。
PRICING = re.compile(r"[¥￥]|元\s*/\s*(?:月|年)|/\s*月|/\s*年|约\s*\d|每月\s*\d|\d+\s*元")
DISCOUNT = re.compile(r"最划算|更划算|超值|划算|折\b|打折|优惠|立减|限时|特价|首月|免费试用|买一送")

# ── 免费版权益的挑选规则（文字逐字取自 membership-copy.json，不改写）──────
# 取舍理由：商店页要短、要能一眼看懂，10 条全列会淹没重点；
# 但被略掉的条目（积分兑换额度、蜜糖兑 Pro）**不是被否认**，App 内付费墙仍完整展示。
FREE_PICKS = (
    (r"^每日 \d+ 次免费 AI 拍照识别", "每日识别额度"),
    (r"^扫条码不限次数永久免费", "扫条码不限次"),
    (r"^文字描述识别、手动录入", "文字/手动录入免费"),
    (r"^饮食体检与公式体重方案免费", "饮食体检免费"),
    (r"^AI 问答不限次数", "AI 问答不限次"),
    (r"^连续打卡 \d+ 天再送拍照次数", "连续打卡赠送"),
    (r"^饮食报告看近 \d+ 天", "报告可见天数"),
    (r"^永久无广告", "永久无广告"),
)

# IAP 商品描述里要点出的三条 Pro 权益（识别 / 问答 / 报告+导出）
IAP_PICKS = (
    (r"^AI 拍照识别不限次数", "识别不限次"),
    (r"^AI 问答不限流", "问答不限流"),
    (r"^饮食报告扩展到 \d+ 天", "报告扩展与导出"),
)

DESC_HEAD = """自律蜜蜂是一款记录饮食与生活习惯的工具。拍下这顿饭，AI 帮你识别食物并估算热量；也可以扫条码、打字描述或手动录入。每日的热量、营养素、饮水、体重与运动都会汇成图表，让你看见自己的变化。

所有数值均为参考估算值，不构成医疗建议。"""

DESC_RESTORE = "已购买的权益跟随账号，换设备后可通过付费墙内的「恢复购买」按钮取回。"

DESC_PRIVACY = """【隐私】
你的记录数据存储在中国境内的自有服务器中，不会出境。我们不会将你的个人信息用于广告投放，也不会出售。使用拍照识别时，照片仅用于该次识别，识别完成后不会长期保存。
隐私政策：https://d-bee.cn/legal/privacy/
用户协议：https://d-bee.cn/legal/terms/
免责声明：https://d-bee.cn/legal/disclaimer/"""

# 订阅披露段落：Guideline 3.1.2 六要素全在，但**不含任何金额**
DESC_SUBSCRIBE_TAIL = """付款将在你确认购买后计入 Apple ID 账户。订阅会在当期到期前 24 小时内自动续订，除非你在到期前至少 24 小时关闭自动续订。续订费用与当前周期价格相同。购买后可随时在「设置 → 你的 Apple ID → 订阅」中管理或取消自动续订；取消后当期权益保留至本期结束。"""

APP_NAME = "自律蜜蜂"
SUBTITLE = "拍照识别卡路里，AI 帮你吃对"
KEYWORDS = "饮食记录,卡路里,热量,减肥,减脂,AI识别,拍照识别,营养,体重记录,饮食日记,轻食,健身"
COPYRIGHT = "2026 北京迪蜂科技有限公司"
# 📌 终身档显示名与 App 内一致：mini/src/pages/profile/profile.tsx 的
#    `lifetime ? 'D-Bee 终身会员'`。真源档位名是「终身买断」（PRODUCTS），
#    显示名用用户已熟悉的「终身会员」，故下面 check_product_names 用白名单放行。
LIFETIME_DISPLAY_NAME = "D-Bee 终身会员"
LIFETIME_DISPLAY_ALIAS = ("终身会员", "终身买断")


class LoadError(Exception):
    """真源缺失/损坏：由 run_checks 转成结构化红条，避免 --json 模式打印非 JSON。"""


def die(msg: str, fix: str) -> None:
    raise LoadError(f"{msg}｜修法：{fix}")


def load_copy() -> dict:
    if not COPY_JSON.exists():
        die(
            f"缺少真源导出 {COPY_JSON.relative_to(ROOT).as_posix()}",
            "node tools/export-membership-copy.mjs",
        )
    try:
        copy = json.loads(COPY_JSON.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        die(f"{COPY_JSON.name} 解析失败：{exc}", "node tools/export-membership-copy.mjs")
    for key in ("free_items", "pro_items", "products", "quota"):
        if not copy.get(key):
            die(f"{COPY_JSON.name} 的 {key} 为空", "node tools/export-membership-copy.mjs")
    return copy


def pick(items: list[str], rules, what: str, errors: list[str]) -> list[str]:
    """按挑选规则从真源里逐字取条目；命中数必须恰好为 1。"""
    out: list[str] = []
    for pattern, tag in rules:
        hits = [x for x in items if re.search(pattern, x)]
        if len(hits) != 1:
            errors.append(
                f"{what} 挑选规则「{tag}」命中 {len(hits)} 条（应恰好 1 条）：{pattern}"
                + (f" → {hits}" if hits else "")
            )
            continue
        out.append(hits[0])
    return out


def build_fields(copy: dict, errors: list[str]) -> dict[str, str]:
    """组装 ASC 各字段定稿。权益条目 / 档位名 / 数字全部来自真源，零硬编码。"""
    free = copy["free_items"]
    pro = copy["pro_items"]
    quota = copy["quota"]
    products = {p["id"]: p for p in copy["products"]}

    free_lines = pick(free, FREE_PICKS, "免费版权益", errors)
    iap_lines = pick(pro, IAP_PICKS, "IAP 权益", errors)

    # Pro 段：真源 6 条**全部**上商店页（不做取舍）—— Pro 是付费点，少写一条就是少卖一条，
    # 多写一条就是虚假宣传，所以这里的纪律是「全量、逐字、顺序一致」。
    pro_block = "\n".join(f"· {x}" for x in pro)
    free_block = "\n".join(f"· {x}" for x in free_lines)

    names = [products[k]["name"] for k in ("proMonthly", "proYearly", "lifetime")]
    months = products["proYearly"].get("months")
    if not isinstance(months, int) or months <= 0:
        errors.append(f"真源年订阅 months 非法：{months!r}")
        months = 12

    subscribe = (
        "【订阅与买断说明】\n"
        f"自律蜜蜂提供三种付费方式：Pro {names[0]}与 Pro {names[1]}（自动续期订阅），"
        f"以及{names[2]}（一次性购买，不含自动续订）。\n"
        "具体金额以 App Store 商品页面展示的本地化价格为准；App 内付费墙同样只显示 "
        "App Store 实时返回的价格，我们不另行标价、也不会对不同用户显示不同价格。\n\n"
        f"{DESC_SUBSCRIBE_TAIL}\n\n"
        f"{DESC_RESTORE}"
    )

    description = "\n\n".join(
        (
            DESC_HEAD,
            f"【免费版就能长期用】\n{free_block}",
            f"【Pro 会员解锁】\n{pro_block}",
            subscribe,
            DESC_PRIVACY,
        )
    )

    promo = (
        f"每日 {quota['FREE_DAILY_AI']} 次免费 AI 拍照识别，扫条码永久不限次。"
        "记录饮食、饮水、体重与运动，自动估算热量与营养素，图表看趋势。"
    )

    return {
        "App 名称": APP_NAME,
        "副标题": SUBTITLE,
        "关键词": KEYWORDS,
        "推广文本": promo,
        "描述": description,
        "版权": COPYRIGHT,
        "IAP 月订阅描述": "、".join(iap_lines),
        "IAP 年订阅描述": f"与月订阅权益完全相同，一次订阅 {months} 个月，可随时取消自动续订",
        "IAP 终身买断描述": "一次购买，全部 Pro 功能永久解锁，无需续费",
        "IAP 月订阅显示名": f"Pro {names[0]}",
        "IAP 年订阅显示名": f"Pro {names[1]}",
        "IAP 终身买断显示名": LIFETIME_DISPLAY_NAME,
    }


# ══════════════════════════ 校验 ══════════════════════════


class Rep:
    """校验结果收集器：人读模式逐条打印，--json 模式整体输出给 vitest 消费。

    🔴 为什么必须收集而不是边跑边 print：`tools/asc-copy-consistency.test.ts`
    要断言「具体哪一类校验报了几条红」，靠解析 print 文本等于让护栏去猜格式；
    收集成结构化记录后，人读与机读共用**同一批断言**，不会出现两套判定逻辑漂移。
    """

    def __init__(self, as_json: bool) -> None:
        self.as_json = as_json
        self.records: list[dict] = []

    def _say(self, text: str) -> None:
        if not self.as_json:
            print(text)

    def bad(self, group: str, msg: str, detail: str = "") -> None:
        self.records.append({"group": group, "ok": False, "msg": msg, "detail": detail})
        self._say(f"🔴 [{group}] {msg}")
        if detail:
            self._say(f"   {detail}")

    def ok(self, group: str, msg: str) -> None:
        self.records.append({"group": group, "ok": True, "msg": msg, "detail": ""})
        self._say(f"✅ [{group}] {msg}")

    def info(self, text: str) -> None:
        self._say(text)

    @property
    def bad_count(self) -> int:
        return sum(1 for r in self.records if not r["ok"])


def check_limits(fields: dict[str, str], rep: Rep) -> None:
    before = rep.bad_count
    for name, text in fields.items():
        limit = LIMITS[name]
        n = len(text)
        if n > limit:
            rep.bad("字数上限", f"{name} 超限：{n} / {limit}")
        else:
            flag = "🟡 接近上限" if n > limit * 0.9 else "✅"
            rep.info(f"{flag} {name:<22} {n:>5} / {limit:<5}  余 {limit - n}")
    if rep.bad_count == before:
        # 📌 这条 ok 记录不能省：vitest 侧按 group 断言「每类校验都真跑过」，
        #    只在失败时记录 = 全绿时该类校验在 JSON 里完全不存在，无法区分
        #    「跑了且通过」与「根本没跑」（假绿）。
        rep.ok("字数上限", f"{len(fields)} 个字段全部在 Apple 上限内（最紧：IAP 月订阅描述 40/45）")


def check_legal_urls(desc: str, rep: Rep) -> None:
    """11-07 护栏：三条法务 URL 必须是域名 + HTTPS + 尾斜杠，禁止已失效的 IP 深链。"""
    before = rep.bad_count
    if "150.158.51.106" in desc:
        rep.bad("法务 URL", "描述含已失效的 IP 深链（11-07 实测 404）")
    if "http://" in desc:
        rep.bad("法务 URL", "描述含明文 HTTP 法务链接")
    for url in LEGAL_URLS:
        if url not in desc:
            rep.bad("法务 URL", f"法务 URL 缺失或格式不符：{url}")
    found = re.findall(r"https?://[^\s]+/legal/[a-z]+/?", desc)
    if len(found) != len(LEGAL_URLS):
        rep.bad("法务 URL", f"法务 URL 条数应为 {len(LEGAL_URLS)}，实测 {len(found)}")
    if rep.bad_count == before:
        rep.ok("法务 URL", "三条均为 https://d-bee.cn/legal/*/（带尾斜杠，11-07 实测 200）")


def check_revoked(fields: dict[str, str], copy: dict, rep: Rep) -> None:
    """对外文案不得再出现已从代码里撤销的能力声称（Guideline 2.3.1 / 广告法第 4 条）。"""
    revoked = copy["_meta"]["revoked_claims"]
    if len(revoked) < 5:
        rep.bad("已撤销声称", f"membership-copy.json 的 revoked_claims 只有 {len(revoked)} 条（应 ≥5）")
        return
    before = rep.bad_count
    for name, text in fields.items():
        for item in revoked:
            if item["text"] in text:
                rep.bad(
                    "已撤销声称",
                    f"{name} 含已撤销声称「{item['text']}」（{item['removed_at']} 删）",
                    f"依据：{item['reason']}",
                )
    if rep.bad_count == before:
        rep.ok("已撤销声称", f"{len(fields)} 个对外字段零命中（对账 {len(revoked)} 条 revoked_claims）")


def check_pricing(fields: dict[str, str], rep: Rep) -> None:
    """对外文案零定价 / 零折扣表述（价格由 App Store 本地化实时展示）。"""
    before = rep.bad_count
    for name, text in fields.items():
        for label, rx in (("定价", PRICING), ("折扣/促销", DISCOUNT)):
            hit = rx.search(text)
            if hit:
                rep.bad("零定价", f"{name} 含{label}信息：「{hit.group(0)}」")
    if rep.bad_count == before:
        rep.ok("零定价", "全部对外字段零 ¥ 金额、零订阅单位价、零「更划算/优惠/限时」类表述")


def check_traceable(fields: dict[str, str], copy: dict, rep: Rep) -> None:
    """描述里每一条「· 」权益行都必须逐字来自真源；Pro 真源条目必须全在。"""
    truth = set(copy["free_items"]) | set(copy["pro_items"])
    lines = [ln[2:].strip() for ln in fields["描述"].split("\n") if ln.startswith("· ")]
    before = rep.bad_count
    if not lines:
        rep.bad("真源溯源", "描述里没有任何「· 」权益行")
        return
    for ln in lines:
        if ln not in truth:
            rep.bad("真源溯源", f"描述权益行无法溯源到 membership.ts：「{ln}」")
    missing = [x for x in copy["pro_items"] if x not in lines]
    if missing:
        rep.bad("真源溯源", f"Pro 真源条目未全量出现在描述里：{missing}")
    if rep.bad_count == before:
        rep.ok(
            "真源溯源",
            f"描述 {len(lines)} 条权益行全部逐字溯源真源，Pro {len(copy['pro_items'])} 条全量在列",
        )

    # 档位名同样必须来自真源 PRODUCTS（显示名可加品牌前缀 / 用等价叫法）
    names = [p["name"] for p in copy["products"]]
    before2 = rep.bad_count
    for field in ("IAP 月订阅显示名", "IAP 年订阅显示名", "IAP 终身买断显示名"):
        value = fields[field]
        ok = any(n in value for n in names) or any(a in value for a in LIFETIME_DISPLAY_ALIAS)
        if not ok:
            rep.bad("真源溯源", f"{field}「{value}」与真源档位名 {names} 对不上")
    if rep.bad_count == before2:
        rep.ok("真源溯源", f"三个 IAP 显示名均含真源档位名 {names}")


def check_numbers(fields: dict[str, str], copy: dict, rep: Rep) -> None:
    """交叉校验：文案里出现的数字必须等于真源配额常量（防骨架文案手写数字漂）。"""
    q = copy["quota"]
    probes = (
        (rf"每日 {q['FREE_DAILY_AI']} 次免费 AI 拍照识别", "FREE_DAILY_AI"),
        (rf"饮食报告看近 {q['FREE_REPORT_DAYS']} 天", "FREE_REPORT_DAYS"),
        (rf"饮食报告扩展到 {q['PRO_REPORT_DAYS']} 天", "PRO_REPORT_DAYS"),
    )
    before = rep.bad_count
    blob = fields["描述"] + fields["推广文本"] + fields["IAP 月订阅描述"]
    for pattern, name in probes:
        if not re.search(pattern, blob):
            rep.bad("数字对账", f"文案未按真源 {name} 插值（应能匹配「{pattern}」）")
    stale = re.findall(r"每日 (\d+) 次", blob) + re.findall(r"近 (\d+) 天", blob)
    for value in stale:
        if int(value) not in (q["FREE_DAILY_AI"], q["FREE_REPORT_DAYS"], q["PRO_REPORT_DAYS"]):
            rep.bad("数字对账", f"文案出现真源里没有的数字「{value}」（配额：{q}）")
    if rep.bad_count == before:
        rep.ok(
            "数字对账",
            f"文案数字与配额常量一致（{q['FREE_DAILY_AI']}/日识别、报告 {q['FREE_REPORT_DAYS']}→{q['PRO_REPORT_DAYS']} 天）",
        )


def check_essentials(fields: dict[str, str], rep: Rep) -> None:
    """Guideline 3.1.2 订阅披露六要素 + 关键词格式。"""
    for token in REVIEW_ESSENTIALS:
        if token in fields["描述"]:
            rep.ok("3.1.2 六要素", f"描述含审核必备要素：{token}")
        else:
            rep.bad("3.1.2 六要素", f"描述缺审核必备要素：{token}")
    kw = fields["关键词"]
    if ", " in kw or " ," in kw:
        rep.bad("关键词", "关键词含空格，Apple 会把空格计入 100 字符并降低匹配效率")
    else:
        rep.ok("关键词", f"{len(kw.split(','))} 个词，逗号分隔且无空格")


def split_sections(md: str) -> dict[str, str]:
    """按 `## ` 标题切分，返回 {标题: 该章节正文（截到下一个 `## ` 之前）}。

    🔴 必须先切分再抽代码块：早先用 `## 二、.*?```(.*?)``` ` 跨章节非贪婪匹配，
    在 `ASC表单填报答案-2026-11-07.md` 上把 **§四 的「审核备注」代码块**当成了
    「推广文本 / 描述」——那份文档的 §二 是「App Privacy 营养标签」、§三 是
    「新年龄分级问卷」，标题里根本没有这两个字段，正则会一路搜到下一个代码块。
    结果是护栏对着审核备注报「文案落后」，属误报（教训同 V6：判定串必须对得上真实对象）。
    """
    sections: dict[str, str] = {}
    parts = re.split(r"^## ", md, flags=re.M)
    for part in parts[1:]:
        nl = part.find("\n")
        title = part[:nl].strip() if nl >= 0 else part.strip()
        body = part[nl + 1 :] if nl >= 0 else ""
        sections[title] = body
    return sections


def extract_doc_fields(md: str) -> dict[str, str]:
    """从 ASC 类文档里抽出对外文案（章节代码块正文 + IAP 商品描述）。

    三种载体形式都要认：
      ① 章节代码块：标题里**含「推广文本」/「描述」**的章节，取其第一个 ``` 代码块
         （填报包 §二 / §三）
      ② 表格行 `| \\`商品ID\\` | 类型 | 价格 | \\`显示名\\` | \\`描述\\` |`
         → 行内反引号单元 = [商品ID, 显示名, 描述]（填报包 §四、ASC表单填报答案 §五）
      ③ 项目符号行 `  - 月订阅：\\`描述\\``（ASC配置操作清单 §五）
         → 该行只有一个反引号单元 = 描述

    🔴 形式 ② 必须**恰好**取到 ≥3 个单元才认；像 §四 里
    `| **商品 ID** | \\`dbee_lifetime\\` |` 这种「字段名/值」两列表只有 1 个单元，
    认了就会把商品 ID 当描述去比对（曾按「cells 非空即报错」写过，实测误报）。
    """
    out: dict[str, str] = {}
    sections = split_sections(md)

    def first_block(body: str) -> str | None:
        m = re.search(r"```\n(.*?)\n```", body, re.S)
        return m.group(1) if m else None

    for title, body in sections.items():
        # 标题必须明确指向该字段；「审核信息 / 备注 / 隐私标签 / 分级问卷」类章节一律跳过
        # （那是给审核员的话，不是商店对外文案 —— 混进来就会拿审核备注去比描述）
        if re.search(r"审核|备注|隐私|分级|营养标签", title):
            continue
        text = first_block(body)
        if text is None:
            continue
        if "推广文本" in title:
            out["推广文本"] = text
        elif "描述" in title:
            out["描述"] = text

    tier_keys = (
        (("dbee_pro_monthly", "月订阅"), "IAP 月订阅"),
        (("dbee_pro_yearly", "年订阅"), "IAP 年订阅"),
        (("dbee_lifetime", "终身买断"), "IAP 终身买断"),
    )
    for (pid, bullet_name), prefix in tier_keys:
        # ② 表格行
        row = next((ln for ln in md.split("\n") if ln.startswith("|") and f"`{pid}`" in ln), None)
        if row is not None:
            cells = re.findall(r"`([^`]+)`", row)
            if len(cells) >= 3:
                out[f"{prefix}显示名"] = cells[1]
                out[f"{prefix}描述"] = cells[2]
                continue
        # ③ 项目符号行：  - 月订阅：`描述`
        m = re.search(rf"^\s*[-*]\s*{re.escape(bullet_name)}\s*[:：]\s*`([^`]+)`", md, re.M)
        if m:
            out[f"{prefix}描述"] = m.group(1)
    return out


def check_doc_sync(fields: dict[str, str], rep: Rep) -> None:
    """三份 ASC 文档必须是定稿的**逐字快照**，不能是各自会漂的副本。

    🔴 12-22 实测：IAP 商品描述在仓里存了 **4 份**互相漂移的副本
    （本脚本原 FIELDS / 填报包 §四 / ASC表单填报答案 §五 / ASC配置操作清单 §五），
    其中两份还写着「约 ¥10.7/月」。文档对账范围必须覆盖全部会被照抄进 ASC 的载体。
    """
    found_keys: set[str] = set()
    for doc_path in DOC_MDS:
        label = doc_path.name
        if not doc_path.exists():
            rep.bad("文档同步", f"找不到 {doc_path.relative_to(ROOT).as_posix()}")
            continue
        md = doc_path.read_text(encoding="utf-8")
        doc = extract_doc_fields(md)
        # 🔴 抽取量下限：抽不到东西 = 结构变了，此时「零不一致」是假绿
        if len(doc) < 3:
            rep.bad(
                "文档同步",
                f"{label} 只抽到 {len(doc)} 处对外文案（应 ≥3：三条 IAP 描述起步）——抽取规则失效？",
                f"实际抽到：{sorted(doc)}",
            )
            continue
        before = rep.bad_count
        for name, text in doc.items():
            if name not in fields:
                rep.bad("文档同步", f"{label} 抽出的字段「{name}」不在定稿里")
            elif text != fields[name]:
                diff = ""
                a, b = text.split("\n"), fields[name].split("\n")
                for i in range(max(len(a), len(b))):
                    x = a[i] if i < len(a) else "<无此行>"
                    y = b[i] if i < len(b) else "<无此行>"
                    if x != y:
                        diff = f"第 {i + 1} 行 md：{x} ｜ 定稿：{y}"
                        break
                rep.bad("文档同步", f"{label} 的「{name}」与脚本定稿不一致（md 落后 / 被手改）", diff)
        if rep.bad_count == before:
            rep.ok("文档同步", f"{label} 的 {len(doc)} 处对外文案与定稿逐字一致")
        found_keys |= set(doc)
    # 🔴 必须显式要求两段主文案在**某一份**文档里真找到了：
    #    只比对「抽到的」会漏掉整块被删/章节被改名 —— 那时抽不到就不比，全绿假象。
    for name in ("描述", "推广文本"):
        if name not in found_keys:
            rep.bad("文档同步", f"三份文档里都找不到「{name}」的文案载体（整块被删？章节改名？）")
        else:
            rep.ok("文档同步", f"「{name}」的文案载体在文档中存在")
    rep.info("   修法（若报红）：python tools/check-asc-product-page.py --print 后同步进 md")


def bare_blocks(md: str) -> list[tuple[str, int, str]]:
    """枚举**无语言标记**的围栏代码块，返回 [(章节标题, 块序号, 块正文)]。

    只认裸 ``` 块：```bash / ```python / ```ts 是命令与代码，不是可照抄的文案。
    在这三份文档里，裸块正是「会被复制进 ASC 输入框」的那类载体。
    """
    out: list[tuple[str, int, str]] = []
    for title, body in split_sections(md).items():
        for i, m in enumerate(re.finditer(r"^```[ \t]*\r?\n(.*?)^```", body, re.S | re.M)):
            out.append((title, i, m.group(1).rstrip("\n")))
    return out


# 已知**不是**商店文案的裸代码块（登记理由，防止「非文案」变成无审查的垃圾桶）
KNOWN_NON_COPY = (
    (
        "AppStore产品页-填报包",
        "五·补、创意素材",
        "出图/渲染策略的 viewport 换算与命令示例，不进任何 ASC 输入框",
    ),
    ("ASC表单填报答案", "〇、一页速查", "法务 URL 速查清单，不是商店文案"),
    (
        "ASC表单填报答案",
        "四、App Review Information",
        "给审核员看的登录备注，属 App Review Information 而非商店页面文案",
    ),
)


def check_copy_carriers(fields: dict[str, str], rep: Rep) -> list[dict[str, str]]:
    """文案载体完整性：每个裸代码块要么已对账，要么显式登记为非文案。

    返回「已登记为非文案」的块清单，供 --json 输出给 TS 侧护栏交叉核对，
    免得 python 与 vitest 各维护一份登记表（两份登记表必然漂移）。

    🔴 为什么不改成「扫文档全文找促销话术/已撤销声称」（12-22 试过又撤掉）：
    那会把**合法的叙述正文**判红 —— 实测 9 条命中全是历史/合规语境：
    变更说明里解释「原来写过什么、为什么删」、文档在**警示**那条 404 死链、
    ASC 真实表单字段名「免费试用 / 推介促销｜不启用」、以及记录代码字段
    `highlight`。这与 promo 护栏踩过的坑同类（源码里的合规声明字符串被自己的
    扫描判红），修法也同类：**校正断言对象，不是放宽断言**。
    真正会被照抄的载体（§二/§三 代码块 + IAP 表格/项目符号）已由 check_doc_sync
    强制逐字等于组装定稿，而组装定稿本身过 check_revoked / check_pricing。
    本函数补的是另一个洞：有人**新贴一段文案**却没人接线到对账里。
    """
    known_values = set(fields.values())
    before = rep.bad_count
    total = 0
    accepted: list[dict[str, str]] = []
    for doc_path in DOC_MDS:
        if not doc_path.exists():
            continue
        label = doc_path.name
        for title, idx, text in bare_blocks(doc_path.read_text(encoding="utf-8")):
            total += 1
            if text in known_values:
                continue  # 已被 check_doc_sync 逐字对账
            allowed = next(
                (r for doc, sec, r in KNOWN_NON_COPY if doc in label and sec in title), None
            )
            if allowed is None:
                rep.bad(
                    "载体完整性",
                    f"{label} §{title} 第 {idx} 个裸代码块未登记：既不是定稿字段，也不在 KNOWN_NON_COPY",
                    f"块首行：{text.splitlines()[0][:60] if text else '<空>'}",
                )
            else:
                # 📌 登记理由随 JSON 输出：TS 侧护栏（asc-copy-consistency.test.ts）据此
                #    交叉核对「每个裸块要么已对账、要么在此清单」，免得两边各写一份登记表
                accepted.append({"doc": label, "title": title, "reason": allowed})
    NON_COPY_BLOCKS = accepted
    if rep.bad_count == before:
        rep.ok(
            "载体完整性",
            f"{len(DOC_MDS)} 份文档共 {total} 个裸代码块：全部已对账或已登记为非文案",
        )
    return accepted


def run_checks(argv: list[str]) -> tuple[int, dict]:
    """跑全部校验，返回 (exit_code, 机器可读结果)。"""
    as_json = "--json" in argv
    rep = Rep(as_json)
    errors: list[str] = []

    if not as_json:
        print("=" * 74)
        print("App Store 产品页字段 · 真源对账 + 字数实测（字符数按 Python len 计，Apple 同口径）")
        print(f"真源：{COPY_JSON.relative_to(ROOT).as_posix()}（node tools/export-membership-copy.mjs）")
        print("=" * 74)

    try:
        copy = load_copy()
        fields = build_fields(copy, errors)
    except (LoadError, KeyError, TypeError, json.JSONDecodeError) as exc:
        rep.bad("真源挑选", f"无法从真源组装定稿：{exc}")
        result = {
            "ok": False,
            "bad": rep.bad_count,
            "checks": rep.records,
            "fields": {},
            "limits": LIMITS,
            "doc_mds": [p.name for p in DOC_MDS],
            "non_copy_blocks": [],
            "copy_sha256": None,
        }
        if as_json:
            print(json.dumps(result, ensure_ascii=False, indent=2))
        return 1, result

    for e in errors:
        rep.bad("真源挑选", e)
    if not errors:
        rep.ok(
            "真源挑选",
            f"FREE {len(FREE_PICKS)} 条 + IAP {len(IAP_PICKS)} 条挑选规则各命中恰好 1 条真源条目",
        )

    check_limits(fields, rep)
    rep.info("-" * 74)
    rep.info(f"描述行数：{fields['描述'].count(chr(10)) + 1}")
    check_essentials(fields, rep)
    rep.info("-" * 74)
    check_legal_urls(fields["描述"], rep)
    rep.info("-" * 74)
    check_revoked(fields, copy, rep)
    check_pricing(fields, rep)
    check_traceable(fields, copy, rep)
    check_numbers(fields, copy, rep)
    rep.info("-" * 74)
    check_doc_sync(fields, rep)
    non_copy_blocks = check_copy_carriers(fields, rep)
    rep.info("-" * 74)
    rep.info(f"结论：{'全部字段通过' if rep.bad_count == 0 else f'{rep.bad_count} 项需修正'}")

    result = {
        "ok": rep.bad_count == 0,
        "bad": rep.bad_count,
        "checks": rep.records,
        "fields": fields,
        "limits": LIMITS,
        "doc_mds": [p.name for p in DOC_MDS],
        # 已登记为「非商店文案」的裸代码块（含登记理由），供 TS 侧交叉核对
        "non_copy_blocks": non_copy_blocks,
        "copy_sha256": hashlib.sha256(
            json.dumps(copy, ensure_ascii=False, sort_keys=True).encode("utf-8")
        ).hexdigest(),
    }
    if "--print" in argv:
        print("\n" + "=" * 74)
        print("定稿（逐字复制进 ASC；三份文档的代码块/表格也必须是这一份）")
        print("=" * 74)
        for name, text in fields.items():
            print(f"\n───── {name}（{len(text)}/{LIMITS[name]}）─────")
            print(text)
    if as_json:
        # 📌 只输出这一个 JSON 文档：上面所有 rep._say / rep.info 在 json 模式下已静默，
        #    混进任何人读文本都会让 vitest 侧 JSON.parse 直接炸（实测踩过）
        print(json.dumps(result, ensure_ascii=False, indent=2))
    return (0 if rep.bad_count == 0 else 1), result


def main(argv: list[str]) -> int:
    # 📌 JSON 由 run_checks 内部输出（含真源加载失败的早退分支），这里不重复打印
    code, _ = run_checks(argv)
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
