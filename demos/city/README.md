# `demos/city` — VKG × 城市多源数据融合 & 动态本体 / Dynamic Ontology × LLM Wiki Showcase

面向首次访问者的直观交互式三维数字孪生示范：保留全部 **26 个 Kenney CC0 开源 `.glb` 三维模型**、**World / Mapping / Graph / Ontology 四层 VKG 架构**与默认简体中文双语体验，并全面升级为浏览器原生的 **PGlite WASM 多 Schema 数据库 + LLM Wiki 实体档案 + 护栏动作执行 + 在线本体演进** 系统。

Browser-native **Dynamic Ontology × VKG × LLM Wiki** urban digital twin preserving all **26 curated Kenney CC0 `.glb` 3D assets**, the **4-layer VKG stack**, and full Simplified Chinese / English UX, backed by real in-memory **PGlite WASM**, **W3C SHACL** guardrails, **PROV-O SHA-256** audit chaining, unified tool registry playbooks + BYOK, and single-transaction **`v1.0 ↔ v1.1`** evolution.

---

## 核心特性 / Key Capabilities

1. **真实浏览器内多 Schema PostgreSQL（`PGlite 0.6.1 WASM`）**
   - 通过共享包 [`packages/vkg-browser-runtime`](../../packages/vkg-browser-runtime/) 在浏览器内存运行 8 个独立城市源 Schema（`gis`, `traffic`, `mobility`, `iot`, `weather`, `commerce`, `hr`, `community`），加上 `ops`（实时信号相位、道路通行、应急车辆、泵站负荷、唯一性调度提案、实体笔记与 `(entity_id, metric, sim_time)` 索引时序）与 `audit`（PROV-O SHA-256 哈希链与语义版本元数据），演进后在单事务中新增 `hydro_ext`。
   - **诚实执行溯源 (`browser-pglite-parameterized-sql`)**：所有内置查询均在 PGlite 中执行真实参数化 SQL 读取 + 确定性计算，可在页面底部折叠的 **“底层技术证据 / Technical Evidence”** 抽屉中实时查看实际 SQL、`information_schema` 内省、OWL、R2RML 与 SHACL 规则（不伪称为离线预编译 Ontop 改写）。

2. **LLM Wiki 风格实体档案（Entity Dossier）**
   - 点击 3D 建筑、道路、路口、急救车、排水泵或 `v1.1` 水位计（或通过右侧搜索框与快捷入口）即可打开实时维基卡片：
     - **YAML Frontmatter 本体身份**：类名、父类、`v1.0`/`v1.1` 语义版本、R2RML 源映射与适用的 SHACL 护栏；
     - **实时数据与时序微折线图（Sparkline）**：随一周时间轴拖动或执行动作实时刷新；
     - **双向 `[[WikiLinks]]` 跳转与历史栈**：点击关联或反向引用链接即可跳转目标实体 Wiki、同步飞行聚焦 3D 视角并支持前进/后退；
     - **操作笔记与不可篡改审计追溯**：自动追加已提交、被拦截回滚及演进操作笔记，并可展开 SQL 与 SHA-256 hash 证明。

3. **统一本体工具注册表、护栏审批门与双模式智能体（内置剧本 + BYOK）**
   - **4 套零密钥内置剧本（Playbooks）**：
     1. 晚高峰医院周边信号配时优化 (`adjust_signal_timing`)
     2. 主干道拥堵急救绿色通道绕行 (`activate_emergency_corridor`)
     3. 暴雨积水应急启泵排涝 (`dispatch_drainage_pump` / `v1.1 dispatch_flood_sensor_pump`)
     4. SHACL 约束校验负例 (`close_road_corridor` 封闭医院唯一急救生命线 `edge:14` → 触发 `HospitalLifelineAccessShape` SHACL 拦截，事务完整回滚、业务表零修改，并在新事务中写入 `rejected` PROV-O 审计与 Wiki 警告)
   - **BYOK（Bring Your Own Key）OpenAI 兼容接口安全保障**：
     - API Key **仅保存在页面内存中**（绝不写入 `localStorage` / `sessionStorage`，不记录日志）；仅可持久化 `baseUrl` 与 `model`；
     - HTTPS 页面仅接入 HTTPS 接口。HTTP 预览页还允许环回和私有 IPv4 地址。请求使用 `redirect: 'error'`、限制最多 6 轮工具调用与超时；
     - 模型回复只通过 DOM 节点和文本渲染 Markdown。对象引用按当前可见范围解析，HTML 和外部链接只显示为普通文字；模型仅能读取 Wiki / 时序 / 函数并**提出预演提案**，只有手动点击“执行”才会提交。

4. **单事务在线本体演进（`v1.0 ↔ v1.1`）**
   - 一键原子创建 `hydro_ext.flood_sensors` / `hydro_ext.flood_readings`（4 处内涝水位传感器 `city:FloodSensor`）、运行正/反双例 W3C SHACL 自检、写入 PROV-O 演进审计并热切换语义包；失败自动回滚并保持 `v1.0`；切回 `v1.0` 时保留 `hydro_ext` 数据与完整哈希链，仅按语义版本门控隐藏 `v1.1` 能力。

---

## 树木、照明和湖滨公园 / Urban landscape

在场景中点选一棵树，或在右侧搜索“树”“银杏”“公园”“湖”“路灯”。沿 Wiki 链接可以查看所属道路、公园、附近的温湿度传感器和气象站。拖动时间轴可观察树冠降温、降雨后土壤含水率与湖面水位的变化。路灯从 17:30 渐亮，22:00 起节能调光。

Select a tree or search for **tree**, **park**, **lake** or **lamp**. The same deterministic inventory feeds the instanced meshes and GIS tables. Environmental curves are illustrative estimates based on ten-minute weather observations. Nearby sensors report air humidity separately from estimated soil moisture. Lamp power and 3D lighting share the same daily schedule.

## 人员与客流记录 / People and visits

周一 08:30 搜索「中央大厦」，点击「星河科技」或「林晓」查看员工及门禁记录。搜索「拾光咖啡」，点击「客流计 S01」展开当日记录。一次进店计一次人次，重复到访保留独立编号。当天从 06:00 开始，区间含起点、不含当前时刻。员工在岗和顾客在店分别统计。聚合模式隐藏个人记录和人物搜索结果。

At 08:30 on Monday, search for **Central Tower** and follow **Starlight Tech** to **Lin Xiao**. Open **Shiguang Cafe** and **Footfall Counter S01** to inspect the 61 entries recorded since 06:00, including 52 in the last hour. Entries come from simulated visits in PGlite. Repeat visits count separately. Each has a timestamp, record ID and fictional person or guest pass. Aggregate mode hides personal links, individual logs and person search results.

## 根因分析 / Root Cause

打开「根因分析」，选择周一 18:15 急救拥堵、周二 17:00 涵洞积水、周六 14:00 传感器异常或周一 08:30 商户客流突增。右侧可以独立切换八个业务源与应急调度（`ops`）。断开「企业与门禁」后，离场证据与相关推演不再参与诊断。点击地图编号或对象名称查看百科。选择「转入处置」会按诊断时段预览方案，提交仍需 SHACL 校验和人工确认。

**Root Cause** and City Copilot use the same read-only `run_root_cause_analysis` tool. The café case looks back one hour from the selected minute. The other cases use the half-hour containing the selected time. After day hydration, one read-only PGlite transaction reads the version, revision and connected evidence. The SQL drawer keeps statements and parameters local. The model receives a summary with entity references.

- **ER delay** compares Starlight exits with the same duration two hours earlier. The simulated corridor has spare capacity of 0.2 exits per second of green per half-hour. Each comparison changes one input while keeping the other fixed. The dispatch target comes from the operational time series.
- **Flooding** uses indirect road depth in v1.0. In v1.1 the connected FS-01 gauge supplies the measurement, including prior pump mitigation. Unplugging IoT removes that evidence.
- **Sensor drift** compares E05 with WX01 and the median within 340 m. A deviation over 3.5 °C from both references with neighbors within 2 °C of WX01 suggests isolated drift. Co-movement suggests a regional event.
- **Footfall surge** compares S01 entries in consecutive hours with changes in member receipts over two half-hours. Monday at 08:30 shows 52 entries versus 9, including 28 in the last 30 minutes. Member receipts rose from 1 to 2. They cover a subset of visitors and are never added to entries. The counter view is the sole footfall input. One nearby office check-in suggests a possible commuter link but cannot establish the purpose of each visit.

Confidence measures evidence coverage on a fixed 100-point scale. Missing and inconclusive slots earn zero. Indirect flood depth earns 24 of 60 points, so full coverage rises from 64 to 100 on gauge activation. The score describes this simulation's evidence and does not estimate a real-world probability.

Run `npm run verify:browser -- --city-rca-only` after `npm run build:site` to exercise both languages, source toggles, map overlays, approval handoff and an isolated mock model.

## 城市助手 / City Copilot

点击顶栏「城市助手」。不填密钥时，内置助手按常用意图调用城市工具。可问“交通拥堵情况”“林晓的一天”“星河科技在岗人数”“周二 17:00”，也可输入融合查询编号、对象编号或只读 SQL。点击时间回到相应时刻，点击对象打开百科。清空对话会取消待审批的聊天方案，不会删除已提交的审计记录。

随时展开「示例问题」即可查看并运行示例，无需清空对话。选择「内置示例」会在浏览器中运行问题，不调用外接服务。「外接模型」可一键恢复本页的连接，内置示例的问答不会加入模型的对话历史。

在「模型接口」中填写兼容 OpenAI 工具调用的地址、模型和密钥。保存只记住地址和模型。清空对话、切换模式和关闭面板均会保留本页密钥。刷新页面后需重新输入密钥。编辑其他服务地址时不会带入旧密钥；在「模型接口」中确认「清除密钥与配置」可删除密钥及已保存的地址和模型。外接服务会收到对话和工具返回的模拟数据，请选择可信服务。HTTPS 页面要求 HTTPS 接口。HTTP 预览页还支持本机与私有 IPv4 网关。服务需允许浏览器跨域访问。聚合模式不提供个人行程，切换隐私模式会清空对话。

Open **City Copilot** in the header. The built-in assistant uses deterministic intent matching and the same live tools as a connected model. Try **Trace Lin Xiao’s day**, **Tuesday 17:00**, **queues**, **open building:10** or a SQL query. Select a timestamp to move the clock or an entity to open its Wiki. A proposal requires explicit approval. Clearing the chat discards pending chat proposals and keeps committed audit history.

Open **Examples** at any point to run a prompt in the selected mode. **Built-in** runs locally and keeps its messages out of external model history. **External API** resumes the configured provider in one click.

Use **Model API** for OpenAI-compatible tool calling. Only the URL and model can be saved. Clearing the chat, closing the panel and switching modes keep the key in memory until reload. Editing another provider’s address leaves its key field empty. Confirm **Clear saved config** inside Model API to remove the key, URL and model. Choose a trusted provider because messages and simulated tool results are sent to it. Use HTTPS. An HTTP preview also allows loopback and private IPv4 gateways. The endpoint must support browser CORS. Switching privacy modes clears the conversation.

SQL runs in a read-only transaction under a restricted role with a 50-row limit. Use schema-qualified table names, a single SELECT or WITH … SELECT and common analytical functions. Comments, recursive queries, unapproved functions, personal tables in aggregate mode and raw action or audit payloads are excluded. Day-specific visit records are hydrated as you explore the timeline.

```sql
SELECT kind, count(*) AS buildings FROM gis.buildings GROUP BY kind ORDER BY buildings DESC
```

## 智能体与动作 / Agent

「运行」显示当前状态、影响推演和 SHACL 校验结果。前三个场景可以点「执行」，在回执里查看对象百科、审计记录或「撤回」。撤回会恢复这次操作改动的业务数据、时序读数和 3D 场景，并追加一条审计记录。第四个场景会自动阻止封路，「记录拦截」只记录拦截，医院通道保持开放。

选择其他场景或取消会丢弃待确认的提案。回执只能撤回最近一次仍生效、版本未变化的操作。技术证据、模型设置和工具清单默认收起。刷新页面会清空内存中的数据和审计记录。

Choose **Run** to inspect the incident, compare expected outcomes and review the safety check. In the first three scenarios, choose **Apply** to get a receipt with Wiki and audit links. **Undo** restores the affected rows, time series and 3D scene and appends a new audit record. The fourth scenario automatically prevents closure of the hospital’s only emergency route. **Log Block** records the rejection and leaves the road open.

Cancelling or switching scenarios discards pending proposals. Undo is available on the latest receipt while the version and revision are unchanged. Expand the evidence drawer for tool calls, SQL, SHACL and audit hashes. Model settings and the tool list open separately. Reloading clears the in-memory database and audit history.

## Quickstart & Testing

Run from repository root (`vkg-public-demos`):

```bash
npm install
npm run typecheck -w demos/city/web
npm run test -w demos/city/web
npm run build:site
npm run verify:browser -- --city-markdown-only --screenshots-dir .runtime/city-markdown
npm run verify:browser -- --city-copilot-only --screenshots-dir .runtime/city-copilot
npm run verify:browser -- --city-links-only --screenshots-dir .runtime/city-links
npm run verify:browser -- --city-nature-only --screenshots-dir .runtime/city-nature
npm run verify:browser -- --city-agent-only --screenshots-dir .runtime/city-agent
npm run dev -w demos/city/web       # http://127.0.0.1:19500
npm run build -w demos/city/web     # outputs demos/city/web/dist/ (base: './')
```

- **Bilingual UI (Zero-Reload In-Place Switching)**: Simplified Chinese (`zh-CN`) is default via unified `vkg-i18n`; click **`中文 · EN`** / **`EN · 中文`** in the top bar or timeline bar (or open with `?lang=zh` / `?lang=en`) to switch the entire DOM, Entity Wiki, Agent proposals, PROV-O audit view, and 3D scene labels live in place without reloading PGlite or resetting camera/tour state.
- **Session Scope**: PGlite runs in-memory (`memory://`) per page load (clean reset on reload without IndexedDB cross-tab lock contention).
- **3D Model Attribution**: See root [PROVENANCE.md](../../PROVENANCE.md) and [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) for full **Kenney CC0-1.0** asset checksums and WASM/RDF library notices.
