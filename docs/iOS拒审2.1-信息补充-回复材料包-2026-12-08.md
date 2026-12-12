# iOS 拒审 2.1「Information Needed」回复材料包（2026-12-08）

## 〇、先定性：这不是 bug 拒审

| 项 | 结论 |
|---|---|
| 条款原文 | `Guideline 2.1 - Information Needed - New App Submission` |
| 性质 | **补充信息类**（Apple 没看懂 App / 缺材料），不是 `App Completeness` 的崩溃、登录失败、死链、商品缺失 |
| 审核员明确要求 | 7 项材料，其中第 1 项**真机录屏是硬门槛**；并强调"提交前在受支持的物理设备上自测" |
| 被拒版本 | `1.0.0 (14)`；本机已是 `1.0.1 / build 15` → 修完直接用 15 重传，**不要退回 14** |
| 好消息 | D-Bee 的合规底座基本齐全：账号删除、备案号、demo 账号、截图、AI 授权依据都在，缺的主要是"讲清楚 + 录一段屏" |

**唯一真卡点**：物理 iPhone 录屏。用户当前无物理 iPhone（本机只有 Android 模拟器，且 Windows 无 Xcode）——审核员明确要求 physical device running the latest OS，模拟器不能替代。

---

## 一、7 项要求逐条对照现状

| # | Apple 要什么 | D-Bee 现状 | 处置 |
|---|---|---|---|
| 1 | 真机录屏：从启动开始，含注册/登录/账号删除；有 UGC 则含举报屏蔽；有付费内容则含访问 | 🔴 **无物理 iPhone**；账号删除 ✅ 已实现；登录 ✅；UGC ❌ 无社区/动态（不适用）；付费内容 ❌ 未开 IAP（不适用） | **用户本人录屏**（见 §二） |
| 2 | App 目的、目标用户、解决的问题与价值 | 🟢 可直接写，见 §三模板 | 粘贴 |
| 3 | 功能说明 + 登录凭据 + 示例文件 | 🟢 demo 账号实测可用，见 §四 | 填 ASC 审核信息 |
| 4 | 外部服务/工具/平台列表 | 🟢 可写，见 §五 | 粘贴 |
| 5 | 地区差异或确认各地一致 | 🟠 需声明，见 §六 | 粘贴 |
| 6 | 高度监管行业/第三方材料的授权凭据 | 🟠 健康类声明 + AIGC 授权，见 §七 | 附材料 |
| 7 | IAP 能买什么（如已实现） | 🟢 **未实现 IAP → 如实答"不适用"**，见 §八 | 粘贴 |

### 顺便排除的两个疑点

- **UGC 举报/屏蔽**：App 端只有昵称 + 饮食报告（ReportScreen 是"报告"不是"举报"），没有社区/动态/他人内容 → 录屏和回复里声明"无 UGC，此项不适用"。不要为了凑项去编一个举报按钮。
- **2.3.3 截图**：`output/promo/dbee-review-{lifetime,monthly,yearly}.png` 与《填报包》§五设备截图已备（iPhone 6.3"+ iPad 13" 各 5 张）。但注意：审核员提醒截图不能只是标题/登录页/闪屏——确认 ASC 上的是实际操作界面。

---

## 二、录屏怎么做（第 1 项，唯一需要你本人动手的）

**设备**：物理 iPhone，最新 iOS，从主屏幕启动 App 开始录，不要中途剪辑。

**必拍链路**（按审核员点名的顺序）：
1. **启动**：从主屏点图标进入 → 用户协议弹窗 → 同意
2. **注册**：登录页切「邮箱」→ 邮箱验证码注册一个测试号（用一个真实可收信的邮箱，验证码要当场能收到）
3. **登录**：退出 → 「已有密码？点此用密码登录」→ 用 demo 号或刚注册的号登录
4. **典型流程**：记一餐（拍照 AI 识别 → **改一处识别结果**，这正好展示用户可纠错）→ 今日看板 → 报告页 → 我的
5. **账号删除**：我的 → 账号管理 → 注销账号 → 两步确认（Apple 5.1.1(v) 硬要求，D-Bee 的 0045 真删号已实测通过）
6. **免责声明**：录到登录页/页脚的「营养数据仅供参考，不构成医疗建议」（第 6 项加分）

**不用拍**：付费内容访问（未开 IAP，无付费内容）、UGC 举报屏蔽（无 UGC）。

⚠️ 一个措辞坑：`src/content/legal.ts:364` 隐私政策仍写「彻底注销账号请发邮件」，与 App 内真删号能力不一致。录屏只展示 App 内注销入口即可，别去点那条文案；若审核员追问，答复"App 内删除为主，邮件为备用人工渠道"。（改文案会触发 `LEGAL_UPDATED` 全量重弹同意窗，属产品决策，本轮不动。）

---

## 三～八、可直接粘贴的英文回复

> 以下整段贴进 App Store Connect 的回复框，**同时**贴进 `App Review Information → Notes`（审核员明确要求两处都放，供后续提审参考）。方括号 `[...]` 是你必须替换/附上的占位。

```text
Dear App Review Team,

Thank you for your guidance. We have reviewed the requested items and provide the following information. The same information has been added to the Notes field of App Review Information for future submissions.

1. Screen recording
[ATTACH: screen recording captured on a physical iPhone running the latest iOS, starting from launching the app, showing: app launch and agreement consent -> email registration with one-time code -> login with password -> logging a meal with photo recognition and editing the result -> dashboard and weekly report -> Profile -> account deletion with two-step confirmation.]
The app has no user-generated content or social feed, so content reporting and blocking are not applicable. In-App Purchase is not implemented in this build, so there is no paid content to demonstrate.

2. Purpose and target audience
D-Bee (自律蜜蜂) is a personal nutrition and weight-management app for adults who want to understand what they eat and manage their weight in a sustainable way. It addresses three questions: how much to eat (personalized daily energy and nutrient targets calculated with the Mifflin-St Jeor equation and Chinese dietary reference standards), what was eaten (photo / text / barcode logging with AI-assisted recognition that users can fully correct), and whether it is working (trend reports and practical feedback). The value is a lightweight, ad-free, non-judgmental daily tool; all core features are permanently free and no payment is required to use them.

3. Setup, main features, and login credentials
Demo account: dbeesupport@163.com  /  Password: 888888
Instructions: launch the app -> on the login screen switch to the Email tab -> tap "已有密码？点此用密码登录" ("Already have a password? Sign in with password") -> enter the credentials above.
Main features: Today (dashboard and meal logging) -> Plan (personal targets) -> Report (trends) -> Me (profile, data export, account deletion).
Account deletion: Me -> Account settings -> 注销账号 (Delete Account) -> two-step confirmation.

4. External services, tools, and platforms
- Self-hosted backend at https://d-bee.cn (Tencent Cloud): accounts, data storage, and the API gateway.
- Large-model inference for AI food recognition, meal text parsing, weekly recaps, personalized plans, and the coaching assistant. These calls are routed through our own gateway; the underlying model provider is Alibaba Cloud Model Studio (Qwen family), whose generative-AI service is registered in China with a publicly listed filing number.
- Email and SMS one-time-code delivery for registration and login.
No third-party advertising or analytics SDKs are used.

5. Regional differences
The app functions consistently across all regions where it is distributed. The interface is currently available in Simplified Chinese only and all prices are in CNY; there are no region-restricted features or content. Nutrient reference values follow Chinese dietary standards (WS/T 428) and are applied uniformly to all users.

6. Regulated industry / third-party material
D-Bee provides general nutrition information for wellness purposes only. It does not diagnose, treat, or make therapeutic claims. The app displays the disclaimer "营养数据仅供参考，不构成医疗建议" ("Nutrition data is for reference only and is not medical advice") on the login screen and in the footer. For the AI-generated functionality, we provide [ATTACH: model provider's service agreement / authorization letter] and [ATTACH: screenshot of the publicly listed generative-AI service filing].

7. In-App Purchase
In-App Purchase is not implemented in this build. All core nutrition and weight-management features are available for free with no payment required. No paid content or features are gated in this version, so there are no IAP products to review.

Please let us know if any further information is needed.

Best regards,
[Your name]
```

---

## 四、演示账号（已实测，2026-12-08）

`node tools/setup-review-account.mjs check` → exit 0：

| 字段 | 值 |
|---|---|
| 用户名 | `dbeesupport@163.com` |
| 密码 | `888888` |
| 备注 | 打开 App → 登录页切「邮箱」→ 点「已有密码？点此用密码登录」→ 输入上述邮箱与密码 |

ASC「App 审核信息」三栏照填。注意：`DEMO_CODE` 与 `SMS_MASTER_CODE`（888888）不可混用，这里用的是**密码**通道，不是验证码通道。

---

## 五、提交动作清单

1. 🔴 **录屏**（用户本人，物理 iPhone）→ 唯一硬门槛，见 §二
2. 🟠 备 AIGC 授权材料：模型服务商协议/授权说明 + 生成式 AI 服务备案公示页截图（项目已有取数路径：`docs/refs/Apple-AppStoreConnect-中国大陆合规信息-*`、AIGC 授权说明思路见 12-06 手册 §〇之二）
3. 🟢 贴英文回复到 ASC 回复框 **+** App Review Information → Notes
4. 🟢 ASC 审核信息填 demo 账号三栏
5. 🟢 确认 ASC 截图是实际操作界面（非登录页/闪屏）
6. 🟢 用 **build 15（1.0.1）** 重新上传提交（需 Mac + Xcode 打包；被拒的是 14）
7. 🟠 确认 ASC 里没有"已创建但未提交"的 IAP 商品残留，否则会触发 3.1.1 提醒与第 7 项口径冲突

## 六、健康管理师视角的三句提醒

- 健康类 App 这次**没被质疑医疗声明**——不要在这轮改动营养算法或免责话术，避免引入新变量。录屏里主动展示免责声明是加分项。
- 回复第 2 项的价值描述，重点说"帮用户把吃进去的东西看明白 + 可纠错"，别写成"减重效果/疗效"，那会引来 1.4.1。
- AIGC 材料**如实申报模型来源**即可；备案编号没有就写"备案信息公示页已附上"，不要编编号（项目纪律：编造编号写进代码/文案会污染真相源）。
