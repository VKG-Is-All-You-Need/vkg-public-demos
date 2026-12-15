import { createTranslator, type Locale, type TemplateParams } from 'vkg-i18n';

const WATER_ZH = {
  'page.title': '城市生命线智慧供水管网 · VKG + GeoSPARQL + 动态本体 3D Demo',

  'common.toggleLabel': '中文 · EN',
  'common.portalBackLabel': '← 全部演示',
  'common.portalBackTitle': '返回全部工业演示门户',
  'common.close': '关闭',

  'topbar.heading': '城市供水生命线 · 动态本体 AI 应急台',
  'topbar.kpisAria': '核心运行态势',
  'topbar.kpiHospital': '医院供水保压',
  'topbar.kpiLeak': '当前漏损量',
  'topbar.kpiVersion': '本体版本',
  'topbar.tourBtn': '✦ 导览剧本 (4)',
  'topbar.tourBtnTitle': '开启 4 套交互式导览剧本',
  'topbar.viewAria': '视图切换',
  'topbar.viewPhysical': '3D 管网',
  'topbar.viewLayers': '架构分层',
  'topbar.resetBtn': '↺ 复位演练',
  'topbar.resetBtnTitle': '复位业务工况至 v1.0 基准，完整保留操作追溯与审计链',
  'topbar.themeLight': '☀ 浅色',
  'topbar.themeDark': '☾ 深色',
  'topbar.themeToggleTitle': '切换昼夜主题',
  'topbar.drawerCollapse': '收起工作台 ⟩',
  'topbar.drawerExpand': '⟨ 展开工作台',
  'topbar.drawerCollapseTitle': '收起工作台',
  'topbar.drawerExpandTitle': '展开工作台',

  'drawer.ariaLabel': '供水应急工作台抽屉',
  'drawer.tabQuery': '业务洞察',
  'drawer.tabKinetic': 'AI 处置与红线',
  'drawer.tabAudit': '操作追溯',
  'drawer.tabEvolution': '动态扩展',

  'runtime.stripTitle':
    '预编译改写 + 本地 PostGIS (PGlite WASM) 实时空间查询 · EPANET 2.2 WASM 实时水力仿真 · 本地可校验审计（SHA-256 PROV-O）',
  'runtime.pillPostgis': '本地 PostGIS (PGlite WASM)',
  'runtime.pillEpanet': 'EPANET 2.2 WASM 实时水力仿真',
  'runtime.pillAudit': '本地可校验审计 (SHA-256 PROV-O)',
  'runtime.stage.idle.label': '正在准备浏览器本地引擎…',
  'runtime.stage.idle.detail': '纯前端 PostGIS WASM + EPANET 2.2 WASM 零后端模式',
  'runtime.stage.creating.label': '初始化浏览器 PostGIS 引擎…',
  'runtime.stage.creating.detail': '正在加载 PGlite + PostGIS 3.7 WASM 空间扩展（首次冷启动约 5–8 秒）',
  'runtime.stage.pgliteReady.label': 'PostGIS 引擎已启动，构建空间库…',
  'runtime.stage.pgliteReady.detail': '正在启用 PostGIS 空间投影与多 Schema 隔离表结构',
  'runtime.stage.ddl.label': '创建多 Schema PostGIS 空间表与 GIST 索引…',
  'runtime.stage.ddl.detail': '正在初始化 gis / hydraulic / ops / audit 四域空间数据表',
  'runtime.stage.epanet.label': '加载管网水力模型 (EPANET 2.2 WASM)…',
  'runtime.stage.epanet.detail': '正在加载官方 Net1.inp 环状管网并计算初始爆管水力工况',
  'runtime.stage.ready.label': '浏览器本地引擎已就绪',
  'runtime.stage.ready.detail': 'PostGIS WASM + EPANET 2.2 WASM + W3C SHACL + SHA-256 PROV-O',
  'runtime.stage.http.label': 'HTTP 后端已连接',
  'runtime.stage.http.detail': 'FastAPI + PostGIS 16 + Ontop 5.2.1',
  'runtime.stage.error.label': '浏览器本地引擎初始化失败',

  'toast.snapshotFailed': '管网权威快照刷新失败：{detail}',
  'toast.actionFailed': '操作失败：{detail}',
  'toast.valvesCommitted': '阀门操作已提交。',
  'toast.recklessBlocked': '安全红线拦截：检测到 {count} 条医院/消防栓失压违例，事务已严格回滚！',
  'toast.safeBundleAccepted': '合规方案已生效 ({opId})！漏损归零，医院与消防栓保压恢复正常。',
  'toast.actionBlocked': '操作被安全红线拦截：{detail}',
  'toast.noRollbackOp': '当前暂无可撤回的处置记录（可先执行安全闭环方案后再体验撤回）。',
  'toast.rollbackSuccess': '已完成行版本校验并一键撤回 {opId}，管网工况已无损恢复，撤回留痕已入链。',
  'toast.v11Applied': '本体已热切至 v1.1（实测 {duration}），{count} 座暴雨排水井空间节点已在 3D 舞台显现。',
  'toast.demoResetDone': '演练已复位至 v1.0 基准工况（完整保留 {count} 条防篡改操作追溯，耗时 {sec}s）。',
  'toast.burstInjected': '已注入中环主干 P-21 爆管险情（3D 水力与爆管涟漪已实时同步）。',

  'switching.toV11': '原业务库继续服务，查询层正在切换至 v1.1…',
  'switching.toV10': '原业务库继续服务，查询层正在切回 v1.0…',
  'duration.ms': '{ms} ms',
  'duration.sec': '{sec} 秒',

  'stage.stepsAria': '跨系统查询四阶段进度',
  'stage.step1': '规则推理',
  'stage.step2': '语义翻译',
  'stage.step3': '原地查询',
  'stage.step4': '融合结果',
  'stage.webglFallback': '3D WebGL 降级提示：{error}（可使用左上角 2D 平面图与右侧工作台）',
  'stage.minimapToggleTitle': '展开/收起 2D 管网平面图',
  'stage.minimapBtn': '🗺 平面图 {arrow}',
  'stage.autoRotateTitle': '切换自动环绕',
  'stage.autoRotatePause': '⏸ 环绕',
  'stage.autoRotatePlay': '▶ 环绕',
  'stage.resetViewTitle': '重置相机视角',
  'stage.resetView': '↺ 归位',
  'stage.replayQueryTitle': '重播跨库粒子查询流',
  'stage.replayQuery': '▶ 重播流',

  'minimap.title': '点击平面图联动聚焦 3D 视角',
  'minimap.aria': '2D 管网平面联动小地图',
  'minimap.captionLeft': '2D 管网平面联动',
  'minimap.captionRight': 'EPSG:4326 · 点击聚焦',

  'inspector.kind.facility': '基础设施',
  'inspector.kind.valve': '管网阀门',
  'inspector.kind.pipe': '供水管段',
  'inspector.kind.node': '管网节点',
  'inspector.kind.crew': '抢修车队',
  'inspector.kind.drain': '排水井',
  'inspector.kind.leak': '爆管告警',
  'inspector.facilityId': '对象编号',
  'inspector.type': '类型',
  'inspector.criticalBadge': '关键保压',
  'inspector.servedByNode': '供水节点',
  'inspector.pressure': '实时水压',
  'inspector.redlineSuffix': '红线 {min}m',
  'inspector.pressureDrop': '压降幅值',
  'inspector.valveId': '阀门编号',
  'inspector.role': '角色',
  'inspector.status': '状态',
  'inspector.pipeId': '控制管段',
  'inspector.crewTeam': '运维班组',
  'inspector.quickCloseValve': '试关此阀（触发保压红线校验）',
  'inspector.segmentId': '管段编号',
  'inspector.endpoints': '起止节点',
  'inspector.specMaterial': '管径材质',
  'inspector.flow': '实时流量',
  'inspector.nodeId': '节点编号',
  'inspector.alertLevel': '告警级别',
  'inspector.crewId': '车队编号',
  'inspector.specialty': '专长',
  'inspector.workOrder': '工单号',
  'inspector.standby': '空闲待命',
  'inspector.drainId': '排水井',
  'inspector.waterLevel': '当前液位',
  'inspector.threshold': '警戒 {threshold} cm',
  'inspector.rainfall': '降雨强度',
  'inspector.leakHeading': '爆管告警 · {leakId}',
  'inspector.burstPipe': '爆管管段',
  'inspector.leakFlow': '漏损流量',
  'inspector.maxDrop': '最大压降',

  'flywheel.aria': '数据飞轮与业务闭环',
  'flywheel.title': '数据飞轮 · 业务闭环',
  'flywheel.loops': '已完成 {count} 轮',
  'flywheel.stepCenter': 'STEP {step}/{total}',
  'flywheel.readyCenter': 'VKG LOOP',
  'flywheel.readyLabel': '就绪',
  'flywheel.readyNote': '点击导览或飞轮节点查看 5 环闭环。',

  'tour.scenariosAria': '交互式导览剧本切换',
  'tour.modeAuto': '🎬 自动模拟',
  'tour.modeManual': '👆 手动引导',
  'tour.ctaFallback': '执行本步操作',
  'tour.ctaRunning': '正在执行：{label}…',
  'tour.ctaDone': '✓ 已完成 · {label}',
  'tour.ctaRetry': '重试：{label}',
  'tour.loadingFallback': '正在执行实时请求…',
  'tour.retry': '重试',
  'tour.retryAction': '重试动作',
  'tour.skip': '跳过 (Esc)',
  'tour.prev': '上一步',
  'tour.pause': '暂停',
  'tour.resume': '继续',
  'tour.finish': '开始探索',
  'tour.next': '下一步',

  'query.headTitle': '跨系统空间业务洞察',
  'query.headSubtitle': '数据不搬家 · 一键联动地理、水力与抢修系统',
  'query.ontologyTag': '本体 {version}',
  'query.schema.gis': '空间地理库',
  'query.schema.hydraulic': '水力遥测库',
  'query.schema.ops': '抢修调度库',
  'query.schema.hydro': '暴雨排水库 (v1.1)',
  'query.v11LockHint': '在「动态扩展」热切 v1.1 解锁',
  'query.preset.leak_affected_facilities.title': '爆管 500m 内受压降影响的敏感建筑',
  'query.preset.leak_affected_facilities.subtitle':
    'geof:distance → ST_DistanceSphere · 跨 hydraulic + gis Schema · OWL 2 QL 子类推理',
  'query.preset.nearby_isolation_valves.title': '爆管点 650m 内可用隔离阀门空间定位',
  'query.preset.nearby_isolation_valves.subtitle':
    'geof:distance → ST_DistanceSphere · 跨 hydraulic + gis Schema',
  'query.preset.nearest_idle_crew.title': '距离漏点最近的空闲抢修车队空间检索',
  'query.preset.nearest_idle_crew.subtitle':
    'geof:distance → ST_DistanceSphere · 跨 hydraulic + ops Schema',
  'query.preset.low_pressure_zone_overlay.title': '低压越限管段与敏感建筑片区空间叠加',
  'query.preset.low_pressure_zone_overlay.subtitle':
    'geof:sfIntersects + geof:sfWithin → ST_Intersects + ST_Within · 跨 gis + hydraulic',
  'query.preset.stormwater_v11_coupled.title': '[v1.1 演化] 暴雨内涝排水井与供水爆管空间联防',
  'query.preset.stormwater_v11_coupled.subtitle':
    's4watr:StormwaterDrain · geof:distance + geof:sfWithin → ST_DistanceSphere + ST_Within · 跨 hydro + hydraulic + gis',
  'query.preset.custom.title': '自定义 GeoSPARQL 查询',
  'query.preset.custom.subtitle': 'Ontop 5.2.1 实时改写至 PostGIS 空间 SQL',
  'query.resultPlaceholderTitle': '实时跨库研判结果',
  'query.resultMeta': '命中 {count} 条记录 · 实时跨库耗时 {ms} ms',
  'query.resultEmptyHint': '选择上方业务问题，立即原地跨系统计算',
  'query.zeroCopyTag': '零搬迁 · {count} 命中',
  'query.loading': '正在原地跨系统实时计算空间关系…',
  'query.noRows': '当前工况下无匹配行（如处于基准无爆管工况，可先触发爆管演练）',
  'query.evidenceSummaryBrowser': '查看底层技术证据（预编译改写 + 本地 PostGIS {fns}）',
  'query.evidenceSummaryHttp': '查看底层技术证据（GeoSPARQL → PostGIS {fns} / 自定义查询）',
  'query.modeBrowser': '预编译改写 + 本地 PostGIS (PGlite WASM) 实时空间查询',
  'query.modeHttp': '跨 Schema 空间虚拟查询（单一 PostGIS 多 Schema）',
  'query.sparqlTitle': 'GeoSPARQL 原文',
  'query.sqlTitleBrowser': '预编译 Ontop SQL → 本地 PostGIS (PGlite WASM)',
  'query.sqlTitleHttp': 'Ontop /ontop/reformulate → PostGIS SQL',
  'query.sqlSubBrowser': '浏览器 PostGIS 3.7 WASM 实时执行',
  'query.sqlSubHttp': '只读账号 ontop_ro',
  'query.customHeadHttp': '自定义 GeoSPARQL 实测（直连 Ontop 5.2.1）',
  'query.customHeadBrowser': '自由 SPARQL 编辑区（仅限 HTTP 后端模式）',
  'query.customReadonlyTag': '静态版只读 · 仅限 HTTP 后端模式',
  'query.customReadonlyDesc':
    '当前为纯前端静态版（预编译改写 + 本地 PostGIS WASM 实时执行），自由即席 SPARQL 改写需切换至 HTTP 后端模式（VITE_RUNTIME_MODE=http 连接 Ontop 服务端）。',
  'query.customAria': '自定义 GeoSPARQL 查询编辑器',
  'query.customRunBtn': '▶ 执行并透视 PostGIS SQL 改写',
  'query.customDisabledBtn': '自由 SPARQL 仅限 HTTP 后端模式',

  'kinetic.headTitle': 'AI 应急处置与医院保压红线',
  'kinetic.headSubtitle': '先水力预演、再红线校验：违规自动拦停回滚，合规精准执行',
  'kinetic.injectBurstBtn': '⚡ 注入爆管',
  'kinetic.resetBaselineBtn': '⟳ 基准工况',
  'kinetic.recklessTag': '反例 · 安全红线硬拦截',
  'kinetic.recklessTitle': '粗暴关闭上游主干总阀 (V-TRUNK-111/112)',
  'kinetic.recklessDesc':
    '水力预演显示市中心三甲医院水压将骤降至 0.66 mH₂O（低于 15m 生命线红线），系统立即拦截并回滚，业务库零改动。',
  'kinetic.recklessBtn': '✕ 试执行粗暴关阀（验证红线拦截）',
  'kinetic.safeTag': '正例 · 合规放行执行',
  'kinetic.safeTitle': '精准隔离漏段 + 环网增压 + 派最近车队',
  'kinetic.safeDesc':
    '只关爆管两侧隔离阀（V-ISO-21A/B）+ 主泵 1.15x 增压 + 派最近车队 CREW-01；漏损归零，所有医院与消防栓保压 > 78 mH₂O。',
  'kinetic.safeBtn': '✓ 执行安全闭环方案（止损 + 保压 + 留痕）',
  'kinetic.manualSummary': '高级手动调度（单阀开关 / 水泵倍率 / 指定派车）',
  'kinetic.customValvesLabel': '自定义阀门组合',
  'kinetic.valveClosed': '已关',
  'kinetic.valveTrunk': '总阀',
  'kinetic.valveBypass': '旁路',
  'kinetic.valveIso': '隔离',
  'kinetic.closeSelected': '关闭所选 ({count})',
  'kinetic.openSelected': '开启所选',
  'kinetic.pumpLabel': '主泵增压倍率（安全上限 1.35x）：',
  'kinetic.pumpSliderAria': '主泵增压倍率',
  'kinetic.pumpApply': '应用泵速 {speed}x',
  'kinetic.pumpOverLimitSuffix': ' (超限将触发红线拦截)',
  'kinetic.crewLabel': '单独派发抢修车队',
  'kinetic.crewSelectAria': '选择抢修车队',
  'kinetic.crewBtn': '派发车队',
  'kinetic.verdictTitle': '红线校验与医院保压预演',
  'kinetic.verdictMeta': '本次动作：{action} · 漏损 {leak} L/s',
  'kinetic.verdictIdle': '执行上方任意方案后，此处展示医院与消防栓保压结果',
  'kinetic.tagAccepted': '合规放行 · 已生效',
  'kinetic.tagBlocked': '红线拦截 · 已回滚',
  'kinetic.emptyGuide':
    '建议先点「✕ 试执行粗暴关阀」看医院跌破 15m 红线被拦截，再点「✓ 执行安全闭环方案」验证精准止损。',
  'kinetic.simLeak': '仿真漏损：{leak} L/s',
  'kinetic.simMinP': '全网最低水压：{pressure} mH₂O',
  'kinetic.opIdLabel': '留痕编号：',
  'kinetic.criticalBarsTitle': '关键保压设施水压（不断水红线 ≥ 15.0 mH₂O）',
  'kinetic.pressureViolation': '✕ 失压',
  'kinetic.thresholdTitle': '15.0 mH2O 生命线红线',
  'kinetic.evidenceBrowser':
    '查看底层技术证据（EPANET 2.2 WASM 实时水力仿真 + W3C SHACL 报告 · {count} 条 sh:Violation）',
  'kinetic.evidenceHttp': '查看底层技术证据（PySHACL 校验原始报告 · {count} 条 sh:Violation）',
  'kinetic.evidenceBodyMeta': '临时校验图 {triples} 三元组 · 规则集 ',
  'kinetic.evidenceBodyNoteBrowser':
    '（EPANET 2.2 WASM 实时水力仿真 + 本地 shacl-engine W3C SHACL，PGlite 事务内原子判定，违例即 tx.rollback()）',
  'kinetic.evidenceBodyNoteHttp': '（本地 rdflib + pyshacl，事务内原子判定）',
  'kinetic.conformsTrue': 'sh:conforms = true（零违例，事务安全提交）。',

  'receipt.accepted.browser':
    'W3C SHACL 护栏全部通过，应急动作已在 PGlite 同事务原子提交写回并记入 SHA-256 PROV-O 审计链。',
  'receipt.rejected.browser':
    'SHACL 护栏检测到生命线保压/运行违例，PGlite 数据库事务已严格 tx.rollback() 回滚，未对管网执行写回。',
  'receipt.accepted.http':
    'SHACL 护栏全部通过，应急动作已提交写回并记入 PROV-O SHA-256 哈希审计链。',
  'receipt.rejected.http':
    'SHACL 护栏检测到生命线保压/运行违例，数据库事务已严格回滚，未对管网执行写回。',

  'rule.CriticalFacilityMinPressureProp.simulatedPressureM':
    'SHACL 保压护栏违例：关键保障设施（三甲医院/消防栓）在拟议关阀方案下的仿真水压低于 15.0 mH2O 生命线红线，已自动阻断并回滚事务。',
  'rule.PumpMaxSpeedProp.speedMultiplier':
    'SHACL 水泵安全护栏违例：水泵增压倍率超过 1.35x 机械上限（防爆管二次冲击），操作已拒绝。',
  'rule.RepairCrewIdleProp.priorStatus':
    'SHACL 调度护栏违例：所选抢修车队当前非空闲状态（非 IDLE），无法重复派单。',
  'rule.JunctionMinPressureProp.simulatedPressureM':
    'SHACL 管网负压护栏违例：拟议方案导致片区管网节点出现低于 5.0 mH2O 失压/虹吸污染风险。',
  'rule.StormwaterMaxLevelProp.waterLevelCm':
    'SHACL 内涝联防违例 (v1.1)：排水井监测液位达到或超过 120.0 cm 暴雨内涝警戒红线，需立即启动供排水联防排涝并禁止在周边开展开挖降压作业。',

  'audit.headTitle': '全链路操作追溯与一键撤回',
  'audit.subtitleBrowser': '本地可校验审计（SHA-256 PROV-O）· 行版本校验安全撤回原工况',
  'audit.subtitleHttp': '每笔应急写回防篡改留痕，支持行版本校验安全撤回原工况',
  'audit.chainValid': '链路完整 · {count} 条',
  'audit.chainBroken': '校验异常 @ {brokenAt}',
  'audit.refreshBtn': '↻ 校验刷新',
  'audit.empty': '暂无操作留痕记录',
  'audit.rolledBackTag': '已撤回',
  'audit.rollbackOfTag': '撤回 {opId}',
  'audit.rollbackBtn': '↶ 一键撤回',
  'audit.metaLine': '执行方 {actor}',
  'audit.opIdPrefix': '编号 ',
  'audit.evidenceBrowser': '查看底层技术证据（本地可校验审计（SHA-256 PROV-O）& 前后快照 JSON）',
  'audit.evidenceHttp': '查看底层技术证据（PROV-O SHA-256 哈希链 & 前后快照 JSON）',
  'audit.jsonBeforeLabel': 'Targets / Before',
  'audit.jsonAfterLabel': 'After State',

  'audit.action.seed_baseline': '初始化基准工况',
  'audit.action.inject_burst': '爆管险情触发',
  'audit.action.close_valves': '阀门开关调度',
  'audit.action.adjust_pump_boost': '主泵增压调节',
  'audit.action.dispatch_repair_crew': '抢修车队派单',
  'audit.action.emergency_bundle': '精准隔离 + 增压 + 派车闭环',
  'audit.action.rollback': '一键可逆撤回',
  'audit.action.evolve_apply': '本体热切升级',
  'audit.action.evolve_rollback': '本体版本回退',
  'audit.action.demo_reset': '演练基线复位（保留审计链）',

  'evo.titleBrowser': '动态扩展 · 暴雨内涝毫秒级热接入',
  'evo.titleHttp': '动态扩展 · 暴雨内涝 10 秒热接入',
  'evo.subtitle': '零改业务代码，按 4 步将新部门监测数据热切并入应急指挥一张图',
  'evo.versionTag': '当前版本 {version}',
  'evo.switchingNote': '原有 PostGIS 业务库零中断持续服务，切换完成后将展示实测耗时。',
  'evo.measuredElapsed': '本次热切/回退实测耗时：{duration}',
  'evo.step1Title': '接入暴雨内涝排水井数据源',
  'evo.step1Desc': '在市政库写入 6 座暴雨排水井空间监测点与实时液位（含 2 座超 120cm 告警井）。',
  'evo.step1DoneBtn': '✓ 已接入排水井 (重新同步)',
  'evo.step1Btn': '1. 接入 6 座暴雨排水井数据',
  'evo.step2Title': 'AI 自动识别空间字段并生成扩展方案',
  'evo.step2Desc': '自动读取新表结构与地理坐标系，生成可审阅的 v1.1 扩展包，零手写接口代码。',
  'evo.step2DoneBtn': '✓ 已生成 v1.1 方案 (重新识别)',
  'evo.step2Btn': '2. 自动识别并生成 v1.1 扩展方案',
  'evo.step3Title': '上线前安全校验与审批',
  'evo.step3Desc': '自动验证语义一致性及 120cm 内涝联防红线规则，通过后批准绑定 v1.1。',
  'evo.step3DoneBtn': '✓ 已通过安全校验并批准 v1.1',
  'evo.step3Btn': '3. 执行上线前校验并批准 v1.1',
  'evo.step4Title': '零停机热切上线 / 无损切回',
  'evo.step4DescBrowser':
    '原业务库持续对外服务，浏览器 PGlite 事务内毫秒级原子切换语义版本并立刻在 3D 舞台长出新数据源柱体。',
  'evo.step4DescHttp':
    '原业务库持续对外服务，查询层约 8–10 秒完成版本切换并立刻在 3D 舞台长出新数据源柱体。',
  'evo.applyV11Btn': '▶ 热切生效 v1.1',
  'evo.rollbackV10Btn': '↶ 无损切回 v1.0',
  'evo.jumpV11QueryBtn': '★ 立即查看内涝联防洞察',
  'evo.evidenceBrowser':
    '查看底层技术证据（information_schema 实查列 / 预编译包校验 + W3C SHACL 自测 / Unified Diff）',
  'evo.evidenceHttp':
    '查看底层技术证据（information_schema 实查列 / Ontop validate + pySHACL / Unified Diff）',
  'evo.proposalLabel': '提案 ',
  'evo.proposalStatus': ' · 状态 {status} · 源表 ',
  'evo.discoveredCols': 'information_schema 实查列（{count} 列）',
  'evo.ontopValBrowser': '预编译 Ontop 校验 & PGlite 空间探针：',
  'evo.ontopValHttp': 'Ontop 原生 validate：',
  'evo.passed': '通过 (rc=0)',
  'evo.failed': '失败',
  'evo.shaclValBrowser': 'W3C SHACL (shacl-engine) 正反例自测：',
  'evo.shaclValHttp': 'pyshacl 规则样例：',
  'evo.shaclSampleSummary': '正常液位放行={normal} · 超限(142cm)拦截={flood}',
  'evo.emptyDiffHint': '完成步骤 2 后此处将展示真实 PostGIS 列结构与 v1.0 → v1.1 Unified Diff。',
  'evo.msgProvisioned': '步骤 1 完成：已写入 6 座暴雨内涝排水井监测点（含 2 座超 120cm 高液位告警井）。',
  'evo.msgDiscovered': '步骤 2 完成：已自动识别新表空间结构并生成 v1.1 扩展方案（可在下方展开技术 Diff）。',
  'evo.msgValidatedPass': '步骤 3 完成：语义一致性与 120cm 内涝红线校验全部通过，已批准绑定 v1.1。',
  'evo.msgValidatedFail': '校验未通过，请展开下方技术证据排查。',
  'evo.msgApplied':
    '步骤 4 完成：v1.1 已热切上线（本次实测 {duration}），3D 舞台已长出 {count} 座蓝紫色暴雨排水井与新数据源柱体！',
  'evo.msgRolledBack': '已无损切回 v1.0（本次实测 {duration}）。',

  'error.staticFreeSparql':
    '当前为纯前端静态模式（预编译改写 + 本地 PostGIS WASM），自由 SPARQL 编辑执行仅限 HTTP 后端模式（VITE_RUNTIME_MODE=http 连接 Ontop 5.2.1）。请点选上方预置业务查询实时执行 PostGIS 空间计算。',
  'error.v11NotSupported':
    '当前本体版本 v1.0 尚未激活 v1.1 暴雨排水扩展，请先在「动态扩展」完成 v1.1 热切上线。',
  'error.hydroMissing':
    '源表 hydro.stormwater_drain_nodes 尚未写入，请先执行步骤 1 接入暴雨排水井数据源。',
  'error.rowVersionConflict': '检测到行版本冲突：已有更新的操作生效，请刷新追溯记录并按逆序撤回。',
  'error.alreadyRolledBack': '该操作已被撤回，请刷新操作追溯列表。',
  'error.opNotFound': '未找到对应的操作追溯记录。',
  'error.actionInProgress': '已有操作正在执行中，请稍候。',
  'error.generic': '操作执行异常：{detail}',
} as const;

export type WaterMessageKey = keyof typeof WATER_ZH;

const WATER_EN: Record<WaterMessageKey, string> = {
  'page.title': 'Urban Lifeline Smart Water Network · VKG + GeoSPARQL + Dynamic Ontology 3D Demo',

  'common.toggleLabel': 'EN · 中文',
  'common.portalBackLabel': '← All Demos',
  'common.portalBackTitle': 'Back to all industrial demos portal',
  'common.close': 'Close',

  'topbar.heading': 'Urban Water Lifeline · Dynamic Ontology AI Console',
  'topbar.kpisAria': 'Core Operating KPIs',
  'topbar.kpiHospital': 'Hospital Pressure',
  'topbar.kpiLeak': 'Active Leakage',
  'topbar.kpiVersion': 'Ontology',
  'topbar.tourBtn': '✦ Guided Tours (4)',
  'topbar.tourBtnTitle': 'Open 4 interactive guided tour scenarios',
  'topbar.viewAria': 'View switcher',
  'topbar.viewPhysical': '3D Network',
  'topbar.viewLayers': 'VKG Layers',
  'topbar.resetBtn': '↺ Reset',
  'topbar.resetBtnTitle':
    'Reset operational network to v1.0 baseline while preserving the full PROV-O audit chain',
  'topbar.themeLight': '☀ Light',
  'topbar.themeDark': '☾ Dark',
  'topbar.themeToggleTitle': 'Toggle light/dark theme',
  'topbar.drawerCollapse': 'Hide Panel ⟩',
  'topbar.drawerExpand': '⟨ Open Panel',
  'topbar.drawerCollapseTitle': 'Collapse workbench drawer',
  'topbar.drawerExpandTitle': 'Expand workbench drawer',

  'drawer.ariaLabel': 'Water Emergency Workbench Drawer',
  'drawer.tabQuery': 'Insights',
  'drawer.tabKinetic': 'AI & Guardrails',
  'drawer.tabAudit': 'Audit Trail',
  'drawer.tabEvolution': 'Evolution',

  'runtime.stripTitle':
    'Precompiled Rewrites + In-Browser PostGIS (PGlite WASM) Spatial Queries · EPANET 2.2 WASM Live Hydraulics · Local Verifiable Audit (SHA-256 PROV-O)',
  'runtime.pillPostgis': 'Local PostGIS (PGlite WASM)',
  'runtime.pillEpanet': 'EPANET 2.2 WASM Hydraulics',
  'runtime.pillAudit': 'Local Audit (SHA-256 PROV-O)',
  'runtime.stage.idle.label': 'Preparing in-browser local engine...',
  'runtime.stage.idle.detail': 'Zero-backend browser mode: PostGIS WASM + EPANET 2.2 WASM',
  'runtime.stage.creating.label': 'Initializing in-browser PostGIS engine...',
  'runtime.stage.creating.detail':
    'Loading PGlite + PostGIS 3.7 WASM spatial extension (~5-8s on cold start)',
  'runtime.stage.pgliteReady.label': 'PostGIS engine booted; creating spatial schemas...',
  'runtime.stage.pgliteReady.detail':
    'Enabling PostGIS spatial projections and isolated multi-schema tables',
  'runtime.stage.ddl.label': 'Creating multi-schema PostGIS tables & GIST indexes...',
  'runtime.stage.ddl.detail':
    'Initializing spatial tables across gis / hydraulic / ops / audit schemas',
  'runtime.stage.epanet.label': 'Loading pipe hydraulic model (EPANET 2.2 WASM)...',
  'runtime.stage.epanet.detail':
    'Loading official Net1.inp looped network and solving initial burst hydraulics',
  'runtime.stage.ready.label': 'In-browser local engine ready',
  'runtime.stage.ready.detail': 'PostGIS WASM + EPANET 2.2 WASM + W3C SHACL + SHA-256 PROV-O',
  'runtime.stage.http.label': 'HTTP backend connected',
  'runtime.stage.http.detail': 'FastAPI + PostGIS 16 + Ontop 5.2.1',
  'runtime.stage.error.label': 'In-browser local engine initialization failed',

  'toast.snapshotFailed': 'Failed to refresh authoritative network snapshot: {detail}',
  'toast.actionFailed': 'Operation failed: {detail}',
  'toast.valvesCommitted': 'Valve operation committed.',
  'toast.recklessBlocked':
    'SHACL guardrail blocked action: detected {count} hospital/hydrant under-pressure violations; transaction rolled back!',
  'toast.safeBundleAccepted':
    'Compliant bundle committed ({opId})! Leakage eliminated; hospitals and hydrants restored above safety threshold.',
  'toast.actionBlocked': 'Action blocked by SHACL guardrail: {detail}',
  'toast.noRollbackOp':
    'No reversible operation found to roll back yet (run the safe isolation bundle first).',
  'toast.rollbackSuccess':
    'Row-version checks passed and rolled back {opId}; network hydraulics restored with audit entry chained.',
  'toast.v11Applied':
    'Ontology hot-switched to v1.1 ({duration}); {count} stormwater drain spatial nodes are now live on the 3D stage.',
  'toast.demoResetDone':
    'Demo reset to v1.0 baseline ({count} tamper-evident PROV-O records preserved in {sec}s).',
  'toast.burstInjected':
    'Injected main trunk P-21 pipe burst (3D hydraulics and burst ripples synced live).',

  'switching.toV11': 'Operational DB stays online; query layer switching to v1.1...',
  'switching.toV10': 'Operational DB stays online; query layer switching back to v1.0...',
  'duration.ms': '{ms} ms',
  'duration.sec': '{sec} s',

  'stage.stepsAria': 'Cross-system query 4-stage progress',
  'stage.step1': 'Ontology Reasoning',
  'stage.step2': 'R2RML Rewriting',
  'stage.step3': 'Live SQL Pushdown',
  'stage.step4': 'Fused Result',
  'stage.webglFallback':
    '3D WebGL fallback: {error} (use the top-left 2D minimap and right workbench drawer)',
  'stage.minimapToggleTitle': 'Toggle 2D network minimap',
  'stage.minimapBtn': '🗺 Minimap {arrow}',
  'stage.autoRotateTitle': 'Toggle camera auto-orbit',
  'stage.autoRotatePause': '⏸ Orbit',
  'stage.autoRotatePlay': '▶ Orbit',
  'stage.resetViewTitle': 'Reset camera view',
  'stage.resetView': '↺ Reset',
  'stage.replayQueryTitle': 'Replay cross-DB particle query stream',
  'stage.replayQuery': '▶ Replay',

  'minimap.title': 'Click minimap to focus the 3D camera',
  'minimap.aria': 'Interactive 2D network minimap',
  'minimap.captionLeft': '2D Network Plan',
  'minimap.captionRight': 'EPSG:4326 · Click to Focus',

  'inspector.kind.facility': 'FACILITY',
  'inspector.kind.valve': 'VALVE',
  'inspector.kind.pipe': 'PIPE',
  'inspector.kind.node': 'NODE',
  'inspector.kind.crew': 'CREW',
  'inspector.kind.drain': 'DRAIN',
  'inspector.kind.leak': 'LEAK',
  'inspector.facilityId': 'Facility ID',
  'inspector.type': 'Type',
  'inspector.criticalBadge': 'Critical',
  'inspector.servedByNode': 'Served Node',
  'inspector.pressure': 'Pressure',
  'inspector.redlineSuffix': 'min {min}m',
  'inspector.pressureDrop': 'Pressure Drop',
  'inspector.valveId': 'Valve ID',
  'inspector.role': 'Role',
  'inspector.status': 'Status',
  'inspector.pipeId': 'Pipe ID',
  'inspector.crewTeam': 'Ops Team',
  'inspector.quickCloseValve': 'Test Closing Valve (Run SHACL Check)',
  'inspector.segmentId': 'Pipe ID',
  'inspector.endpoints': 'Endpoints',
  'inspector.specMaterial': 'Spec & Material',
  'inspector.flow': 'Flow Rate',
  'inspector.nodeId': 'Node ID',
  'inspector.alertLevel': 'Alert Level',
  'inspector.crewId': 'Crew ID',
  'inspector.specialty': 'Specialty',
  'inspector.workOrder': 'Work Order',
  'inspector.standby': 'Standby (Idle)',
  'inspector.drainId': 'Drain ID',
  'inspector.waterLevel': 'Water Level',
  'inspector.threshold': 'Alert ≥ {threshold} cm',
  'inspector.rainfall': 'Rainfall',
  'inspector.leakHeading': 'Burst Alert · {leakId}',
  'inspector.burstPipe': 'Burst Pipe',
  'inspector.leakFlow': 'Leak Flow',
  'inspector.maxDrop': 'Max Drop',

  'flywheel.aria': 'Data Flywheel & Operational Loop',
  'flywheel.title': 'Data Flywheel · Closed Loop',
  'flywheel.loops': '{count} loops',
  'flywheel.stepCenter': 'STEP {step}/{total}',
  'flywheel.readyCenter': 'VKG LOOP',
  'flywheel.readyLabel': 'Ready',
  'flywheel.readyNote': 'Start a tour or click a ring to inspect the 5-stage loop.',

  'tour.scenariosAria': 'Switch guided tour scenario',
  'tour.modeAuto': '🎬 Auto Demo',
  'tour.modeManual': '👆 Guided',
  'tour.ctaFallback': 'Run Step Action',
  'tour.ctaRunning': 'Running: {label}...',
  'tour.ctaDone': '✓ Completed · {label}',
  'tour.ctaRetry': 'Retry: {label}',
  'tour.loadingFallback': 'Executing live request...',
  'tour.retry': 'Retry',
  'tour.retryAction': 'Retry Action',
  'tour.skip': 'Skip (Esc)',
  'tour.prev': 'Prev',
  'tour.pause': 'Pause',
  'tour.resume': 'Resume',
  'tour.finish': 'Explore',
  'tour.next': 'Next',

  'query.headTitle': 'Cross-System Spatial Insights',
  'query.headSubtitle': 'Zero Data Movement · Federated GIS, Hydraulics & Ops',
  'query.ontologyTag': 'Ontology {version}',
  'query.schema.gis': 'GIS Spatial',
  'query.schema.hydraulic': 'Hydraulic',
  'query.schema.ops': 'Ops Crews',
  'query.schema.hydro': 'Stormwater (v1.1)',
  'query.v11LockHint': 'Unlock via v1.1 Evolution tab',
  'query.preset.leak_affected_facilities.title':
    'Sensitive Buildings Under Pressure Drop Within 500m of Burst',
  'query.preset.leak_affected_facilities.subtitle':
    'geof:distance -> ST_DistanceSphere · Across hydraulic + gis Schemas · OWL 2 QL Subclass Expansion',
  'query.preset.nearby_isolation_valves.title':
    'Available Isolation Valves Within 650m of Burst Location',
  'query.preset.nearby_isolation_valves.subtitle':
    'geof:distance -> ST_DistanceSphere · Across hydraulic + gis Schemas',
  'query.preset.nearest_idle_crew.title':
    'Nearest Idle Repair Crews Ranked by Spatial Distance',
  'query.preset.nearest_idle_crew.subtitle':
    'geof:distance -> ST_DistanceSphere · Across hydraulic + ops Schemas',
  'query.preset.low_pressure_zone_overlay.title':
    'Low-Pressure Risk Pipes & Sensitive Facility Zone Overlay',
  'query.preset.low_pressure_zone_overlay.subtitle':
    'geof:sfIntersects + geof:sfWithin -> ST_Intersects + ST_Within · Across gis + hydraulic',
  'query.preset.stormwater_v11_coupled.title':
    '[v1.1 Evolved] Stormwater Drain Flood & Water-Main Burst Joint Defense',
  'query.preset.stormwater_v11_coupled.subtitle':
    's4watr:StormwaterDrain · geof:distance + geof:sfWithin -> ST_DistanceSphere + ST_Within · hydro + hydraulic + gis',
  'query.preset.custom.title': 'Custom GeoSPARQL Query',
  'query.preset.custom.subtitle': 'Live Ontop 5.2.1 reformulation to PostGIS spatial SQL',
  'query.resultPlaceholderTitle': 'Live Federated Query Results',
  'query.resultMeta': '{count} rows matched · Federated latency {ms} ms',
  'query.resultEmptyHint':
    'Select a scenario above to execute federated spatial computation in place',
  'query.zeroCopyTag': 'Zero ETL · {count} hits',
  'query.loading': 'Computing cross-schema spatial predicates in place...',
  'query.noRows':
    'No matching rows in current state (inject a pipe burst first if on clean baseline)',
  'query.evidenceSummaryBrowser':
    'Technical Evidence (Precompiled Rewrites + Local PostGIS {fns})',
  'query.evidenceSummaryHttp':
    'Technical Evidence (GeoSPARQL -> PostGIS {fns} / Custom Query)',
  'query.modeBrowser': 'Precompiled Rewrites + Local PostGIS (PGlite WASM) Live Spatial Query',
  'query.modeHttp': 'Cross-Schema Virtual Spatial Query (Single PostGIS Multi-Schema)',
  'query.sparqlTitle': 'GeoSPARQL Source',
  'query.sqlTitleBrowser': 'Precompiled Ontop SQL -> Local PostGIS (PGlite WASM)',
  'query.sqlTitleHttp': 'Ontop /ontop/reformulate -> PostGIS SQL',
  'query.sqlSubBrowser': 'Live Browser PostGIS 3.7 WASM Execution',
  'query.sqlSubHttp': 'Read-only role ontop_ro',
  'query.customHeadHttp': 'Custom GeoSPARQL Playground (Live Ontop 5.2.1)',
  'query.customHeadBrowser': 'Ad-hoc SPARQL Editor (HTTP Backend Mode Only)',
  'query.customReadonlyTag': 'Static Read-Only · HTTP Mode Only',
  'query.customReadonlyDesc':
    'Running in zero-backend browser mode (precompiled OBDA + local PostGIS WASM). Free-form ad-hoc SPARQL rewriting requires HTTP mode (VITE_RUNTIME_MODE=http with Ontop server).',
  'query.customAria': 'Custom GeoSPARQL query editor',
  'query.customRunBtn': '▶ Run & Inspect PostGIS SQL Rewrite',
  'query.customDisabledBtn': 'Free SPARQL Requires HTTP Mode',

  'kinetic.headTitle': 'AI Emergency Response & Hospital Guardrails',
  'kinetic.headSubtitle':
    'Hydraulic pre-simulation + SHACL validation: violations roll back, safe plans commit',
  'kinetic.injectBurstBtn': '⚡ Inject Burst',
  'kinetic.resetBaselineBtn': '⟳ Baseline',
  'kinetic.recklessTag': 'Counter-Example · SHACL Hard Block',
  'kinetic.recklessTitle': 'Reckless Upstream Trunk Shutoff (V-TRUNK-111/112)',
  'kinetic.recklessDesc':
    'Hydraulic pre-sim shows Central General Hospital pressure plunges to 0.66 mH₂O (<15m guardrail); SHACL blocks and rolls back with zero DB writes.',
  'kinetic.recklessBtn': '✕ Probe Reckless Shutoff (Test SHACL Block)',
  'kinetic.safeTag': 'Safe Plan · SHACL Compliant',
  'kinetic.safeTitle': 'Targeted Isolation + Loop Boost + Nearest Crew',
  'kinetic.safeDesc':
    'Close only V-ISO-21A/B flanking the burst + boost PUMP-9 to 1.15x + dispatch nearest CREW-01; zero leakage and >78 mH₂O across all critical facilities.',
  'kinetic.safeBtn': '✓ Execute Safe Bundle (Isolate + Boost + Audit)',
  'kinetic.manualSummary': 'Manual Dispatch Controls (Valves / Pump Speed / Repair Crew)',
  'kinetic.customValvesLabel': 'Custom Valve Combination',
  'kinetic.valveClosed': 'Closed',
  'kinetic.valveTrunk': 'Trunk',
  'kinetic.valveBypass': 'Bypass',
  'kinetic.valveIso': 'Iso',
  'kinetic.closeSelected': 'Close Selected ({count})',
  'kinetic.openSelected': 'Open Selected',
  'kinetic.pumpLabel': 'Booster Pump Speed (Max Safe 1.35x): ',
  'kinetic.pumpSliderAria': 'Booster pump speed multiplier',
  'kinetic.pumpApply': 'Apply Pump {speed}x',
  'kinetic.pumpOverLimitSuffix': ' (Exceeding 1.35x triggers SHACL block)',
  'kinetic.crewLabel': 'Dispatch Individual Repair Crew',
  'kinetic.crewSelectAria': 'Select repair crew',
  'kinetic.crewBtn': 'Dispatch Crew',
  'kinetic.verdictTitle': 'SHACL Guardrail Verdict & Hospital Pressure Preview',
  'kinetic.verdictMeta': 'Action: {action} · Leakage {leak} L/s',
  'kinetic.verdictIdle':
    'Run any action above to preview hospital and fire hydrant pressure compliance',
  'kinetic.tagAccepted': 'SHACL Passed · Committed',
  'kinetic.tagBlocked': 'SHACL Blocked · Rolled Back',
  'kinetic.emptyGuide':
    'Start with "✕ Probe Reckless Shutoff" to observe the <15m hospital SHACL block, then click "✓ Execute Safe Bundle" to verify zero-leakage restoration.',
  'kinetic.simLeak': 'Simulated Leak: {leak} L/s',
  'kinetic.simMinP': 'Network Min Pressure: {pressure} mH₂O',
  'kinetic.opIdLabel': 'PROV-O ID: ',
  'kinetic.criticalBarsTitle':
    'Critical Facility Pressures (Lifeline Threshold ≥ 15.0 mH₂O)',
  'kinetic.pressureViolation': '✕ Under-Pressure',
  'kinetic.thresholdTitle': '15.0 mH2O lifeline guardrail',
  'kinetic.evidenceBrowser':
    'Technical Evidence (EPANET 2.2 WASM Hydraulics + W3C SHACL · {count} sh:Violation)',
  'kinetic.evidenceHttp': 'Technical Evidence (PySHACL Raw Report · {count} sh:Violation)',
  'kinetic.evidenceBodyMeta': 'Ephemeral validation graph ({triples} triples) · Shapes ',
  'kinetic.evidenceBodyNoteBrowser':
    ' (EPANET 2.2 WASM hydraulics + shacl-engine W3C SHACL inside PGlite tx; violations trigger tx.rollback())',
  'kinetic.evidenceBodyNoteHttp': ' (local rdflib + pyshacl inside PostgreSQL transaction)',
  'kinetic.conformsTrue': 'sh:conforms = true (0 violations; transaction committed safely).',

  'receipt.accepted.browser':
    'All W3C SHACL guardrails passed; action committed atomically in PGlite and chained to SHA-256 PROV-O.',
  'receipt.rejected.browser':
    'SHACL guardrail detected lifeline pressure or operational violations; PGlite executed tx.rollback() leaving the network untouched.',
  'receipt.accepted.http':
    'All SHACL guardrails passed; action committed to PostgreSQL and chained to SHA-256 PROV-O.',
  'receipt.rejected.http':
    'SHACL guardrail detected lifeline pressure or operational violations; transaction rolled back leaving the database untouched.',

  'rule.CriticalFacilityMinPressureProp.simulatedPressureM':
    'SHACL Pressure Guardrail Violation: simulated pressure at critical facility (hospital/hydrant) falls below the 15.0 mH2O lifeline threshold; transaction rolled back.',
  'rule.PumpMaxSpeedProp.speedMultiplier':
    'SHACL Pump Safety Violation: booster speed multiplier exceeds the 1.35x mechanical limit (burst shock protection); action rejected.',
  'rule.RepairCrewIdleProp.priorStatus':
    'SHACL Dispatch Violation: selected repair crew is not IDLE and cannot be double-dispatched.',
  'rule.JunctionMinPressureProp.simulatedPressureM':
    'SHACL Junction Stability Violation: proposed action causes a monitored junction to drop below 5.0 mH2O (under-pressure / siphon risk).',
  'rule.StormwaterMaxLevelProp.waterLevelCm':
    'SHACL Stormwater Flood Guardrail (v1.1): drain water level >= 120.0 cm flood threshold; trigger joint drainage defense and prohibit nearby depressurization excavation.',

  'audit.headTitle': 'Full-Chain Audit Trail & One-Click Undo',
  'audit.subtitleBrowser':
    'Local Verifiable Audit (SHA-256 PROV-O) · Row-version checked rollback',
  'audit.subtitleHttp':
    'Tamper-evident PROV-O SHA-256 audit log with row-version checked rollback',
  'audit.chainValid': 'Chain Valid · {count} records',
  'audit.chainBroken': 'Broken @ {brokenAt}',
  'audit.refreshBtn': '↻ Verify',
  'audit.empty': 'No PROV-O audit records yet',
  'audit.rolledBackTag': 'Rolled Back',
  'audit.rollbackOfTag': 'Undo {opId}',
  'audit.rollbackBtn': '↶ Undo',
  'audit.metaLine': 'Actor {actor}',
  'audit.opIdPrefix': 'ID ',
  'audit.evidenceBrowser':
    'Technical Evidence (Local Verifiable SHA-256 PROV-O & Before/After JSON)',
  'audit.evidenceHttp': 'Technical Evidence (PROV-O SHA-256 Hash Chain & Before/After JSON)',
  'audit.jsonBeforeLabel': 'Targets / Before',
  'audit.jsonAfterLabel': 'After State',

  'audit.action.seed_baseline': 'Seed Baseline Hydraulics',
  'audit.action.inject_burst': 'Inject Pipe Burst',
  'audit.action.close_valves': 'Valve Control',
  'audit.action.adjust_pump_boost': 'Pump Boost Adjustment',
  'audit.action.dispatch_repair_crew': 'Dispatch Repair Crew',
  'audit.action.emergency_bundle': 'Targeted Isolation + Boost + Crew Bundle',
  'audit.action.rollback': 'Version-Checked Rollback',
  'audit.action.evolve_apply': 'Ontology Hot-Switch Upgrade',
  'audit.action.evolve_rollback': 'Ontology Version Rollback',
  'audit.action.demo_reset': 'Demo Baseline Reset (Audit Preserved)',

  'evo.titleBrowser': 'Dynamic Evolution · Millisecond Stormwater Onboarding',
  'evo.titleHttp': 'Dynamic Evolution · 10-Second Stormwater Onboarding',
  'evo.subtitle':
    'Zero application code edits: onboard new department sensor data in 4 controlled steps',
  'evo.versionTag': 'Active {version}',
  'evo.switchingNote':
    'Existing PostGIS tables stay online with zero downtime; measured latency appears on completion.',
  'evo.measuredElapsed': 'Measured hot-switch / rollback latency: {duration}',
  'evo.step1Title': 'Provision Stormwater Drain Sensor Source',
  'evo.step1Desc':
    'Create and seed 6 stormwater drain nodes with live water levels (including 2 flood-alert nodes >= 120cm).',
  'evo.step1DoneBtn': '✓ Drains Provisioned (Re-sync)',
  'evo.step1Btn': '1. Provision 6 Stormwater Drains',
  'evo.step2Title': 'Introspect Spatial Schema & Draft v1.1 Extension',
  'evo.step2Desc':
    'Introspect columns and PostGIS SRID metadata to generate a reviewable v1.1 extension package with zero hand-coded APIs.',
  'evo.step2DoneBtn': '✓ v1.1 Package Drafted (Re-scan)',
  'evo.step2Btn': '2. Introspect & Draft v1.1 Package',
  'evo.step3Title': 'Pre-Release Validation & Safety Approval',
  'evo.step3Desc':
    'Verify semantic consistency and the 120cm stormwater flood SHACL guardrail before approving v1.1.',
  'evo.step3DoneBtn': '✓ Validated & Approved v1.1',
  'evo.step3Btn': '3. Validate & Approve v1.1',
  'evo.step4Title': 'Zero-Downtime Hot-Switch / Lossless Rollback',
  'evo.step4DescBrowser':
    'Operational DB stays online; PGlite switches semantic versions atomically in milliseconds and spawns new 3D pillars & drains immediately.',
  'evo.step4DescHttp':
    'Operational DB stays online; query layer hot-swaps in ~8-10 seconds and spawns new 3D pillars & drains immediately.',
  'evo.applyV11Btn': '▶ Hot-Switch v1.1',
  'evo.rollbackV10Btn': '↶ Rollback to v1.0',
  'evo.jumpV11QueryBtn': '★ Run Joint Flood Defense Insight',
  'evo.evidenceBrowser':
    'Technical Evidence (information_schema Columns / Precompiled Check + W3C SHACL Self-Test / Unified Diff)',
  'evo.evidenceHttp':
    'Technical Evidence (information_schema Columns / Ontop validate + pySHACL / Unified Diff)',
  'evo.proposalLabel': 'Proposal ',
  'evo.proposalStatus': ' · Status {status} · Source ',
  'evo.discoveredCols': 'information_schema Discovered Columns ({count} cols)',
  'evo.ontopValBrowser': 'Precompiled Ontop Check & PGlite Spatial Probe: ',
  'evo.ontopValHttp': 'Ontop Native validate: ',
  'evo.passed': 'Passed (rc=0)',
  'evo.failed': 'Failed',
  'evo.shaclValBrowser': 'W3C SHACL (shacl-engine) Self-Test: ',
  'evo.shaclValHttp': 'pyshacl Rule Samples: ',
  'evo.shaclSampleSummary': 'normal-pass={normal} · flood(142cm)-blocked={flood}',
  'evo.emptyDiffHint':
    'Complete Step 2 to inspect live PostGIS column introspection and v1.0 -> v1.1 Unified Diffs.',
  'evo.msgProvisioned':
    'Step 1 complete: seeded 6 stormwater drain sensors (including 2 flood-alert drains >= 120cm).',
  'evo.msgDiscovered':
    'Step 2 complete: introspected spatial schema and drafted v1.1 package (inspect Unified Diff below).',
  'evo.msgValidatedPass':
    'Step 3 complete: semantic validation and 120cm flood guardrail checks passed; v1.1 approved.',
  'evo.msgValidatedFail': 'Validation failed; expand technical evidence below to inspect.',
  'evo.msgApplied':
    'Step 4 complete: v1.1 hot-switched live ({duration}); {count} purple stormwater drains & hydro pillar are now on the 3D stage!',
  'evo.msgRolledBack': 'Losslessly rolled back to v1.0 ({duration}).',

  'error.staticFreeSparql':
    'Running in zero-backend browser mode (precompiled OBDA + local PostGIS WASM). Ad-hoc SPARQL execution requires HTTP mode (VITE_RUNTIME_MODE=http with Ontop 5.2.1). Select a preset spatial query above.',
  'error.v11NotSupported':
    'Active ontology v1.0 does not yet include the v1.1 stormwater extension. Hot-switch to v1.1 in the Evolution tab first.',
  'error.hydroMissing':
    'Source table hydro.stormwater_drain_nodes is not provisioned yet. Run Step 1 first.',
  'error.rowVersionConflict':
    'Row version conflict detected: a newer operation is active. Refresh audit trail and undo in reverse order.',
  'error.alreadyRolledBack':
    'This operation has already been rolled back. Refresh the audit trail.',
  'error.opNotFound': 'Audit operation record not found.',
  'error.actionInProgress': 'Another operation is currently in progress. Please wait.',
  'error.generic': 'Execution error: {detail}',
};

export const WATER_DICT: {
  zh: Readonly<Record<WaterMessageKey, string>>;
  en: Readonly<Record<WaterMessageKey, string>>;
} = {
  zh: WATER_ZH,
  en: WATER_EN,
};

export interface LocalizedMessage {
  key: WaterMessageKey;
  params?: TemplateParams;
}

const translateWater = createTranslator<WaterMessageKey>(WATER_DICT);

export function tWater(
  locale: Locale,
  key: WaterMessageKey,
  params?: TemplateParams,
): string {
  return translateWater(key, params, locale);
}
