# `demo-netops` — 智算中心 / 通信网络 AIOps VKG + 动态本体 3D 工业 Demo

> 基于 **NORIA-O**（Orange 开源工业网络运维本体）+ **OpenTelemetry** + **PROV-O** + **Ontop VKG** + **W3C SHACL** + **Three.js** 构建的智算中心 / 通信网络自愈虚拟知识图谱（VKG）与动态本体在线演化演示系统。
>
> **默认运行形态：纯前端零后端静态版（Browser-Native VKG）** — 零后端、零 Docker、零 `/api/` 网络请求、零外网 CDN，静态 HTTP（含非 HTTPS 局域网 IP）直接打开即可在浏览器内完整跑通多 Schema 实时 SQL 查询、SHACL 事务拦截回滚、三步合规自愈、PROV-O 一键撤回、毫秒级 `v1.0 → v1.1` 动态本体热演化与全部 4 套交互式导览剧本；原有 `backend/` + `compose.yaml` 保持原样不动，作为可选 `VITE_RUNTIME_MODE=http` 后端对照模式保留。

---

## 1. 运行模式与访问入口

### 1.1 默认模式：纯前端零后端静态版（推荐）

默认构建（`VITE_RUNTIME_MODE` 未设置或非 `http`）通过 npm workspace 共享包 `vkg-browser-runtime` 在浏览器内运行全套 VKG 引擎：

- **多 Schema 内存 PostgreSQL**：`@electric-sql/pglite@0.6.1`（WASM + `.data` 同源打包在 `dist/assets/`），建表直接派生自 `db/init.sql?raw`，内置 `cmdb` / `telemetry` / `itsm` / `audit` 以及演化新增 `ai_fabric`。
- **查询引擎（诚实口径）**：**「预编译改写 + 本地多 Schema 实时查询（PGlite WASM）」** — 离线捕获自真实 Ontop 5.2.1 `/ontop/reformulate`（并经原生 Ontop 5.5.0 `validate` / `query` 交叉验证）的原生多 Schema SQL，直接实时查询活 PGlite 数据库；展示完整原 SPARQL、Ontop SQL 与 IQ 计划。
- **安全红线护栏**：`shacl-engine@0.1.5` 在 PGlite 单事务内直接解析 `semantic/{v1.0,v1.1}/shapes.ttl?raw` 校验拟变更状态，触发 `sh:Violation` 立即 `tx.rollback()`（业务表零修改）。
- **防篡改审计链（诚实口径）**：**「本地可校验审计（SHA-256 PROV-O）」** — `@noble/hashes@2.4.0` 纯 JS SHA-256（兼容非 HTTPS 局域网 HTTP），与业务变更在同一事务原子提交，支持一键撤回与保留审计复位。
- **毫秒级动态本体演化 (`v1.0 → v1.1`)**：真实在 PGlite 事务中创建 `ai_fabric.rdma_gpu_slices` → 调用 `pg.introspectSchema('ai_fabric')` 实时探测 `information_schema` → 执行 `runShaclSelfTest` 零丢包正反例双重校验 → 原子热切 `v1.1` 语义目录（全程 `< 300ms`）。

```bash
# 在仓库根目录安装一次依赖后，可独立验证与构建 netops
npm run typecheck -w demos/netops/web
npm run test -w demos/netops/web

# 构建纯静态产物（base: './'，支持任意子路径静态托管，无外网 CDN、无 /api 请求）
npm run build -w demos/netops/web

# 纯静态托管（无任何 /api 反向代理）：http://127.0.0.1:19200
npm run preview -w demos/netops/web
```

### 1.2 可选对照模式：`VITE_RUNTIME_MODE=http`（原后端 + Docker Compose）

原有 `demos/netops/backend/` 与 `demos/netops/compose.yaml` 保持原样不动。如需切换至后端 FastAPI + Ontop 容器对照模式，可设置 `VITE_RUNTIME_MODE=http` 启动前端开发/预览服务（此时 Vite 自动启用 `/api → http://127.0.0.1:19201` 代理并开启自定义 SPARQL 编辑）：

```bash
cd demos/netops/web
VITE_RUNTIME_MODE=http npm run dev
```

隔离端口一览（本 Demo 所有代码、配置、语义资产与文档严格收敛在 `demos/netops/` 内，Compose 项目名 `vkg-demo-netops`）：

| 服务组件 | 监听地址与端口 | 说明 |
| --- | --- | --- |
| **Web 控制台 (纯静态 `dist/` / Vite)** | `http://0.0.0.0:19200` | 本机访问：`http://127.0.0.1:19200`（默认纯静态零 `/api` 代理；仅 `VITE_RUNTIME_MODE=http` 时代理 `/api → 19201`） |
| **FastAPI 后端（可选对照）** | `http://0.0.0.0:19201` | 仅 `VITE_RUNTIME_MODE=http` 模式使用 |
| **Ontop 5.2.1 SPARQL Endpoint（可选对照）** | `http://127.0.0.1:19202` | 仅 `VITE_RUNTIME_MODE=http` 模式及离线 SQL 预编译校验使用 |
| **PostgreSQL 16（可选对照）** | `http://127.0.0.1:19203` | 仅 `VITE_RUNTIME_MODE=http` 模式及离线对照测试使用 |

---

## 2. NORIA-O 标准子集与多 Schema 孤岛设计

> **诚实架构声明**：本 Demo 在单一 PostgreSQL 16 实例上通过多 Schema 模拟企业 CMDB / Telemetry / ITSM / Audit 异构数据孤岛，前端统一明确标注为**「跨 Schema 虚拟查询」**。

### 2.1 采用的 NORIA-O 四维本体子集

| NORIA-O 维度 | 对应 PostgreSQL Schema | 核心本体类 | 关键关系与属性 |
| --- | --- | --- | --- |
| **Structural（结构层）** | `cmdb` | `noria:Resource`, `noria:NetworkInterface`, `noria:NetworkLink` | `noria:networkInterfaceOf`, `noria:networkLinkTerminationResourceOrigin/Destination`, `noria:resourceHostName`, `noria:resourceOperationalState` |
| **Functional（功能层）** | `cmdb` (+ 演化 `ai_fabric`) | `noria:Application`, `netops:ApplicationLinkDependency`, **`noria:RdmaGpuSlice` (v1.1)** | `netops:slaTier`, `netops:minActiveUplinks`, `netops:dependsOnLink`, `netops:attachedLeafDevice`, `netops:ecnDropThresholdPct` |
| **Dynamic（动态层）** | `telemetry` | `noria:EventRecord` | `noria:logOriginatingManagedObject`, `noria:alarmSeverity`, `netops:isRootCause`, `netops:rootCauseLink`, `otel:opticalRxDbm`, `otel:packetLossPct`, `otel:latencyMs`, `otel:utilizationPct`, `otel:traceId` |
| **Procedural（流程层）** | `itsm` + `audit` | `noria:ChangeRequest`, `noria:TroubleTicket`, `netops:SreTeam`, `prov:Activity` | `noria:changeRequestImpactResource`, `noria:troubleTicketRelatedService`, `noria:troubleTicketTrigger`, `prov:wasDerivedFrom`, `netops:prevHash`, `netops:opHash` |

### 2.2 OpenTelemetry 与确定性种子仿真假设

- **固定随机种子**：`SIMULATION_SEED = 20260412`（故障注入派生种子 `20260412 + 101`），保证每次重置与故障注入 100% 可复现。
- **Clos 网络拓扑假设**：
  - 2 台核心边界网关（`GW-CORE-01/02`）、2 台 400G Spine 核心交换机（`SPINE-01/02`）、4 台 400G Leaf 汇聚交换机（`LEAF-01..04`）、4 台业务计算节点（`K8S-NODE-01..04`）、15 条全互联 400G/100G 光链路。
  - 4 个核心业务 SLA 切片：`APP-PAY-GW`（Tier-1 核心支付网关，P99 ≤ 15ms）、`APP-LLM-INF`（Tier-1 在线大模型推理，P99 ≤ 25ms）、`APP-TELCO-5G`（Tier-1 5G 核心网 UPF）、`APP-OBS-LAKE`（Tier-2 遥测数据湖）。
  - 区域变更窗口假设：`Zone-A` 处于工作日高峰变更冻结（`CHANGE_FREEZE`），仅当存在未关闭的 P1 故障工单时允许应急自愈动作通过 `ChangeFreezeGuardShape`。
- **级联故障假设**：`LNK-SP1-LF1` 为 `APP-PAY-GW` 唯一活跃上联，故障注入模拟近期变更 `CHG-2026-0412`（光模块 FEC 参数与 BGP MED 误调优）导致光功率从 `-3.1 dBm` 跌至 `-16.8 dBm`、丢包率飙升至 `14.6%`、P99 时延飙升至 `188.4 ms`，瞬间向 `telemetry.event_records` 写入 24 条带 OTel Trace ID 的级联告警，并触发 P1 工单 `INC-2026-8801`。
- **备用链路容量对比假设**：
  - 健康低载备用链 `LNK-SP2-LF1`（基线 `18.3%`，切流后预计 `61.5% <= 85%`，光功率 `-2.9 dBm`）→ 合规通过 SHACL。
  - 高载备用链 `LNK-SP2-LF2`（基线 `58.6%`，切流后预计 `101.8% > 85%`）→ 触发 `BackupCapacityThresholdShape` Violation 并严格回滚。

---

## 3. 交互式 4 套导览剧本、5 环数据飞轮与三幕演练

控制台采用**业务与技术双层透视设计**（默认业务结论 + 默认折叠的底层技术证据 `SPARQL→SQL / SHACL / PROV-O`）：全视口 3D 舞台（桌面端主视野 ≥ 72%）+ 单行紧凑顶栏（`智算与通信网络 · 动态本体 AI 运维台`、3 个核心业务 KPI 胶囊、**「导览剧本 (4)」**、`3D 机房 / 架构分层`、**「复位演练」** `POST /api/demo/reset`）+ 左下角 **5 环「数据飞轮 · 业务闭环」**浮卡（`viewBox="-22 -8 244 202"` 桌面与窄屏零裁切，`感知触发 → 语义认知 → 红线决策 → 受控执行 → 数据反哺`）+ 右侧单一可折叠 4 标签抽屉（**`业务洞察`** / **`AI 处置与红线`** / **`操作追溯`** / **`动态扩展`**）。

内置 **4 套聚光引导 + 一键自动演播导览剧本**（独立首访键 `vkg-exec-tour-seen-netops`，顶部提供 **`👆 手动引导`（默认） / `🎬 自动模拟`** 切换胶囊与卡片快捷主操作按钮 `.tour-cta`；所有交互步绑定固定 `data-tour-target` 聚光高亮环、贝塞尔虚线箭头、虚拟点击光标与扩散波纹，并与右侧业务按钮共用严格**单飞动作锁**防重叠写两次；切步或 `Esc` 自动按权威快照对账并恢复视图与抽屉状态）：
1. **数据飞轮与 AI 自愈闭环（默认首播 · 推荐，6 步）**：复位并触发真实 24 条告警风暴唤醒 Agent → 跨 3 库 1 秒定根因 → 聚光引导/自动演播实测安全红线拦截冒险断链（零业务中断）→ 一键合规 1→2→3 自愈（3D 告警红灯秒转青绿）→ 操作追溯一键撤回 → 闭环完成（数据飞轮 +1 轮）。
2. **新业务 10 秒热接入：智算 RDMA 集群（动态本体，4 步）**：聚焦东侧智算区 → 实时接入 `ai_fabric.rdma_gpu_slices` 并自动发现字段与校验红线 → 聚光引导/自动演播批准热切 `v1.1`（诚实提示「原业务库继续服务，查询层正在切换…」并显示实测秒数，3D 实时浮现紫色数据源柱体与东侧 512×H200 机柜阵列）→ 聚光实跑 512×H200 零丢包跨库联合查询。
3. **为什么敢把变更权限交给 AI（安全兜底，4 步）**：聚光实测拦截单点中断与 `101.8%` 过载切流两道红线 → 一键合规自愈放行 → 全程防篡改留痕与一键撤回。
4. **零搬家全局指挥：四层直观解构（商业价值，5 步）**：纯大白话逐层特写「原有运维系统 → 跨系统语义翻译 → 虚拟业务一张图 → 业务规则与概念」，并在第 4 层聚光实跑跨库业务影响面联查。

> **权威快照实时同步与旁路解耦**：前端将拉取权威拓扑/告警/演化快照并同步刷新 3D 场景（光纤颜色、安全接管绿流、告警波纹、动态 Pin 标签与 RDMA GPU 机柜阵列）的路径从审计/演化/预设等旁路刷新中彻底解耦（旁路统一通过 `Promise.allSettled` 异步刷新），且按单调序号防旧回执覆盖，确保所有动作（故障注入、红线拦截、合规自愈、一键撤回、`v1.1` 热切、复位演练）及 `autoDemo` 在真实回执与 3D 新快照生效后再计时前进。
> **复位演练接口（`POST /api/demo/reset`）**：仅复位 `cmdb` / `telemetry` / `itsm` 业务表并加进程内并发锁防交叉重建 Ontop，**完整保留 `audit` 记录与 PROV-O SHA-256 哈希链**，重复调用幂等安全（原有 `POST /api/scenario/seed` 仍保留供 `cli.py seed` / `verify` 全库重置使用）。

### 第一幕（Act 1）：告警风暴溯源 & 跨系统业务洞察
1. 在右侧抽屉「AI 处置与红线」点击**「注入告警风暴」**（或执行 `uv run python cli.py inject`），3D 机房 `LNK-SP1-LF1` 变为脉冲告警红，24 条级联告警爆发，核心支付与推理业务进入 `DEGRADED`。
2. 点击顶栏**「架构分层」**切换至原生四层 VKG 架构（`业务规则与概念` / `虚拟业务一张图` / `跨系统语义翻译` / `原有运维系统 · 数据不搬家`），底层机柜按 `VKG_FLAT_SCALE` 平滑压平，抽屉开合实时同步 `engine.setInsets(...)` 避让构图；点击任意 3D 资产、数据库柱体或规则节点弹出左上角轻巧可关闭浮卡。
3. 在右侧抽屉「业务洞察」点击一键业务提问，实时返回跨库结论并在 3D 舞台播放 4 阶段融合粒子流；展开**「查看底层技术证据」**可随时查看 Ontop 5.2.1 `/ontop/reformulate` 原生多 Schema SQL、IQ 计划与只读 SPARQL 编辑器。

### 第二幕（Act 2）：Kinetic 动态本体 — SHACL 护栏拦截 → 合规自愈 → PROV-O 一键撤回
1. **违规拦截演练**：在「Kinetic SHACL 护栏」标签尝试直接隔离 `LNK-SP1-LF1`（触发 `Tier1RedundancyShape` 单点中断护栏）或切流至过载备链 `LNK-SP2-LF2`（触发 `BackupCapacityThresholdShape` >85% 红线）——后端在 `psycopg` `SELECT ... FOR UPDATE` 单事务内执行 `pyshacl`，严格回滚事务并返回结构化违例报告，业务表零修改。
2. **合规三步自愈**：依次执行 `1. reroute_traffic_backup (LNK-SP1-LF1 → LNK-SP2-LF1)` → `2. isolate_network_link (LNK-SP1-LF1)` → `3. rollback_change_request (CHG-2026-0412)`，3D 青色光流平滑迁移至 `SPINE-02`，24 条告警全部收敛，P1 工单关闭，每步追加写入 SHA-256 哈希链。
3. **一键撤回**：打开**「PROV-O 审计抽屉」**，点击最近一条已提交记录的**「一键撤回 (Undo)」**，系统校验受影响行 `row_version` 一致性后恢复快照，并追加新的 `undo_operation` 溯源记录（历史哈希链永不被篡改）。

### 第三幕（Act 3）：动态本体在线演化（`v1.0 → v1.1 → v1.0`）
1. 在「在线本体演化」标签点击 **Step 1：接入新数据源**，在 PostgreSQL 中真实新建 `ai_fabric.rdma_gpu_slices`（3 个 H200 RDMA RoCEv2 智算训练切片）。
2. 点击 **Step 2：模式发现与生成 `v1.1`**，后端实查 `information_schema` → 基于 `semantic/templates/` 渲染不可变目录 `semantic/v1.1/`（新增 `noria:RdmaGpuSlice` 类、R2RML 映射与 `RdmaZeroDropGuardShape` 0.010% 零丢包 SHACL 护栏）→ 自动执行 Ontop 原生 `validate` 与 `pyshacl` 正反样例检验，并展示完整 Diff。
3. 点击 **Step 3：审批热切换至 `v1.1`**，仅重建 Ontop 容器挂载只读 `v1.1` 并通过有界 SPARQL + `/ontop/reformulate` 探针。3D 机房东侧浮现发光的 **智算 RDMA GPU 机柜阵列**，VKG 面板解锁 `[v1.1 演化] 智算 RDMA RoCEv2 GPU 训练切片` 跨 Schema 查询。
4. 点击 **Step 4：无损回滚至 `v1.0`**，可随时零停机安全切回 `v1.0`。

---

## 4. 一键启停与自动化验收命令

所有命令均在 `demos/netops/` 目录下通过 `uv` 执行：

```bash
cd demos/netops

# 一键启动全部服务（自动缓存 PostgreSQL JDBC 42.7.5、启动 postgres + ontop + FastAPI + Vite Web）
uv run python cli.py up

# 查看服务健康、端口、当前语义版本与数据计数
uv run python cli.py status

# 确定性重置基线数据 / 注入 Act 1 故障风暴
uv run python cli.py seed
uv run python cli.py inject

# 在线本体演化热切与回滚（也可在 Web UI 审批触发）
uv run python cli.py evolve apply --version v1.1
uv run python cli.py evolve rollback --version v1.0

# 运行全套 6 项端到端自动化验收（VKG SQL改写 / SHACL拦截回滚 / 合规自愈+PROV-O撤回 / v1.0↔v1.1演化 / 连续两次 POST /api/demo/reset 保留审计链 / 前后端健康）
uv run python cli.py verify

# 一键停止 Web、FastAPI 与 vkg-demo-netops 容器（加 --volumes 可清理独立 pgdata 卷）
uv run python cli.py down
```

---

## 5. 视觉与 3D 分层引擎底座及共享浏览器运行时致谢

- **3D 舞台与 VKG 四层引擎（`packages/vkg-3d-layers`）**：源自开源项目 `VKG-Is-All-You-Need`（`vkg-is-all-you-need.github.io`，commit **`9b4614b`**），通过 npm workspace 包 `vkg-3d-layers` 直接引用，锁定 `"three": "0.186.1"` 与 `"@types/three": "0.186.0"`。
- **共享浏览器 VKG 运行时（`packages/vkg-browser-runtime`）**：通过 npm workspace 包 `vkg-browser-runtime` 直接引用，锁定 `@electric-sql/pglite@0.6.1`、`shacl-engine@0.1.5`、`@noble/hashes@2.4.0`、`n3@2.13.12`、`@rdfjs/data-model@2.1.2`、`@rdfjs/dataset@2.0.3`。
- 本 Demo 通过薄业务适配层（`web/src/vkgAdapter.ts`、`web/src/engine/compiledQueries.ts`、`web/src/engine/browserClient.ts`、`web/src/api.ts`）将 NORIA-O 多 Schema 本体、Ontop 预编译 SQL 目录、SHACL 红线护栏、PROV-O 防篡改审计、毫秒级 `v1.0 ↔ v1.1` 动态演化与 4 套交互式导览剧本无缝运行在纯静态浏览器环境中。
