# 全系统审计报告（GB-5 第一阶段：只读审计 + 基线 + 计划）

- 日期：2026-12-09（JST）
- 审计基准：`main` @ `3ddfdbebc8f031aa67716dec2fddaa081127ae87`（PR #68 合并后），快照 tag `snapshot/20261209-pre-audit`
- 审计分支：`audit/20261209-full-audit`（只包含本报告和只读分析脚本 `audit-tools/`，**无任何应用代码改动**）
- 范围限制：未读取/写入生产 Firebase；未提交真实 CSV；未改税务规则与历史口径；所有运行均使用本地模式 / Emulator / 测试 fixture。
- 置信度标记：**高**=已用代码或脚本复现；**中**=代码阅读确认、未在浏览器复现；**低**=推断，需要进一步确认。

---

## 0. 测试基线（Baseline）

全部 5 个套件 **PASS**（详见附录 A）。

---

## 1. 架构概览与总体结论

### 1.1 结构
| 层 | 文件 | 大小 | 职责 |
|---|---|---|---|
| 单页壳 + 旧 UI | `index.html` | 531 KB（8 个 `<style>`、多个内联 `<script>`） | 见積/請求/領収/小野田 表单、PDF 预览、旧版本地模式业务页（売上・入金・支出・銀行）、桌面设计壳（desktop design shell, 约 4266 行起） |
| 业务领域（命令） | `js/business-domain.js` | 94 KB | 帳票保存、売上/入金/見積/案件/日程命令；Firestore 事务、revision、operation 与 auditLog 写入 |
| 会计领域（命令） | `js/accounting-domain.js` | 39 KB | 支出、現金出納、銀行取引导入/照合、規則 |
| 会计投影（纯函数） | `js/accounting.js` | 41 KB | 売上台帳、入金集计、月次/年度汇总、銀行匹配候选、帳齢 |
| 会计 UI | `js/accounting-ui.js` | 85 KB | 支出・現金、銀行照合、ホーム数值；**覆盖** index.html 中的旧函数 |
| 业务 UI 适配 | `js/business-ui.js` | 56 KB | 云模式下**覆盖** index.html 的保存/渲染/入金函数 |
| 同步 | `js/business-sync.js`, `js/cloud-core.js`, `js/firebase-driver.js` | 39 KB | onSnapshot 监听、outbox 队列（operationId 去重）、Firebase SDK 动态 import |
| 其他 | `outstanding*.js`, `year-end*.js`, `historical-import*.js`, `test-data-cleanup.js`, `cloud-ui.js` | | 未入金残高請求書、年度決算、历史导入、一次性测试数据清理、云迁移 |
| 规则 | `firestore.rules`（schemaVersion 2） | | 角色(admin/staff)、revision、审计链、已发行帳票快照不可改、仅可删除孤立错误帳票、兜底 deny |

运行模式：**云模式**（Firebase Auth + Firestore）与**旧本地模式**（localStorage）并存；本地模式主要被测试与历史迁移使用。

### 1.2 总体结论
- **优点（应保留）**：Firestore 规则严格（已发行快照不可改、审计日志只追加、删除只允许孤立错误帳票、兜底 deny）；命令层使用事务 + revision 乐观锁；outbox 以 operationId 去重；帳票保存有去重 / 拒绝覆盖；代表者立替不进入公司现金与银行匹配；現金出納只自动入账「現金」；pdf.js 4.10.38 设置 `isEvalSupported:false`；生产依赖 `npm audit --omit=dev` 无漏洞；测试量大（100+ 测试文件）。
- **主要结构问题**：
  1. **金额计算有多套实现**：表单预览（index.html）与领域层（business-domain.js）对税额/合计的取整方式不同 → 小数数量时**显示金额 ≠ 保存金额**（已复现，见 F-01）。
  2. **函数覆盖层（monkey-patch）**：38 个全局函数被 `business-ui.js` / `accounting-ui.js` / 桌面壳 依次重写；实际生效版本取决于脚本加载顺序，阅读成本高，旧分支容易成为“看似存在但不执行”的死代码。
  3. **CSS 叠层**：8 个 `<style>` 块，31 个选择器在多个块中重复定义，`!important` 共 122 个（style#0 92、desktopDesignStyles 21、desktopDesignPagesStyles 8）。
  4. **已收/未收（入金・残高）有 3 套计算**：本地 `bizPaid/bizOutstanding`、`accounting.js ledger`、`outstanding.js view`，匹配条件和负数处理不同（F-04）。
  5. **公开仓库暴露信息**：印影图片、电话/地址、真实客户名与金额出现在 docs/tests（F-06）。

---

## 2. 问题清单（按风险）

编号规则：F-xx。分类：财务 / 架构 / 代码 / 安全 / 性能 / UI。

### 高

| # | 分类 | 问题 | 证据 | 置信度 |
|---|---|---|---|---|
| F-01 | 财务 | **小数数量时预览金额 ≠ 保存金额（差 1 円）**。請求書/領収書预览：`tax=round(sub×0.1)`，`total=sub+tax`（sub 不取整，只在显示时取整）；领域层 `total()=round(sub×1.1)`。复现：数量 0.5 × 单价 333 → 预览 184 / 保存 183；0.5 × 2011 → 1107 / 1106。PDF/画面显示的金额与 sales/payments 记录不一致，会导致入金对不上、銀行完全一致匹配失败。 | `index.html:2596-2655`（recalc 系），`js/business-domain.js:26-34`（`total`/`onodaTotals`） | 高（脚本复现） |
| F-02 | 财务 | **小野田帳票合计不取整**：`onodaTotals` 的 subtotal 不取整 → 売上额可为 2752.5（2.5m × 1001）；浮点误差例如 0.9000000000000001。规则未强制金额为整数；`outstanding.js:14` 遇到非整数会直接抛错「原請求額を確認してください」，导致未入金残高請求書无法生成。 | `js/business-domain.js:26-31`，`js/outstanding.js:14`，`firestore.rules`（无整数约束） | 高（脚本复现） |

> F-01/F-02 的修复属于「端数处理规则」，需要先确认口径（见 9(c) C-01），再按 9(b) 单独批准修改。

### 中

| # | 分类 | 问题 | 证据 | 置信度 |
|---|---|---|---|---|
| F-03 | 财务 | 領収書的消費税反算假设 100% 課税；小野田等含非課税行的帳票如果开領収書，内税额会偏大。 | `index.html:2596-2600` 附近 receipt recalc | 中 |
| F-04 | 财务 | 已收/未收三套实现：本地 `bizOutstanding` 用 `Math.max(0,…)` 截断，云模式覆盖版不截断（可为负）；`accounting.js ledger` 仅认 saleId；`outstanding.js view` 同时认 `documentId`（无 saleId 时），且排除 `bank-marker`。同一笔可能在 売上台帳 与 未入金残高請求書 显示不同残高。 | `index.html:3385-3386`，`js/business-ui.js:195`，`js/accounting.js:24-32`，`js/outstanding.js:9-12` | 中 |
| F-05 | 财务 | 适格请求书登记日 `2026-10-01`、登记号 `T7040003023888` 硬编码多处（登记号 6 处引用，日期 2 处）。 | `index.html:2073, 2250, 2269-2270` | 高 |
| F-06 | 安全 | 公开仓库包含：印影/Logo base64（同一图片重复 2 次，各约 68KB）、公司电话/邮编地址、真实客户名与金额（docs 与 tests）。GitHub Pages 同时公开 `docs/`、`tests/`、`AGENTS.md`。git 历史中同样存在，清除需重写历史（需批准）。 | `index.html:1887,1924,1975`，`index.html:1919-1921`，`docs/BANK-EVIDENCE-WORKFLOW.md:26`，`docs/BANK-LEARNING.md:9`，`docs/ESTIMATE-ISSUED-HISTORY.md:26` | 高 |
| F-07 | 架构 | 38 个全局函数被多层覆盖（index.html → business-ui.js → accounting-ui.js → 桌面壳）。例：`matchBankSale` 在 business-ui.js 的云分支很可能被 accounting-ui.js 覆盖而不执行；`addPayment` 在桌面壳再包一层（`index.html:4610`）。 | `/workspace/ui-compare/gb5-functions.txt`；`js/business-ui.js:82-208`，`js/accounting-ui.js:19-26` | 中 |
| F-08 | 代码/安全 | 5 套 HTML 转义实现，覆盖字符不一致（部分不转义 `'`）；抽查的插入点目前安全，但未来新代码容易用错。 | `index.html:4283`，`js/accounting-ui.js:4`，`js/year-end-ui.js:3`，business-ui/outstanding-ui 内各一 | 中 |
| F-09 | 代码 | 静默吞异常：index.html 19 处空 `catch`，business-sync.js 4 处（含 `saveQueue` 在 localStorage 满/被阻止时静默失败 → outbox 可能丢失而无提示）；月次合计 `catch → 0` 会把错误显示成 0 円。 | `js/business-sync.js:111-115`，`index.html`（`monthTotals` 附近） | 中 |
| F-10 | 性能 | 云模式对所有集合做全量 onSnapshot 监听 + 重新加载时全量读取；每条命令在事务内读整个集合；revision 校验列出整个集合。数据量增长后读取费与延迟线性上升。 | `js/business-sync.js:46-60`，`js/business-domain.js:168-207, 733` | 中 |
| F-11 | 架构 | 一次性工具仍随生产发布：`test-data-cleanup.js`（2026-09-30 的开发数据清理，固定种子 ID），命令 `cleanTestData` 仍在领域层可执行（已执行过则为空操作）。 | `js/test-data-cleanup.js:4-5`，`js/business-domain.js:207-212`，`js/business-ui.js:247` | 高 |
| F-12 | 财务 | 已收/未收三套之外，**会计年度公式重复 5 处**（10/1–9/30），任何一处改错即口径不一致。 | `js/accounting.js`、`js/year-end.js`、`index.html` 等（见 functions 扫描） | 高 |
| F-13 | 财务 | 支付方式名称不统一：领域层 `['現金','銀行振込','プラットフォーム経由','その他','オンライン決済']`（`business-domain.js:394,679`）与 accounting.js `METHODS`、支出画面下拉、旧画面下拉各自定义；銀行排除规则（現金・代表者立替）重复 3 处（`accounting-domain.js:200`、`accounting.js:184`、`accounting-ui.js:167`）。 | 同左 | 中 |

### 低

| # | 分类 | 问题 | 证据 | 置信度 |
|---|---|---|---|---|
| F-14 | 代码 | 死函数：`scrollToEl`、`openFile`、`kpiCards`（无引用、无测试引用、无字符串动态调用）。 | `index.html:4302, 4533, 4563` | 高 |
| F-15 | 代码 | 旧列表中的「削除」按钮调用 `deleteConfirmedHistory`，该函数只会弹出「正式帳票は削除できません」——按钮本身是残留。 | `index.html:3060`，`js/business-ui.js:87` | 高 |
| F-16 | UI/CSS | 31 个选择器跨块重复定义，122 个 `!important`；粗扫未使用 CSS 选择器若干（低置信度：很多由 JS 动态拼接 class，或是测试钩子如 `dd-show-parked`）。 | `audit-tools/css.cjs`、`audit-tools/css-stack.cjs` | 低 |
| F-17 | 安全 | 无 CSP；Firebase SDK 从 gstatic 动态 import 无 SRI（html2pdf 有 SRI）。 | `js/firebase-driver.js` | 中 |
| F-18 | 安全 | 开发依赖漏洞（cross-spawn、websocket-driver、tar；仅 dev，生产无影响）；升级路径见 `docs/DEPENDENCY-CANDIDATE-20261116.md`、`pnpm-workspace.yaml` overrides。 | `npm audit` | 高 |
| F-19 | 代码 | 日期：`todayISO()`/`bizNowMonth()` 使用设备本地时区，另有 8 处显式 `Asia/Tokyo`、2 处 UTC `toISOString().slice(0,10)`（`index.html:4593`，`js/cloud-ui.js:46`）。设备在日本时无影响；海外/错误时区设备在 0–9 点会差一天。 | 同左 | 中 |
| F-20 | 性能 | Service Worker 缓存名自 2026-11-17 未更新（网络优先策略，实际影响小）；印影 base64 重复约 68KB×2 增加首屏体积。 | `sw.js:1` | 高 |
| F-21 | UI | 手机 390px：日历按钮触控区 < 32px；売上表需内部横向滚动。9 个页面 × 3 宽度无溢出、无 page error。 | `/workspace/ui-compare/shots-gb5/`、`probe.json` | 高 |
| F-22 | 财务 | 帳齢 30 日阈值硬编码（`AGING_WARN_DAYS=30`，`js/accounting.js:48`），帳齢文字在 index.html 与 accounting-ui.js 各渲染一套。 | 同左 | 高 |
| F-23 | 安全 | 未强制 MFA；admin 在规则上可以修改 sales/payments 的 payload（有审计链记录，但没有“已结账月份锁定”）。 | `firestore.rules` staffWrite ~198-215 | 中 |

### 统计
| 分类 | 高 | 中 | 低 | 合计 |
|---|---|---|---|---|
| 财务 | 2 | 5（F-03,04,05,12,13） | 1（F-22） | 8 |
| 架构 | 0 | 2（F-07,11） | 0 | 2 |
| 代码 | 0 | 2（F-08,09） | 3（F-14,15,19） | 5 |
| 安全 | 0 | 1（F-06） | 3（F-17,18,23） | 4 |
| 性能 | 0 | 1（F-10） | 1（F-20） | 2 |
| UI/CSS | 0 | 0 | 2（F-16,21） | 2 |
| **合计** | **2** | **11** | **10** | **23** |

---

## 5. 分阶段重构计划（第二阶段，每批小而可回滚）

原则：每批一个 PR、只动一个模块、先补“守护测试”（先写能在旧代码上通过、锁住当前正确行为的测试），全部套件通过后再合并；每批都可 `git revert -m 1 <merge>` 回滚。**以下任何一批都需要你逐批批准后才开始。**

| 批次 | 内容 | 涉及 | 守护测试 | 需批准类别 |
|---|---|---|---|---|
| B1 | 安全清理：删除死函数 F-14、残留删除按钮 F-15、无用 debug | index.html | 现有 test + test:browser 全绿；ui-walkthrough 不变 | (a) |
| B2 | 统一 HTML 转义为一个共享函数（F-08） | index.html, js/*-ui.js | 新增 XSS 单元测试（`<>&"'` 各插入点） | (a) |
| B3 | 静默 catch 改为记录+提示（F-09），outbox 保存失败要提示 | business-sync.js, index.html | 新增 localStorage 写入失败测试 | (a) |
| B4 | 端数统一（F-01/F-02）：预览与保存使用**同一个**领域函数；小野田合计取整；规则增加整数校验 | index.html, business-domain.js, firestore.rules | 新增 0.5×333、0.5×2011、2.5×1001 等固定用例：预览 = PDF = 保存 = 売上 | (b) + 先确认 C-01 |
| B5 | 已收/未收统一为 `accounting.js` 单一来源（F-04） | business-ui.js, outstanding.js, index.html | 新增同一数据下 売上台帳 / 未入金残高 / ホーム 三处一致测试 | (b) |
| B6 | 常量集中：FY、支付方式、銀行排除、登记号/日期、帳齢阈值（F-05,12,13,22） | 新 `js/constants.js` | 现有财务测试 + 新常量快照测试 | (a)（不改值）/ 改值则 (c) |
| B7 | 函数覆盖层收敛（F-07）：按页面逐个把覆盖改为显式注册，删除被遮蔽的分支 | business-ui.js, accounting-ui.js, index.html | 每页 ui-walkthrough + 对应 browser 测试 | (a)，分多个小 PR |
| B8 | CSS 去重叠层（F-16），保留黑金设计与 PDF 模板 | index.html styles | visual-baseline + 1440/1024/390 截图对比 | (a) |
| B9 | 移除一次性工具 `test-data-cleanup.js` / `cleanTestData` 命令（F-11） | js, sw.js, business-domain.js | 确认生产已执行后再删；rules 测试 | (b) |
| B10 | 性能：按需监听/分页、revision 校验只读目标文档（F-10） | business-sync.js, business-domain.js | Emulator 测试 + 读取次数计数 | (b) |
| B11 | 安全加固：CSP、印影/个人信息移出公开仓库（F-06,17），dev 依赖升级（F-18） | index.html, docs, tests, package | test:release:* | (b)（历史重写单独批准） |

---

## 6. 财务与数据流检查

| 检查项 | 结果 |
|---|---|
| 見積 → 請求 / 領収 不重复计上 | ✅ 見積不生成 売上；請求書生成 売上，領収書关联既有 売上 时记 入金而非新 売上（business-domain 保存流程 + 测试 payment-paths / business-workflow） |
| 已发行帳票不可改 | ✅ 规则层 `documentGuard` 禁止修改快照；UI 走「訂正版 / 無効化」 |
| 关联记录处理 | ✅ 删除仅限孤立错误帳票；作废使用 tombstone（status void + reason） |
| 独立領収書（無請求書） | ✅ 可生成 売上+入金；⚠ 消費税反算假设全額課税（F-03） |
| 画面显示 = 保存 | ❌ 小数数量时不一致（F-01、F-02） |
| 現金自动入账 | ✅ 仅「現金」进入現金出納；銀行振込/立替不进入 |
| 銀行 / 信用卡 CSV 照合 | ✅ 匹配候选排除現金・代表者立替；完全一致优先；⚠ 金额非整数时无法完全一致（F-02） |
| 代表者立替 ≠ 公司现金 | ✅ 不进入现金余额、不进入銀行匹配 |
| 平台入金（くらしのマーケット）净额/手续费/売上 | ✅ 由 accounting.js 平台入金逻辑与 integrated-bank / payment-paths 测试覆盖：売上按总额，手续费记支出，銀行按净额匹配（建议在 B5 中加一致性测试） |
| 去重 | ✅ 帳票保存去重、outbox operationId 去重、入金 in-flight 防双击；支出手动保存使用 `skipDuplicate`（同日期/金额/内容视为重复） |
| 部分入金 / 未入金 / 取消 / 退款 | ✅ 部分入金、未入金状态有；取消为 tombstone；⚠ **退款（返金）没有专用流程**（只能用负数调整或支出处理），口径待确认（C-04） |
| 税：税前/税后/消費税/非課税 | ⚠ 請求書外税、領収書内税反算；非課税只在小野田行项目中区分（F-03, C-02） |
| 端数 | ❌ 预览与保存不同（F-01），需确认统一口径（C-01） |
| 合计一致性 | ⚠ 已收/未收 三套实现（F-04） |
| 会计年度 10/1–9/30 | ✅ 计算一致，但公式重复 5 处（F-12） |

生命周期追踪（見積 → 請求 → 入金 → 銀行照合 → 月次/年度）：
見積（estimates，无金额计上）→ 請求書保存（documents 快照 + sales 新建 + auditLog）→ 入金登録（payments，saleId 关联；現金则 cashLedger 自动入账）→ 銀行 CSV 导入（bankTransactions）→ 照合（payment 标记 bank 确认 / 平台净额）→ ホーム、月次、年度决算由 `accounting.js` 投影计算。各环节均通过命令层事务写入并产生 operation + auditLog。

---

## 7. 安全审计

| 项 | 结果 |
|---|---|
| Firestore 规则 | ✅ 严格：需登录且为公司成员；admin/staff 分权；schemaVersion/revision 校验；审计日志只追加且 admin 可读；兜底 deny。⚠ admin 可修改历史 sales/payments（有审计链但无月份锁定，F-23） |
| 规则与部署一致性 | 仓库 `firebase.json` 指向仓库内 `firestore.rules` 与空的 `firestore.indexes.json`；**规则部署不在 CI 中、是手动执行**，且仓库没有 `.firebaserc`。无法在不接触生产的情况下确认线上规则 = 仓库规则 → 列为用户操作（见 §8） |
| 认证 | Firebase Auth；无成员身份的新账号无法读写（规则保护）。未强制 MFA（F-23） |
| 秘密/信息泄露 | firebase-config.json 中的 apiKey 属于公开客户端配置（正常）；无私钥/服务账号。⚠ 印影、电话、地址、真实客户数据公开（F-06），git 历史中同样存在 |
| XSS | 抽查 innerHTML 插入点均已转义；转义函数 5 套不统一（F-08）；无 CSP（F-17） |
| 依赖 | 生产依赖无漏洞；dev 依赖有已知漏洞（F-18），升级路径见 `docs/DEPENDENCY-CANDIDATE-20261116.md` |
| 历史修改权限 | 已发行帳票快照：任何人不可改；sales/payments：admin 可改、staff 受限；所有修改写 operation + auditLog |
| 审计日志 | ✅ 每条命令写 auditLog，规则禁止 update/delete |
| 双击/并发 | ✅ 事务 + revision 乐观锁；operationId 去重；入金 in-flight 防护；帳票保存去重 |

---

## 8. 备份（用户操作项，本次未接触生产）

建议在第二阶段任何涉及数据的批次（B4、B5、B9、B10、B11）之前，由你在 Firebase/GCP 控制台执行：
1. **Firestore 导出**：GCP 控制台 → Firestore → 导入/导出 → 导出全部集合到一个 Cloud Storage bucket（需要 Blaze 计划与 bucket）；或开启 **PITR（时间点恢复，7 天）** 和 **定期备份（Scheduled backups）**。
2. **规则备份**：Firebase 控制台 → Firestore → 规则 → 复制当前线上规则文本，与仓库 `firestore.rules` 对比（确认一致性，我可以帮你做 diff）。
3. **Auth 用户与自定义 claims**：`firebase auth:export`（需你本人登录 CLI）。
4. 应用内「云迁移前 JSON 导出」（`cloud-ui.js`）只覆盖本地数据，不能替代 Firestore 导出。

---

## 9. 需要确认的事项

### (a) 可安全清理（不改变业务结果，批准一次即可整批执行）
- A-01 删除死函数 `scrollToEl` / `openFile` / `kpiCards`（F-14）
- A-02 移除旧列表残留「削除」按钮（F-15）
- A-03 统一 HTML 转义函数（F-08）
- A-04 静默 catch 改为记录/提示（F-09）
- A-05 常量集中但**不改任何值**（F-05/12/13/22）
- A-06 CSS 叠层与重复定义整理（F-16），以截图对比保证外观不变
- A-07 印影 base64 去重（同一图片只保留一份）（F-20）
- A-08 函数覆盖层收敛（F-07），分页面小步进行

### (b) 需逐项单独批准（财务逻辑 / Firebase 结构 / 迁移 / 历史 / 权限）
- B-01 端数统一（F-01/F-02）——改变新帳票的计算结果；**历史数据不追溯**，是否需要修正已存在的非整数売上？
- B-02 已收/未收统一单一来源（F-04）
- B-03 firestore.rules 增加金额整数校验（F-02）
- B-04 删除 `cleanTestData` 命令与 `test-data-cleanup.js`（F-11）
- B-05 监听/读取方式改造（F-10）
- B-06 CSP、从公开仓库移除印影/个人信息；是否改为私有仓库或重写 git 历史（F-06/17）
- B-07 已结账月份锁定、admin 修改历史需二次确认、强制 MFA（F-23）
- B-08 dev 依赖升级（F-18）

### (c) 不明确的税务 / 业务规则（待确认）
- C-01 **端数处理口径**：消費税按「帳票合计一次计算、四舍五入/切り捨て」？现在预览 = 四舍五入、领域层 = 合计×1.1 后四舍五入。适格请求书规定“每张请求书每个税率一次端数处理”，请确认用 切り捨て 还是 四捨五入。
- C-02 領収書含非課税项目时，内税额如何显示（F-03）。
- C-03 适格请求书登记开始日 2026-10-01 之前开具的帳票：是否显示登记号？（现在为按日期切换）
- C-04 退款（返金）与取消后已入金的处理口径：负数入金？支出？専用流程？
- C-05 支付方式的正式名称一览（「オンライン決済」与「プラットフォーム経由」的区别、「その他」的使用场景）。
- C-06 帳齢警告阈值 30 天是否正确，是否按客户不同。
- C-07 くらしのマーケット 手续费科目名称与计上时点（入金日 / 売上日）。

---

## 附录 A：测试基线（2026-12-09 10:28–10:52 JST，基准 3ddfdbe，审计 worktree）

| 套件 | 结果 | 数量 |
|---|---|---|
| `npm run test`（static-and-sw + node --test 单元） | PASS | 277/277 + static-and-sw PASS |
| `npm run test:rules`（Firestore Emulator 规则） | PASS | 55/55 |
| `npm run test:browser` | PASS | 20 个浏览器测试文件 |
| `npm run test:release:local` | PASS | 23/23 文件 |
| `npm run test:release:emulator` | PASS | 规则 55/55 + 17/17 浏览器文件（含 e2e money flow、ui-walkthrough-cloud） |

- 已知偶发失败（business-browser「誤登録を削除」下载 30s 超时）本次**未出现**。
- 未执行：无。`tests/` 下所有 `.cjs` 都已被某个套件引用或作为 helper 被引用（`legacy-ui.cjs`、`serve-tests.cjs` 是 helper/服务器）。
- 未覆盖（建议在第二阶段新增）：F-01/F-02 小数数量端数一致性、三处残高一致性、退款流程、localStorage 写入失败。
- 日志：`/workspace/ui-compare/logs/gb5-*.log`（不入库）。

## 附录 B：分析工具（只读）
- `audit-tools/functions.cjs`：函数定义 / 重名 / 未使用扫描
- `audit-tools/css.cjs`、`audit-tools/css-stack.cjs`：CSS 未使用候选、跨块重复、`!important` 统计
- `audit-tools/ui-probe.cjs`：9 页 × 1440/1024/390 合成数据探测（截图位于 `/workspace/ui-compare/shots-gb5/`，不入库）
