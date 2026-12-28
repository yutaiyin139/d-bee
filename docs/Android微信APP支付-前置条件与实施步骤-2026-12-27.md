# Android 微信 APP 支付 · 前置条件与实施步骤（2026-12-27）

> 适用端：Android 原生包 `cn.com.dbee.app`（不是微信小程序虚拟支付 `xpay`，也不是 iOS IAP）。
> 本文基于**生产只读实证** + 微信支付/开放平台 2026 现行官方文档（开发接入准备更新 2026.10.22、接入易错点更新 2026.11.05）编写。
> 全程只读诊断，未改代码、未改生产、未删文件。

---

## 〇、一页纸结论

**Android 微信支付不是工程缺口，而是卡在微信平台侧资质与凭据：**
- 工程侧（前端 adapter、Capacitor 插件、网关 `apppay.mjs`、0046/0047/0065 迁移、回调验签与幂等结算、退款）**全部已实装并通过 165 项自测**；
- 生产 `/etc/dbee/gateway.env` 的微信 APP 支付**六键全 MISSING**，线上 `/.cloud/payment/apppay/channels` 实测 `{"wechat":false,"alipay":true}`；
- 微信开放平台「移动应用」AppID **尚未下证**（仓库 `.env` 的 `VITE_WECHAT_APPID` 为空，现存 `wxb7c7122de9c3ab1f` 是**小程序** AppID，混填必失败）；
- 因此构建期开关 `D_BEE_APPPAY_ENABLED` 必须保持 `false`（`vite.config.ts:117` 会强制拦截空 AppID 开总闸）。

**最短路径（顺序不能反）：**
> ① 小米上架 vc44（已含支付宝，拿应用市场下载链接）→ ② 开放平台企业认证 + 创建 Android 移动应用拿新 AppID → ③ 商户号开通「APP 支付」产品权限 + 绑定该移动应用 AppID → ④ 设置 APIv3 密钥 / 申请商户 API 证书 / 获取微信支付公钥 → ⑤ 手术式写入生产六键 → ⑥ 填前端 `VITE_WECHAT_APPID` + 开 `D_BEE_APPPAY_ENABLED=true` 重打 vc45+ → ⑦ 真机 1 分钱全链路验收 → ⑧ 刷新发版护栏基线后公开发布。

---

## 一、现状实证（2026-12-27 20:0x 只读）

| 层 | 项 | 实测状态 | 证据/位置 |
|---|---|---|---|
| 平台侧 | 微信开放平台账号认证 | 🔴 未知/未完成（此前未拿到移动应用 AppID） | 用户本人办理 |
| 平台侧 | 移动应用 AppID（Android） | 🔴 **未下证** | `.env` `VITE_WECHAT_APPID` 为空；`wxb7c7122de9c3ab1f` 是小程序 AppID（`mini/project.config.json:5`） |
| 平台侧 | 商户号 + APP 支付产品权限 | 🔴 未核验/未开通 | 需商户平台【产品中心 → APP支付】确认「已开通」 |
| 平台侧 | AppID 与商户号授权绑定 | 🔴 未绑定 | 商户平台【产品中心 → APPID账号管理】 |
| 网关 env | `/etc/dbee/gateway.env` 六键 | 🔴 **全 MISSING** | `WECHAT_PAY_APPID/MCHID/SERIAL_NO/PRIVATE_KEY/APIV3_KEY/PLATFORM_CERT` 按 `server/lib/config.mjs:246-253` 真源键名只读复核 |
| 线上渠道 | `/.cloud/payment/apppay/channels` | `{"wechat":false,"alipay":true}` | 公网实测，与支付宝可收款一致 |
| 数据库 | 迁移 `0046/0047/0065` | 🟢 全 `applied`，水位 `0076` | `app_payment_transactions`、`settle_app_payment` 在 |
| 网关代码 | `apppay.mjs` / `app.mjs` 路由 | 🟢 已部署 | `/.cloud/payment/apppay/prepay\|query\|refund`、`/.cloud/payment/wechat-app/notify`；`apppay-selftest` **165 passed / 0 failed** |
| 客户端 | `@capgo/capacitor-wechat` | 🟢 已在 vc44 dex 内（Wechat 11 处） | `src/lib/payment/wechatPay.ts` 探测 `CapacitorWechat.sendPaymentRequest` |
| 构建开关 | `D_BEE_APPPAY_ENABLED` | 🔴 `false`（vc44 未设） | `vite.config.ts:73-128` 三重门 + `PaywallSheet.tsx:117` |
| 构建校验 | `assertAppPayClientIds` | 🟢 已就绪 | 开微信开关必填非空 `VITE_WECHAT_APPID`，且禁止等于小程序 AppID |
| 护栏基线 | `tools/release-readiness.baseline.json` | ⚠️ 仍钉「微信六键全未配置」 | `tools/release-readiness.test.ts:227-231` 显式断言；上线微信时**必须同步刷新并做红验证** |

> ⚠️ 已知探针坑：`_wbtmp/verify-prod-payment-readiness.py` 用的是旧键名 `WECHAT_PAY_SERIAL` / `WECHAT_APP_ID`，会产生假阴性；**唯一真源是 `server/lib/config.mjs:246-253`**，探测前先抄真源键名（12-23 已留痕）。

---

## 二、前置条件总表（按「平台 → 凭据 → 工程 → 验收」）

### 2.1 平台侧（🔴 用户本人办，工程侧无法代做）

| # | 前置条件 | 具体要求 | 当前状态 |
|---|---|---|---|
| P1 | 微信开放平台企业账号 + 开发者资质认证 | 主体「北京迪蜂科技有限公司」，统一社会信用代码 `91110119MAKQGYG92T`；**未认证无法申请 APP 支付权限** | 🔴 待办 |
| P2 | 应用类目先添加 | 管理中心 → 应用类目 → 添加（须先于创建应用） | 🔴 待办 |
| P3 | 创建 **移动应用** 类型 AppID | 只有「移动应用」AppID 支持 APP 支付；公众号/小程序 AppID 不行 | 🔴 待办 |
| P4 | 包名 + 应用签名一致 | 包名 `cn.com.dbee.app`；签名 = **发布证书 MD5** `0abe7fc5005987ed9b6eae9a45fb9dc9`（32 位小写无冒号，vc44 `apksigner` 实测一致）。🔴 不是公钥 MD5 `55746718…`、不是 SHA-1 | 🟢 值已锁定，待填表 |
| P5 | 微信支付商户号 + 「APP 支付」产品权限 | 商户平台【产品中心 → APP支付 → 申请开通】，需填移动应用 AppID、上传 APP 页面截图、提供**主流应用市场下载链接**，审核 ≤7 工作日；【产品中心 → APP支付】显示「已开通」才算就绪 | 🔴 待办（依赖小米上架） |
| P6 | AppID 授权绑定 | 商户平台发起【产品中心 → APPID授权管理 → 新增授权】→ 开放平台【移动应用 → 详情 → 能力专区 → 微信支付】**7 日内确认**；🔴 已有商户号申请权限**不会自动绑定**，必须手动操作 | 🔴 待办 |
| P7 | 主体一致 | 开放平台认证主体 = 商户号主体 = 结算账户主体（同主体最省事）。普通商户虽开放异主体《联合营运承诺函》路径，但服务商/渠道商体系**不支持移动应用类型异主体绑定**，且本项目小程序主体仍未确认 → 一律按同主体办 | 🔴 核验中 |
| P8 | 经营场景登记 | 商户平台【账户中心 → 经营场景管理 → 添加场景】登记「App 场景」 | 🔴 待办 |
| P9 | 技术负责人账号 + 安全联系人 | 超级管理员配置，后续证书/APIv3 密钥操作需该权限 | 🔴 待办 |

### 2.2 凭据侧（🔴 商户平台【账户中心 → 账户设置 → API 安全】）

| 凭据 | 对应生产 env | 获取路径与硬约束 |
|---|---|---|
| 移动应用 AppID | `WECHAT_PAY_APPID` + 前端 `VITE_WECHAT_APPID` | 开放平台【管理中心 → 移动应用 → 详情 → APPID】；**与下单 appid、客户端拉起 appid 三者逐字一致** |
| 商户号 | `WECHAT_PAY_MCHID` | 商户平台【账户中心 → 商户信息】 |
| 商户 API 证书序列号 | `WECHAT_PAY_SERIAL_NO` | 申请商户 API 证书后【API 安全 → API 证书 → 查看证书】，或 `openssl x509 -in apiclient_cert.pem -noout -serial`；须与签名私钥同一证书 |
| 商户 API 私钥（PKCS#8 PEM） | `WECHAT_PAY_PRIVATE_KEY` | 申请证书时下载 `apiclient_key.pem`，**只能下载一次**；`\n` 转义换行写入 env；V3 请求签名用 |
| APIv3 密钥（**严格 32 字节**） | `WECHAT_PAY_APIV3_KEY` | 【API 安全 → APIv3 密钥】设置，**明文只显示一次、遗失只能重设**；回调 `AEAD_AES_256_GCM` 解密用；未设置微信不发回调。`config.mjs:560` 强校验 32 字节 |
| 微信支付公钥 **或** 平台证书公钥 PEM | `WECHAT_PAY_PLATFORM_CERT` | 🔴 **推荐选「微信支付公钥」**（长期有效，无 5 年换证风险）→ 与当前单证书验签实现最契合；若用平台证书，首次须 `CertificateDownloader.jar` 下载，5 年过期且轮换时需按 `Wechatpay-Serial` 多证书路由（当前代码只读单张，见 §5.3） |

### 2.3 工程侧（🟢 已实装，仅缺配置与开关）

| 项 | 状态 | 位置 |
|---|---|---|
| 客户端 adapter | 🟢 | `src/lib/payment/wechatPay.ts`（`initialize` → `isInstalled` → `requestAppPrepay(provider:'wechat')` → `sendPaymentRequest`） |
| 统一 checkout 与权益刷新 | 🟢 | `src/lib/payment/checkout.ts`；复用 `order_no` 作为 `out_trade_no` 幂等键 |
| 付费墙三重门 | 🟢 | `PaywallSheet.tsx:117` = `APPPAY_SALE_ENABLED && isWechatPayAvailable()` 且 `data?.wechat === true`（服务端 channels） |
| 网关 V3 下单 / 查单 / 退款 | 🟢 | `server/lib/apppay.mjs`：`POST /v3/pay/transactions/app`、二次签名 `package=Sign=WXPay`、`wechatQueryOrder`、`wechatCreateRefund` |
| 回调验签 + 解密 + 幂等发权益 | 🟢 | `/.cloud/payment/wechat-app/notify`：验签 → APIv3 解密 → 金额校验 → `settle_app_payment`；重复回调去重 |
| 对账自愈 | 🟢 | `startAppRefundReconcile` 定时兜底查单；前端 `verify_payment_order` 查单补发 |
| 自测 | 🟢 | `node tools/apppay-selftest.mjs` **165/0**；`tools/apppay-consistency.test.ts` 全绿 |

---

## 三、平台侧详细实施步骤

### 阶段 1 · 先完成小米上架（拿到应用市场链接）

微信官方《申请 APP 支付权限指引》要求提供**主流应用市场下载链接**（且页面含应用名、图标、介绍、开发商、下载按钮）。今天 vc44（1.0.1 / vc44 / 支付宝）已打包完成，资料与图片齐备 → **先提小米审核，拿到小米应用市场详情页 URL**。

> 若微信商户平台走「新商户入驻 + 经营场景 → 开发中未上架（截图替代）」路径，可并行提前办理；但以实际页面选项为准，最稳仍是先上架。

### 阶段 2 · 微信开放平台创建移动应用

入口：`https://open.weixin.qq.com` → 管理中心 → 移动应用 → 创建移动应用。
**逐栏填报值直接照 `deploy/wechat-open-platform/填报速查表-一页纸.md` 执行**（2026-11-21 已核查完毕，图标/流程图/签名证据齐备）：

| 栏位 | 填报值 |
|---|---|
| 应用名称 | `自律蜜蜂`（半年仅能改 1 次，不得加平台后缀） |
| 应用官网 | `https://www.d-bee.com.cn/`（🔴 **不是 `d-bee.cn`**，后者是 SPA/H5 同意门，会被判不符合官网要求） |
| Android 包名 | `cn.com.dbee.app` |
| Android 应用签名 | `0abe7fc5005987ed9b6eae9a45fb9dc9`（证书 MD5，vc44 复核一致） |
| 图标 | `deploy/wechat-open-platform/logo-28x28.png`、`logo-108x108.png`（与 `public/icon-512.png` 同源） |
| 应用简介（≤80 字） | 用速查表 F2 版（67 字，取自官网 meta description，无营销口号） |
| 平台勾选 | **仅勾 Android**；iOS 暂缓（Universal Links / AASA / iOS 微信 SDK 均未就绪，且 iOS 数字商品禁走第三方支付） |
| 是否已上架 | 小米上架后如实选「已上架至少一个应用市场」，填小米链接 + App 备案号 `京ICP备2026075565号-3A`（🔴 严禁填网站 ICP `-1`/`-2`） |
| 运行截图 | 真机实拍（不可用 `deploy/screenshots/store/` 演示数据图）+ 必要时 4 张流程图补充 |

审核 1–7 工作日、**不支持撤回**，提交前逐栏复核；通过后取得**全新移动应用 AppID**（≠ `wxb7c7122de9c3ab1f`）。

### 阶段 3 · 商户平台开通 APP 支付并绑定 AppID

1. 超级管理员登录 `https://pay.weixin.qq.com/` →【产品中心 → APP支付 → 申请开通】→ 填阶段 2 的移动应用 AppID、上传应用市场截图/首页/商品服务页/尾页（尾页可用软著替代）、填小米应用市场下载链接 → 提交（≤7 工作日）。
2. 【产品中心 → APPID账号管理 → 我关联的APPID账号】确认已绑定该移动应用 AppID；未绑定则【新增授权】发起，再回开放平台【移动应用 → 详情 → 能力专区 → 微信支付】**7 日内确认**（超时失效不可恢复）。
3. 【账户中心 → 经营场景管理】添加「App 场景」。
4. 【产品中心 → APP支付】确认显示「已开通」；未开通就下单会报「商户号该产品权限未开通」。

### 阶段 4 · 获取 API 安全三件套

1. 【账户中心 → 账户设置 → API 安全 → APIv3 密钥】设置 **32 位**密钥（数字+大小写字母），**立刻离线保存**（明文仅显示一次）。
2. 【API 安全 → API 证书】申请并下载商户 API 证书：保存 `apiclient_cert.pem`（取序列号）与 `apiclient_key.pem`（PKCS#8 私钥，仅一次下载）。
3. 【API 安全 → 管理公钥】下载**微信支付公钥 PEM**（推荐长期有效），或按平台证书模式下载证书 PEM。
4. 为技术负责人配置商户平台登录账号并设为安全联系人。

---

## 四、工程侧详细实施步骤（平台凭据到手后执行）

> 🔴 全程不得运行 `deploy-gateway.sh`（缺 `IDENT_PEPPER` 会重置 → 全站身份永久失效）。只做手术式单行写入。

### 步骤 1 · 本地 `.env` 登记（不入库、不进日志）

```dotenv
# 微信开放平台「移动应用」AppID（新申的下证值，禁止填小程序 wxb7c7122de9c3ab1f）
VITE_WECHAT_APPID=wx移动应用新AppID

# 仅供手术式写入脚本读取，最终落 /etc/dbee/gateway.env
WECHAT_PAY_APPID=wx移动应用新AppID
WECHAT_PAY_MCHID=商户号
WECHAT_PAY_SERIAL_NO=商户API证书序列号
WECHAT_PAY_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
WECHAT_PAY_APIV3_KEY=32位APIv3密钥
WECHAT_PAY_PLATFORM_CERT="-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----"
```

校验：`assertAppPayClientIds` 会自动拒绝 `VITE_WECHAT_APPID === mini/project.config.json` 的小程序 AppID。

### 步骤 2 · 手术式写入生产网关六键

参照 `deploy/apply-alipay-env.py` 新建 `deploy/apply-wechat-apppay-env.py`，必须满足：
- 先 SSH 备份 `/etc/dbee/gateway.env` 到 `/etc/dbee/gateway.env.bak-wechat-<时间>`；
- 只替换/追加上述 6 行，不改其他任何行；
- **守卫三键** `IDENT_PEPPER` / `JWT_SECRET` / `SMS_MASTER_CODE` 写入前后 `sha256` 必须全等，否则立即中止；
- 日志只打印 key 名、值长度与 `sha256` 前 8 位，**绝不打印私钥/APIv3 密钥正文**；
- 先 dry-run 再 `--apply`；`systemctl restart dbee-gateway` 后 `sleep 8` 再验证（铁律 #13：nginx/restart 后立即验证是假红）；
- 只读回读六键 set/empty + 公网 `curl https://d-bee.cn/.cloud/payment/apppay/channels` 必须返回 `{"wechat":true,"alipay":true}`。

### 步骤 3 · 刷新护栏基线（🔴 不可漏）

`tools/release-readiness.test.ts:227-231` 当前显式断言「微信六键全未配置」。补齐后必须：
1. 更新 `tools/release-readiness.baseline.json` 的 `env.configured` 加入六键、`_check` 注释同步为 12-27 实证；**严禁把凭据值写进基线**（`:236` 有硬断言）；
2. 做红验证：只把基线某一键移出 `configured` 必须精确报红，还原后全绿；
3. 跑全量：`node tools/apppay-selftest.mjs`、`npx vitest run tools/apppay-consistency.test.ts tools/release-readiness.test.ts tools/gateway-selftest.mjs`。

### 步骤 4 · 构建含微信 + 支付宝的 Android 包

按零删除铁律先把 `dist/` 与 `android/app/src/main/assets/public` 移入 `_wbtmp/` 备份，`versionCode` 升至 **45+**（当前 vc44）：

```bash
export D_BEE_TARGET_PLATFORM=android \
       VITE_NATIVE_ENDPOINT=https://d-bee.cn \
       D_BEE_APPPAY_ENABLED=true \
       D_BEE_ALIPAY_ENABLED=true \
       D_BEE_XPAY_ENABLED=false
node tools/build-native.mjs android release
D_BEE_TARGET_PLATFORM=android npx cap copy android
cd android && ./gradlew assembleRelease --no-daemon --console=plain
```

产物实证：
- `aapt2 dump badging` / `apksigner verify --print-certs` 版本与签名 MD5 `0abe7fc5…` 不变；
- zip 内嵌 JS 解码后 `VITE_WECHAT_APPID` 命中 1、小程序 AppID `wxb7c7122de9c3ab1f` 命中 0、支付按钮文案与 `-3A` 齐；
- dex 10 插件零 MISSING；
- ⚠️ **iOS 包严禁带 `VITE_WECHAT_APPID` 与微信支付插件**（`checkout.ts:55` / `wechatPay.ts:92` 已有构建期折叠门，构建 iOS 时必须设 `D_BEE_TARGET_PLATFORM=ios` 且 `D_BEE_APPPAY_ENABLED=false`）。

---

## 五、真机 1 分钱联调与验收清单（铁律 #13：本地绿 ≠ 线上绿）

用**同一支 vc45+ APK** 装 Android 真机（微信已登录），完成全链路：

| # | 场景 | 期望结果 |
|---|---|---|
| 1 | 打开会员付费墙 | 微信支付 + 支付宝两个按钮均出现，价格来自 `@dbee/shared` |
| 2 | 选 1 分钱测试商品下单 | 网关 `POST /v3/pay/transactions/app` 返回 `prepay_id`；`package=Sign=WXPay`；二次签名可用商户公钥复算 |
| 3 | 拉起微信收银台 | 无「包名不对」「签名不对」「商家服务异常」；`errCode=0` |
| 4 | 支付成功回调 | `/.cloud/payment/wechat-app/notify` 验签通过 → APIv3 解密 → `settle_app_payment` 发权益；返回 `{"code":"SUCCESS"}`；权益即时刷新 |
| 5 | 重复回调 | `out_trade_no` 幂等，**不重复顺延**会员天数 |
| 6 | 金额篡改 | 回调/查单实付 < 订单金额 → 拒发权益并留痕 |
| 7 | 用户取消 / 断网 | 提示取消或「支付校验失败，请稍后重试或联系客服」，**绝不谎报成功** |
| 8 | 回调延迟 | `query` 主动查单补发权益，`verify_payment_order` 兜底 |
| 9 | 原渠道全额退款 | V3 `POST /v3/refund/domestic/refunds` 成功，`REFUND.SUCCESS` 回调触发 `revoke` 回收权益；部分退款不发权益 |
| 10 | 服务端日志 | 打印 `Request-ID` 便于排障；**日志不含商户私钥、APIv3 密钥正文** |

真机全绿后，才批准公开发布并更新下载页基线（`tools/apk-distribution.baseline.json` + `publish-apk.sh --apply`）。

---

## 六、常见报错与定位对照

| 现象/报错 | 根因 | 修复 |
|---|---|---|
| `errcode=-6` / invalid appid | 把小程序 AppID `wxb7c7122de9c3ab1f` 填进 `VITE_WECHAT_APPID` 或 `WECHAT_PAY_APPID` | 改用开放平台「移动应用」新 AppID，三处逐字一致 |
| 「包名不对，请检查包名是否与开放平台上填写的一致」 | 开放平台登记包名 ≠ `cn.com.dbee.app` | 开放平台【修改开发信息】同步 |
| 「签名不对……」/ `errCode=-1` / 商家服务异常 | 登记了调试 keystore 或公钥 MD5 / SHA-1 | 登记发布证书 MD5 `0abe7fc5005987ed9b6eae9a45fb9dc9` |
| 「商户号该产品权限未开通」 | 未开 APP 支付产品权限（或错用小程序/公众号 AppID） | 商户平台【产品中心 → APP支付】开通并绑定移动应用 AppID |
| 回调 `SIGN_ERROR`（400） | `WECHAT_PAY_PLATFORM_CERT` 配错/缺失、错用商户证书验签 | 填微信支付公钥 PEM 或平台证书 PEM；核对 `Wechatpay-Serial` |
| 回调 `DECRYPT_ERROR`（400） | APIv3 密钥非 32 字节或已重置 | 重新设置并同步生产六键；`config.mjs:560` 校验 32 字节 |
| 付款成功但权益未发 | 回调未达/验签失败/半配 env | 看 `apppay_notifications` + `startAppRefundReconcile` 查单补发；核对 channels `wechat:true` |
| `wechat_not_configured`（503） | 六键未配齐 | 按 §4 步骤 2 补齐六键并重启网关 |
| 平台证书轮换后验签失败 | 当前代码用单张 `WECHAT_PAY_PLATFORM_CERT`，未读 `Wechatpay-Serial` 多证书路由 | 选「微信支付公钥」模式规避；若坚持平台证书，须扩展 `verifyWechatNotifySignature` 支持按 `Wechatpay-Serial` 证书池路由 |

### 5.3 工程侧唯二注意点

1. **验签模式选择**：当前 `apppay.mjs:106` 的 `verifyWechatNotifySignature` 用单张 PEM 公钥验签。微信支付公钥 PEM 可直接复用此函数（长期有效、无换证窗口）；平台证书 5 年有效期且轮换期新旧并存，若选平台证书则须补 `Wechatpay-Serial` 多证书路由改造。
2. **回调公网地址**：`https://d-bee.cn/.cloud/payment/wechat-app/notify`（`PUBLIC_BASE_URL=https://d-bee.cn`，无末尾斜杠、无 query、无需登录态、外网可直达），当前 nginx/网关已具备，随六键启用即可生效。

---

## 七、与小程序虚拟支付（xpay）的边界（勿混用）

| 维度 | Android 微信 APP 支付（本文） | 微信小程序虚拟支付（xpay） |
|---|---|---|
| 商户体系 | 普通商户号 + 微信支付 V3「APP 支付」 | 米大师虚拟支付（二级商户进件 + 道具管理） |
| AppID | 开放平台**移动应用** AppID | 小程序 AppID `wxb7c7122de9c3ab1f` |
| 网关模块 | `server/lib/apppay.mjs`（`provider='wechat'`） | `server/lib/xpay.mjs`（`provider='wechat_xpay'`） |
| 回调 | `/.cloud/payment/wechat-app/notify` | `/.cloud/payment/wechat/notify` |
| 当前卡点 | 平台侧移动应用 AppID + 商户号六键全空 | 企业主体核验 + 虚拟支付开通/进件 + 三档道具发布 |

两套体系**完全并行、互不复用**，不要把 `WECHAT_PAY_*` 与 `XPAY_*` 混配。

---

## 八、红线清单

1. 🔴🔴 **绝不跑 `deploy-gateway.sh`**（缺 `IDENT_PEPPER` → 全站身份永久失效）；只做手术式六键写入。
2. 🔴 `VITE_WECHAT_APPID` / `WECHAT_PAY_APPID` **禁填小程序 AppID** `wxb7c7122de9c3ab1f`。
3. 🔴 凭据只进 `.env` 与 `/etc/dbee/gateway.env`，**不得写入 `tools/release-readiness.baseline.json`、日志或前端产物**。
4. 🔴 iOS 包**禁止**开启微信支付/带微信 AppID（Apple Guideline 3.1.1，数字商品必须走 IAP）。
5. 🔴 六键未齐或 `channels.wechat=false` 时 `D_BEE_APPPAY_ENABLED` 必须 `false`（诚实降级，不展示必然失败的按钮）。
6. 🔴 真机 1 分钱全链路验收通过前，不得公开发布或切换下载页分发基线（铁律 #13）。
7. 🔴 不宣称超出实际状态的资质：APP 公安备案号尚未下证、算法备案补正中，均按现状如实填报。

---

## 九、参考官方入口

- 开发接入准备（APP 支付，2026.10.22）：`https://pay.wechatpay.cn/doc/v3/merchant/4015478291`
- 接入易错点（2026.11.05）：`https://pay.wechatpay.cn/doc/v3/merchant/4055251379`
- 申请 APP 支付权限指引：`https://pay.wechatpay.cn/doc/v3/merchant/4013070174`
- 管理商户号绑定的 APPID 账号：`https://pay.wechatpay.cn/doc/v3/merchant/4013289251`
- 开发必要参数说明：`https://pay.weixin.qq.com/doc/v3/merchant/4013070756`
- 项目物料包：`deploy/wechat-open-platform/填报速查表-一页纸.md`、`README.md`
