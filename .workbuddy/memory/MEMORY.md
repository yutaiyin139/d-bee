# D-Bee（自律蜜蜂）· 项目长期记忆（核心版）

> 详版全在 `REFERENCE.md`；本文件只留现行决策、铁律、当前状态与指针。细节（台账/行号/命令输出/逐条证据/事故复盘）第一次直接写 `REFERENCE.md` 或当日日志，禁止先堆进 MEMORY 再压缩。状态默认保守态；勿写死哈希与「待推 N 个」。
> 协作：不增复杂度，决策先征求同意（尤其生产变更）；同一任务只在单会话。删文件先评估并等明确确认，任何授权均不豁免。

## 权威口径

- Bundle ID `cn.com.dbee.app`；产品定版 **1.0.0**，版本真相源＝根 `package.json`，发版按 REF 清单六处统一。Android versionName 保持 1.0.0（备案值）；iOS 当前 `MARKETING_VERSION=1.0.0`。
- `d-bee.cn`＝自律蜜蜂 Web/隐私政策/webhook/Universal Link/原生 endpoint；`d-bee.com.cn`＝公司官网（开放平台填它）。
- ICP 已下证：`-1` 官网(`d-bee.com.cn`)、`-2` 自律蜜蜂(`d-bee.cn`)；App 备案 `-3A`、小程序 `-4X`。公安两网站号已到手并公示（12-27）：`d-bee.cn`=`京公网安备11010802051575号`（已回填 `POLICE_BEIAN`，Web 入口 `index-CZxtQoNM.js`，`verify-legal.mjs` PASS）、`d-bee.com.cn`=`京公网安备11010802051565号`（官网已挂，真相源 `POLICE_BEIAN_COM_CN`）；APP/小程序公安号待取（`POLICE_BEIAN_APP`/`POLICE_BEIAN_MINI` 留空，SiteFooter 以 `isWeb()` 门控防原生壳误挂网站号）。生效代码任何位置不得出现 `-1`（官网页脚除外）；真相源 `packages/shared`。App 备案仅原生壳 `isNative()` 门控渲染。算法备案仍在审核，硬阻断 mini 发版与虚拟支付。公示信息不得只放 `.env`。
- 微信账号对照（2026-12-28 用户截图，三套号禁止混用；详版 → REFERENCE「2026-12-28 微信账号对照」）：
  1. **小程序提审只用这个号**：微信公众平台 `mp.weixin.qq.com`，登录邮箱 `yutaiyin@163.com`，AppID `wxb7c7122de9c3ab1f`，原始 ID `gh_5bd1fe4763bb`。主体「北京迪蜂科技有限公司」，微信认证已认证（2026-11-06 完成），认证主体类型企业法人，小程序备案已备案。12-28 18:22 备案详情截图：主办者性质企业，地区北京市市辖区延庆区，小程序名称「自律蜜蜂」，服务内容标识「生活服务-工具」，前置审批「以上都不涉及」。与仓库 `mini/project.config.json` 一致。开发者工具导入 `mini/`，右上角必须是此号。
  2. **手机 App 接入微信只用这个号**：微信开放平台 `open.weixin.qq.com` → 移动应用「自律蜜蜂」，登录邮箱 `dbeesupport@163.com`，状态已通过，截图 AppID `wx44544d6e074ca96`（填配置时以页面原样复制为准）。只用于 Android/iOS 的微信登录、分享、以后的微信 APP 支付。禁止填进小程序工程，也禁止把小程序 AppID 填进 `VITE_WECHAT_APPID`。
  3. **12-27 另一张企业主体截图是另一个小程序账号**：登录邮箱 `dbeesupport@163.com`，AppID `wx242c464d5ccd5ba8`，原始 ID `gh_0b8010b874b5`。它不是代码基线小程序。提审、改 `project.config.json`、改网关小程序凭据，都不要用它，除非用户另行拍板。
  4. 12-28 18:22 已打开备案详情，确认 AppID、企业主办、名称和类目；该张图未露出备案号，`-4X` 仍待下一屏确认。该小程序「相关小程序 / 相关公众号」均为暂无。AppSecret、身份证号、手机号、执照号、详细地址不入库、不随手重置。
- 原生包禁用 `npm run build`（白屏）：内测 `build:native:internal`；上架 `VITE_NATIVE_ENDPOINT=https://d-bee.cn npm run build:native`。原生与 Web 共用 `dist/` 且都删 `dist/legal/`（OPPO 硬要求），部署 Web 前必重跑 `npm run build`；以 `index.html` 入口 JS 为唯一真源。
- 铁律 #13：「已完成」必须附生产侧实测证据；本地绿 ≠ 线上绿。取证方法见 REF。
- 写库字段必须对齐生产库列；改 patch 先查 `information_schema.columns`，加列后 `NOTIFY pgrst, 'reload schema'`。「服务版本不匹配」通常是 schema cache/函数不存在（PGRST204），不是前端版本问题。

## 当前状态（截至 12-28）

- 12-23 全天高产出日已收敛并 push（10 commit `dbfeb56`→`3efc286`，含 12-22 iOS 第三次拒审整改大改、12-21 算法备案补正文档日、软著脚本同步）；12-24 新增 9 commit（`d66bef4`→`812916a`）＝指令五健康应用收敛 + vc42 基线 + 0061 幂等保护 + iOS 回信口径/材料总包 + 12-23/24 留痕 + MEMORY 去重 + D4 真机录屏执行卡，**已全部 push、本地/远端 0/0、工作树干净**（HEAD `812916a`）。12-25 晚新增 1 commit `a4263e4`（docs/memory：12-24 运营盘点 + 0061 幂等留痕 + 12-25 日志），纯记忆/文档、零源码变更，**已 push、0/0**。
- 🔴 **12-27 为高产出提审日**（早盘 09:45 盘点未捕获全貌，HEAD 已从 `a4263e4` 前进到 **`500a581`**，新增 9 commit `e4fa42b`→`500a581` 已全部 push、本地/远端 0/0）：① **iOS 已提交第四次审核**（build 17，12-26 22:19 提交）；发现并定位**生产热修缺陷**＝Node v22 X509Certificate.validFrom/validTo 返回字符串、`iap.mjs:195` `.getTime()` 抛 TypeError→付款成功但权益未发（10:25 生产带外热修已临时修复、`2baefa8` 已回流仓库）② **两站公安备案号已到手并回填发布 Web**（`d-bee.cn`=`京公网安备11010802051575号`、`d-bee.com.cn`=`京公网安备11010802051565号`，入口 `index-CZxtQoNM.js`，`POLICE_BEIAN` 按域名拆分 + SiteFooter `isWeb()` 门控防原生壳误挂）③ **微信小程序主体当时误判为 AppID 冲突**：12-27 截图来自另一个小程序账号 `wx242c464d5ccd5ba8`；12-28 用户截图确认代码基线小程序 `wxb7c7122de9c3ab1f` 主体已是「北京迪蜂科技有限公司」、微信认证已认证、备案已备案。现行对照见上方「微信账号对照」④ **小米端首轮提交被驳回两条**（隐私违规 + 简介极限词「永久」）→ 出 **vc45 隐私整改包**（Health Connect 权限 8→2、去 BOOT/EXACT_ALARM/WAKE_LOCK/RestoreReceiver、legal 三处如实披露、`UPDATED`=2026-12-27），`release/D-Bee-1.0.1-vc45-dbee.cn-FORMAL-20261227.apk`=26,349,659 B（未上传小米后台、未重提审核）。
- 12-24 全天＝iOS 提审收尾日：① 逐项体检（全量护栏 53 文件/2215 项全绿、iOS 产物双口径扫描零命中、R1 三张无价促销图 OCR 复验零定价）② 回信材料总包重生成（新建 `docs/iOS提审材料总包-2026-12-24.md`＝唯一提审操作依据，含 13 步提交清单）③ 修正回信两处对外失实陈述（英文段数字 33/17/Two→34/20/Three；IAP 口径「未启用」→如实陈述 StoreKit 2 已接线）。
- 🟢 **Android 支付宝收费已开启（12-23 重大里程碑，vc41）**：`release/D-Bee-1.0.0-vc41-…-20261223.apk`＝26,348,719 B，首个 `D_BEE_ALIPAY_ENABLED=true` 构建（微信 APP 支付保持暂缓，与 env 六键全 MISSING 吻合）。前置资损级阻塞已全实证解除：0047/0046 已 applied、🟢 0065 已 applied（12-05 退款权益回收红线已闭合）、三网关 .mjs 生产 sha256 与本地一致、支付宝三键+xpay 五键 set。双开关解耦产物级实证生效（legal 折叠后只显「支付宝」）。🔴 vc41 未公开发布（下载页仍 vc38）、物理真机 0 次（用户联调）、支付宝 1 分钱真机链路未走。mini 微信收费暂缓（缺微信平台侧进件+道具发布，代码/迁移/网关/env 四层已就绪）。
- 12-23 另收敛：Web 用 1.0.0 重发（入口 `index-BUQHFVUv.js`）；Android vc40 打包（0076 已 apply 生产，versionCode 40）；mini 重建（104 文件）；智能设备宫格按厂商收敛健康应用（`healthAppsVisibleForVendor` 真值表：华为只显自身/iPhone 只 Apple 健康/Web 隐藏宫格留说明）。上述 7 处改动已于 12-24 全部 commit（`d66bef4`/`beaa3bc`）。
- 🔴🔴 **12-22 iOS 第三次拒审（1.0.1 build 16，Submission `7b81ba10`，iPad Air M3）四驳回定位+整改大改**：2.3.14 / 2.3.10 / 1.4.1 / 2.1 全部定位到产物级根因（**提交的 .ipa 是 12-08 构建、比 dist 旧 9 天**）。整改已落地并产物级实证：2.3.10 健康厂商层平台折叠（`__TARGET_PLATFORM__` 构建期 define + terser 死代码折叠，双 scope 扫描 0 BLOCK）；1.4.1 C1 食物库来源上浮/C3 Mifflin-St Jeor 补文献/C4 血糖免责（用户拍板保留血糖，新增 `GLUCOSE_CAUTION`）/C5 独立 §七「数据来源与参考」；新增产物级护栏 `tools/ios-binary-cleanliness.test.ts`（25 断言）+ `tools/build-native.mjs` 写 `dist/.build-manifest.json` 防「以为构建 iOS 包其实 Web 包」+ `assertDistMatchesPlatform()`。全量套件 **49 文件/2078 项全绿**。🔴 iOS 仍未出包（须 Mac+Xcode≥26 出新 build ≥17）。定位报告 `docs/iOS第三次拒审-四条根因定位与整改方案-2026-12-22.md`。
- 12-22 剩余待办：C2（16 个疾病/症状导向计划依据联网核实，绝不伪造引用）、✅R1（三张无价 IAP 促销图 12-24 已重做并 OCR 复验零定价命中；旧 `make_promo.py` 价格硬编码在像素里的问题已由 `output/promo/` 无价三图取代，有价旧版隔离 `_priced-bak/` 禁上传）、R2/R3（ASC 元数据，定稿见 `docs/iOS提审材料总包-2026-12-24.md`）。🔴 已核实「手表端蜜蜂健康 App」产品不存在（照抄竞品 UI 造的入口，四端都该删，构成 2.3.1(a) 虚假陈述）。
- 12-21 高产出文档日（零 commit、零生产变更）：①**算法备案二次驳回（7 条）逐条核实+定稿**，报告 docx V3→V4（含截图版）；4 个第三方备案号经官方公示核实真实。②小红书宣传物料 5 张合规图文 + 发布文案，🔴 发布受阻待用户手动上传。详→12-21 日志。
- 「我的食物」五类管理全链路已落地：`docs/我的食物-功能设计规划-2026-12-16.md` → `packages/shared/src/myFoods.ts` 单一真源 → Web/mini 同构 `MyFoodSheet.tsx` → 0075 `my_foods`（owner-only 4 策略，已 apply 生产）。端到端探针通过，护栏曾 45 文件/1959 项全绿。
- 文案单一真源已落地：`packages/shared/src/uiCopy.ts`，四类文案漂移、健康连接失败/退款兜底、终身会员兑换守卫统一。
- Web 已上线；现行入口以生产 `index.html` 为准（MEMORY 不写死哈希）。Android vc38/1.0.0 已公开分发且真机验证；vc39/vc41/vc42 已打包未公开；**12-27 新增 vc43/1.0.1 小米非收费提审候选包** `release/D-Bee-1.0.1-vc43-dbee.cn-FORMAL-20261227.apk`（26,349,328 B / `ae502e40…`，三支付开关 false，dex 10 插件齐，未上传/真机 0 次，公开分发仍 vc38）；0076 已 apply 生产（12-23），vc39~vc43 物理真机 0 次。
- 🔴 当前欠账（12-28）：git 已闭环（HEAD `500a581`，本地/远端 0/0）；🔴 **工作树有未提交改动（本机唯一副本，约 22 改 + 10 新增）**＝vc45 隐私整改源码（`build.gradle` vc44→45 + 4 文件 Health Connect 权限收窄 + AndroidManifest 双端去自启动 + legal 三处如实披露 + mini/legal 与 shared 常量 + 护栏 `android-privacy-vc45.test.ts`）+ 12-27 多份提审/上架文档（小米资料与整改、微信小程序核查清单、Android 微信支付前置、iOS 第四次提审清单、D4 录屏步骤卡、iOS 沙盒测试步骤）；0061 生产库已核实早已部署（12-24 实探，脚本已加幂等保护）；vc41/vc42/vc44/vc45 支付宝包未真机/未公开发布（下载页仍 vc38）；iOS 已提交第四次审核（build 17，12-26 22:19），三硬阻塞中 build 已出、剩 D4 真机录屏 + ASC 三槽位；小米端待重提审核（隐私整改 vc45 + 简介极限词替换）；C2 整改收尾（12-22，R1 促销图已重做并 OCR 复验通过）。
- iOS 二次拒审（12-15）：2.3.14 素材含价格 + 2.1(a) 登录无限转圈。无价格素材 v5、回复材料包与英文回信已交付；代码级根治待拍板（`AuthScreen.tsx` 默认 OTP→密码登录）。12-08 的 2.1 拒审另需物理 iPhone 录屏与 7 项材料。
- 🔴 过期口径已作废（12-15 旧句）：~~Android 支付三选一待拍／支付宝三键未齐还不能收钱~~ → 12-23 用户拍板「支付宝企业应用 App 支付已签约可收款」，三键 set、0046/0047/0065 applied、apppay.mjs 在线，vc41/vc42 为 `D_BEE_ALIPAY_ENABLED=true` 包；微信 APP 支付六键 MISSING 仍暂缓。Web 永久不收费；「上线就绪」≠「收费就绪」，「能收钱」≠「已真机联调/已公开发布」。

## 下一步 / 待拍板

- iOS：**第四次提审已提交（12-26 22:19，build 17）**，第三次拒审（12-22）四驳回的整改已随 build 17 提交；2.1 由 UI 造成（手表分组 12-22 已四端全删）。剩 D4 真机录屏 + ASC 三槽位两硬阻塞（全用户执行）。🔴 生产热修缺陷已回流仓库（`2baefa8`＝certValidity 字符串解析），但 0077/0078 迁移仍未应用生产（退款先于核销会 503 无限重投）。StoreKit 类型矛盾必须决策（首发不开 IAP 推荐）。
- Android：**支付宝收费已开（vc41 打包 12-23；12-27 出 vc43/非收费 + vc44/仅支付宝 + vc45/隐私整改三候选包）**，待真机 1 分钱联调（装包→付费墙→支付宝按钮→下单→prepay 签名→收银台→notify 验签→settle→权益到账→退款回收）后单独批准公开发布（下载页仍 vc38）；微信 APP 支付暂缓（六键空，须先小米上架拿下载链接再申请）。🔴 vc45 隐私整改（权限 8→2、去自启动）已出包未上传小米后台、未真机。健康链路三块已修：`aggregate()` 非 `readRecords()`、`@ActivityCallback` 两参、禁 `Promise.race`、品牌文案中性化、轮询 `live:false` 防 45011。
- 合规：公安备案四单已过审；🔴 **两站公安备案号已到手并回填发布 Web**（`d-bee.cn`=`京公网安备11010802051575号`、`d-bee.com.cn`=`京公网安备11010802051565号`），**仅剩 APP `-3A`/小程序 `-4X` 两条公安号待用户取**。第二批安全评估单仍须提交（先维护版本号，材料=安评报告+盖章，约 30 自然日）。AIGC 显式标识已落地，隐式标识/算法备案/大模型登记仍未闭合。🔴 算法备案二次驳回（12-21，7 条）材料已备（`docs/算法备案补正-2026-12-21/`，报告 V4 含截图版），待用户补 S/M/U/E/H 编号截图 + 据实数据 + 签字盖章后重提；三处缺口已给默认决策。
- 微信小程序：提审账号已由 12-28 截图钉死为 `wxb7c7122de9c3ab1f`（登录邮箱 `yutaiyin@163.com`，原始 ID `gh_5bd1fe4763bb`，主体「北京迪蜂科技有限公司」，微信认证已认证，备案已备案）。`wx242c464d5ccd5ba8` 是另一个小程序账号，不用于本轮提审。备案详情已确认企业主办、名称「自律蜜蜂」、类目「生活服务-工具」；该屏未露出备案号，仍待下一屏确认 `-4X`。仍待：隐私指引按真实接口复核（含扫条码、手机号）；重建 `mini/dist`；体验版双端验收。虚拟支付本轮关闭。算法备案仍硬阻断发布。
- 软著补正材料与 APP 电子版权认证材料已备；版权认证版本 V1.0.1 与产品版 1.0.0 是两套口径。拿证后禁止编辑/另存/加水印，双页不可分割。软著不要撤，两条腿走。
- 鸿蒙：APK 路径已失效，但 Capacitor 已鸿蒙化（`hionic`，Windows 可做）；须 HAP、AIGC 三件套、华为 IAP Kit，且 App 备案须变更追加「鸿蒙」。资质未齐前不启动移植。
- 其他：退款 7 决策点（P0=购买时确认程序）；D-1~D-13 及新增决策见 REF §九；隐私政策/LEGAL_UPDATED、mini 同意窗载体等待拍板。
- 已决不再讨论：云库回迁自托管、老用户不迁移、存量 newbie bonus、App 名=自律蜜蜂、凭据不进终端、mini 微信虚拟支付、Android 微信+支付宝 APP 支付、Web 暂不收费/不办 ICP 经营许可证、不做渠道首月半价。

## 已定技术路线

Capacitor 8.5.3；React18+Vite5+TS；Windows 出 Android、Mac mini M4 出 iOS；Node≥22 / JDK21 / Xcode≥26 / AGP 8.13.0 + Gradle 8.14.3 + Kotlin 2.2.20 + minSdk 26（真源 `android/variables.gradle`）。主体=有限责任公司；LLM=DeepSeek；短信=aliyun；网关=Node；Apple 验签放 Node 网关。凭据只存本地 `.env`。
- 架构不使用 Docker：生产 PG 17.11 为 apt 原生，网关裸 Node+nginx。DB 迁移真库验证唯一正解＝生产 PG `BEGIN…ROLLBACK` 单事务探针；`tools/local-pg-selftest*` 是待处置死代码，未擅自删。
- 改 `packages/shared/src` 必重跑其 build 再验门禁。vitest 强制串行；跑完核对 `Test Files` == `ls tools/*.test.ts`；mini 类型检查单独跑；禁硬编码日期（`todayKey()`）；小程序验收以体验版为准。护栏新增/放宽必红验证。
- 两条唯一权威：数值口径 `src/lib/numfmt.ts`；nginx 只反代 `/.cloud/` 与 `/auth/`，其余 POST 返 405（405 不能判路由存在）。数据面追 `resolveEndpoint`。

## 数据库与部署高危铁律

- 发权益函数必须 SECURITY DEFINER + 入参白名单；涉权益表 REVOKE authenticated 的 INSERT/UPDATE/DELETE（RLS 挡不住直写）。兑换码护栏永不写明文，绝不调 `redeem_by_code`。
- 删号/身份改动走 PostgREST SECDEF RPC，不信 owner_id，只信 `auth.uid()`；0045 为范式。0056 后 `apple_transactions` 从 `v_tables` 移除，删号改匿名化，webhook 反查须排除 `anon:%`。
- 🔴🔴 `deploy-gateway.sh` 是全站永久锁死级地雷：缺 `IDENT_PEPPER` 会 rand_hex 重置→全站身份永久失效；只读/备份也绝不跑。改网关只能手术式脚本，默认 dry-run，断言 `gateway.env` sha256 不变，禁整搬本地 `app.mjs`，重启前 ESM 预检。
- `APPLE_*` 只配三键；绝不配 `APPLE_SANDBOX=1`（网关起不来）；`APPLE_WEBHOOK_SECRET` 是死键。nginx reload 有优雅退出窗口，立即验证会假红，须延迟重试且脚本可重入。
- 两隐患：`dbee_lifetime` seed 32800 未随 ¥298 同步；`apppay.mjs notify` 未处理 REFUND，退款后权益不回收，收款前必补。

## 备份与安全

- 数据面权威源＝服务器自建 PostgreSQL `dbee`；WorkBuddy 云库与 genie-baas MCP 已废弃。备份两层：服务器 cron 03:30 `pg_dump -Fc` 到 `/var/backups/dbee/`；本地自动化只做第 2 层异地拉取。
- 异地脚本 `deploy/pull-latest-backup.py`：必须用 `.env` 的 `USER=ubuntu` + `SSH_PWD`（`DBEE_USER=dbee_app` 是过时值）；脚本探测 SHA256SUMS、按时间戳取最新、getsudo 拉取、逐字节校验、幂等、shred 服务器 /tmp。
- `db/backups/offsite/*.dump` 含真实健康数据（PIPL 敏感），严禁 git add 或移出项目；严禁 cat/grep dump 正文。保留策略：Python 按 mtime 删除早于 30 天的 `.dump`，禁用 shell 通配符删。失败写 `FAILED-YYYY-MM-DD.md`，不得伪造成功。

## 指针

- 历史细节与事故：`.workbuddy/memory/REFERENCE.md`、`.workbuddy/memory/YYYY-MM-DD.md`。
- 备份机制：`db/BACKUP.md`；服务器 cron：`deploy/dbee-backup.sh`；异地拉取：`deploy/pull-latest-backup.py`。
- iOS 上架：`docs/iOS上架-12-06当日执行手册.md`；鸿蒙：`docs/鸿蒙上架-材料清单与操作步骤全景-2026-12-10.md`；软著：`docs/软著材料/APP电子版权认证证书-办理操作单-2026-12-10.md`。
