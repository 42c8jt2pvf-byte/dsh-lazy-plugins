# 按需加载插件 · dsh-lazy-plugins

> 市场里有 **1.46 万个**插件。装进 profile 的每一个都会把它的工具塞进**每一次请求**。
> 这个插件让 agent **需要时才装、当场就能用、用完留着也不花钱**。
>
> **TL;DR** — the agent finds, installs and calls market plugins on demand. Loaded tools stay behind `invoke`, so the visible tool set — and the prompt cache — never moves.

| | |
|---|---|
| 包名 | `@local/dsh-lazy-plugins` |
| 版本 | v3.90.0（2026-11-14） |
| 形态 | Host 插件 + Web 客户端半（官方「插件」页新增一个 **按需加载** tab） |
| 常驻成本 | 一个工具 ≈ 12.7k tokens 的工具面里只占其一；技能正文按需加载 |
| 运行环境 | DSH `0.2.2-rc.3`（`>=0.2.2-rc.1 <0.2.3-0`） |
| 数据源 | 市场索引 14,600 条 + 完整描述侧车 13,822 条 + install-facts + 社区 tags + 30 个领域 |

**目录**：[为什么](#为什么) · [能力](#能力) · [安装](#安装) · [配置](#配置) · [工作原理](#工作原理) · [检索与决策](#检索与决策) · [状态词](#状态词) · [安装前风险](#安装前风险) · [分页](#分页) · [实测数据](#实测数据) · [已知限制](#已知限制) · [文档](#文档) · [许可](#许可)

## 为什么

DSH 的工具面是**每轮固定成本**。装 8 个插件、工具涨到 81 个时，schema 就有 74 KB ≈ **18,600 tokens**；而且任何一次工具面变化都会重算提示词前缀——缓存直接失效。

| 做法 | 提示词里的工具 | 当场可用 |
|---|---|---|
| 传统：装进 profile 并启用 | 全部（每轮都付） | 是 |
| **本插件默认（proxy）** | **只有入口那一个** | **是**（经 `invoke`） |

实测：把已装插件的工具全部纳入按需后，工具面 **81 → 56**，每轮省 **≈ 3,900 tokens**；一次 `load` 的代价是 1.9–3.0 s（pnpm 占绝大部分）。

## 能力

**选择**
- `ensure` — 一句话需求 → 自动挑装。两道闸门：`分数 ≥ 28` 且 `领先第二名 1.35×`（同族豁免开启）；LLM judge 再裁一次（含「不需要插件」判定），不达标就回候选
- `suggest` / `search` — 候选列表；中文描述与英文 tags 双向桥接（`text to speech` 能命中「语音朗读」）
- `recipes` — 30 个领域的已验证短名单，**0 网络、2–12 ms**
- `settings` — 只读列出 **67 个旋钮**的当前值与生效文件（见[已知限制](#已知限制)）

**安装与使用**
- `load` — 安装并激活；`proxy`（默认，工具不进模型视野）/ `now`（原生可见）/ `session`（只装不启）
- `invoke` — 调用被隐藏的工具（宿主作用域执行，实测 4–5 ms）
- `adopt { all: true }` / `unadopt` — 把**已装插件**也纳入按需（不需要知道工具归属）

**维护**
- `outdated` / `update` — 查可更新版本并安装（走宿主 `updateBundle`：换版前校验存在性 + bundle + engines，失败自动装回）
- `verify` — 只读体检：运行时版本、每个依赖的 `engines.dsh` 裁决、deps↔bundles↔lockfile↔node_modules 一致性、孤儿/悬空、设置页注册状态
- `advise` — 工具面成本、缓存命中、使用分、动作耗时（p50/p95/max）
- `list` / `reload` / `unload` / `release` / `uninstall` / `tune` / `diag`

**常驻不删** — proxy 模式下装上的插件不占提示词空间。只有明确要求才 `release`；`advise` 会提示「自动池里 30 天没用」，但**不自动删**。

## 安装

```sh
# 从市场 / 宿主命令行
dsh plugin --profile desktop add dsh-...

# 本地开发（本仓库的用法）
dsh plugin --profile desktop add link:/path/to/dsh-lazy-plugins
```

装好后打开 **设置 → 插件 → 按需加载**，页面上可启停 / 重载 / 更新 / 纳入按需 / 移除，直接作用于本 profile。

## 配置

写在 profile 的 `cordis.patch.yml` 里（该行 id `dsh-lazy-plugins`）；`lazy_plugin action=settings` 可只读查看全部 67 个键。

| 键 | 默认 | 作用 |
|---|---|---|
| `defaultActivate` | `proxy` | `load` 的默认激活方式 |
| `autoSelectScore` / `autoSelectMargin` | `28` / `1.35` | 自动安装的门槛与领先倍数 |
| `judgeMode` / `judgeMinConfidence` | `llm` / `0.65` | LLM 裁决开关与置信度门槛（失败上下文 0.55） |
| `fusionSearch` | `true` | BM25 与本地 embedding 的 RRF 融合（见实测） |
| `detail` 默认档 | `summary` | `names` / `summary` / `full`，见[分页](#分页)与响应体积 |
| `riskGate` | `report` | `report` 只报告 / `auto` 拦 high / `off` 不评估 |
| `decisionLog` | `true` | 每次决策追加一行 JSONL（4 MB 轮转） |
| `autoUpdate` / `autoUpdateMax` | `off` / `3` | **默认关闭**：就地升级会替换正在运行的包，工具表当场失效 |
| `subagentMode` | `full` | `full` / `search-only` / `off`——子代理能对市场做什么 |
| `prefetch` / `prefetchLimit` | `true` / `2` | 候选 tarball 预取（命中后走 `file:` 安装） |
| `domainBoost` / `bridgeWeight` / `categoryBoost` | `1.12` / `0.4` / `0.3` | 领域先验 / 双语桥接 / 同分类软加权 |
| `strictUsable` | `false` | 装完没观察到工具/技能是否回滚（默认关：事件型/挂件型插件看不见） |

## 工作原理

1. **入口只有一个工具**。`lazy_plugin` 常驻，细节写在 `skills/lazy-plugins/SKILL.md`，模型需要时才加载（渐进披露）。
2. **提示词里常驻一段约 110 tokens 的提醒**：能力缺口（视频/文案/图像/语音/PDF/表格/翻译/导出/数据库/部署）先去市场找，**普通改代码不要翻**。
   另加一条**每轮证据**：`agent/pre-step` 扫本轮首条用户消息，命中 31 个领域词表就给本轮追加一段 `[market]` 提示（领域 + 候选总数，零网络）。静态提示读到第 50 遍会变墙纸，证据不会。
3. **proxy 不破坏缓存**。`load` 后用 `tools.restrict({ deny })` 把新工具移出模型视野，`invoke` 在宿主作用域执行——工具面与提示词前缀都不变。
4. **三份目录互不阻塞**：格式 1 索引（搜索/engines）、install-facts 差分（installable）、社区 tags + 领域库。任何一份拉不到只是少一点信号，动作不失败。
5. **写操作串行**。所有 profile 变更走同一条 `profileWrite` 链；安装结果不是 `applied`/`restart-required` 就回滚。
6. **索引可离线**。磁盘缓存 + 条件请求（304 零字节）；`stale` 标志如实告知「正在用旧副本」。

## 检索与决策

```
一句话需求
   ├─ 术语展开（中文词表 + 英文桥接）
   ├─ BM25（name×3 / title×2 / 描述×2 / tags×1.2，中文 bigram）
   ├─ 本地 embedding（bge-small-zh int8，512 维，缓存 28 MB）
   ├─ RRF 融合（k=60）→ 候选 20
   ├─ 领域先验 + 分类软加权 + 安装成本惩罚
   └─ LLM judge（含 none）→ 自动装 / 回候选 / 判定不需要
```

为什么用「秩融合」而不是加权求和：BM25 分数无界、余弦在 [-1,1]，任何加权和都要按语料重新标定。RRF 只需要秩，`k=60` 是 Elasticsearch `rank_constant` 的默认值。

## 状态词

每个 `ensure` / `load` 响应都并列两个字段，**读状态以它们为准**：

| 字段 | 取值 | 含义 |
|---|---|---|
| `status` | installed / enabled / alreadyAvailable / skipped / unavailable / failed | 安装走到哪一步 |
| `activation` | ready / disabled / needsConfiguration / refreshRequired / failed | **此刻能不能用** |

`status: installed` 不等于可用：`refreshRequired` 表示要等这一行重载，`needsConfiguration` 表示还缺 API key/配置。只有 `activation: ready` 才能直接 `invoke`。

## 安装前风险

`load` 在真正安装前读 tarball（不解包）：目录清单 + `package.json`。

| 级别 | 触发 |
|---|---|
| `high` | npm 生命周期脚本（preinstall/install/postinstall）、声明 `mcpServers`、随包 `.mcp.json` |
| `medium` | prepare/prepublish、native 构建（binding.gyp/*.node）、hooks、LSP、bin、浏览器 UI、依赖 > 40 |
| `low` | 纯 JS/JSON/Markdown，无安装期执行面 |

默认 `riskGate: report`（只报不拦）；`auto` 拦 `high`，需要时 `trust: true` 单次放行。
**clean ≠ trusted**：它读名字不读代码，不是沙箱；未扫描的包明确回 `{ level: 'unsampled' }`，不会伪装成干净。

每一次决策（suggest/ensure/load/resolve/update/adopt/unload）追加一行到
`<缓存目录>/decisions.jsonl`：need / pick / top5 / status / activation / risk / ms，用于复盘「为什么选了它」。

## 分页

- `suggest` 支持 `detail: names | summary | full`；默认 `summary` 与历史形状逐字节一致
- `cursor` 是**不透明令牌**，同时绑定索引修订（etag）与查询指纹；换索引或改 query 一律拒绝，错误语义 `plugin_search_cursor_expired`
- 响应带 `stale` 与 `indexAgeMs`：`indexAgeMs > refreshIntervalMs` 即为 `true`

## 实测数据（本机，2026-11-13/14）

**检索**（4,809 条判过的真实需求；同一批 2,000 条做三方对比）

| 检索器 | R@1 | R@5 | R@20 |
|---|---|---|---|
| BM25 + 20 字截断描述（旧基线） | 10.50% | 19.20% | 27.90% |
| BM25 + 完整描述侧车 | 11.56% | 20.82% | 31.11% |
| embedding 单用 | 9.60% | 19.50% | 30.25% |
| **RRF 融合（现默认）** | **13.40%** | **23.55%** | **34.25%** |

**被数据否决的方案**：先按 category 分簇再检索成员——R@20 从 0.308 掉到 0.159（单簇）/0.2005（双簇）。32 个分类、中位 301 行，聚合标签与用户措辞不对齐，因此只保留软加权 `categoryBoost`。

**动作耗时**：`recipes` 2–12 ms · `suggest` 150–440 ms（冷启 ~3 s，含索引解析）· `verify` 30–130 ms · `invoke` 4–5 ms · `load`（已预取）2.7 s · `update` 6–17 s。

## 已知限制

- **自动生成的设置表单拿不到本插件的 schema**（`0.2.2-rc.3` 实测）。原因：宿主在挂载时**快照** `entry.fiber.runtime.Config`，而本插件的 schema 必须通过 `createRequire` 载入 schemastery 的 CJS 入口，该入口在启动瞬间与 loader 的 `import cosmokit` 竞态（`not yet fully loaded`）⇒ 同步构建失败；`rebuildConfig()` 已能在 apply 后用 ESM 入口重建（`verify.configSchema: true`），但宿主的快照看不到。**替代**：`lazy_plugin action=settings` 只读列出全部旋钮与生效文件；页面策略本身注册成功（`verify.settingsPage[].registered === true`）。
- **`restrict()` 在 `0.2.2-rc.1` 上是全或无**：一个未知名字整批拒绝；`ops_*` PTC 家族不在 restrict 域内，这部分工具无法被 proxy 隐藏（当时 33 个目标里 22 个可隐藏、11 个跳过）。**rc.3 未重新测量**，结论按旧版记录。
- **`adopt { name }` 只对「本工具刚装过、有安装差异」的包可靠**：逐 bundle 的开关法学不到工具归属（禁用 profile bundle 不改变工具视图），批量请用 `adopt { all: true }`。
- **`release` 一个 git 源包要 10–20 s**（pnpm 重新解析）。
- **索引里的幽灵条目仍存在**：install-facts 只覆盖有探测结果的包；已知同名串行个例（`market-lens` 索引写 `npm 0.17.9`，npm 实际只有另一个作者的 `0.1.4`，请求 0.17.9 返回 404）。失败面是安全的（装不上），但名字会误导。
- **`search` 是 OR 语义**：多词查询噪声大（`market` 61 命中 vs `plugin market catalog registry` 1271）。精确检索请用单个关键词，或改用 `suggest`。
- **`autoUpdate` 默认关闭**：这不是遗漏——就地升级会替换正在运行的包，工具表当场失效（`dsh-ops 0.5.2 → 0.5.4` 事故）。要更新请显式 `action=update`。

## 文档

- [`skills/lazy-plugins/SKILL.md`](skills/lazy-plugins/SKILL.md) — 模型看到的正文：何时用、三个动作、领域表、注意事项
- [`CREDITS.md`](CREDITS.md) — 借鉴来源与自身改进清单
- 站点侧数据契约（`plugin-index.json` / `plugin-tags.json` / `plugin-domains.json`）见 `dsh-market` 仓库的 `crawler/`

## 许可

GPL-3.0-or-later（详见仓库根 `LICENSE`）。
