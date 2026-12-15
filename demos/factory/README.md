# Smart Factory AAS Predictive Maintenance — VKG + Dynamic Ontology 3D Industrial Demo

基于 **IEC 63278 Asset Administration Shell (AAS v3 / Eclipse BaSyx SDK)**、**W3C SOSA**、**Brick Schema**、**Ontop 5.2.1** 与 **SHACL / PROV-O** 构建的智能工厂预测性维护虚拟知识图谱（VKG / OBDA）与动态本体 3D 交互演示系统。

> **架构诚实声明（默认纯前端零后端静态版 / 可选 HTTP 后端对照版）**：
> - **默认模式（纯前端零后端静态版，`VITE_RUNTIME_MODE` 默认 `browser`）**：运行时**零 `/api/` 请求、零后端、零 Docker、零外网 CDN**，在局域网或离线静态 HTTP 打开即可直接秒跑全套 4 剧本与三幕闭环。浏览器内由 **PGlite 0.6.1 WASM** 真实运行 5+1 个逻辑数据孤岛 Schema（`aas` / `telemetry` / `mes` / `erp` / `audit` + 演化 `aas_ext`），实时解析仓库 IEC 63278 AAS v3 JSON（`db/aas_samples/*.aas.json`），执行由真实 Ontop（`v1.0`: Ontop 5.2.1；`v1.1`: Ontop 5.5.0）离线预编译改写且与活库 `:19403` 100% 对标的原生 SQL，通过 **`shacl-engine@0.1.5`**（沿用 `backend/kinetic.py:85` `allow_warnings=True` 策略，显式 `failOnWarning: false` 仅 `sh:Violation` 阻断）与 `tx.rollback()` 实施确定性红线拦停，由 **`@noble/hashes@2.4.0`** 在同事务生成本地可校验 **SHA-256 PROV-O** 哈希链，并支持毫秒级 `v1.0 ↔ v1.1` 动态本体热演化（`introspectSchema('aas_ext')` 真探测字段与外键 + `runShaclSelfTest` 正反例双自测）与保留审计链复位。前端工作台诚实标注 **「预编译改写 + 本地多 Schema 实时查询（PGlite WASM）」** 与 **「本地可校验审计（SHA-256 PROV-O）」**；自由编辑自定义 SPARQL 仅限 HTTP 后端模式。
> - **对照模式（HTTP 后端版，`VITE_RUNTIME_MODE=http`）**：原有 `demos/factory/backend/` 与 `demos/factory/compose.yaml` 原样保留不动，使用单一 PostgreSQL 16 实例承载 `aas`、`telemetry`、`mes`、`erp`、`audit` 及演化扩展 `aas_ext`，Ontop 5.2.1 仅持只读账号 `ontop_ro`，Kinetic 写回由 FastAPI 经 `app_rw` 在单事务 `SELECT ... FOR UPDATE` + 内存 `rdflib/pyshacl` 护栏下执行，绝不在容器内挂载 `/var/run/docker.sock`。

---

## 1. 纯前端零后端静态构建与上线（默认推荐）

```bash
# 在仓库根目录安装一次依赖后，可独立验证与构建 factory
npm run typecheck -w demos/factory/web
npm run test -w demos/factory/web

# 构建纯静态离线包（base: './'，dist/ 零外网 CDN）
npm run build -w demos/factory/web

# 纯静态无代理托管上线在 127.0.0.1:19400（不设 /api 代理，任何 /api/* 请求直接 404）
npm run preview -w demos/factory/web

# 如需切回原 FastAPI + Ontop HTTP 后端对照模式开发调试：
VITE_RUNTIME_MODE=http npm run dev -w demos/factory/web
```

| 组件 | 地址 / 端口 | 隔离配置 |
| :--- | :--- | :--- |
| **Web 前端（默认纯静态无代理）** | `http://127.0.0.1:19400` | `0.0.0.0:19400`，静态托管 `web/dist/`（PGlite WASM + shacl-engine + @noble/hashes，`/api/*` 返回 404） |
| **FastAPI 后端（可选对照）** | `http://127.0.0.1:19401` (`0.0.0.0:19401`) | `uv` 虚拟环境，仅 `VITE_RUNTIME_MODE=http` 时启用 |
| **Ontop 5.2.1（可选对照）** | `http://127.0.0.1:19402` (容器 `8080`) | `ontop/ontop:5.2.1`，`ONTOP_DEV_MODE=true`，只读挂载 `semantic/<ver>:ro` 与 `.runtime/jdbc:ro` |
| **PostgreSQL 16（可选对照）** | `127.0.0.1:19403` (容器 `5432`) | `postgres:16-alpine`，独立项目 `vkg-demo-factory`、独立网络 `vkg-demo-factory-net` 与卷 `vkg-demo-factory-pgdata` |

---

## 2. 工业标准本体子集与仿真假设

### 2.1 标准本体子集（`semantic/v1.0/ontology.ttl`）

- **IEC 63278 AAS v3 (`aas:`)**：`aas:AssetAdministrationShell`、`aas:SubmodelElement`、`aas:hasSubmodelElement`、`aas:aasIdentifier`、`aas:idShort`、`aas:globalAssetId`。使用官方 Python 包 **`basyx-python-sdk`** 真实构造并导出 `.aas.json` 与 `.aasx`（OPC 归档，存放于 `db/aas_samples/`），`seed` 阶段使用 `basyx.aas.adapter.aasx.AASXReader` 解析全部 4 个子模型（`DigitalNameplate`、`TechnicalData`、`MaintenanceSubmodel`、`OperationalData`）写入 PostgreSQL `aas` Schema。演化 `v1.1` 动态新增 `aas:CarbonFootprintSubmodel` 与 `aas:hasCarbonFootprint`。
- **W3C SOSA (`sosa:`)**：`sosa:Observation`、`sosa:hasFeatureOfInterest`、`sosa:resultTime`，映射 `telemetry.asset_health_latest` 最新健康与退化观测。
- **Brick Schema (`brick:`)**：`brick:Equipment`、`brick:Location`、`brick:hasLocation`、`brick:hasPart`，表达产线拓扑与设备关键磨损 BOM 部件关系。
- **W3C PROV-O (`prov:`)**：`prov:Activity` 映射 `audit.prov_operations`，以 `prev_hash → op_hash` SHA-256 链记录所有 Kinetic 写回与一键撤回溯源。
- **Factory MES / ERP 域扩展 (`fact:`)**：`fact:ProductionLine`、`fact:ProductionOrder`、`fact:MaintenanceWorkOrder`、`fact:SparePart`、`fact:Technician`、`fact:ComponentBOM`。

### 2.2 退化仿真假设（C-MAPSS / AI4I 风格确定性模型）

- 固定随机种子 `SIMULATION_SEED = 202604`（见 `backend/aas_seed.py`），在 2 条柔性产线（6 台核心装备：`CNC-02` 五轴加工中心、`PRESS-01` 高速伺服冲压机、`TURB-01` 离心空压涡轮机组、`WELD-01` 六轴激光焊铣复合臂 [产线 2 认证备用]、`FURN-01` 真空热处理炉、`AGV-01` 跨线重载 AGV 供料单元）上各生成 48 步指数型退化时序曲线。
- 物理退化耦合特征：主轴振动 RMS (`mm/s`) 与定子绕组温度 (`°C`) 随指数磨损项同步抬升，负载率受班次周期调制，预测剩余使用寿命 `RUL (h)` 单调递减，健康指数由 `1 - exp(-RUL / 95)` 校准。
- **临界阈值假设**：`RUL < 24h` 或 `振动 RMS >= 7.5 mm/s` 或 `定子温度 >= 90°C` 判定为 `CRITICAL`；`RUL < 90h` 或 `振动 >= 4.5 mm/s` 判定为 `WARNING`。
- **Act 2 冲击假设**：对 `CNC-02` 注入主轴陶瓷轴承加速点蚀故障，3 个步长内振动攀升至 `9.4 mm/s`、定子温度达 `96.2°C`、RUL 跌破 `18h`（降至 `14.5h`），直接威胁在制加急订单 `ORD-2026-8801`（交期 `24h`、合同额 `$420k`）。

---

## 3. 业务双层透视界面、5 环数据飞轮与 4 套导览剧本

### 界面双层架构与 5 环数据飞轮（`VkgFlywheelCard`）
- **默认业务决策视角 + 底层技术证据按需展开**：顶栏提供门户返回链接（`← 全部演示` / `← All Demos`、`buildPortalHref` 保持当前语言），支持默认简体中文（`zh`）与英文（`en`）一键就地无缝切换（`中文 · EN`，通过共享包 `vkg-i18n` 与 `history.replaceState` 同步 `?lang=`、`document.title` 与 `<html lang>`，不重建 PGlite、3D 相机、导览进度或演化状态），配备业务标题「智能制造产线 · 动态本体 AI 运维台」+ 3 枚业务 KPI 胶囊（`最低设备剩余寿命` / `受威胁交付订单` / `本体版本`）+ 醒目 **「导览剧本 (4)」** + `3D 车间 / 架构分层` + **「复位演练」**（调用 `POST /api/demo/reset`，仅复位业务状态并**完整保留 `audit` 记录与 PROV-O SHA-256 哈希链**，带进程并发锁防交叉重建 Ontop）+ 浅深主题与工作台开合；PROV-O 审计列表坚持哈希原 payload 不可变校验，英文摘要严格作为只读展示投影渲染。
- **单右抽屉 4 业务 Tab**：`业务洞察` | `AI 处置与红线` | `操作追溯` | `动态扩展`，全部原生 SPARQL、Ontop `/ontop/reformulate` 改写 SQL、BaSyx IEC 63278 AAS 子模型原文、PySHACL 原始报告、PROV-O SHA-256 哈希链与 Diff 均完整保留并收纳在默认收起的 **`查看底层技术证据`** 折叠块内；3D 四层左角标采用业务直觉文案（`业务规则与概念` / `虚拟业务一张图` / `工业语义翻译` / `原有车间与 ERP · 数据不搬家`）。
- **左下角 5 环「🔄 数据飞轮 · 业务闭环」**：按 `感知触发 → 语义认知 → 红线决策 → 受控执行 → 数据反哺` 随导览与真实后端操作实时点亮转动（红线拦截时 `guard` 环标红、每完成 1 轮闭环计数 +1），导览期间保持清晰可见，点击任意一环直达剧本 1 对应环节。

### 4 套交互式导览剧本、聚光引导与一键自动模拟演播（`storageKey: 'vkg-exec-tour-seen-factory'`）
- **双模式演播切换（默认 `👆 手动引导`，可一键切换 `🎬 自动模拟`）**：导览卡挂载独立 DOM 聚光引导浮层（`createTourGuideOverlay`，与状态机解耦），在所有交互步自动框选右侧抽屉关键按钮（`data-tour-target`）、绘制虚线引导箭头与避边提示气泡，并提供卡片内快捷主按钮 `.tour-cta` 作为工作台收起时的兜底入口；切至 `🎬 自动模拟` 时，虚拟光标沿引导弧线滑向目标并打出点击波纹，调用受共享单飞锁保护的统一业务动作，待真实后端回执与 3D 权威快照同步应用完成后再按进度条停留前进；切步或 `Esc` 退出后自动按权威快照对账。
- **权威快照与 3D 实时同步**：`App.tsx` 与 `factoryScene.ts` 将 `/api/overview` 权威车间快照拉取与 3D 场景更新路径从审计链、时序遥测、SPARQL 等旁路刷新中彻底解耦（旁路使用 `Promise.allSettled` 异步刷新），带单调序列防过期覆写，确保 `CNC-02` 轴承冲击、一键合规转产+锁件维保、一键无损撤回、在线演化 `v1.1`（翠绿碳排柱体与产线能耗光环）与复位演练 100% 即时同步 3D 机台状态颜色、主轴动画、跨线转产弧线与动态 Pin 标签。
1. **闭环飞轮（🏷️ 推荐 · 6 步）** — `数据飞轮与预测性维护闭环`：异步复位并模拟 `CNC-02` 轴承退化唤醒 AI → 实跑跨 4 系统联查 1 秒算清影响 → 聚光引导/自动模拟试探贸然直接停机拿到 SHACL 4 项拦截回执 → 聚光引导/自动模拟一键合规转产至 `WELD-01` 并持证锁轴承排维保 `CNC-02` → 聚光引导/自动模拟按行版本校验一键无损撤回 → 闭环总结（飞轮 +1 轮）。
2. **动态接入（🏷️ 动态本体 · 4 步）** — `新业务 10 秒热接入（产线碳足迹监测）`：ESG 审计需求 → 真实注入并自动识别 `aas_ext.energy_carbon_meters`（8 列） → 聚光引导/自动模拟批准双道体检并一键热切 `v1.1`（诚实显示“原业务库继续服务，查询层正在切换…”与实测耗时秒数，3D 同步亮起翠绿碳排库柱与产线能耗光环） → 实跑碳排子模型查询将 6 台装备碳足迹并入闭环。
3. **安全兜底（🏷️ 安全红线 · 4 步）** — `为什么敢让 AI 排产派工（红线专题）`：聚光引导/自动模拟实测贸然停机 4 项违规拒停 → 一键合规转产与持证锁件放行 → 一键无损撤回 → 三重确定性兜底总结。
4. **全局指挥（🏷️ 商业价值 · 5 步）** — `零搬家全局指挥（四层直观解构）`：纯大白话逐层特写四套原库不动 → 工业语义翻译 → 虚拟业务一张图 → 业务规则大脑。

### 复播复位接口（`POST /api/demo/reset`）
- 支持可选参数 `{"target_version": "v1.0"}`：在进程级并发锁 `EVOLUTION_LOCK` 下仅复位 `aas`/`telemetry`/`mes`/`erp` 业务数据至初始基态，**完整保留 `audit.prov_operations` 与 PROV-O SHA-256 哈希链**；仅当目标版本与当前生效版本不一致时才触发 Ontop 切版，重复调用幂等安全；核对 Ontop 探针就绪后返回最新业务快照、实际生效版本与审计链状态。

### 三幕业务演示要点
- **第一幕（业务洞察）**：在右侧「业务洞察」运行 `Q1`–`Q4` 并在 3D 四层观看跨系统联查动画，按需展开「查看底层技术证据」对比 SPARQL 原文与 Ontop 改写 SQL。
- **第二幕（AI 处置与红线 + 操作追溯）**：模拟 `CNC-02` 主轴轴承突发退化 → 试探违规直接停机被 SHACL 4 项拦截（原库零变更） → 合规转产 `ORD-2026-8801 → WELD-01` 并指派 `TECH-01` + `BRG-7014C-P4` 排维保 → 切至「操作追溯」一键无损撤回。
- **第三幕（动态扩展 `v1.0 ↔ v1.1`）**：接入 `aas_ext.energy_carbon_meters` → 自动识别 8 列并生成 Diff → 双门禁体检（`ontop validate` + `pyshacl`） → 一键热切 `v1.1` 观察 3D 翠绿碳排柱体与能耗光环，支持随时无损切回 `v1.0`。

---

## 4. 启停与自动化验收命令（单入口 `cli.py`）

所有命令均在 `demos/factory/` 目录执行：

```bash
cd demos/factory

# 1. 一键拉起全栈（自动准备 JDBC 驱动 + Postgres/Ontop + BaSyx Seed + FastAPI + Vite Web）
uv run python cli.py up

# 2. 查看全栈健康与语义版本状态
uv run python cli.py status

# 3. 运行 5 项端到端自动化验收（BaSyx/VKG -> SHACL 拦截 -> 合规写回/撤回 -> v1.1 演化与回滚 -> 前后端探活）
uv run python cli.py verify

# 4. 独立操作子命令
uv run python cli.py seed --regenerate           # 重新由 BaSyx SDK 生成 .aasx/.aas.json 并重置入库
uv run python cli.py inject --kind shock         # 注入 CNC-02 轴承加速磨损冲击
uv run python cli.py inject --kind energy-carbon # 注入 Act 3 ESG 功耗碳排新表
uv run python cli.py evolve-apply --version v1.1 # 热切 Ontop 挂载只读 semantic/v1.1
uv run python cli.py evolve-rollback --version v1.0 # 无损切回只读 semantic/v1.0

# 5. 一键停止（仅影响 vkg-demo-factory，不干扰本机其他容器）
uv run python cli.py down
```

## 5. 视觉 3D 底座与共享浏览器运行时致谢

- 3D VKG 四层引擎、多剧本异步防竞态 Tour 状态机、独立 DOM 聚光引导浮层（`vkgGuide.ts`）、一键自动模拟演播、5 环数据飞轮与双主题高对比度设计令牌由 npm workspace 共享包 `packages/vkg-3d-layers` 提供（源自 [`VKG-Is-All-You-Need`](https://vkg-is-all-you-need.github.io/) @ commit `9b4614b`）。
- 纯浏览器零后端共享内核由 npm workspace 共享包 `packages/vkg-browser-runtime` 提供，并锁定依赖 `@electric-sql/pglite@0.6.1`、`shacl-engine@0.1.5`、`@noble/hashes@2.4.0`、`n3@2.13.12`、`@rdfjs/data-model@2.1.2`、`@rdfjs/dataset@2.0.3`、`vitest@3.2.7`。
- 外部仅通过 `web/src/engine/`（真实 Ontop 预编译 SQL 目录 `compiledQueries.ts`、IEC 63278 AAS v3 JSON 解析器 `aasParser.ts`、`browserEngine.ts`）与薄业务适配器 `web/src/api.ts`、`web/src/vkgAdapter.ts`、`web/src/components/VkgTourCard.tsx`、`web/src/components/VkgFlywheelCard.tsx` 接入 3D 权威快照同步、4 套交互式导览剧本、共享单飞锁动作与 `v1.0 ↔ v1.1` 动态本体热演化。底层双产线智能车间装备与多轨道时序 Canvas 采用工业设备立体建模与半透明观察窗工艺。
