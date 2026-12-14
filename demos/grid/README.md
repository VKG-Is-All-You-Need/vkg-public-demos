# `demo-grid` — 智能配电网 VKG + 动态本体 3D 工业演示台

基于 **IEC 61970 / 61968 CIM** 子集本体、**IEEE 33 节点 (`case33bw`) 真实交流潮流仿真**、**Ontop 5.5.0 / 5.2.1** 虚拟知识图谱（VKG / OBDA）、**W3C SHACL** 事务内安全护栏（`failOnWarning: true`）、**PROV-O** SHA-256 审计哈希链与 **Three.js 3D 工程沙盘** 构建的智能配电网故障自愈与 V2G 动态并网演示系统。

> **默认运行模式（纯前端零后端静态版）**：前端默认采用 `BrowserDemoClient`（零 `/api/` 请求、零 Docker、零外网 CDN），在浏览器本地运行真实 **PostgreSQL (`@electric-sql/pglite@0.6.1` WASM)**、**纯 TS 极坐标交流牛顿-拉夫逊潮流求解器**（与 `pandapower 3.5.6` 23 组全工况 0 误差对标）、**Ontop 5.5.0 离线预编译 SQL 目录**、**`shacl-engine@0.1.5` 实时 SHACL 护栏**（直读仓库 `semantic/{v1.0,v1.1}/shapes.ttl`）与 **`@noble/hashes@2.4.0` 纯 JS SHA-256 PROV-O 审计链**（兼容非 HTTPS 局域网 IP 访问）。如需连接原 FastAPI/Docker 后端，可在构建/启动时设置环境变量 `VITE_RUNTIME_MODE=http`。

---

## 0. 纯前端零后端静态版架构与运行指南（默认模式）

### 0.1 浏览器本地核心模块（零后端依赖）
- **共享运行时（`packages/vkg-browser-runtime`）**：通过 npm workspace 依赖 `vkg-browser-runtime` 直接消费共享运行时（`pgRuntime.ts`、`shaclRuntime.ts`、`provChain.ts`、`semanticCatalog.ts`）。
- **3D 四层引擎（`packages/vkg-3d-layers`）**：通过 npm workspace 依赖 `vkg-3d-layers` 直接消费 3D VKG 四层引擎、导览状态机、聚光引导浮层与主题令牌样式。
- **浏览器极坐标交流潮流求解器（Newton-Raphson）**：[gridPowerFlow.ts](web/src/engine/gridPowerFlow.ts) 完整实现 IEEE 33 节点极坐标 AC 牛顿-拉夫逊 + BFS 连通分量孤岛检测，支持辐射状、单/多联络线闭环环网、多孤岛、有序切负荷与 V2G `sgen` 反向注入；与 `pandapower 3.5.6` 23 组全工况对标误差 `0.000e+0 pu` / `0.00000%`，单次平均耗时 `0.382 ms`。
- **预编译改写 + 本地多 Schema 实时查询（PGlite WASM）**：[compiledQueries.ts](web/src/engine/compiledQueries.ts) 固化原生 `ontop-5.5.0-cli` 产出的 `v1.0`/`v1.1` 全量原始 `ontopSql` 与 `iqPlan` 及 `ontology.ttl`/`mapping.ttl`/`shapes.ttl` SHA-256 摘要，由 [browserDemoClient.ts](web/src/engine/browserDemoClient.ts) 在浏览器内真实多 Schema PostgreSQL（`pms`、`scada`、`erp`、`audit`、`der`）上实时执行；自由 SPARQL 编辑仅限 `VITE_RUNTIME_MODE=http` 后端模式。
- **事务内严格 SHACL 护栏与本地可校验审计**：所有写动作均在 `pgRuntime.runTransaction()` 内执行 `validateShaclTurtle(..., { failOnWarning: true })`（同时拦停 `sh:Violation` 与 `sh:Warning`），违规当场 `tx.rollback()` 零写入；合规则同事务落库并追加 `@noble/hashes` SHA-256 PROV-O 哈希链，支持一键行版本核对撤回与保留审计链复位。

### 0.2 构建、单测与断后端静态托管
```bash
# 在仓库根目录安装一次依赖后，可独立验证或构建 grid
npm run typecheck -w demos/grid/web
npm run test -w demos/grid/web

# 生产构建（纯静态产物 dist/ ≈ 18 MB，相对路径 base: './'，0 外网 CDN）
npm run build -w demos/grid/web

# 断后端纯静态托管到 127.0.0.1:19100（无任何 /api 代理）
npm run preview -w demos/grid/web
```

---

## 1. 隔离端口与访问入口（可选 `VITE_RUNTIME_MODE=http` 后端模式）

本 Demo 完全收敛于 `demos/grid/` 目录，使用独立 Compose 项目 `vkg-demo-grid`、独立 Docker 网络 `vkg-demo-grid-net` 与数据卷 `vkg_demo_grid_pgdata`，不干扰宿主机任何其他容器或端口：

| 服务组件 | 绑定地址与端口 | 说明 |
| :--- | :--- | :--- |
| **Web 3D 前端 (Vite + React + Three.js)** | `0.0.0.0:19100` | 本机访问 `http://127.0.0.1:19100`；仅 `VITE_RUNTIME_MODE=http` 时 `/api` 反向代理至后端 |
| **FastAPI 后端 (Kinetic + VKG + 仿真)** | `0.0.0.0:19101` | OpenAPI 文档 `http://127.0.0.1:19101/docs` |
| **Ontop 5.2.1 SPARQL Endpoint** | `127.0.0.1:19102` | 容器内 `8080`，开启 `ONTOP_DEV_MODE=true`，提供 `/sparql` 与 `/ontop/reformulate`，以只读角色 `ontop_ro` 连接数据库 |
| **PostgreSQL 16 (`postgres:16-alpine`)** | `127.0.0.1:19103` | 容器内 `5432`，数据库 `grid_vkg`；单一实例内划分多业务 Schema（页面诚实标注为「跨 Schema 虚拟查询」） |

---

## 2. 采用的 IEC CIM 标准子集与多 Schema 架构

### 2.1 多 Schema 业务孤岛设计

- **`pms`（配电资产与拓扑台账）**：`substations`、`buses`（33 母线 + 保电等级/重要客户 + 3D 坐标）、`lines`（37 条线路，含 5 条常开联络开关支路）。
- **`scada`（真实交流潮流遥测）**：`bus_telemetry`、`line_telemetry`、`grid_events`、`sim_state` —— 均由 `pandapower` 实时计算并落库。
- **`erp`（运维班组、备品与工单）**：`crews`（资质/在岗/空闲状态）、`spare_parts`（库存数量）、`work_orders`。
- **`audit`（PROV-O 存证与语义版本注册表）**：`prov_operations`（含确定性 `prev_hash` / `op_hash` SHA-256 哈希链与 `before_state_json`/`after_state_json` 行版本快照）、`semantic_version_state`。
- **`der`（第三幕在线演化新增分布式能源库）**：`der.v2g_charging_hubs`（光储充 V2G 充电站，挂接指定配电母线、SOC 与反向放电能力）。

数据库严格执行最小权限隔离：Ontop 5.2.1 仅使用 `ontop_ro`（`SELECT` 只读且强制 `default_transaction_read_only = on`），FastAPI 事务写回使用 `app_rw`（DML），仅第三幕新建表 DDL 使用管理员连接；**所有容器均不挂载 `/var/run/docker.sock`**。

### 2.2 IEC 61970 / 61968 CIM 本体子集（纯 OWL 2 QL，零警告通过 `ontop validate`）

| 语义类 / 属性 | 对应标准 | 虚拟映射源表 (R2RML) |
| :--- | :--- | :--- |
| `cim:Substation` | IEC 61970 Core | `pms.substations` |
| `cim:ConnectivityNode` | IEC 61970 Topology | `pms.buses` + `scada.bus_telemetry`（同 IRI 虚拟融合） |
| `cim:ACLineSegment` | IEC 61970 Wires | `pms.lines` + `scada.line_telemetry`（同 IRI 虚拟融合） |
| `cim:Crew` / `cim:Work` / `grid:SparePart` | IEC 61968 Work & Assets | `erp.crews` / `erp.work_orders` / `erp.spare_parts` |
| `prov:Activity` / `prov:Agent` / `prov:Entity` | W3C PROV-O | `audit.prov_operations` |
| `cim:V2GChargingHub`（**v1.1 演化新增**） | IEC 61970 DER 扩展 | `der.v2g_charging_hubs`（经 `information_schema` 动态发现） |

---

## 3. 物理潮流底座与配电网仿真假设 (`pandapower`)

1. **基准网络**：真实调用官方 Python 包 **`pandapower.networks.case33bw()`**（Baran & Wu 1989 IEEE 33 节点 12.66 kV 辐射状配电网基准，含 33 座母线、32 条常闭支路与 5 条常开联络开关支路），使用 `pp.runpp(net, numba=False)` 求解交流潮流。
2. **调压与载流标定假设**（由于标准 MATPOWER `case33bw` 默认无热稳定限值 `max_i_ka = 99999` 且首端电压 `1.00 p.u.`）：
   - 变电站 10/12.66 kV 母线逆调压设定：`ext_grid.vm_pu = 1.035 p.u.`，使 1.0× 稳态下全网电压位于 `0.9515 – 1.0350 p.u.`、最大线路负载率 `56.23%`。
   - 分级电缆载流额定值（XLPE 截面标定）：主干首端 `L00–L01` 设定 `0.360 kA`；主干中段 `L02–L04` 设定 `0.260 kA`；南区支线 `L24–L28` 设定 `0.115 kA`；一般支线与主力联络线 `L32/L33/L34/L36` 设定 `0.140–0.145 kA`；末端弱联络 `L35 (B17-B32)` 设定 `0.095 kA`；其余末端支线 `0.105 kA`。
3. **关键负荷与保电等级假设**：
   - **一级关键负荷（Tier-1，SHACL 严禁切负荷，电压护栏 ≥ 0.93 p.u.）**：`B08` 市第一人民医院（三甲）、`B11` 轨道交通 2 号线牵引站、`B20` 区域智算数据中心、`B23` 精密芯片制造园、`B29` 滨江金融清算中心。
   - **可中断三级负荷（Tier-3）**：`B24` 大型冷链物流港（可切 `0.45 MW`）、`B31` 新能源装备制造厂（可切 `0.22 MW`）、`B30` 南区万象商业综合体（可切 `0.14 MW`）等。
   - **V2G 光储充站点（第三幕注入）**：`HUB-HOSP-01`（挂接 `B08` 医院，SOC `78%`，可反向放电 `0.40 MW`）、`HUB-SOFT-02`（挂接 `B14` 软件园，SOC `64%`，`0.30 MW`）、`HUB-SOUTH-03`（挂接 `B30`，低电量 SOC `14% < 20%`，用于验证 v1.1 SHACL 防过放护栏）。

---

## 4. 三幕交互演示剧本

### 第一幕：VKG 跨 Schema 虚拟查询与四层架构透视
1. 点击顶部 **「注入真实潮流故障」**（默认：`夏季高峰负荷 1.45× + 主干线 L06 (B06-B07) 故障跳闸`），观察 3D 沙盘上 `L06` 红色故障信标闪烁、下游 `B07–B17`（含三甲医院 `B08` 与轨交站 `B11`）进入失电红警。
2. 点击 3D 舞台左上角 **「VKG 四层展开」**，底层物理配电网平滑压平（`1.0 → 0.3`）并展开 **数据源 (PostgreSQL 多 Schema 叠盘柱体) → R2RML 映射门 → 虚拟知识图谱（白色跨源融合环 + 拱形关系曲线 + 240 粒子回流） → 本体 (IEC CIM 两行父类/子类推理)** 原生四层立体结构。
3. 在 **「VKG 查询与 SQL 改写透视」** 面板依次执行预置查询（如 `Q1 过载/跳闸线路与下游一级负荷追踪`、`Q2 可用联络开关与 ERP 班组/备件联合核查`），实时对比 SPARQL 与 Ontop 5.2.1 改写的跨 Schema SQL，并在 3D 分层视图顶部观察 **4 阶段查询时间轴**（`1 本体推理 → 2 映射改写 → 3 跨 Schema SQL → 4 返回结果`）与实时粒子回流；点击源柱、层角标或本体类可查看对应 Schema 与映射详情，点击物理资产可拉出完整四层对应链。

### 第二幕：Kinetic 动态本体、SHACL 护栏拦截与 PROV-O 一键撤回
1. 切换至 **「Kinetic Action 与 SHACL 护栏」**（并切回物理配网视图 `mix=0`）。
2. 点击 **「违规尝试：激进合环 TIE-35 (B17-B32)」** → 后端在单一 `psycopg` 事务中锁定行并调用 `pandapower` 预演，实测南区支线 `L24` 负载率飙升至 **`155.44%` (> 85%)** 且医院母线电压跌至 **`0.7701 p.u.` (< 0.93)** → `pyshacl` 触发 2 条 `sh:Violation`，**事务立即回滚、数据库零写入**！
3. 点击 **「合规转供：合环 TIE-32 (B20-B07)」** → `pandapower` 预演最大负载 **`82.45%` ≤ 85%**、医院电压 **`0.9653 p.u.` ≥ 0.93**、失电母线清零 → SHACL 全量通过，原子提交写回并追加 SHA-256 哈希链 PROV-O 存证，3D 沙盘实时恢复全网供电！
4. 打开右上角 **「PROV-O 审计」** 抽屉，查验 SHA-256 哈希链 `VERIFIED`，点击 **「核对行版本并一键撤回」** 恢复转供前状态并追加撤回溯源记录。

### 第三幕：V2G 光储充在线本体演化 (`v1.0 → v1.1 → 回退 v1.0`)
1. 切换至 **「在线本体演化 (v1.0 ↔ v1.1 Diff 与热切)」** 面板。
2. 依次点击：
   - **步骤 1**：真实在 PostgreSQL 创建 `der.v2g_charging_hubs` 并写入 3 座 V2G 站点；
   - **步骤 2**：实查 `information_schema.tables/columns`，基于 `semantic/templates/` 生成不可变候选包 `semantic/v1.1/` 并审阅 `ontology.ttl` / `mapping.ttl` / `shapes.ttl` 统一 Diff；
   - **步骤 3**：执行 `ontop/ontop:5.2.1 ontop validate` + `pyshacl` 双样例门禁校验；
   - **步骤 4**：点击 **「审批热切 v1.1」**，仅重建 `vkg-demo-grid-ontop` 容器挂载 `semantic/v1.1:ro`（PostgreSQL 容器与数据卷零重启）。
3. 3D 沙盘立即点亮绿色 V2G 光储充节点！点击 **「立即在 VKG 查询台查出 V2G 实体」** 执行 `Q5`，实测改写 SQL 跨 `der × pms × scada` 查出 3 座 V2G 站；在 Action 面板实测 `HUB-SOUTH-03` (SOC 14%) 被 v1.1 SHACL 拦截、`HUB-HOSP-01` (SOC 78%) 反向放电成功抬升医院母线电压。
4. 可随时点击 **「切回 v1.0」** 安全回退至 `v1.0` 不可变版本目录。

---

## 5. 一键启停与自动化验收命令

所有命令在 `demos/grid/` 目录执行：

```bash
cd demos/grid

# 1. 一键启动全栈（自动缓存 postgresql-42.7.5.jar、起 postgres+ontop、注入 case33bw 数据、起 FastAPI 19101 与 Web 19100）
uv run python cli.py up --with-app

# 2. 查看全组件健康状态与当前激活语义版本
uv run python cli.py status

# 3. 故障注入 / 重置基准数据
uv run python cli.py inject --scenario summer_peak_l6_trip
uv run python cli.py seed

# 4. 语义版本受控热切与回退（同时支持 `evolve apply` / `evolve rollback`）
uv run python cli.py evolve-apply --version v1.1
uv run python cli.py evolve-rollback --version v1.0

# 5. 运行完整 6 项端到端自动化验收（VKG SQL 改写 + SHACL 拦截 + 提交/撤回/哈希链 + v1.1 在线演化/回退 + 连续两次 POST /api/demo/reset 保留审计链 + Web 构建与 HTTP 检查）
uv run python cli.py verify

# 6. 一键停止（加 --volumes 可清理数据卷）
uv run python cli.py down
```

---

## 6. 交互式导览体验：4 套导览剧本、聚光引导/自动演播、5 环数据飞轮与 3D 权威状态同步

- **共享 3D 四层引擎（`packages/vkg-3d-layers`）**：源自 `VKG-Is-All-You-Need` (`vkg-is-all-you-need.github.io @ 9b4614b`)，经 npm workspace 包 `vkg-3d-layers` 直接导入复用（锁定 `"three": "0.186.1"`、`"@types/three": "0.186.0"`），业务交互逻辑全部收敛在薄适配器内。
- **聚光引导浮层、一键自动模拟演播与统一单飞动作锁**：
  - [VkgTourCard.tsx](web/src/components/VkgTourCard.tsx) 挂载独立 DOM 聚光引导浮层 `createTourGuideOverlay()`，在右侧抽屉按钮（`data-tour-target="action-tie32"` / `action-tie35` / `audit-rollback` / `evolve-apply-v11"`）上实时渲染脉冲高亮环、自动避边提示气泡与贝塞尔虚线引导箭头；顶部提供 `🎬 自动模拟` / `👆 手动引导` 切换胶囊（默认手动引导）与卡片内快捷主操作按钮 `.tour-cta`，深色/浅色双主题按钮高对比度清晰可读。
  - [VkgFlywheelCard.tsx](web/src/components/VkgFlywheelCard.tsx) 同步 `viewBox="-22 -8 244 202"` 与单行标题，桌面端与窄屏下 5 环中文标签完整无裁切。
  - 右侧原有业务按钮、卡片 `.tour-cta` 与 `autoDemo` 自动演播全部复用 [App.tsx](web/src/App.tsx) 内同一业务执行函数与共享严格单飞锁：手动点击右侧高亮按钮与导览卡片状态同步收敛；自动模拟模式仅播虚拟光标点击波纹动画，由统一入口调一次真实 API 并待 3D 新快照渲染完成后再进入 `postActionHoldMs` 停留推进；若切步或按 `Esc` 时有服务端写回在途，锁保持至请求结算并按权威后端快照对账刷新页面与 3D 状态。
- **3D 权威快照独立同步机制（`publishGridSnapshot()`）**：[App.tsx](web/src/App.tsx) 将拉取权威 `/api/grid/state` 并直推 [gridScene.ts](web/src/three/gridScene.ts) `updateSnapshot(snapshot)` 独立为唯一核心发布通道，故障注入、合环/切负荷/派单/V2G 写回、一键撤回、在线演化与演练复位全部优先经此同步 3D（母线状态色、线路负载色、`TIE-32 常开联络` ↔ `已合环转供` 实/虚线、以及 `T1-B08 市第一人民医院` 红警 `失电 OUTAGE` ↔ 绿色 `正常供电 0.9x pu` 动态引脚零残留）；`health`、`audit`、`evolution` 等旁路数据通过独立 `Promise.allSettled` 异步刷新，绝不阻塞或打断 3D 场景更新。
- **保留审计链的幂等复位接口（`POST /api/demo/reset`）**：支持可选参数 `{"target_version": "v1.0"}`，由进程内可重入并发守卫 `ONTOLOGY_SWITCH_LOCK` 防止并发切版交叉重建 Ontop；仅复位配电网负荷/潮流/开关/工单至健康基态，**永久保留 `audit.prov_operations` 与 PROV-O SHA-256 哈希链**，重复调用幂等安全并实时校验 Ontop 查询可用。
- **去黑话双层信息架构**：顶栏采用业务标题「智能配电网 · 动态本体 AI 指挥台」与 3 个核心业务 KPI（`受威胁关键负荷` / `主干最高负载率` / `本体版本`），右侧单抽屉提供 `业务洞察` / `AI 处置与红线` / `操作追溯` / `动态扩展` 四个大白话 Tab，3D 四层角标直译为 `业务规则与概念` / `虚拟业务一张图` / `跨系统语义翻译` / `原有业务系统 · 数据不搬家`；底层真实 SPARQL→SQL 改写、PySHACL 校验报告、PROV-O SHA-256 哈希链与元数据/本体 Diff 完整保留在各 Tab 默认收起的 **「查看底层技术证据」** 折叠块中。
- **5 环数据飞轮 + 4 套交互式导览剧本**：通过 [VkgFlywheelCard.tsx](web/src/components/VkgFlywheelCard.tsx)、[VkgTourCard.tsx](web/src/components/VkgTourCard.tsx) 与 [vkgAdapter.ts](web/src/vkgAdapter.ts)（独立首访键 `vkg-exec-tour-seen-grid`，严格透传 `AbortSignal` 防异步竞态）内置 4 套业务剧本：
  1. **数据飞轮与 AI 应急闭环**（推荐 · 6 步）：真实复位+故障触发 → 零搬家跨库排查 → 真实试探 TIE-35 触发红线拦截 → 聚光引导/自动模拟批准 TIE-32 复电 → 聚光引导/自动模拟一键撤回验证 → 飞轮闭环总结；
  2. **新业务 10 秒热接入（V2G 充电站）**（动态本体 · 4 步）：痛点对比 → 自动注入/发现/门禁预检 → 聚光引导/自动模拟一键热切 `v1.1`（诚实显示“原业务库继续服务，查询层正在切换”与实测秒数）→ 实查 3 座 V2G 站点；
  3. **为什么敢把控制权交给 AI**（安全兜底 · 4 步）：红线专题——聚光引导/自动模拟现场真实对比 TIE-35 危险拦截、TIE-32 合规复电与事后一键撤回；
  4. **零搬家全局指挥**（商业价值 · 5 步）：纯大白话逐层解构四层架构的商业降本增效价值。
