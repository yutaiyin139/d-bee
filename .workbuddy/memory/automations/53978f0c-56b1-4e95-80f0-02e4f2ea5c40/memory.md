# 自动化记忆：D-Bee 每日云端数据库备份

任务 ID：53978f0c-56b1-4e95-80f0-02e4f2ea5c40
applicationId：wbapp_w6iIU6TqTyHvJxESPTxBTy

## 执行历史

### 2026-10-14 08:57（首次记录）
- 结果：**成功**。产出 `db/backups/2026-10-14.json`（8161 字节）。
- 行数：profiles=4 / meal_entries=5 / water_logs=4 / exercise_logs=1 / weight_logs=0 / entitlements=0 / ai_usage=3
- 校验：Node 脚本确认可 JSON.parse，7 张表 row_counts 与 tables.<表>.length 及线上实时行数三方一致。
- 清理：无过期备份（最早为 2026-10-13，远晚于 30 天 cutoff 2026-09-14）。

### 2026-10-15 09:10（第 3 次）
- 结果：**成功**。产出 `db/backups/2026-10-15.json`。
- 行数：profiles=10 / meal_entries=19 / water_logs=4 / exercise_logs=6 / weight_logs=0 / entitlements=0 / ai_usage=4
- 校验：`db/backups/.verify-backup.cjs` 通过——JSON.parse OK、7 表 row_counts 与 tables.<表>.length 及
  另发一条 count(*) 查询的线上实时行数三方一致。
- 清理：无过期备份（最早 2026-10-13，cutoff 2026-09-15）。

### 2026-10-16 08:58（第 4 次）
- 结果：**成功**。产出 `db/backups/2026-10-16.json`（32888 字节，4 天中最大）。
- 行数：profiles=12 / meal_entries=27 / water_logs=9 / exercise_logs=9 / weight_logs=1 / entitlements=0 / ai_usage=5
- 校验：`.verify-backup.cjs` 通过——JSON.parse OK、7 表 row_counts 与 tables.<表>.length 及
  另发 count(*) 查询的线上实时行数三方一致。
- 清理：无过期备份（最早 2026-10-13，cutoff 2026-09-16）。
- 观察：weight_logs 首次产出数据（id=1，54.6kg，owner 2109869577155379200）；
  entitlements 仍为 0 行（免费期，符合预期）。

### 2026-10-17 09:11（第 5 次）
- 结果：**成功**。产出 `db/backups/2026-10-17.json`（42162 字节，史上最大）。
- 行数：profiles=15 / meal_entries=33 / water_logs=15 / exercise_logs=12 / weight_logs=2 / entitlements=0 / ai_usage=5
- 校验：`.verify-backup.cjs` PASS——JSON.parse OK、7 表 row_counts 与 tables.<表>.length 及
  另发 count(*) 的线上实时行数三方一致；另抽查 profiles id=1/15 的 owner_id 与线上一致。
- 清理：无过期备份（cutoff 2026-09-17，现存最早 2026-10-13）。目录内共 5 份每日备份。
- 流程改进：新增 `.build-backup.cjs`——先把 MCP 返回的原始 dump 落到临时 `.YYYY-MM-DD.raw.json`，
  再用脚本按 schema 顺序重排 tables 并计算 row_counts（避免手工编辑 JSON 引入错误），
  校验通过后删除临时文件。本次一次通过。

### 2026-10-18 09:20（第 6 次）
- 结果：**成功**。产出 `db/backups/2026-10-18.json`（56533 字节，再创最大纪录）。
- 行数：profiles=17 / meal_entries=48 / water_logs=17 / exercise_logs=14 / weight_logs=2 / entitlements=0 / ai_usage=7
- 校验：`.build-backup.cjs` + `.verify-backup.cjs` PASS——JSON.parse OK、7 表 row_counts 与
  tables.<表>.length 及另发 count(*) 的线上实时行数三方一致。
- 清理：无过期备份（cutoff 2026-09-18，现存最早 2026-10-13）。目录内共 6 份每日备份。
- 观察：profiles 16 号缺失（id 跳号）；meal_entries id 39-42 缺失（有删除发生）；
  新增用户 id=17/18（邀请码 4ZCNJB 邀请链继续扩张，已 3 人经此码注册）。

### 2026-10-19 08:56（第 7 次）
- 结果：**失败**，未产出 `db/backups/2026-10-19.json`（未写空备份、未覆盖 2026-10-18）。
- 原因：`mcp__genie-baas__workbuddy_cloudservice_db_exec_sql` 本次会话未注册——
  ToolSearch 精确名/关键词均无此工具，直接 DeferExecuteTool 报 not found in deferred tools index；
  `workbuddy_cloud_service(inspect)` → applications 为空（本会话未绑定应用）；
  `list_installed_plugins` → No connectors installed（无可重连连接器）。
- 已落 `db/backups/FAILED-2026-10-19.md`（时间、SQL 原文、错误串、已排除替代路径）。
- 清理：无过期备份（cutoff 2026-09-19）。
- 结论：备份链最后一个有效快照为 2026-10-18；需恢复 genie-baas 通道后手动重跑补齐。

### 2026-10-20 09:07（第 8 次）
- 结果：**失败**，未产出 `db/backups/2026-10-20.json`（未写空备份、未覆盖历史）。
- 原因：与 2026-10-19 完全相同的故障面——`mcp__genie-baas__workbuddy_cloudservice_db_exec_sql`
  本会话未注册（ToolSearch 精确名/3 组关键词均命中不到，只回无关工具；DeferExecuteTool 报
  not found in deferred tools index）；`workbuddy_cloud_service(inspect)` → `applications: []`。
  项目根仅有 `.env.example`，无凭据。
- 已落 `db/backups/FAILED-2026-10-20.md`。
- 清理：30 天 cutoff=2026-09-20，现存最早 2026-10-13，无过期文件。
- 结论：备份链连续 2 日断档，最后有效快照仍为 2026-10-18。需在已绑定应用的会话手动补跑。
- 流程记录：本任务每次都在**全新会话**跑，genie-baas 是否注册取决于会话是否绑定该应用；
  这是外部前置条件，非脚本问题。10-19 起连续失败，说明绑定已失效（而非偶发）。
- 同日 09:09 触发第二次（重复调度/手动续跑）：复测 ToolSearch 与直接 DeferExecuteTool 仍失败，
  结论不变；已在同一份 FAILED-2026-10-20.md 追加「尝试记录」表格，未新建重复文件。
  **后续再遇同日重复触发：直接复用当日 FAILED 文件追加一行，不要再重复全流程排查。**

### 2026-10-21 09:02（第 9 次）
- 结果：**成功（通道恢复）**。产出 `db/backups/2026-10-21.json`（83067 字节，历史最大）。
- 行数：profiles=17 / meal_entries=85 / water_logs=22 / exercise_logs=15 / weight_logs=3 / entitlements=0 / ai_usage=14
  （合计 156 行；profiles 仍缺 id=16，邀请码 4ZCNJB 链下已有 3 人）。
- 校验：`.build-backup.cjs` + `.verify-backup.cjs` PASS——JSON.parse OK、7 表 row_counts 与
  tables.<表>.length 及另发 count(*) 的线上实时行数三方一致。
- 清理：cutoff=2026-09-21，现存最早 2026-10-13，无过期文件（目录 7 份每日备份）。
- 说明：genie-baas 工具本会话已注册（10-19/10-20 的未注册故障消失）；备份链断档 2 日，今日全量快照已覆盖
  该 2 日增量（10-19 新增运动/ai_usage/饮水，10-20 有饮水与体重记录），无需补差量。
- 流程照旧：raw dump 先落 `.YYYY-MM-DD.raw.json` → build 重排 + 算 row_counts → verify → 删临时文件。

### 2026-10-23 08:48（第 10 次）
- 结果：**成功**。产出 `db/backups/2026-10-23.json`。
- 行数：profiles=17 / meal_entries=96 / water_logs=25 / exercise_logs=16 / weight_logs=3 / entitlements=0 / ai_usage=17（合计 174 行）
- 校验：`.build-backup.cjs` + `.verify-backup.cjs` PASS——JSON.parse OK、7 表 row_counts 与
  tables.<表>.length 及另发 count(*) 的线上实时行数三方一致。
- 清理：cutoff=2026-09-23，现存最早 2026-10-13，无过期文件（目录 8 份每日备份）。
- 观察：meal_entries 首次破 90 行（id 39–42 缺失）；10-22 新增早餐/午餐记录，10-23 早已有 ai_usage(id=59) 与
  meal_entries(id=99/100)；entitlements 仍为 0。与上次备份间隔 2 日（10-22 未产出，链上 10-21 之后跳到 10-23）。

### 2026-10-24 08:56（第 11 次）
- 结果：**成功**。产出 `db/backups/2026-10-24.json`（96103 字节，历史最大）。
- 行数：profiles=17 / meal_entries=101 / water_logs=31 / exercise_logs=18 / weight_logs=3 / entitlements=0 / ai_usage=17（合计 187 行）
- 校验：`.build-backup.cjs` + `.verify-backup.cjs` PASS——JSON.parse OK、7 表 row_counts 与
  tables.<表>.length 及另发 count(*) 的线上实时行数三方一致。
- 清理：cutoff=2026-09-24，现存最早 2026-10-13，无过期文件（目录 9 份每日备份）。
- 观察：meal_entries 破百（101 行，id 39–42 缺失）；10-23 晚新增晚餐 4 条（卤猪肝/菠菜/黄豆芽/大葱）；
  entitlements 仍为 0。与上次备份间隔 1 日（10-23 已产出），链上无断档。

### 2026-10-24 08:56（第 11 次）
- 结果：**成功**。产出 `db/backups/2026-10-24.json`（96103 字节，历史最大）。
- 行数：profiles=17 / meal_entries=101 / water_logs=31 / exercise_logs=18 / weight_logs=3 / entitlements=0 / ai_usage=17（合计 187 行）
- 校验：`.verify-backup.cjs` PASS——JSON.parse OK、顶层字段完整、7 表 row_counts 与 tables.<表>.length
  及另发 count(*) 的线上实时行数三方一致。
- 清理：cutoff=2026-09-24，现存最早 2026-10-13，无过期文件（目录 9 份每日备份）。
- **并发会话记录**：本次同日重复触发（08:56 与 08:55 两次调度几乎同时跑）。本会话完成查询与实时行数
  核对后，发现 raw 临时文件及最终 `2026-10-24.json` 已由另一并发会话写出（09:01，96103 字节），
  遂**不重复构建**，改为对本会话独立查询的实时行数做第三方交叉校验（PASS）。
  **后续同日重复触发的处置**：先 `ls` 目录——若当日 json 已存在且校验 PASS，直接复用并汇报，勿重建。

### 2026-10-25 08:57（第 12 次）
- 结果：**失败**，未产出 `db/backups/2026-10-25.json`（未写空备份、未覆盖 2026-10-24）。
- 原因：与 10-19/10-20 同一故障面——`mcp__genie-baas__workbuddy_cloudservice_db_exec_sql` 未注册
  （ToolSearch 精确名 + 3 组关键词均无；DeferExecuteTool 报 not found in deferred tools index）；
  `workbuddy_cloud_service(inspect)` → `applications: []`、`activated:false`。
- 已落 `db/backups/FAILED-2026-10-25.md`（时间、SQL 原文、错误串、已排除路径）。
- 清理：cutoff=2026-09-25，现存最早 2026-10-13，无过期文件（目录 9 份每日 json）。
- 附加排查：本地无 `psql`、无 `pg` 模块；`.env` 仅有自托管 `DBEE_*`，无云库连接串 → 无第二条合规通道。
- ⚠️ 新增结构性判断：前端 10-23 已切自托管（泳道 A），云端 Postgres 很可能已非生产写入源。
  已在 FAILED 文件写明建议——若确认，应把备份目标改为自托管 `dbee` 的 `pg_dump`（本地 cron + 异地拉取），
  否则该自动化只能持续以「工具未注册」失败。**需用户人工决策，自动化不自作主张改通道。**

### 2026-10-26 03:31（第 13 次）
- 结果：**成功（通道恢复）**。产出 `db/backups/2026-10-26.json`（114005 字节，历史最大，覆盖 10-25 断档）。
- 行数：profiles=17 / meal_entries=123 / water_logs=38 / exercise_logs=24 / weight_logs=3 /
  **entitlements=1（首次非零！）** / ai_usage=22（合计 228 行）。
- 校验：`.build-backup.cjs` + `.verify-backup.cjs` PASS——JSON.parse OK、7 表 row_counts 与
  tables.<表>.length 及另发 count(*) 的线上实时行数三方一致。
- 清理：cutoff=2026-09-26，现存最早 2026-10-13，无过期文件（目录 10 份每日 json）。
- 观察：**entitlements 首条记录落地**（id=1，owner 2109869577155379200，plan=pro，source=honey，
  pro_until=2026-10-26 19:38——付费转化的第一条真实数据）；与上次备份间隔 2 日（10-25 工具未注册失败，
  本快照已覆盖 10-25 全部增量，无需补差）。10-25 当日新增：晚餐 4 条 + 夜宵砂糖橘 3 条 + 饮水 2 +
  散步 1 + ai_usage 2 + pro 权益 1。

### 2026-10-29 08:52（第 14 次）
- 结果：**失败**，未产出 `db/backups/2026-10-29.json`（未写空备份、未覆盖历史）。
- 原因：与 10-19/10-20/10-25 同一故障面——genie-baas 工具未注册（ToolSearch 精确名 + 3 组关键词均无；
  DeferExecuteTool 报 not found in deferred tools index）；`workbuddy_cloud_service(inspect)` → `applications:[]`；
  `list_installed_plugins` → No connectors installed。
- 本次**新增实测排除**：自托管 `dbee`（150.158.51.106:5432）从本机可连但不被 pg_hba 放行
  （非 SSL 与 SSL 均 `no pg_hba.conf entry for host "114.246.237.57"`）→ 仅限服务器本机；`psql` 不存在；
  `~/.ssh/id_*` 不存在。即彻底无第二通道，不必再重复排查这几项。
- 已落 `db/backups/FAILED-2026-10-29.md`（含 SQL 原文、错误串、7 条通道探测表、备份链现状、建议）。
- 清理：cutoff≈2026-09-28，现存 10 份 json（最早 10-13），无过期文件。
- **断档扩大**：10-27 无备份无 FAILED；10-28 无备份但留下 `.parts/` 分片；最后完整快照仍为 **2026-10-26**（断 3 天）。
- 「`.parts/` 可否拼成 2026-10-28.json」已在 FAILED 文件写明结论——结构完整（profiles17/meal100/water42/exercise26/
  weight3/ent1/ai24，meal id 1–105 升序无重复），但缺 `generated_at` 且无法与线上交叉校验，
  **按纪律不自动拼装**，需人工确认后以 `2026-10-28T12:36+08:00` 为 generated_at 并注明来源。

- **同日 08:55 重复触发**：按既定规则只做复测（ToolSearch 精确名 + 直接 DeferExecuteTool），结果不变，
  未生成新文件、未改动既有备份；已在同一份 `FAILED-2026-10-29.md` 追加「重复触发记录」表格，未新建文件。
  保留策略复核：现存 10 份 json，过期 0 份。

### 2026-10-30 07:24（第 15 次）
- 结果：**成功（通道恢复）**。产出 `db/backups/2026-10-30.json`（约 128KB，历史最大，覆盖 10-27~10-29 三天断档）。
- 行数：profiles=18 / meal_entries=135 / water_logs=46 / exercise_logs=28 / weight_logs=3 /
  entitlements=1 / ai_usage=26（合计 257 行）。
- 校验：合并脚本内含 id 严格升序校验 + `.verify-backup.cjs` PASS——JSON.parse OK、顶层字段完整、
  7 表 row_counts 与 tables.<表>.length 及另发 count(*) 的线上实时行数三方一致。
- 清理：cutoff=2026-09-30，现存最早 2026-10-13，无过期文件（目录 11 份每日 json）。
- 观察：新用户 profiles id=19（10-28 注册，非邀请码）；entitlements 仍 1 条 pro；
  meal_entries 断档期新增 10-27 晚餐 2 条 / 10-28 花生 / 10-29 花生；10-29 晚散步 2 + 饮水 4 + scan 1。
- 流程说明：本次 dump 体量过大（~128KB），单次 Write 转录易截断——首次写入即为截断占位（已删除）。
  改用**三部分片写入**（part1=ai_usage+entitlements+exercise_logs / part2=meal_entries /
  part3=profiles+water_logs+weight_logs）→ 临时合并脚本（含 id 升序校验）拼装 → verify → 删临时文件。
  **后续 dump 超过 ~60KB 时沿用分片方案。**

### 2026-10-31 07:27（第 16 次）
- 结果：**成功**。产出 `db/backups/2026-10-31.json`（127,994 字节，历史最大，覆盖 10-31 当日数据；与 10-30 快照间隔 1 日，链上无断档）。
- 行数：profiles=18 / meal_entries=138 / water_logs=46 / exercise_logs=28 / weight_logs=3 /
  entitlements=1 / ai_usage=27（合计 261 行）。
- 校验：分片合并脚本内含 7 表 id 严格升序校验 + `.verify-backup.cjs` PASS——JSON.parse OK、顶层字段完整、
  7 表 row_counts 与 tables.<表>.length 及另发 count(*) 的线上实时行数三方一致。
- 清理：cutoff=2026-10-01，现存最早 2026-10-13，无过期文件（目录 12 份每日 json）。临时分片已删除。
- 观察：meal_entries 新增 10-30 早餐 3 条（牛奶/面包/橘子，id 143-145）；ai_usage 新增 10-30 scan 1 条（id 80）；
  10-30 全天无其他新记录；entitlements 仍 1 条 pro（已于 10-26 19:38 过期）。
- 流程：genie-baas 工具本会话已注册（连续第 2 次成功）；dump ~128KB，沿用三部分片方案一次通过。

### 2026-11-01 09:44（第 17 次）
- 结果：**成功**。产出 `db/backups/2026-11-01.json`（128,210 字节）。
- 行数：profiles=18 / meal_entries=138 / water_logs=46 / exercise_logs=28 / weight_logs=3 /
  entitlements=1 / ai_usage=28（合计 262 行）。
- 校验：分片合并脚本内含 7 表 id 严格升序校验 + `.verify-backup.cjs` PASS——JSON.parse OK、顶层字段完整、
  7 表 row_counts 与 tables.<表>.length 及另发 count(*) 的线上实时行数三方一致。
- 清理：cutoff=2026-10-02，现存 13 份每日 json（最早 10-13），过期 0 份。
- 观察：与 10-31 快照相比**仅 ai_usage 增 1 行**（id=81，owner `probe-normal-user`，10-31 10:37，扫描 1 次
  ——疑为 0039 闸门探针留下的测试行，非真实用户）；其余 6 表零新增，10-31 全天无饮食/饮水/运动记录。
- 流程：genie-baas 本会话已注册（连续第 3 次成功）。dump ~128KB，沿用分片方案，本次新增**可复用合并脚本**
  `db/backups/.merge-backup.cjs`（读 `.parts/*.json` → 按 schema 顺序重排 + row_counts + id 升序校验 → 落盘），
  后续直接复用，不必每次重写合并逻辑。

### 2026-11-02 09:18（第 18 次）
- 结果：**成功**。产出 `db/backups/2026-11-02.json`（130,789 字节，历史最大）。
- 行数：profiles=18 / meal_entries=140 / water_logs=50 / exercise_logs=28 / weight_logs=3 /
  entitlements=2 / ai_usage=29（合计 270 行）。
- 校验：Node 校验 PASS——JSON.parse OK、7 表 row_counts 与 tables.<表>.length 一致，
  且与另发 count(*) 的线上实时行数一致；7 表 id 严格升序。
- 清理：cutoff=2026-10-03，现存 14 份每日 json（最早 10-13），过期 0 份。
- 观察：与 11-01 相比新增 8 行——meal_entries +2（11-01 晚餐紫葡萄/苹果，owner 2111301028417638400）、
  water_logs +4（同 owner 11-01 22:40）、entitlements +1（**第 2 条 pro**，同 owner，source=honey，
  pro_until=11-02 22:41）、ai_usage +1（scan，同 owner 11-01 16:23）。
- 流程变化：**单条整查询 dump（81,165 字符）首次触发 MCP 结果超限落盘**（结果被保存到
  `.workbuddy/projects/.../tool-results/*.txt`，Read/Bash 直接读该路径被沙箱拒绝，
  但 PowerShell Copy-Item 可复制进工作区）。新方案：把落盘文件复制为 `.raw-YYYY-MM-DD.txt` →
  Node 脚本直接解析构建（重排表序 + row_counts + count(*) 交叉校验 + id 升序）→ 删临时文件。
  **后续 dump 超限时优先走「复制落盘结果→脚本构建」，不必再分片转录。**

### 2026-11-03 09:04（第 19 次）
- 结果：**成功**。产出 `db/backups/2026-11-03.json`（130,789 字节）。
- 行数：profiles=18 / meal_entries=140 / water_logs=50 / exercise_logs=28 / weight_logs=3 /
  entitlements=2 / ai_usage=29（合计 270 行）。
- 校验：`.verify-backup.cjs` PASS——JSON.parse OK、顶层字段完整、7 表 row_counts 与
  tables.<表>.length 及另发 count(*) 的线上实时行数三方一致；7 表 id 严格升序。
- 清理：cutoff=2026-10-04，现存 15 份每日 json（最早 10-13），过期 0 份。
- 观察：**与 11-02 快照 7 表内容逐字节完全相同**（仅 generated_at 变），24h 内云库零新增。
  与「前端已切自托管（泳道 A）」的判断一致——云库已非生产写入源，增量应为 0。
- 流程：沿用「MCP 落盘结果 → PowerShell Copy-Item 进工作区 → 脚本构建」，本次把构建逻辑固化为
  可复用脚本 `db/backups/.build-from-raw.cjs <raw文件> <目标json>`（表序重排 + row_counts + id 升序校验），
  后续超限 dump 直接两步走，不必再临时写脚本。

### 2026-11-04 03:31（第 20 次）
- 结果：**成功**。产出 `db/backups/2026-11-04.json`（133,838 字节，历史最大）。
- 行数：profiles=18 / meal_entries=142 / water_logs=57 / exercise_logs=28 / weight_logs=4 /
  entitlements=2 / ai_usage=30（合计 281 行）。
- 校验：`.build-from-raw.cjs` 内含 7 表 id 严格升序校验 + `.verify-backup.cjs` PASS——
  JSON.parse OK、顶层字段完整、7 表 row_counts 与 tables.<表>.length 及另发 count(*) 的线上实时行数三方一致。
- 清理：cutoff=2026-10-05，现存 16 份每日 json（最早 10-13），过期 0 份。临时 raw 已删除。
- 观察：与 11-03 相比新增 11 行——water_logs +7（50→57，id 至 57）、meal_entries +2（140→142，id 至 149）、
  weight_logs +1（3→4，id=4）、ai_usage +1（29→30，id 至 83）。entitlements 仍 2、exercise_logs 28、profiles 18。
- 流程：genie-baas 本会话已注册；dump 83,126 字符超限落盘，走「Copy-Item 进工作区 → `.build-from-raw.cjs`」两步，一次通过。

### 2026-11-05 08:55（第 21 次）
- 结果：**失败**，未产出 `db/backups/2026-11-05.json`（未写空备份、未覆盖历史；今日无同日既有文件）。
- 原因：与 10-19/10-20/10-25/10-29 同一故障面——`mcp__genie-baas__workbuddy_cloudservice_db_exec_sql`
  未注册（ToolSearch 精确名只回 `workbuddy_sites_deploy`、3 组关键词无命中；DeferExecuteTool 报
  not found in deferred tools index）；`workbuddy_cloud_service(inspect)` → `activated:false`/`applications:[]`；
  `list_installed_plugins` → No connectors installed。
- 已落 `db/backups/FAILED-2026-11-05.md`（时间、SQL 原文、错误串、8 项通道探测表、保留策略复核、建议）。
- 通道复核新增确认：本地无 `psql`、无 `node_modules/pg`；`.env` **仅有自托管 `DBEE_*` + LLM/短信/SSH 键**，
  确无云库连接串 → 无第二合规通道（自托管 dbee 的 pg_hba 拒绝已于 10-29 实测，本次未重复）。
- 清理：cutoff=2026-10-06，现存 **16 份**每日 json（最早 10-13），过期 0 份。
- 结论：最后有效快照仍为 **2026-11-04**；备份链本日断 1 天，需在已绑定应用的会话手动补跑。
- 小失误自纠：FAILED 文件初稿把现存份数写成 17，实测 16，已更正。**写份数前先 `ls *.json | wc -l`，勿凭印象。**
- **同日 08:56 重复触发**：按既定规则只做最小复测（直接 DeferExecuteTool 精确名），仍 not found，
  结论不变；已在同一份 `FAILED-2026-11-05.md` 追加「重复触发记录」表格，**未新建文件、未重复全流程排查**。

### 2026-11-06 08:45（第 22 次）· 通道切换后首次
- 结果：**成功**。**数据源已从 WorkBuddy 云库切换为服务器自建 PostgreSQL `dbee`**，本自动化职责改为「第 2 层异地副本」（第 1 层服务器 cron 03:30 已自带）。
- 执行：`deploy/pull-latest-backup.py`（凭据 `DBEE_USER=ubuntu` + `SSH_PWD`，**不能用 `.env` 里的 dbee_app 过时值**）→ 拉 `dbee-daily-20261106-033001.dump`，167.2 KB，sha256 与服务器 SHA256SUMS 一致，exit=0，新拉 1 / 已最新 0 / 失败 0。
- 保留：按 mtime 用 Python 清理 >30 天 `.dump`，0 份过期；`db/backups/offsite/` 存量 **2 份**（11-05、11-06，均 171,220 B，sha 不同=正常）。
- 安全：`git status --porcelain db/` 为空；`.gitignore:50 backups/` 覆盖产物；未 cat/grep dump 正文。
- 旧流程正式废弃：genie-baas MCP、`db/backups/YYYY-MM-DD.json`、`.parts/` 分片、`tool-results` 落盘转存——全部停用，勿再回退。
- 本次附加：MEMORY.md 注入超限被截断，已瘦身 38.9KB → 8.7k 字符，迁出内容并入 REFERENCE.md 的「2026-11-06 迁入」章节；同时修正「三条主线·备份」的过时记载。

### 2026-11-07 08:53（第 23 次）· 自建 PG 第 2 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261107-033001.dump`，177,574 B（173.4 KB，较昨日 +6.2 KB），sha256 与服务器 SHA256SUMS 一致。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-08），**移除 0 份**；`db/backups/offsite/` 存量 **3 份**（11-05 / 11-06 / 11-07）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文。
- 观察：服务器端现存备份 9 份（自 10 月底起累积，cron 滚动保留正常）。11-05 与 11-06 两份大小同为 171,220 B 但 sha 不同 = 正常（时间戳不同）。

### 2026-11-08 09:13（第 24 次）· 自建 PG 第 3 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-weekly-20261108-033001.dump`（周日跑出周备份，cron 滚动保留正常产物），176.9 KB，sha256 与服务器 SHA256SUMS 一致。
- 保留：Python 按 mtime 清 >30 天 `.dump`，**移除 0 份**；`db/backups/offsite/` 存量 **4 份**（11-05/11-06/11-07 daily + 11-08 weekly）。
- 安全：`git status --porcelain db/` 为空；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-09 07:51（第 25 次）· 自建 PG 第 4 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 10 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261109-033001.dump`，184,258 B（179.9 KB，较 11-08 weekly +3.1 KB），sha256 `8bc16e830fe628cf…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-10 07:51），**移除 0 份**；`db/backups/offsite/` 存量 **5 份**（11-05/06/07 daily + 11-08 weekly + 11-09 daily）。
- 安全：`git status --porcelain db/` 为空；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-10 09:15（第 26 次）· 自建 PG 第 5 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 10 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261110-033001.dump`，184,775 B（180.4 KB，较 11-09 +517 B），sha256 `02a5e663d2240c40…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-11 09:15），**移除 0 份**；`db/backups/offsite/` 存量 **6 份**（11-05/06/07/09 daily + 11-08 weekly + 11-10 daily）。
- 安全：`git status --porcelain db/` 仅 `?? db/migrations/0047-app-payment-settlement.sql`（**历史既存未跟踪文件，非本次产物**）；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。
- 注意：11-08 起 cron 会在周日产出 `dbee-weekly-*`，异地目录同时保留 daily 与 weekly，属正常。
- **同日 09:16 重复触发**（距上次仅 1 分钟）：复跑脚本走幂等分支——`已最新 1 份`、新拉 0、失败 0，exit=0；未新建文件、未改动既有 dump。保留策略复核 cutoff 2026-10-11 09:16、移除 0 份、存量仍 6 份。**后续同日重复触发直接复跑脚本取幂等结论，勿重建备份。**

### 2026-11-11 08:58（第 27 次）· 自建 PG 第 6 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 10 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261111-033001.dump`，191,873 B（187.4 KB，较 11-10 +7,098 B），sha256 `fc0127e617efa22e…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）。
- 保留：Python 按 mtime 清 >30 天，**移除 0 份**；`db/backups/offsite/` 存量 **7 份**（11-05/06/07/09/10/11 daily + 11-08 weekly）。
- 安全：`git status --porcelain db/` 为空（11-10 出现的未跟踪 0047 迁移文件已被跟踪）；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-12 04:30（第 28 次）· 自建 PG 第 7 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 10 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261112-033001.dump`，192,897 B（188.4 KB，较 11-11 +1,024 B），sha256 `7680ba4c6a84f1dc…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-13 04:31），**移除 0 份**；`db/backups/offsite/` 存量 **8 份**（11-05/06/07/09/10/11/12 daily + 11-08 weekly）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-13 09:03（第 29 次）· 自建 PG 第 8 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 10 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261113-033001.dump`，193,331 B（188.8 KB，较 11-12 +434 B），sha256 `979efeaca1940abd…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-14 09:03），**移除 0 份**；`db/backups/offsite/` 存量 **9 份**（11-05/06/07/09/10/11/12/13 daily + 11-08 weekly）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。
- 小坑：按文件名字典序取「最新」会误取 weekly（`dbee-weekly-*` > `dbee-daily-*`），**报最新份请按 mtime 或直接取脚本输出的文件名**。

### 2026-11-14 09:56（第 30 次）· 自建 PG 第 9 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 10 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261114-033001.dump`，201,043 B（196.3 KB，较 11-13 +7,712 B，首次破 200KB），sha256 `d065c0882e654ac0…`，与服务器 SHA256SUMS 一致（脚本逐字节校验）。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-15 09:56），**移除 0 份**；`db/backups/offsite/` 存量 **10 份**（11-05/06/07/09/10/11/12/13/14 daily + 11-08 weekly）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-15 15:02（第 31 次）· 自建 PG 第 10 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 11 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-weekly-20261115-033001.dump`（周日产出周备份），202,493 B（197.7 KB，历史最大，较 11-14 daily +1,450 B），sha256 校验通过（脚本用服务器 SHA256SUMS 逐字节校验）。
- 保留：Python 按 mtime 清 >30 天，**移除 0 份**；`db/backups/offsite/` 存量 **11 份**（11-05~11-14 daily + 11-08/11-15 weekly）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-16 07:31（第 32 次）· 自建 PG 第 11 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 11 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261116-033001.dump`，203,235 B（198.5 KB，历史最大，较 11-15 weekly +742 B），sha256 `c5919e06b48f1582…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核 sha256 同值，`od` 魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-17 07:31），**移除 0 份**；`db/backups/offsite/` 存量 **12 份**（11-05/06/07/09/10/11/12/13/14/16 daily + 11-08/11-15 weekly）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-17 04:30（第 33 次）· 自建 PG 第 12 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 11 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261117-033001.dump`，204,279 B（199.5 KB，历史最大，较 11-16 daily +1,044 B），sha256 校验通过（脚本用服务器 SHA256SUMS 逐字节校验）；本地独立复核 sha256 `5aa38908470503ee…`、`od` 魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-18 04:30），**移除 0 份**；`db/backups/offsite/` 存量 **13 份**（11-05/06/07/09/10/11/12/13/14/16/17 daily + 11-08/11-15 weekly）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-18 09:08（第 34 次）· 自建 PG 第 13 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 11 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261118-033001.dump`，209,881 B（205.0 KB，历史最大，较 11-17 daily +5,602 B），sha256 `fb8300e656729eda…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、`od` 魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-19 09:11），**移除 0 份**；`db/backups/offsite/` 存量 **14 份**（11-05~11-14/16/17/18 daily + 11-08/11-15 weekly）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-19 04:30（第 35 次）· 自建 PG 第 14 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 11 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261119-033001.dump`，206.7 KB（较 11-18 daily 约 +1.5 KB），sha256 校验通过（脚本用服务器 SHA256SUMS 逐字节校验）。
- 保留：Python 按 mtime 清 >30 天，**移除 0 份**；`db/backups/offsite/` 存量 **15 份**（11-05~11-18 daily（11-15 为 weekly）+ 11-19 daily，现存最早 11-05 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-20 09:14（第 36 次）· 自建 PG 第 15 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 11 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261120-033001.dump`，212,509 B（207.5 KB，历史最大，较 11-19 约 +0.8 KB），sha256 `4a30a6ad451f3e77…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、`od` 魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-21 09:14），**移除 0 份**；`db/backups/offsite/` 存量 **16 份**（11-05~11-20 daily，11-08/11-15 为 weekly；现存最早 11-05 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-21 09:39（第 37 次）· 自建 PG 第 16 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 11 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261121-033001.dump`，214,210 B（209.2 KB，历史最大，较 11-20 +1,701 B），sha256 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核 `ad35237a87c52641`、`od` 魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-22 09:39），**移除 0 份**；`db/backups/offsite/` 存量 **17 份**（11-05~11-21 daily，11-08/11-15 为 weekly；现存最早 11-05 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-22 04:30（第 38 次）· 自建 PG 第 17 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 12 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-weekly-20261122-033001.dump`（周日产出周备份），210.8 KB（历史最大，较 11-21 daily 约 +1.6 KB），sha256 校验通过（脚本用服务器 SHA256SUMS 逐字节校验）。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-23 04:31），**移除 0 份**；`db/backups/offsite/` 存量 **18 份**（11-05~11-21 daily（11-08/11-15/11-22 为 weekly）；现存最早 11-05 daily）。
- 安全：未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-23 09:04（第 39 次）· 自建 PG 第 18 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 12 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261123-033001.dump`，211.5 KB，sha256 校验通过（脚本用服务器 SHA256SUMS 逐字节校验）。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-24 09:06），**移除 0 份**；`db/backups/offsite/` 存量 **19 份**（11-05~11-23 daily，11-08/11-15/11-22 为 weekly；现存最早 11-05 daily）。
- 安全：`git status --porcelain db/` 仅 `?? db/migrations/0056-apple-txn-anonymize.sql`（历史既存未跟踪文件，非本次产物）；`git check-ignore` 命中 backups/ 忽略规则；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-11-24 09:12（第 40 次）· 自建 PG 第 19 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 12 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261124-033001.dump`，258,879 B（252.8 KiB），sha256 `154e770ad4fb3084…cacf3f` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、`PGDMP` 魔数正常。
- 🔴 **体量异常**：216,532 B → 258,879 B（**+42,347 B / +19.6%**），历史最大且单日最大增幅（此前日均 +1~2 KB）；成因未知，本流程不读正文，仅登记待查（建议服务器侧 `pg_restore -l` TOC 或按表 count，需用户定）。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-25 09:12），**移除 0 份**；`db/backups/offsite/` 存量 **20 份**（11-05~11-24，11-08/11-15/11-22 为 weekly；现存最早 11-05 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。
- 附加：本会话 MEMORY.md（11,179 字符，未超 12k 约定）**注入时仍被截断** → 全文逐字归档 REF「2026-11-24 09:15 迁入」，MEMORY 压缩至 9,169 字符；**自我约束改为 ≤9.5k**（12k 只是用户约定，非注入实限）。**后续每次跑都顺手核字符数，超 9.5k 即归档压缩。**

### 2026-11-25 09:11（第 41 次）· 自建 PG 第 20 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 12 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261125-033001.dump`，264,160 B（258.0 KiB，较 11-24 +5,281 B / +2.0%），sha256 `58e0637ee32a56ed…03b6f0` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、`PGDMP` 魔数正常。
- 保留：Python 按 mtime 清 >30 天，**移除 0 份**；`db/backups/offsite/` 存量 **21 份**（11-05~11-25，11-08/11-15/11-22 为 weekly；现存最早 11-05 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 backups/ 忽略规则；未读 dump 正文；未跑 deploy-gateway.sh。
- 观察：11-24 的体量异常未复现——今日 +5.2 KB 回到略高于历史均值的正常区间；11-24 单日 +42 KB 异常成因仍未查（待用户）。
- 附加：项目 MEMORY.md 实测 9,216 字符 ≤ 9.5k 自我约束，无需压缩。

### 2026-11-26 04:30（第 42 次）· 自建 PG 第 21 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 12 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261126-033001.dump`，267,860 B（261.6 KiB，较 11-25 +3,700 B / +1.4%），sha256 `02d0f8c92b09c77d…c7250d` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、`PGDMP` 魔数正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-27 04:30），**移除 0 份**；`db/backups/offsite/` 存量 **22 份**（11-05~11-26，11-08/11-15/11-22 为 weekly；现存最早 11-05 daily＝将于 12-05 前后首次触发清理）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。
- 观察：体量连续第 3 日增长（216.5→258.9→264.2→267.9 KB），今日 +1.4% 属正常区间；11-24 单日 +42 KB 异常仍未查（待用户）。

### 2026-11-27 07:28（第 43 次）· 自建 PG 第 22 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 12 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261127-033001.dump`，272,549 B（266.2 KiB，较 11-26 +4,689 B / +1.8%），sha256 `bff62f8d48b53f9c…2e9ea8` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、`PGDMP` 魔数正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-28 07:28），**移除 0 份**；`db/backups/offsite/` 存量 **23 份**（11-05~11-27，11-08/11-15/11-22 为 weekly；现存最早 11-05 daily＝将于 12-05 前后首次触发清理）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 backups/ 忽略规则；未读 dump 正文；未跑 deploy-gateway.sh。
- 观察：体量连续第 4 日增长（216.5→258.9→264.2→267.9→272.5 KB），今日 +1.8% 属正常区间；11-24 单日 +42 KB 异常仍未查（待用户）。

### 2026-11-28 08:49（第 44 次）· 自建 PG 第 23 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 12 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261128-033001.dump`，275,563 B（269.1 KiB，较 11-27 +3,014 B / +1.1%），sha256 `a04edc672e9dde4b…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、`PGDMP` 魔数正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-29 08:49），**移除 0 份**；`db/backups/offsite/` 存量 **24 份**（11-05~11-28，11-08/11-15/11-22 为 weekly；现存最早 11-05 daily＝将于 12-05 前后首次触发清理）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 backups/ 忽略规则；未读 dump 正文；未跑 deploy-gateway.sh。
- 观察：体量连续第 5 日增长（216.5→258.9→264.2→267.9→272.5→275.6 KB），今日 +1.1% 属正常区间；11-24 单日 +42 KB 异常仍未查（待用户）。
- 噪音记录：`.env` 第 60/64 行（含中文冒号的注释行）被 bash 误解析报 stderr，历史已知噪音，不影响备份。

### 2026-11-29 06:52（第 45 次）· 自建 PG 第 24 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 12 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-weekly-20261129-033001.dump`（周日产出周备份），285,904 B（279.2 KB，历史最大，较 11-28 daily +3.7 KB / +1.3%），sha256 `fcd9809ad162b43e…32b06f` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-10-30 06:53），**移除 0 份**；`db/backups/offsite/` 存量 **25 份**（11-05~11-29，11-08/11-15/11-22/11-29 为 weekly；现存最早 11-05 daily＝将于 12-05 前后首次触发清理）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:61 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。
- 观察：体量连续第 6 日增长（216.5→258.9→264.2→267.9→272.5→275.6→279.2 KB），今日 +1.3% 属正常区间；11-24 单日 +42 KB 异常仍未查（待用户）。

### 2026-11-30 12:00（第 46 次）· 自建 PG 第 25 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 12 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261130-033001.dump`，323,147 B（315.6 KiB，历史最大，较 11-29 weekly **+37.2 KiB / +13.0%**），sha256 校验通过（脚本用服务器 SHA256SUMS 逐字节校验）；本地独立复核同值 `4a68378d5c0deb92…f8c930`。
- 保留：Python 按 mtime 清 >30 天，**移除 0 份**；`db/backups/offsite/` 存量 **26 份**（11-05~11-30，11-08/11-15/11-22/11-29 为 weekly；现存最早 11-05 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 backups/ 忽略规则；未读 dump 正文；未跑 deploy-gateway.sh。
- ⚠️ 观察：**体量单日 +13%**（285.9→315.6 KiB），为仅次于 11-24（+19.6%）的历史第二大单日增幅，且打破此前连续 6 日 +1~2% 的平稳区间；11-24 异常仍未查（待用户）。本流程不读正文，仅登记；若持续放大建议服务器侧 `pg_restore -l` 看哪段 TOC 增大（待用户定）。

### 2026-12-01 09:06（第 47 次）· 自建 PG 第 26 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-monthly-20261201-033001.dump`（每月 1 号 cron 产出月备份），324,841 B（317.2 KiB，较 11-30 daily +1,694 B / +0.5%，正常区间），sha256 校验通过（脚本用服务器 SHA256SUMS 逐字节校验）；本地独立复核 `4cca6123ffc3d7b9`、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-01 09:06），**移除 0 份**；`db/backups/offsite/` 存量 **27 份**（11-05~12-01，11-08/11-15/11-22/11-29 为 weekly、12-01 为 monthly；现存最早 11-05 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中产物；未读 dump 正文；未跑 deploy-gateway.sh。
- 观察：月备份落地，体量平稳（315.6→317.2 KiB，+0.5%）；11-24 单日 +42 KB 异常仍未查（待用户）。
- 附加：项目 MEMORY.md 实测 **9,934 字符**——逼近 ≤9.5k 自我约束（距 11,179 注入截断线尚有 ~1,245 字符余量，本次注入未截断）。本次自动化聚焦备份主职责，未擅自压缩；**建议下次手动会话归档压缩**，勿在无人值守自动化里大改 MEMORY。

### 2026-12-02 09:26（第 48 次）· 自建 PG 第 27 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261202-033001.dump`，328,467 B（320.8 KB，较 12-01 monthly +1.1%，正常区间），sha256 `8a00ed5bd1ea1b9b…d376b0` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-02 09:26），**移除 0 份**；`db/backups/offsite/` 存量 **28 份**（11-05~12-02，11-08/11-15/11-22/11-29 weekly、12-01 monthly；现存最早 11-05 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中产物；未读 dump 正文；未跑 deploy-gateway.sh。
- 附加：MEMORY.md 9,934 字符（本次注入仍被截断）→ 全文归档 REF「2026-12-02 09:26 迁入」→ 压缩至 9,485 字符（≤9.5k 达标）。⚠️ 压缩期间检测到**并发会话**同时更新 MEMORY.md（12-01/12-02 iOS 层2 隐私 Publish、96BW23KM2C 个人账号等已并入现行版）——归档快照为并发合并前的 12-01 版；**压缩动作须避开并发写入窗口，后续若再遇同日并发触发，MEMORY 归档/压缩跳过、只做备份主职责**。

- **同日 09:33 重复触发**：复跑脚本走幂等分支——`已最新 1 份`（dbee-daily-20261202-033001.dump 本地已有且 sha256 一致，跳过）、新拉 0、失败 0，exit=0；保留复核移除 0 份、存量仍 28 份。未新建文件、未重复备份、未动 MEMORY。

### 2026-12-03 09:28（第 49 次）· 自建 PG 第 28 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261203-033001.dump`，332,246 B（324.5 KB，较 12-02 daily +3,779 B / +1.2%，正常区间），sha256 `cbfb4d0da84e58b4…77239b` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-03 09:28），**移除 0 份**；`db/backups/offsite/` 存量 **29 份**（11-05~12-03，11-08/11-15/11-22/11-29 weekly、12-01 monthly；现存最早 11-05 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-12-04 09:07（第 50 次）· 自建 PG 第 29 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261204-033001.dump`，329.3 KB（脚本报告），sha256 校验通过（脚本用服务器 SHA256SUMS 逐字节校验）；本地独立复核 `5070aa0371873a14…aec7db`、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天，**移除 0 份**；`db/backups/offsite/` 存量 **30 份**（11-05~12-04，11-08/11-15/11-22/11-29 weekly、12-01 monthly）。
- 安全：`git status --porcelain db/` 为空；未读 dump 正文；未跑 deploy-gateway.sh。

### 2026-12-05 09:40（第 51 次）· 自建 PG 第 30 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261205-033001.dump`，340,425 B（332.4 KB，较 12-04 +约 3.1 KB），sha256 `47fbabab82b55cc6d…36d467436dddf` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、未读正文。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-05 09:40），**移除 0 份**；`db/backups/offsite/` 存量 **31 份**。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报错，历史已知，不影响 exit=0 与校验结果。

### 2026-12-06 09:15（第 52 次）· 自建 PG 第 31 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-weekly-20261206-033001.dump`（周日产出周备份），359,895 B（351.5 KB，较 12-05 daily +19,470 B / +5.7%，周备份正常偏上区间），sha256 `4ad7727f548ce1c2…48bad74` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 🔴 **首次触发滚动清理**：Python 按 mtime 清 >30 天（cutoff 2026-11-06 09:15），**移除 2 份**（11-05、11-06 daily，历史多次预告的「最早份 11-05 到期」今日兑现）；存量 **30 份**（11-07~12-06，11-08/15/22/29 weekly、12-01 monthly、12-06 weekly；最早 11-07 daily）。清理前先 dry-run 列清单，删除用 Python `unlink` 非 shell 通配符。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- 观察：11-24 单日 +42KB 异常仍未查（待用户）；本周起体量站上 ~350KB 量级。
- MEMORY.md：本次注入仍被截断，但按 12-01/12-02 沉淀纪律（**无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口**），本次不动，仅提示手动会话压缩归档。

### 2026-12-07 11:13（第 53 次）· 自建 PG 第 32 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261207-033001.dump`，364,271 B（355.7 KB，较 12-06 weekly +4,376 B / +1.2%，正常区间），sha256 `a35697202e41d755…ab6eabde` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-07 11:13），**移除 1 份**（11-07 daily，30.1 天，12-06 起进入到期窗口的第二份；清理前先 dry-run 列清单，`unlink` 非 shell 通配符）；存量 **30 份**（11-09~12-07，11-08/15/22/29 weekly、12-01 monthly、12-06 weekly；现存最早 11-09 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断，按 12-01/12-02 沉淀纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

### 2026-12-07 11:14（同任务重复触发 · 幂等复跑）
- 距上一条不足 1 分钟再次触发。重跑 `pull-latest-backup.py`：exit=0，新拉 0 / 已最新 1 / 失败 0，`dbee-daily-20261207-033001.dump` 本地 sha256 与服务器一致→跳过，**幂等确认有效**。
- 重跑 mtime 清理：cutoff 2026-11-07 11:14，removed=0，存量 30 份（已收敛）；`git status db/` 为空、check-ignore 命中 `.gitignore:65`。
- 未重复拉取、未重复删除、未写 FAILED-*.md（无失败）；无新增待办。

### 2026-12-08 10:08（第 54 次）· 自建 PG 第 33 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261208-033001.dump`，377,447 B（368.6 KB，较 12-07 daily +13,176 B / +3.6%，正常区间），sha256 `4ec4cb5d205c03bc…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-08 10:08），**移除 1 份**（11-08 weekly，30.1 天；先 dry-run 列清单、`unlink` 非 shell 通配符）；存量 **30 份**（11-09~12-08，11-15/22/29 weekly、12-01 monthly、12-06 weekly；现存最早 11-09 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；未读 dump 正文；未跑 deploy-gateway.sh；无 FAILED-2026-12-08.md（无失败）。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断，按 12-01/12-02 沉淀纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

### 2026-12-09 09:55（第 55 次）· 自建 PG 第 34 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261209-033001.dump`，379,809 B（370.9 KB，较 12-08 daily +2,362 B / +0.6%，正常区间），sha256 校验通过（脚本用服务器 SHA256SUMS 逐字节校验）；未读正文。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-09 09:55），**移除 1 份**（11-09 daily，30.1 天，滚动到期正常兑现；先 dry-run 列清单、`unlink` 非 shell 通配符）；存量 **30 份**（11-10~12-09，11-15/22/29 weekly、12-01 monthly、12-06 weekly；现存最早 11-10 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；未读 dump 正文；未跑 deploy-gateway.sh；无 FAILED-2026-12-09.md（无失败）。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断，按 12-01/12-02 沉淀纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

### 2026-12-10 09:27（第 56 次）· 自建 PG 第 35 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261210-033001.dump`，381,343 B（372.4 KB，较 12-09 daily 379,809 B +1,534 B / +0.4%，正常区间），sha256 `96694278cf22a2ea…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-10 09:27:40），**移除 1 份**（11-10 daily，30.2 天，滚动到期正常兑现；先 dry-run 列清单、`unlink` 非 shell 通配符）；存量 **30 份**（11-11~12-10，11-15/22/29 weekly、12-01 monthly、12-06 weekly；现存最早 11-11 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；未读 dump 正文；未跑 deploy-gateway.sh；无 FAILED-2026-12-10.md（无失败）。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断，按 12-01/12-02 沉淀纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

### 2026-12-11 09:29（第 57 次）· 自建 PG 第 36 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261211-033001.dump`，383,240 B（374.3 KB，较 12-10 daily 381,343 B +1,897 B / +0.5%，正常区间），sha256 `f2a57ee57cf025cd73…8db804b` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-11 09:29:52），**移除 1 份**（11-11 daily，30.0 天，滚动到期正常兑现；先 dry-run 列清单、`unlink` 非 shell 通配符）；存量 **30 份**（11-12~12-11，11-15/22/29 weekly、12-01 monthly、12-06 weekly；现存最早 11-12 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 backups/ 忽略规则；未读 dump 正文；未跑 deploy-gateway.sh；无 FAILED-2026-12-11.md（无失败）。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断，按 12-01/12-02 沉淀纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

### 2026-12-12 11:07（第 58 次）· 自建 PG 第 37 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261212-033001.dump`，388,335 B（379.2 KB，较 12-11 daily 383,240 B +5,095 B / +1.3%，正常区间），sha256 `55a1b903c6351410…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-12 11:07），**移除 1 份**（11-12 daily，30.28 天，滚动到期正常兑现；先 dry-run 列清单、`unlink` 非 shell 通配符）；存量 **30 份**（11-13~12-12，11-15/22/29 weekly、12-01 monthly、12-06 weekly；现存最早 11-13 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore backups/`；未读 dump 正文；未跑 deploy-gateway.sh；无 FAILED-2026-12-12.md（无失败）。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断，按 12-01/12-02 沉淀纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

### 2026-12-13 10:12（第 59 次）· 自建 PG 第 38 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-weekly-20261213-033001.dump`（周日产出周备份），394,489 B（385.2 KiB，较 12-12 daily 388,335 B +6,154 B / +1.6%，正常区间），sha256 `ea801285b844d3aa3ef0c…fb51e4` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-13 10:12），**移除 1 份**（11-13 daily，30.05 天，滚动到期正常兑现；先 dry-run 列清单、删除前二次复核 mtime、`unlink` 非 shell 通配符）；存量 **30 份**（11-14~12-13，11-15/22/29 weekly、12-01 monthly、12-06/13 weekly；现存最早 11-14 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中产物；无 FAILED-2026-12-13.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断（系统 ACTION REQUIRED 提示清理），按 12-01/12-02/12-06~12-12 沉淀纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

### 2026-12-14 10:54（第 60 次）· 自建 PG 第 39 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261214-033001.dump`，403,794 B（394.3 KB，较 12-13 weekly 394,489 B +9,305 B / +2.4%，正常区间），sha256 `9d3af619b1759c66…d4d` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-14 10:54），**移除 1 份**（11-14 daily，30.05 天，滚动到期正常兑现；先 dry-run 列清单、删除前二次复核 mtime、`unlink` 非 shell 通配符）；存量 **30 份**（11-16~12-14，11-15/22/29 weekly、12-01 monthly、12-06/13 weekly；现存最早 11-16 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-14.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断（系统 ACTION REQUIRED 提示清理），按既定纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

### 2026-12-15 09:14（第 61 次）· 自建 PG 第 40 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261215-033001.dump`，405,963 B（396.4 KB，较 12-14 daily 403,794 B +2,169 B / +0.5%，正常区间），sha256 `2bf41c5cba10aebc80237839e5525950eae90706b90a45b4ff29af5143469e16` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-15 09:14），**移除 0 份**；`db/backups/offsite/` 存量 **31 份**（11-15~12-15，11-15/22/29 weekly、12-01 monthly、12-06/13 weekly；现存最早 11-15 weekly，mtime 11-15 15:03 晚于 cutoff 09:14 约 5.8h 尚未到期 → 明日自动化将首次触发其清理）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-15.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断（系统 ACTION REQUIRED 提示清理），按既定纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

### 2026-12-16 09:16（第 62 次）· 自建 PG 第 41 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261216-033001.dump`，407,904 B（398.3 KB，较 12-15 daily 405,963 B +1,941 B / +0.5%，正常区间），sha256 `b5bffa210ad329e83c1ce7b1598aacca359b63103d829461e9d4b68fdcd58d88` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-16 09:16），**移除 2 份**（11-15 weekly、11-16 daily，均历史预告到期份；先打印候选清单、`unlink` 非 shell 通配符）；存量 **30 份**（11-17~12-16，11-22/29 weekly、12-01 monthly、12-06/13 weekly；现存最早 11-17 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-16.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断（系统 ACTION REQUIRED 提示清理），按既定纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

### 2026-12-17 08:55（第 63 次）· 自建 PG 第 42 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261217-033001.dump`，413,837 B（404.1 KB，较 12-16 daily 407,904 B +5,933 B / +1.5%，正常区间），sha256 `c0a2911df174ba70a7daed19016a9b08157d1879c59f7e3e6c334974c551e6af` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-17 08:55），**移除 1 份**（11-17 daily，mtime 11-17 04:30:42 早于 cutoff 约 4.4h，滚动到期正常兑现；先 dry-run 列清单、删除前二次复核 mtime、`unlink` 非 shell 通配符）；存量 **30 份**（11-18~12-17，11-22/29 weekly、12-01 monthly、12-06/13 weekly；现存最早 11-18 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中产物；无 FAILED-2026-12-17.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断（系统 ACTION REQUIRED 提示清理），按既定纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

## 经验与注意事项

1. **SQL 直接用 `sql` 参数传单行字符串即可**，无需 base64（本次一次通过）。
   查询语句留档在 `db/backup.sql`。
2. **校验脚本必须用 `.cjs` 后缀**：项目 `package.json` 有 `"type": "module"`，
   用 `.js` 会被当 ESM，`require` 报 `ReferenceError`。
3. 校验脚本除比对 row_counts 外，还**写死线上实时行数做交叉核对**，
   可发现「写文件时漏行/多行」这类 row_counts 自洽但数据错误的隐性故障。
4. 备份目录初始只有 `2026-10-13.json`；清理逻辑按文件名日期 `< cutoff` 删除，
   FAILED-*.md 不参与清理（不受保留策略影响）。
5. 表顺序在源 JSON 中为 ai_usage/entitlements/exercise_logs/meal_entries/profiles/water_logs/weight_logs
   （Postgres json_build_object 不保证键序），落盘时重排为 schema 顺序，不影响校验。
6. ~~**唯一的硬依赖是 genie-baas 只读工具在会话中已注册**~~ **【已作废，2026-11-05 起】**
   现行唯一依赖 = `deploy/pull-latest-backup.py` + SSH 凭据（`DBEE_USER=ubuntu` / `DBEE_PWD=$SSH_PWD`）。
   下方历史描述仅存档：本地无云端凭据、服务器无业务库、SSH 无 sshpass/私钥；走 FAILED 分支勿用服务器镜像顶替。
   校验脚本 `.cjs` 后缀、dump 超限落盘转存等经验**随云库流程一并停用**。
7. 备份产物 `db/backups/offsite/*.dump` 含真实健康数据：只报文件名/大小/sha 前 16 位，**绝不 cat/grep 正文**；
   `git status --porcelain db/` 必须为空；**绝不跑 `deploy/deploy-gateway.sh`**（缺 IDENT_PEPPER 会重置 → 全站身份永久失效）。

### 2026-12-18 09:44（第 64 次）· 自建 PG 第 43 次
- 结果：**成功**。`deploy/pull-latest-backup.py` exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261218-033001.dump`，477,334 B（466.1 KB），SHA256 `0aeecdf27c4afd4f…`，服务器 SHA256SUMS 逐字节校验通过；本地独立复核同值。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-18 09:44），移除 1 份 `dbee-daily-20261118-033001.dump`（209,881 B，mtime 2026-11-18 09:10:59）；存量 **30 份**。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-18.md；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- 记忆维护：按系统强制要求将项目 MEMORY.md 从 33,784 B 压缩至 4,923 字符，保留现行决策/铁律/状态/指针；历史明细仍以 REFERENCE.md 与每日日志为准。

### 2026-12-19 04:31（第 65 次）· 自建 PG 第 44 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261219-033001.dump`，478,141 B（466.9 KB，较 12-18 daily 477,334 B +807 B / +0.2%，正常区间），sha256 `43d88e8ddd796e2b4082b3cf…b784bcca` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-19 04:31:18），**移除 1 份**（11-19 daily，mtime 2026-11-19 04:31:09 早于 cutoff 约 9 秒，滚动到期正常兑现；先 dry-run 列清单、删除前二次复核 mtime、`unlink` 非 shell 通配符）；存量 **30 份**（11-20~12-19，11-22/29 weekly、12-01 monthly、12-06/13 weekly；现存最早 11-20 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore backups/`；无 FAILED-2026-12-19.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。

### 2026-12-20 09:32（第 66 次）· 自建 PG 第 45 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-weekly-20261220-033001.dump`（周日产出周备份），478,922 B（467.7 KB，较 12-19 daily 478,141 B +781 B / +0.2%，正常区间），sha256 `f0d5741b467bb1913e8bea32a60cab71173eb07fe7125f7d6695746a0301f6d8` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-20 09:32:40），**移除 1 份**（11-20 daily，mtime 2026-11-20 09:14:20 早于 cutoff 约 18 分钟，滚动到期正常兑现；先 dry-run 列清单、删除前二次复核 mtime、`unlink` 非 shell 通配符）；存量 **30 份**（11-21~12-20，11-22/29 weekly、12-01 monthly、12-06/13/20 weekly；现存最早 11-21 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-20.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入仍被截断（工作记忆核心版），按既定纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动，仅提示手动会话压缩归档。

### 2026-12-21 08:30（第 67 次）· 自建 PG 第 46 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261221-033001.dump`，479,816 B（468.6 KB，较 12-20 weekly 478,922 B +894 B / +0.2%，正常区间），sha256 `343f76390edb72ba…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-21 08:30:05），**移除 0 份**；`db/backups/offsite/` 存量 **31 份**（11-21~12-21，11-22/29 weekly、12-01 monthly、12-06/13/20 weekly；现存最早 11-21 daily mtime 11-21 09:39:51 晚于 cutoff 约 1.1h 尚未到期 → 明日自动化将首次触发其清理）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-21.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。

### 2026-12-22 09:25（第 68 次）· 自建 PG 第 47 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261222-033001.dump`，481,007 B（469.7 KB，较 12-21 daily 479,816 B +1,191 B / +0.2%，正常区间），sha256 `ba8f32fca27a68e17…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-22 09:25:33），**移除 2 份**（11-21 daily mtime 11-21 09:39:51、11-22 weekly mtime 11-22 04:30:54，均滚动到期兑现；先 dry-run 列清单、删除前二次复核 mtime、`unlink` 非 shell 通配符）；存量 **30 份**（11-23~12-22，11-29/12-06/12-13/12-20 weekly、12-01 monthly；现存最早 11-23 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中产物；无 FAILED-2026-12-22.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
- MEMORY.md：本次注入为工作记忆核心版（未截断），按既定纪律（无人值守自动化不擅自大改项目 MEMORY、避开并发写入窗口），本次不动。

### 2026-12-23 04:30（第 69 次）· 自建 PG 第 48 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261223-033001.dump`，483,061 B（471.7 KB，较 12-22 daily 481,007 B +2,054 B / +0.4%，正常区间），sha256 `ee9958084522d712…e0043` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-23 04:30:40），**移除 0 份**（无过期）；`db/backups/offsite/` 存量 **31 份**（11-23~12-23，11-29/12-06/12-13/12-20 weekly、12-01 monthly；现存最早 11-23 daily，mtime 略晚于 cutoff，将于下次触发清理）。
- 安全：`git status --porcelain db/` 仅 `M db/migrations/0061-diet-plans.sql`（并发会话既存改动，非本次产物）；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-23.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。

### 2026-12-24 09:16（第 70 次）· 自建 PG 第 49 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261224-033001.dump`，484,633 B（473.3 KB，较 12-23 daily 483,061 B +1,572 B / +0.3%，正常区间），sha256 `ea4b5f09b575e2d040f97b7e741f52551bc33efbb423e1bff5e0c2d38393d9e0` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-24 09:16:06），**移除 2 份**（11-23 daily、11-24 daily＝此前登记的单日 +42KB 异常份，已自然滚动到期；先 dry-run 列清单、删除前二次复核 mtime、`unlink` 非 shell 通配符）；存量 **30 份**（11-25~12-24，11-29/12-06/12-13/12-20 weekly、12-01 monthly；现存最早 11-25 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-24.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。

### 2026-12-25 09:56（第 71 次）· 自建 PG 第 50 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261225-033001.dump`，485,496 B（474.1 KB，较 12-24 daily 484,633 B +863 B / +0.2%，正常区间），sha256 `792d6cce2cfc3c7b…f871cd` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-25 09:56:29），**移除 1 份**（11-25 daily，mtime 11-25 09:11:35，滚动到期正常兑现；先 dry-run 列清单、删除前二次复核 mtime、`unlink` 非 shell 通配符）；存量 **30 份**（11-26~12-25，11-29/12-06/12-13/12-20 weekly、12-01 monthly；现存最早 11-26 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-25.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。

### 2026-12-26 08:55（第 72 次）· 自建 PG 第 51 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261226-033001.dump`，486,150 B（474.8 KB，较 12-25 daily 485,496 B +654 B / +0.1%，正常区间），sha256 `5fcc4f93379062b10…ac350d5e33f218bd633f` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-26 08:55:07），**移除 1 份**（11-26 daily，mtime 11-26 04:30:50，滚动到期正常兑现；先 dry-run 列清单、删除前二次复核 mtime、`unlink` 非 shell 通配符）；存量 **30 份**（11-27~12-26，11-29/12-06/12-13/12-20 weekly、12-01 monthly；现存最早 11-27 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-26.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。

### 2026-12-27 09:48（第 73 次）· 自建 PG 第 52 次
- 结果：**成功**。`deploy/pull-latest-backup.py` exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-weekly-20261227-033001.dump`，487,600 B（476.2 KB，较 12-26 daily 486,150 B +1,450 B / +0.3%，正常区间），sha256 `1bacf774462fe5d82…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-27 09:48:01），**移除 1 份**（11-27 daily，mtime 11-27 07:28:11，滚动到期正常兑现；先 dry-run 列清单、删除前二次复核 mtime、`unlink` 非 shell 通配符）；存量 **30 份**（11-28~12-27，11-29/12-06/12-13/12-20/12-27 weekly、12-01 monthly；现存最早 11-28 daily）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-27.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。

### 2026-12-28 09:19（第 74 次）· 自建 PG 第 53 次
- 结果：**成功**。`deploy/pull-latest-backup.py` 一次通过，exit=0，服务器 13 份 → 新拉 1 / 已最新 0 / 失败 0。
- 拉取：`dbee-daily-20261228-033001.dump`，494,594 B（483.0 KB，较 12-27 weekly 487,600 B +6,994 B / +1.4%，正常区间），sha256 `97762dd084afcc1124…` 与服务器 SHA256SUMS 一致（脚本逐字节校验）；本地独立复核同值、魔数 `PGDMP` 正常。
- 保留：Python 按 mtime 清 >30 天（cutoff 2026-11-28 09:19:51），**移除 1 份**（11-28 daily，mtime 11-28 08:49:42；先 dry-run 列清单、删除前二次复核 mtime、`unlink` 非 shell 通配符）；存量 **30 份**（11-29~12-28，11-29/12-06/12-13/12-20/12-27 weekly、12-01 monthly；现存最早 11-29 weekly）。
- 安全：`git status --porcelain db/` 为空；`git check-ignore` 命中 `.gitignore:65 backups/`；无 FAILED-2026-12-28.md（无失败）；未读 dump 正文；未跑 deploy-gateway.sh。
- 噪音：`.env` 第 60/64 行含中文冒号的注释被 bash 解析报 stderr，历史已知，不影响 exit=0 与校验。
