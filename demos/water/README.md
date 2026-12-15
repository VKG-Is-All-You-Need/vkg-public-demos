# 城市生命线智慧供水管网 · VKG + GeoSPARQL + 动态本体 3D Demo (`demo-water`)

默认以 **纯前端零后端静态版** 运行：基于共享浏览器运行时 **`packages/vkg-browser-runtime` + PGlite PostGIS 3.7 WASM + EPANET 2.2 WASM (`epanet-js`) + W3C SHACL (`shacl-engine`) + `@noble/hashes` SHA-256 PROV-O + Three.js**，开箱即在浏览器内完整跑通多 Schema 空间查询、水力仿真、SHACL 7 违例事务回滚、PROV-O 哈希链撤回与 `v1.0 → v1.1` 毫秒级动态本体演化（零 `/api/` 请求、零外网 CDN、支持任意子路径静态托管与非 HTTPS HTTP 访问）。

同时完整保留 **`VITE_RUNTIME_MODE=http`** 后端直连模式（`Ontop 5.2.1 + PostGIS 16 + WNTR + FastAPI + pySHACL`），按需切换。

### 0. 中英双语与零重载切换（`zh` 默认 / `en`）

- 界面默认使用简体中文（`<html lang="zh-CN">`），顶栏提供 **`中文 · EN`** 切换按钮，并在 URL 同步 `?lang=zh|en`（`history.replaceState`）与门户返回链接（`../?lang=...`）。
- 语言切换通过 `vkg-i18n` 在 React + Three.js + `vkg-3d-layers` 内 **原地实时生效（Zero Reload）**：不中断 PGlite PostGIS WASM / EPANET WASM 运行时、3D 相机视角、导览进度及 `autoAction` 状态；PROV-O 审计链中的签名载荷保持严格不可变，仅在界面层进行只读双语投影展示。

---

## 1. 运行模式、隔离边界与访问入口

本 Demo 所有代码、配置、语义版本、依赖锁与运行态文件（`.runtime/`）严格收敛在 `demos/water/` 内，与仓库其他场景彻底隔离：

### 1.1 默认模式：纯前端零后端静态版（`VITE_RUNTIME_MODE=browser`，默认）

| 组件 | 说明 |
| :--- | :--- |
| **静态站点托管** | 纯静态托管 `demos/water/web/dist/` 到 `http://127.0.0.1:19300/`（**无任何 `/api` 代理**，构建产物约 `37 MB`，含 `0` 个外网 CDN URL） |
| **浏览器 PostGIS 空间库** | `@electric-sql/pglite@0.6.1` + `@electric-sql/pglite-postgis@0.3.1`（PostGIS 3.7.0 WASM），加载完整 `gis` / `hydraulic` / `ops` / `audit` 多 Schema（SRID 4326 + 3857 + GIST 索引），5 条离线捕获的 Ontop SQL 原样 `executedSql === ontopSql` 实时执行 |
| **水力仿真引擎** | `epanet-js@0.9.0`（EPANET 2.2 WASM），直接通过 Vite `?raw` 加载官方 `Net1.inp` 执行压力驱动仿真（PDD），与 WNTR 1.5.0 节点水压误差 `<= 0.001 mH₂O` |
| **W3C SHACL 护栏** | `shacl-engine@0.1.5` + `n3@2.13.12` 直接加载原始 `demos/water/semantic/{v1.0,v1.1}/shapes.ttl`（Vite `?raw` 同源无漂移），在 PGlite 事务内原子校验，违例即真实 `tx.rollback()` 数据库零改动 |
| **本地可校验审计链** | `@noble/hashes@2.4.0` 纯 JS SHA-256（不依赖 `crypto.subtle`，非 HTTPS 局域网零报错），与业务写入同事务提交至 `audit.prov_operations` |
| **静态托管关键头配置** | `vite.config.ts` 内置 `rawGzipArchivePlugin` 中间件，确保 `assets/postgis.tar-*.gz` 以原始 `Content-Type: application/gzip` 返回且**绝不附带 `Content-Encoding: gzip`**，防止浏览器二次解压破坏 PGlite PostGIS 扩展包 |
| **共享运行时包** | 直接通过 npm workspace 依赖 `vkg-3d-layers` 与 `vkg-browser-runtime` 消费公共 3D 四层引擎及 PGlite / SHACL / PROV-O 运行时 |

> 提示：静态模式下首屏非阻塞进度条实时反馈 PostGIS 3.7 WASM + EPANET 2.2 WASM 冷启动进度；技术证据抽屉诚实标注 **「预编译改写 + 本地 PostGIS (PGlite WASM) 实时空间查询」**、**「EPANET 2.2 WASM 实时水力仿真」** 与 **「本地可校验审计（SHA-256 PROV-O）」**，自由 SPARQL 即席编辑区明确标注仅限 HTTP 后端模式。

### 1.2 可选模式：HTTP 全栈后端模式（`VITE_RUNTIME_MODE=http`）

| 组件 | 监听地址 / 容器 | 端口 | 角色 / 说明 |
| :--- | :--- | :--- | :--- |
| **Web 3D 前端 (Vite + React + Three.js)** | `0.0.0.0:19300` | `19300` | `VITE_RUNTIME_MODE=http npm run dev` 启动；Vite 代理 `/api` → `19301` |
| **FastAPI 动态本体后端** | `0.0.0.0:19301` | `19301` | `psycopg` (`app_rw`) 事务写回、WNTR 仿真、本地 `pyshacl`、PROV-O 审计、受控演化 |
| **Ontop 5.2.1 SPARQL Endpoint** | `vkg-demo-water-ontop` (`127.0.0.1:19302`) | `19302` | `ontop/ontop:5.2.1`，只读账号 `ontop_ro`，只读挂载 `/opt/ontop/input:ro` 与 JDBC |
| **PostGIS 16-3.5 空间数据库** | `vkg-demo-water-postgis` (`127.0.0.1:19303`) | `19303` | `postgis/postgis:16-3.5`，单一实例多 Schema 孤岛 |

- Compose Project Name：`vkg-demo-water`（独立网络 `vkg-demo-water-net`、独立数据卷 `vkg-demo-water_pgdata`）。
- 安全边界：**任何容器均不挂载 `/var/run/docker.sock`**；Ontop 仅持只读数据库账号 `ontop_ro` 且不参与写回事务校验。

---

## 2. 采用的标准本体子集与多 Schema 孤岛设计

### 2.1 标准本体子集（OWL 2 QL）

| 标准 | 前缀 / 命名空间 | 采用的核心类与属性 |
| :--- | :--- | :--- |
| **SAREF4WATR** | `s4watr:` (`https://saref.etsi.org/saref4watr/`) | `WaterInfrastructure`, `Pipe`, `Valve`, `Pump`, `WaterAsset`, `StormwaterDrain` (`v1.1` 动态演化新增) |
| **NGSI-LD** | `ngsi-ld:` (`https://uri.etsi.org/ngsi-ld/`) | `ngsi-ld:Entity` 空间实体对齐建模 |
| **OGC GeoSPARQL** | `geo:` / `geof:` / `uom:` | `geo:Feature`, `geo:Geometry`, `geo:hasGeometry`, `geo:asWKT`, `geo:wktLiteral`, `geof:distance`, `geof:sfIntersects`, `geof:sfWithin` |
| **W3C PROV-O** | `prov:` (`http://www.w3.org/ns/prov#`) | `prov:Activity` (`water:AuditOperation`), `prov:Agent` (`water:RepairCrew`), `prov:Entity` (`water:WorkOrder`) |
| **领域推理层次** | `water:` (`https://vkg.city/water#`) | `Hospital` / `FireHydrant` / `WaterPlant` `rdfs:subClassOf` `CriticalFacility` `rdfs:subClassOf` `SensitiveFacility` `rdfs:subClassOf` `geo:Feature` |

### 2.2 多 Schema 孤岛（跨 Schema 空间虚拟查询）

本 Demo 在单一 PostGIS 16 实例内按业务域划分多 Schema（前端明确标注为 **「跨 Schema 空间虚拟查询（单一 PostGIS 多 Schema）」**）：

- `gis`：`service_zones`（片区 `Polygon`）、`water_nodes`（节点/水库/水塔 `Point`）、`water_pipes`（供水管段 `LineString`）、`valves`（主干总阀/隔离阀/旁路阀 `Point`）、`pumps`（加压泵站 `Point`）、`sensitive_facilities`（医院/学校/消防栓/小区/水厂 `Point` + `Polygon` 轮廓与建筑高度）。
- `hydraulic`：`node_telemetry`（WNTR 节点水压 `mH2O`、水头、压降梯度与告警级别）、`pipe_telemetry`（流量、流速、水力坡降与低压风险标记）、`leak_events`（爆管漏损点 `Point` 与实时漏量 `L/s`）。
- `ops`：`repair_crews`（市政抢修车队空间坐标与空闲/派发状态）、`work_orders`（应急抢修工单）。
- `audit`：`prov_operations`（含 `prev_hash` / `op_hash` SHA-256 哈希链）、`semantic_state`（语义版本激活状态）、`evolution_proposals`（演化发现与审批记录）。
- `hydro`（第三幕在线演化动态建表）：`stormwater_drain_nodes`（暴雨内涝排水井空间 `Point` 与实时液位传感器）。

---

## 3. WNTR 真实水力仿真底座与空间坐标映射假设

1. **真实水力模型**：直接加载官方开源 `wntr` 内置的 EPANET 基准环状管网 **`Net1.inp`**（9 个配水节点、1 座原水库、1 座高位调蓄水塔、12 条管段、1 座主加压泵站），使用 `wntr.sim.EpanetSimulator` 以 **压力驱动需水模型（PDD：`demand_model = 'PDD'`, `required_pressure = 20.0 mH2O`, `minimum_pressure = 0.0 mH2O`）** 实时求解。
2. **运行态产物隔离**：所有 EPANET 临时/输出文件（`.inp` / `.rpt` / `.bin`）均指定写入 `demos/water/.runtime/sim/` 并在读取完成后即时清理，零污染仓库工作区。
3. **爆管与隔离阀物理建模**：
   - 在中环核心配水主干 `P-21` 上注入爆管时，通过 `wntr.morph.split_pipe` 将管段分裂为西段（由隔离阀 `V-ISO-21A` 控制）、东段（由隔离阀 `V-ISO-21B` 控制）及中心漏损节点 `LEAK_21`，配置孔口出流系数 `emitter_coefficient = 0.04`（稳态漏量约 `217.2 L/s`，引发周边最大 `38.2 mH2O` 压降）。
   - 关闭上游主干总阀 `V-TRUNK-111` + `V-TRUNK-112` 会迫使中南片区仅靠细管 `P-113` 绕流，EPANET 真实计算出市中心三甲医院水压骤降至 `0.66 mH2O`、消防栓降至 `0.95–6.50 mH2O`（跌破 `15.0 mH2O` 生命线红线）。
   - 精准关闭爆管两侧隔离阀 `V-ISO-21A` + `V-ISO-21B` 并联动西郊主泵 `PUMP-9` 增压至 `1.15x`，漏损归零 (`0.0 L/s`)，水流经南北环网自动再分配，所有医院与消防栓水压恢复至 `> 78.9 mH2O`。
4. **空间坐标映射假设**：
   - 将 `Net1.inp` 抽象平面坐标 `(x ∈ [10, 70], y ∈ [10, 90])` 线性映射至局部城市米制坐标系 `city_x = (x - 10) × 18 + 120`（`120–1200 m`）、`city_y = (y - 10) × 12 + 100`（`100–1060 m`）。
   - 采用华东城市中心参考点（`120.1500° E, 30.2500° N`）的局部切平面等距投影转换为真实 **WGS84（SRID 4326）** 几何（同步存储 `SRID 3857`），确保 PostGIS `ST_DistanceSphere` 返回的米制距离与 3D 舞台 1 单位 = 1 米完全一致。

---

## 4. 三幕交互演示剧本

### 第一幕：爆管空间透视与 GeoSPARQL → PostGIS 改写（`v1.0`）
1. 系统默认注入 `P-21` 爆管；切换 3D 舞台 **「地上地下一体 (`mix=0`) ↔ VKG 四层展开 (`mix=1`)」** 观察地表建筑、地下管网、告警车队与 Ontop 虚拟本体层的立体映射。
2. 依次运行预置查询 **Q1–Q4**，在右侧透视窗实时查看 SPARQL 原文与 Ontop `/ontop/reformulate` 改写出的 PostGIS 空间 SQL（高亮 `ST_DISTANCESPHERE`、`ST_INTERSECTS`、`ST_WITHIN`）：
   - **Q1**：爆管 500m 内受压降影响的医院/学校/消防栓（`geof:distance` → `ST_DISTANCESPHERE` + OWL 2 QL 子类推理）
   - **Q2**：爆管点 650m 内可用隔离阀门空间定位（`geof:distance` → `ST_DISTANCESPHERE`）
   - **Q3**：距离漏点最近的空闲抢修车队（`geof:distance` → `ST_DISTANCESPHERE`）
   - **Q4**：低压越限管段与敏感建筑片区空间叠加（`geof:sfIntersects` + `geof:sfWithin` → `ST_INTERSECTS` + `ST_WITHIN`）

### 第二幕：Kinetic 动态本体 · SHACL 保压护栏与 PROV-O 撤回
1. 点击 **「✕ 试执行粗暴关阀 (`V-TRUNK-111`, `V-TRUNK-112`)」**：后端在单一 `psycopg` (`app_rw`) 事务中 `SELECT ... FOR UPDATE` 锁行 → WNTR 预演 → 本地 `rdflib` + `pyshacl` 校验（不走 Ontop HTTP）→ 捕获医院/消防栓 `< 15 mH2O` 的 `sh:Violation` → 严格回滚事务，数据库零修改并返回结构化违例报告。
2. 点击 **「✓ 执行安全闭环方案（精准关闭 `V-ISO-21A/B` + 主泵 `1.15x` + 派最近车队 `CREW-01`）」**：全部关键节点水压恢复至 `> 78 mH2O`，SHACL 放行提交，写入 `audit.prov_operations` SHA-256 哈希链。
3. 切至 **「PROV-O 审计链与撤回」** 面板，验证 SHA-256 链完整性并点击 **「↶ 一键撤回」**，校验 `row_version` 后精准恢复原水力工况并追加撤回溯源记录。

### 第三幕：在线本体演化（`v1.0 → v1.1 → v1.0`）
1. 在 **「在线本体演化」** 面板点击 **步骤 1**：真实在 PostGIS 建表 `hydro.stormwater_drain_nodes` 并写入 6 座暴雨内涝排水井（含 2 座超 120cm 红线高液位井）。
2. 点击 **步骤 2**：实查 `information_schema` 与 `geometry_columns`，按 `semantic/templates/` 生成不可变候选目录 `semantic/v1.1/` 并审阅 `ontology.ttl` / `mapping.ttl` / `shapes.ttl` Unified Diff。
3. 点击 **步骤 3**：运行 Ontop 原生 `ontop validate` 与 `pyshacl` 规则样例校验并绑定审批版本 `v1.1`。
4. 点击 **步骤 4 · 热切生效 `v1.1`**：通过本机受控白名单 `cli.py evolve-apply --version v1.1` 仅重建 `vkg-demo-water` 的 Ontop 容器并经 GeoSPARQL + `/ontop/reformulate` 探针确认后切换生效——3D 舞台立刻浮现蓝紫色排水井，解锁 **Q5 暴雨内涝与供水爆管空间联防查询**；随后可点击 **「↶ 无损切回 `v1.0`」** 验证无损回退。

---

## 5. 纯前端静态构建/托管与 HTTP 模式命令

### 5.1 纯前端静态版（推荐 · 零后端依赖）

在仓库根目录运行（需先执行一次 `npm ci` 或 `npm install`）：

```bash
# 1. 类型检查 + 全量单测（含 PostGIS WASM、EPANET WASM、BrowserDemoClient 全链路）
npm run typecheck -w demos/water/web && npm run test -w demos/water/web

# 2. 静态打包至 dist/（base: './'，0 外网 CDN URL）
npm run build -w demos/water/web

# 3. 纯静态无代理托管到 127.0.0.1:19300（rawGzipArchivePlugin 保证 PostGIS 扩展包无 Content-Encoding: gzip）
npm run preview -w demos/water/web
```

### 5.2 HTTP 全栈后端模式（可选）

在 `demos/water/` 目录下执行：

```bash
# 1. 一键启动 PostGIS + Ontop 5.2.1 + FastAPI (19301) + Web 前端 (19300)，自动下载 JDBC 并灌库
uv run python cli.py up

# 2. 查看全栈运行状态、语义版本与 PROV-O 哈希链
uv run python cli.py status

# 3. 单独重置基准工况 / 注入爆管
uv run python cli.py seed
uv run python cli.py inject --pipe P-21 --emitter 0.04

# 4. 在线本体演化热切与无损切回（仅影响 vkg-demo-water 的 Ontop 容器）
uv run python cli.py evolve-apply --version v1.1
uv run python cli.py evolve-rollback --version v1.0

# 5. 运行全量端到端自动化验收（覆盖 GeoSPARQL→ST_*、SHACL 拦截/放行、PROV-O 撤回、v1.1 演化与切回、前后端存活）
uv run python cli.py verify --check-web

# 6. 一键停止所有本 Demo 进程与 Docker 容器（加 --volumes 可清理数据卷）
uv run python cli.py down
```

---

## 6. 视觉、导视剧本与 3D 基础设施来源说明

共享引擎包 `packages/vkg-3d-layers` 源自 `VKG-Is-All-You-Need @ 9b4614b`（锁定 `"three": "0.186.1"`、`"@types/three": "0.186.0"`），通过 npm workspace 直接导入，未修改引擎内部几何、导览、聚光引导或样式代码。业务层通过薄适配器 `web/src/vkgAdapter.ts`、`VkgTourCard.tsx` 与 `VkgFlywheelCard.tsx` 提供直觉化交互体验：

- **聚光引导浮层（`createTourGuideOverlay`）与一键自动模拟演播（`autoDemo`）**：
  - `VkgTourCard` 挂载独立 DOM 聚光引导浮层（目标高亮环、贝塞尔虚线箭头、自动避边提示气泡及 `clicking` 虚拟光标点击波纹），顶部内置 **「👆 手动引导 / 🎬 自动模拟」** 切换胶囊（默认 `autoDemo: false`）与卡片内快捷主操作按钮（`.tour-cta`），浅/深双主题严格继承核心高对比度样式。
  - 右侧抽屉关键业务按钮统一绑定稳定 `data-tour-target`（`action-reckless-close`、`action-safe-bundle`、`action-rollback-latest`、`action-apply-v11` 等）；卡片 CTA、右侧原有业务按钮与 `autoDemo` 共用同一受共享单飞锁保护的动作执行函数（请求发起前加锁并持有至后端事务与 3D 新快照结算），切步或按 `Esc` 退出后自动按权威快照对账。
- **4 套交互式导览剧本（`storageKey: 'vkg-exec-tour-seen-water'`）**：
  1. **数据飞轮与爆管应急闭环**（推荐首播，6 步：爆管注入、GeoSPARQL 跨库检索、聚光引导粗暴关总阀 SHACL 硬拦截、精准隔离+增压+派车、操作追溯一键可逆撤回与闭环总结，全交互步支持手动点选或一键 `autoDemo` 演播）；
  2. **新业务 10 秒热接入（暴雨内涝联防）**（4 步：自动写入并发现/校验 `hydro.stormwater_drain_nodes`，聚光引导/自动演播零停机热切 `v1.1` 并执行内涝联防查询）；
  3. **为什么敢让 AI 操控市政阀门（红线专题）**（4 步：全交互步配齐聚光引导与 `autoDemo`，现场验证事前仿真拦截、事中精准保压、事后一键可逆撤回）；
  4. **零搬家全局指挥（四层直观解构）**（5 步纯大白话解构四层联邦架构）。
- **5 环数据飞轮 + 零遮挡双层视图**：左下角常驻 `VkgFlywheelCard`（`viewBox="-22 -8 244 202"`，`感知触发 → 语义认知 → 红线决策 → 受控执行 → 数据反哺` 五环中文标签完整无裁切），与左上角可折叠 2D 迷你图（`data-tour-hide`）及居中 `.tour` 卡零遮挡；顶栏精简单行（含 **「导览剧本 (4)」** 与 **「复位演练」**），右抽屉 4 Tab 采用清晰业务命名（`业务洞察` / `AI 处置与红线` / `操作追溯` / `动态扩展`），底层 GeoSPARQL → PostGIS `ST_*` SQL、PySHACL 原始报告、PROV-O SHA-256 哈希链与 Unified Diff 统一收敛进默认折叠的 **「查看底层技术证据」** 区块按需展开。
- **独立解耦的 3D 权威快照实时同步**：`App.tsx` 将 `/api/snapshot` 权威管网水力/阀门/漏损/排水井快照同步与旁路刷新（`presets` / `audit` / `evolution`，`Promise.allSettled` 异步执行）彻底解耦，并带单调序号防旧包回写、同步直推 `waterScene.updateData(snap)`，确保爆管注入、精准隔离关阀+增压+派车、一键撤回、`v1.1` 排水井热切与复位演练均 100% 即时刷新 3D 地下管网压力颜色、爆管红涟漪、阀门状态、医院保压 Pin 标签与排水井空间节点。
- **保留审计链的幂等演练复位（`POST /api/demo/reset`）**：仅复位 `gis`/`hydraulic`/`ops` 业务状态并完整保留 `audit` 审计记录与 PROV-O SHA-256 哈希链，内置并发锁避免多次切换/复位交叉重建 Ontop 容器，并经 Ontop GeoSPARQL 就绪探针确认后返回最新快照（已纳入 `cli.py verify` 连续两次调用验收）。
