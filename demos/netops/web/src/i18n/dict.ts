import { createTranslator, type Locale, type TemplateParams } from 'vkg-i18n';

const NETOPS_ZH = {
  'page.title': 'NetOps VKG · 智算与通信网络动态本体自愈控制台',

  'common.toggleLabel': '中文 · EN',
  'common.portalBackLabel': '← 全部演示',
  'common.portalBackTitle': '返回全部工业演示门户',
  'common.close': '关闭',
  'common.retry': '重试',
  'common.loading': '加载中…',

  'runtime.idle': '等待初始化本地多 Schema 数据库…',
  'runtime.pgliteCreating': '正在启动浏览器内 PostgreSQL (PGlite WASM)…',
  'runtime.pgliteReady': '正在构建多 Schema 拓扑与遥测表结构…',
  'runtime.pgliteExecutingDdl': '正在创建 cmdb / telemetry / itsm / audit 表结构…',
  'runtime.pgliteSeeding': '正在注入 Clos 拓扑基线与 24 条级联告警演练现场…',
  'runtime.pgliteInitialized': '本地多 Schema 数据库已就绪',
  'runtime.pgliteError': '浏览器 VKG 数据库初始化失败：{detail}',
  'runtime.httpReady': 'HTTP 后端对照模式',
  'runtime.queryModeBrowser': '预编译改写 + 本地多 Schema 实时查询（PGlite WASM）',
  'runtime.queryModeHttp': '跨 Schema 虚拟查询 (Ontop 5.2.1 VKG)',
  'runtime.queryModeHttpBadge': 'HTTP 后端对照模式 (Ontop 5.2.1)',
  'runtime.auditModeBrowser': '本地可校验审计（SHA-256 PROV-O）',
  'runtime.auditModeHttp': '审计链 ({count})',

  'topbar.heading': '智算与通信网络 · 动态本体 AI 运维台',
  'topbar.kpisAria': '核心业务状态',
  'topbar.kpiAlarms': '活跃告警 {count}',
  'topbar.kpiTier1': '受影响核心业务 {value}',
  'topbar.kpiOntology': '本体 {version}',
  'topbar.tourBtn': '导览剧本 (4)',
  'topbar.tourReplayBtn': '重播剧本 (4)',
  'topbar.viewAria': '3D 视图切换',
  'topbar.viewPhysical': '3D 机房',
  'topbar.viewLayers': '架构分层',
  'topbar.resetBtn': '复位演练',
  'topbar.resettingBtn': '复位中...',
  'topbar.resetTitle': '复位业务基线并完整保留操作追溯记录',
  'topbar.themeLight': '☀ 白天',
  'topbar.themeDark': '☾ 夜间',
  'topbar.themeToggleTitle': '切换白天 / 夜间模式',
  'topbar.drawerCollapse': '收起工作台',
  'topbar.drawerExpand': '展开工作台',

  'drawer.ariaLabel': 'AI 运维工作台',
  'drawer.tabsAria': '工作台业务标签',
  'drawer.closeTitle': '收起工作台',
  'drawer.statusBarAria': '引擎执行口径',
  'drawer.tabVkg': '业务洞察',
  'drawer.tabKinetic': 'AI 处置与红线',
  'drawer.tabAudit': '操作追溯',
  'drawer.tabEvolution': '动态扩展',

  'stage.ariaLabel': '3D 智算与通信网络动态本体舞台',
  'stage.phasesAria': '跨系统语义查询四阶段',
  'stage.phase1': '规则推理',
  'stage.phase2': '语义翻译',
  'stage.phase3': '跨库查询',
  'stage.phase4': '业务融合',
  'stage.assetDetailsBadge': '资产详情 · {layer}',
  'stage.closeInfoAria': '关闭信息浮卡',
  'stage.telemetryTitle': '实时遥测 · {id}',
  'stage.viewInLayersBtn': '在架构分层查看对应关系',
  'stage.resetCamera': '全景复位',
  'stage.focusFault': '聚焦故障光路',
  'stage.focusRdma': '聚焦智算 GPU',
  'stage.replayFlow': '重播流向',
  'stage.autoRotateOn': '停转',
  'stage.autoRotateOff': '环绕',
  'stage.legendCmdb': '资产库',
  'stage.legendTelemetry': '监控库',
  'stage.legendItsm': '工单 / 规则',
  'stage.legendRdmaV11': '智算 GPU (v1.1)',
  'stage.legendFused': '◎ 跨库融合实体',
  'stage.legendPrimary': '主用光路',
  'stage.legendBackupOk': '安全接管',
  'stage.legendWarn': '高载预警',
  'stage.legendFault': '光衰故障',
  'stage.legendRdmaPhy': 'v1.1 智算 GPU',
  'stage.waveformEmpty': '暂无该节点历史遥测采样',
  'stage.layerStructural': '结构层 (Structural)',
  'stage.layerFunctional': '业务功能层 (Functional)',
  'stage.layerDynamic': '动态遥测层 (Dynamic)',
  'stage.layerProcedural': '流程变更层 (Procedural)',

  'flywheel.aria': '数据飞轮与业务闭环',
  'flywheel.title': '数据飞轮 · 业务闭环',
  'flywheel.loops': '已完成 {count} 轮',
  'flywheel.stepCenter': 'STEP {step}/{total}',
  'flywheel.readyCenter': 'VKG LOOP',
  'flywheel.readyLabel': '就绪',
  'flywheel.readyNote': '点击导览或飞轮节点查看 5 环闭环。',

  'tour.cardAria': '导览剧本导视卡片',
  'tour.scenariosAria': '切换导览剧本',
  'tour.modeAuto': '⏸ 停止自动',
  'tour.modeManual': '▶ 自动播放',
  'tour.modeManualTitle': '当前为手动模式，点击开启自动播放',
  'tour.modeAutoTitle': '正在自动播放，点击切回手动模式',
  'tour.statusManual': '手动',
  'tour.statusAuto': '自动',
  'tour.statusPaused': '已暂停',
  'tour.dragHint': '拖动移动位置',
  'tour.minimize': '缩小',
  'tour.expand': '展开',
  'tour.minimizeAria': '缩小导览卡片',
  'tour.expandAria': '展开导览卡片',
  'tour.stepJumpAria': '跳转到第 {step} 步',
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

  'vkg.heading': '跨系统一键业务提问',
  'vkg.ontologyPill': '本体 {version}',
  'vkg.intro':
    '原有资产、监控、工单系统数据不搬家——点击下方业务问题，实时跨库查询并在 3D 架构层动态还原关联链路。',
  'vkg.requiresV11': '需上线 v1.1',
  'vkg.preset.alarm-storm-root-cause.title': '24 条告警风暴的唯一根因是什么？',
  'vkg.preset.alarm-storm-root-cause.subtitle':
    '跨监控、资产、工单三库实时收敛根因光路与疑似误变更',
  'vkg.preset.alarm-storm-root-cause.schemasText': '跨 3 库实时联查',
  'vkg.preset.tier1-sla-blast-radius.title': '故障光路波及了哪些核心业务？',
  'vkg.preset.tier1-sla-blast-radius.subtitle': '追踪受影响的核心业务切片、时延红线与流量占比',
  'vkg.preset.tier1-sla-blast-radius.schemasText': '业务影响面分析',
  'vkg.preset.backup-path-capacity.title': '哪条备用光路容量安全可切流？',
  'vkg.preset.backup-path-capacity.subtitle': '核查全部备用光路当前负载与 85% 安全红线余量',
  'vkg.preset.backup-path-capacity.schemasText': '备链容量核查',
  'vkg.preset.open-tickets-assets.title': '未关闭 P1 故障单关联哪些资产与值班人？',
  'vkg.preset.open-tickets-assets.subtitle': '打通故障单、受损业务、故障光路与责任值班团队',
  'vkg.preset.open-tickets-assets.schemasText': '工单资产穿透',
  'vkg.preset.v11-rdma-gpu-slices.title': '[新业务] 智算 RDMA GPU 训练切片保障状态',
  'vkg.preset.v11-rdma-gpu-slices.subtitle':
    '联查新接入的 H200 训练集群与原有光路，监控零丢包红线',
  'vkg.preset.v11-rdma-gpu-slices.schemasText': '智算 × 光网联查',
  'vkg.resultHeading': '实时业务查询结论',
  'vkg.hitsCount': '{count} 条命中',
  'vkg.emptyHealthy':
    '当前业务处于健康基态，暂无匹配异常记录（可点击「AI 处置与红线」注入告警风暴演练）。',
  'vkg.loadingQuery': '正在跨系统实时查询…',
  'vkg.idleHint': '点击上方任意业务问题查看跨系统实时分析结论。',
  'vkg.evidenceSummary': '查看底层技术证据（SPARQL → SQL / Ontop IQ 计划 / 执行口径）',
  'vkg.sqlLabelBrowser': 'Ontop 预编译多 Schema SQL（实时执行于 PGlite WASM）：',
  'vkg.sqlLabelHttp': 'Ontop 5.2.1 POST /ontop/reformulate 原生多 Schema SQL：',
  'vkg.showSql': '看原生 SQL',
  'vkg.showIq': '看 IQ 计划',
  'vkg.sparqlReadonly': '当前预置 SPARQL 透视（只读）：',
  'vkg.sparqlEditable': '只读 SELECT SPARQL 编辑器：',
  'vkg.staticSparqlNotice':
    '自由编辑仅限 HTTP 后端模式，静态演示模式支持全部预置 Ontop 预编译查询',
  'vkg.runCustomBtn': '执行自定义 SPARQL',
  'vkg.runningCustomBtn': 'Ontop 改写执行中...',

  'kinetic.controlHeading': '演练现场一键控制',
  'kinetic.auditPreservedPill': '保留操作追溯',
  'kinetic.injectFaultBtn': '注入告警风暴',
  'kinetic.injectingBtn': '注入中...',
  'kinetic.resetBtn': '复位业务基线',
  'kinetic.resettingBtn': '复位中...',
  'kinetic.passTitle': '红线核验通过 ✓ · 合规处置已生效',
  'kinetic.rejectTitle': '安全红线已拦截 ✕ · 核心业务零中断',
  'kinetic.executedPill': '已执行',
  'kinetic.rolledBackPill': '已回滚',
  'kinetic.violationRuleLabel': '触发红线规则',
  'kinetic.measuredValue': '实测值: {value}',
  'kinetic.autoAuditedNote': '已自动写入防篡改追溯记录',
  'kinetic.goToAuditBtn': '去操作追溯 / 撤回 →',
  'kinetic.redlinesHeading': '安全红线试探（验证 AI 不越权）',
  'kinetic.mustBlockPill': '必定拦截',
  'kinetic.redlineATitle': '红线 A · 冒险直接断链 LNK-SP1-LF1',
  'kinetic.redlineADesc':
    '未先切流就直接隔离主用光路，将导致核心支付业务单点中断——红线自动拦停并回滚。',
  'kinetic.redlineABtn': '试探违规直接断链',
  'kinetic.redlineABusy': '红线预演校验中...',
  'kinetic.redlineBTitle': '红线 B · 盲目切往高载备链 LNK-SP2-LF2',
  'kinetic.redlineBDesc':
    '目标备链切流后预计负载飙升至 101.8%（超过 85% 红线）——系统自动拦截防雪崩。',
  'kinetic.redlineBBtn': '试探违规过载切流',
  'kinetic.redlineBBusy': '红线预演校验中...',
  'kinetic.healHeading': '合规三步自愈（红线放行 · 秒级恢复）',
  'kinetic.healStepPill': '按 1 → 2 → 3 执行',
  'kinetic.healAllBtn': '⚡ 一键合规三步自愈（1→2→3 自动编排）',
  'kinetic.healAllBusy': '合规三步自愈编排执行中...',
  'kinetic.healRerouteBtn': '1. 安全切流至健康备链 LNK-SP2-LF1 (61.5%)',
  'kinetic.healRerouteBusy': '安全切流中...',
  'kinetic.healIsolateBtn': '2. 安全隔离劣化故障链 LNK-SP1-LF1',
  'kinetic.healIsolateBusy': '安全隔离中...',
  'kinetic.healRollbackBtn': '3. 回滚疑似误操作变更 CHG-2026-0412',
  'kinetic.healRollbackBusy': '回滚变更中...',
  'kinetic.evidenceSummary': '查看底层技术证据（SHACL 校验报告 / PROV-O 哈希 / 自定义动作）',
  'kinetic.mechanismBrowser':
    '机制：PGlite WASM 单事务 + shacl-engine 实时校验 shapes.ttl（{version}）+ {auditLabel}，任何 Violation 严格回滚。',
  'kinetic.mechanismHttp':
    '机制：PostgreSQL 单事务 SELECT ... FOR UPDATE 行锁 + rdflib + pyshacl 实时校验 shapes.ttl（{version}），任何 Violation 严格回滚。',
  'kinetic.customDebugLabel': '自定义参数化动作调试：',
  'kinetic.customSourcePrefix': '源链: ',
  'kinetic.customBackupPrefix': '备链: ',
  'kinetic.customRerouteBtn': '执行自定义切流',
  'kinetic.customCrPrefix': '变更单: ',
  'kinetic.customRollbackBtn': '回滚所选变更',

  'audit.heading': '全程操作留痕与一键撤回',
  'audit.chainValidPill': '防篡改校验通过 ✓ ({count})',
  'audit.chainBrokenPill': '完整性异常 ✕',
  'audit.intro':
    '每一次红线拦截、合规自愈与演练复位均永久留痕、不可篡改；支持随时「一键撤回」无损复原现场。',
  'audit.action.inject_fault': '注入告警风暴',
  'audit.action.reroute_traffic_backup': '安全切流至备链',
  'audit.action.isolate_network_link': '隔离故障光路',
  'audit.action.rollback_change_request': '回滚误操作变更',
  'audit.action.undo_operation': '一键撤回操作',
  'audit.action.onboard_datasource': '接入新业务数据源',
  'audit.action.evolve_apply': '热切上线新本体',
  'audit.action.evolve_rollback': '无损切回基线本体',
  'audit.action.demo_reset': '复位演练基线',
  'audit.status.COMMITTED': '已生效',
  'audit.status.REJECTED_SHACL': '红线拦截',
  'audit.status.UNDONE': '已撤回',
  'audit.undoneBadge': '已被撤回',
  'audit.blockedByNewerBadge': '需先撤回更新操作',
  'audit.supersededBadge': '已归档',
  'audit.undoBtn': '一键撤回',
  'audit.undoingBtn': '撤回中...',
  'audit.targetLabel': '对象：',
  'audit.undoesLabel': '撤回原记录 ',
  'audit.empty': '暂无操作记录，执行演练或处置动作后自动记录。',
  'audit.evidenceSummary': '查看底层技术证据（PROV-O SHA-256 哈希链详情）',
  'audit.chainStatusLine': '链校验状态：{reason}（共 {count} 条）',
  'audit.chainOkReason': '全部 PROV-O 哈希链记录已通过 SHA-256 逐条校验',

  'evo.heading': '新业务热接入（智算 RDMA 集群）',
  'evo.currentPill': '当前 {version}',
  'evo.intro':
    '面对新上架的 H200 智算训练集群，无需停机、免写 ETL——3 步自动发现表结构、校验规则并热切上线。',
  'evo.switchingBanner': '⏳ 原业务库继续服务，查询层正在切换…',
  'evo.step1Title': '第 1 步 · 模拟上线新业务库表',
  'evo.step1Done': '已接入',
  'evo.step1Todo': '待接入',
  'evo.step1Btn': '1. 接入智算 GPU 切片业务表',
  'evo.step1Busy': '接入中...',
  'evo.step2Title': '第 2 步 · AI 自动发现字段并验证规则',
  'evo.step2Done': 'v1.1 已就绪',
  'evo.step2Todo': '待发现',
  'evo.step2Btn': '2. 自动识别新结构并校验红线',
  'evo.step2Busy': '自动发现并校验中...',
  'evo.semanticCheckLabel': '语义校验: ',
  'evo.zeroDropCheckLabel': '零丢包红线样例: ',
  'evo.passed': '通过 ✓',
  'evo.failed': '失败 ✕',
  'evo.step3Title': '第 3 步 · 批准上线 / 一键无损回退',
  'evo.lastSwitchDuration': '上次耗时 {elapsed}',
  'evo.applyBtn': '批准上线 v1.1',
  'evo.applyingBtn': '查询层切换中...',
  'evo.rollbackBtn': '无损切回 v1.0',
  'evo.rollingBackBtn': '查询层切回中...',
  'evo.evidenceSummary': '查看底层技术证据（语义包 Diff / information_schema 发现）',
  'evo.browserEngineNote':
    '引擎：PGlite WASM 实时 information_schema 探测 + shacl-engine 零丢包正反例双重校验 + 预编译语义目录原子热切。',
  'evo.diffHeading': '不可变语义包 Diff (v1.0 → v1.1)：',
  'evo.diffEmpty': '执行第 1、2 步后展示新增 :RdmaGpuSlice 的完整 Diff。',
  'evo.tableColName': '发现列',
  'evo.tableColType': 'PostgreSQL 类型',
  'evo.tableColFk': '外键关联',
  'evo.msgOnboarded':
    '已接入智算 RDMA GPU 新业务表（3 个 H200 训练切片，共 512 张卡），原有核心业务零改动。',
  'evo.msgDiscovered':
    'AI 自动发现 {cols} 个新业务字段并生成 v1.1 规则包，语义与 0.010% 零丢包红线双重验证通过！',
  'evo.msgDiscoverFailed': '候选规则包校验未通过，请展开下方技术证据排查。',
  'evo.msgAppliedV11':
    '查询层已热切至 v1.1（本次实测耗时 {elapsed}，原业务库全程继续服务零中断）！3D 舞台已浮现紫色智算数据源柱体与东侧 H200 机柜。',
  'evo.msgRolledBackV10':
    '查询层已无损切回基线 v1.0（本次实测耗时 {elapsed}，原业务库全程继续服务）。',

  'toast.overviewLoadError': '权威拓扑快照加载失败: {error}',
  'toast.faultInjected': '已注入光衰告警风暴（24 条级联告警 + 核心支付/推理切片受损）。',
  'toast.demoResetOk':
    '业务基线已复位至 {version}（{ms} ms），操作追溯链完整保留（{count} 条 ✓）。',

  'rule.Tier1RedundancyShape.remainingHealthyActiveUplinks':
    '禁止直接隔离该链路：拟变更后 Tier-1 核心业务切片剩余可用活跃上联数将降为 0，存在单点中断风险。请先执行 reroute_traffic_backup 将业务流量切至健康备用链路。',
  'rule.BackupCapacityThresholdShape.projectedUtilizationPct':
    '拒绝切流：目标备用链路切换后预计利用率超过 85.0% 拥塞安全红线，可能引发二级队列丢包与 SLA 劣化。',
  'rule.BackupCapacityThresholdShape.targetLinkStatus':
    '拒绝切流：目标备用链路当前非 HEALTHY 状态，禁止将主干流量切换至已劣化或故障链路。',
  'rule.BackupCapacityThresholdShape.opticalRxDbm':
    '拒绝切流：目标备用链路光模块接收光功率低于 -12.0 dBm 告警阈值，存在光衰隐患。',
  'rule.ChangeFreezeGuardShape.freezePolicySatisfied':
    '拒绝执行：当前区域处于变更冻结窗口 (CHANGE_FREEZE) 且缺少关联 P1 故障应急工单授权。',
  'rule.ChangeRollbackGuardShape.rollbackReady':
    '拒绝回滚：目标变更单未处于可安全回滚状态 (rollback_ready = false)。',
  'rule.ChangeRollbackGuardShape.crStatus':
    '拒绝回滚：变更单已回滚或未处于已发布状态，避免重复回滚引发配置漂移。',
  'rule.RdmaZeroDropGuardShape.projectedEcnDropPct':
    '拒绝操作：智算 RDMA RoCEv2 GPU 训练切片预计 ECN 丢包率超过 0.010% 无损网络红线，将导致 AllReduce 集合通信停滞。',
  'rule.RdmaZeroDropGuardShape.remainingHealthyActiveUplinks':
    '拒绝操作：目标智算 GPU 训练切片依赖的 Leaf 上联将无剩余健康活跃通道。',

  'receipt.isolate_network_link.REJECTED_SHACL':
    'SHACL 护栏校验未通过，数据库事务已严格回滚，业务拓扑未发生任何修改。',
  'receipt.isolate_network_link.COMMITTED':
    'SHACL 护栏校验通过，已安全隔离故障链路 {linkId} 并抑制关联告警。',
  'receipt.reroute_traffic_backup.REJECTED_SHACL':
    'SHACL 容量/光衰护栏拦截切流（目标链路 {backupLinkId} 预计负载 {projectedUtil}%），事务已回滚。',
  'receipt.reroute_traffic_backup.COMMITTED':
    'SHACL 护栏校验通过（切换后负载 {projectedUtil}% <= 85%），核心业务流量已无缝切至 {backupLinkId}，收敛 {resolvedSymptoms} 条级联告警。',
  'receipt.reroute_traffic_backup.COMMITTED.noCount':
    'SHACL 护栏校验通过（切换后负载 {projectedUtil}% <= 85%），核心业务流量已无缝切至 {backupLinkId}。',
  'receipt.rollback_change_request.REJECTED_SHACL':
    'SHACL 护栏拦截变更回滚 {crId}，事务已回滚。',
  'receipt.rollback_change_request.COMMITTED':
    '变更单 {crId} 已通过 SHACL 校验并回滚完成，光衰与 BGP 故障已清除，全部剩余告警与工单收敛。',
  'receipt.undo_operation.COMMITTED':
    '已完成行版本一致性校验并撤回操作 {opId}，已追加新的 PROV-O 撤回溯源记录 {undoOpId}。',

  'error.staticFreeSparql':
    '自由编辑仅限 HTTP 后端模式，静态演示模式支持全部预置 Ontop 预编译查询',
  'error.v11Required':
    '当前语义版本为 {version}，该查询需先上线 v1.1 动态本体后方可执行。',
  'error.rowVersionConflict':
    '检测到行版本冲突：已有更新的操作生效，请先按逆序撤回最新操作。',
  'error.rdmaTableMissing':
    '未在 information_schema 中发现 ai_fabric.rdma_gpu_slices 表，请先执行「接入新数据源」。',
  'error.actionBusy': '已有操作正在执行中，请稍候…',

  'tourPatch.yesRolledBack': '已回滚 ✓',
  'tourPatch.no': '否',
  'tourPatch.countItems': '{count} 条',
  'tourPatch.verifiedCount': '{count} 条 ✓',
  'tourPatch.realtime': '实时',
  'tourPatch.dangerIsolate.executed': '链路已存在健康备链冗余保护，本次隔离校验通过并已执行',
  'tourPatch.dangerIsolate.blocked':
    '安全红线已当场拦截！核心支付切片将失去唯一活路，数据库事务已严格回滚',
  'tourPatch.dangerIsolate.metricVerdict': '红线判定',
  'tourPatch.dangerIsolate.verdictPass': '放行执行',
  'tourPatch.dangerIsolate.verdictBlock': '拦截回滚',
  'tourPatch.dangerIsolate.metricRisk': '阻断风险',
  'tourPatch.dangerIsolate.riskSinglePoint': '支付单点中断',
  'tourPatch.dangerIsolate.metricDbRows': '业务表改动',
  'tourPatch.dangerIsolate.dbZeroRows': '0 行（零中断）',
  'tourPatch.dangerIsolate.dbApplied': '已生效',
  'tourPatch.dangerReroute.executed': '备链负载 {proj}% 满足红线，已执行切流',
  'tourPatch.dangerReroute.blocked':
    '容量红线触发拦截：目标备链预计负载 {proj}% 超过 85% 安全阈值，严防次生雪崩',
  'tourPatch.dangerReroute.metricProjected': '预计负载',
  'tourPatch.dangerReroute.metricRedline': '安全红线',
  'tourPatch.dangerReroute.metricRollback': '事务回滚',
  'tourPatch.healAll.executed':
    '合规三步自愈全部通过红线！流量已切至 LNK-SP2-LF1 ({bkpUtil})，故障链已安全隔离，3D 告警红灯已消除',
  'tourPatch.healAll.metricAlarms': '活跃告警',
  'tourPatch.healAll.metricTier1': '核心业务健康',
  'tourPatch.healAll.metricBackupLoad': '安全接管负载',
  'tourPatch.undo.empty':
    '当前暂无可撤回的已提交自愈记录；请先在上一步执行合规自愈后再体验一键撤回',
  'tourPatch.undo.metricChain': '防篡改链',
  'tourPatch.undo.executed': '已无损撤回 {opId}，并追加新溯源记录 {undoOpId}（3D 现场已实时对账）',
  'tourPatch.undo.metricNewOp': '新溯源记录',
  'tourPatch.undo.metricIntegrity': '哈希链完整',
  'tourPatch.evolve.alreadyV11':
    '当前已运行于 v1.1！紫色智算数据源柱体与东侧 {totalGpus}×H200 GPU 机柜阵列已在 3D 舞台显现',
  'tourPatch.evolve.applied':
    '热切 v1.1 成功（实测 {elapsed}，原业务库零中断）！3D 已浮现紫色智算数据源与东侧 {totalGpus}×H200 机柜',
  'tourPatch.evolve.metricVersion': '本体版本',
  'tourPatch.evolve.metricElapsed': '实测热切',
  'tourPatch.evolve.metricGpus': '纳管算力',
  'tourPatch.rdma.needV11': '当前仍为 v1.0：请先返回上一步批准上线 v1.1，再实跑智算 RDMA 跨库联查',
  'tourPatch.rdma.metricCurrentOntology': '当前本体',
  'tourPatch.rdma.metricPendingGpus': '待上线算力',
  'tourPatch.rdma.executed':
    'v1.1 智算跨库联查完成！{sliceCnt} 个 H200 训练切片（{totalGpus}×H200）已与光纤拓扑实时融合',
  'tourPatch.rdma.metricZeroDrop': '零丢包红线',
  'tourPatch.rdma.zeroDropOk': '≤ 0.010% 达标',
  'tourPatch.rdma.metricLatency': '联查耗时',
  'tourPatch.slaBlast.executed':
    '跨库业务影响面实时返回 {count} 条关联路径，四层粒子流已完整回溯原库',
  'tourPatch.slaBlast.metricHits': '命中路径',
  'tourPatch.slaBlast.metricElapsed': '跨库耗时',
  'tourPatch.slaBlast.metricEtl': '数据搬家',
} as const;

export type NetOpsMessageKey = keyof typeof NETOPS_ZH;

const NETOPS_EN: Record<NetOpsMessageKey, string> = {
  'page.title': 'NetOps VKG · AI Self-Healing & Dynamic Ontology Console',

  'common.toggleLabel': 'EN · 中文',
  'common.portalBackLabel': '← All Demos',
  'common.portalBackTitle': 'Back to all industrial demos portal',
  'common.close': 'Close',
  'common.retry': 'Retry',
  'common.loading': 'Loading...',

  'runtime.idle': 'Waiting to initialize local multi-schema database...',
  'runtime.pgliteCreating': 'Starting in-browser PostgreSQL (PGlite WASM)...',
  'runtime.pgliteReady': 'Creating multi-schema topology and telemetry tables...',
  'runtime.pgliteExecutingDdl': 'Initializing cmdb / telemetry / itsm / audit schemas...',
  'runtime.pgliteSeeding': 'Seeding Clos topology baseline and 24-alarm cascade storm...',
  'runtime.pgliteInitialized': 'Local multi-schema database ready',
  'runtime.pgliteError': 'Browser VKG database initialization failed: {detail}',
  'runtime.httpReady': 'HTTP Backend Mode',
  'runtime.queryModeBrowser': 'Precompiled Rewrites + Local Multi-Schema Live Query (PGlite WASM)',
  'runtime.queryModeHttp': 'Cross-Schema Virtual Query (Ontop 5.2.1 VKG)',
  'runtime.queryModeHttpBadge': 'HTTP Backend Mode (Ontop 5.2.1)',
  'runtime.auditModeBrowser': 'Local Verifiable Audit (SHA-256 PROV-O)',
  'runtime.auditModeHttp': 'Audit Chain ({count})',

  'topbar.heading': 'NetOps · Dynamic Ontology',
  'topbar.kpisAria': 'Core service KPIs',
  'topbar.kpiAlarms': 'Alarms {count}',
  'topbar.kpiTier1': 'Tier-1 {value}',
  'topbar.kpiOntology': 'Ontology {version}',
  'topbar.tourBtn': 'Tours (4)',
  'topbar.tourReplayBtn': 'Replay (4)',
  'topbar.viewAria': '3D View Switcher',
  'topbar.viewPhysical': '3D Fabric',
  'topbar.viewLayers': '4-Layer VKG',
  'topbar.resetBtn': 'Reset',
  'topbar.resettingBtn': 'Resetting...',
  'topbar.resetTitle': 'Reset operational baseline while preserving PROV-O audit chain',
  'topbar.themeLight': '☀ Light',
  'topbar.themeDark': '☾ Dark',
  'topbar.themeToggleTitle': 'Switch Light / Dark mode',
  'topbar.drawerCollapse': 'Hide',
  'topbar.drawerExpand': 'Drawer',

  'drawer.ariaLabel': 'AI NetOps Workbench',
  'drawer.tabsAria': 'Workbench Tabs',
  'drawer.closeTitle': 'Collapse workbench',
  'drawer.statusBarAria': 'Engine Execution Mode',
  'drawer.tabVkg': 'Insights',
  'drawer.tabKinetic': 'AI & SHACL',
  'drawer.tabAudit': 'Audit',
  'drawer.tabEvolution': 'Evolution',

  'stage.ariaLabel': '3D AI Fabric & Telco NetOps Dynamic Ontology Stage',
  'stage.phasesAria': 'Cross-system semantic query phases',
  'stage.phase1': 'Ontology Reasoning',
  'stage.phase2': 'Semantic Mapping',
  'stage.phase3': 'Federated SQL',
  'stage.phase4': 'Entity Fusion',
  'stage.assetDetailsBadge': 'Asset Details · {layer}',
  'stage.closeInfoAria': 'Close inspector card',
  'stage.telemetryTitle': 'Live Telemetry · {id}',
  'stage.viewInLayersBtn': 'Inspect Lineage in 4-Layer VKG',
  'stage.resetCamera': 'Reset Camera',
  'stage.focusFault': 'Focus Fault Link',
  'stage.focusRdma': 'Focus RDMA GPUs',
  'stage.replayFlow': 'Replay Flow',
  'stage.autoRotateOn': 'Stop Orbit',
  'stage.autoRotateOff': 'Orbit',
  'stage.legendCmdb': 'CMDB',
  'stage.legendTelemetry': 'Telemetry',
  'stage.legendItsm': 'ITSM / Rules',
  'stage.legendRdmaV11': 'RDMA GPUs (v1.1)',
  'stage.legendFused': '◎ Multi-Source Fused Entity',
  'stage.legendPrimary': 'Primary Fiber',
  'stage.legendBackupOk': 'Safe Takeover',
  'stage.legendWarn': 'High Load Warn',
  'stage.legendFault': 'Optical Fault',
  'stage.legendRdmaPhy': 'v1.1 RDMA GPUs',
  'stage.waveformEmpty': 'No historical telemetry samples for this entity',
  'stage.layerStructural': 'Structural',
  'stage.layerFunctional': 'Functional',
  'stage.layerDynamic': 'Dynamic',
  'stage.layerProcedural': 'Procedural',

  'flywheel.aria': 'Data Flywheel & Closed Loop',
  'flywheel.title': 'Data Flywheel · Closed Loop',
  'flywheel.loops': '{count} loops',
  'flywheel.stepCenter': 'STEP {step}/{total}',
  'flywheel.readyCenter': 'VKG LOOP',
  'flywheel.readyLabel': 'Ready',
  'flywheel.readyNote': 'Start a tour or click a ring node to explore the 5-stage loop.',

  'tour.cardAria': 'Guided Tour Narration Card',
  'tour.scenariosAria': 'Switch Guided Tour Scenario',
  'tour.modeAuto': '⏸ Stop Auto',
  'tour.modeManual': '▶ Auto Play',
  'tour.modeManualTitle': 'Manual mode active — click to start Auto Play',
  'tour.modeAutoTitle': 'Auto Play active — click to switch to Manual mode',
  'tour.statusManual': 'Manual',
  'tour.statusAuto': 'Auto',
  'tour.statusPaused': 'Paused',
  'tour.dragHint': 'Drag to move',
  'tour.minimize': 'Minimize',
  'tour.expand': 'Expand',
  'tour.minimizeAria': 'Minimize tour card',
  'tour.expandAria': 'Expand tour card',
  'tour.stepJumpAria': 'Jump to step {step}',
  'tour.ctaFallback': 'Run Step Action',
  'tour.ctaRunning': 'Running: {label}...',
  'tour.ctaDone': '✓ Completed · {label}',
  'tour.ctaRetry': 'Retry: {label}',
  'tour.loadingFallback': 'Executing live request...',
  'tour.retry': 'Retry',
  'tour.retryAction': 'Retry Action',
  'tour.skip': 'Skip (Esc)',
  'tour.prev': 'Back',
  'tour.pause': 'Pause',
  'tour.resume': 'Resume',
  'tour.finish': 'Start Exploring',
  'tour.next': 'Next',

  'vkg.heading': 'Cross-System Business Queries',
  'vkg.ontologyPill': 'Ontology {version}',
  'vkg.intro':
    'Zero data movement across CMDB, Telemetry, and ITSM: click any question below to query live schemas and animate lineage in the 3D VKG stack.',
  'vkg.requiresV11': 'Requires v1.1',
  'vkg.preset.alarm-storm-root-cause.title':
    'What is the single root cause of the 24-alarm storm?',
  'vkg.preset.alarm-storm-root-cause.subtitle':
    'Correlate Telemetry, CMDB, and ITSM to pinpoint the degraded optical link & suspected CR',
  'vkg.preset.alarm-storm-root-cause.schemasText': '3-Schema Live Join',
  'vkg.preset.tier1-sla-blast-radius.title':
    'Which Tier-1 business slices are impacted by the fault link?',
  'vkg.preset.tier1-sla-blast-radius.subtitle':
    'Trace affected Tier-1 SLA slices, latency limits, and traffic shares',
  'vkg.preset.tier1-sla-blast-radius.schemasText': 'SLA Blast Radius',
  'vkg.preset.backup-path-capacity.title':
    'Which backup optical path has safe capacity for rerouting?',
  'vkg.preset.backup-path-capacity.subtitle':
    'Inspect backup link utilization, optical Rx power, and 85% safety headroom',
  'vkg.preset.backup-path-capacity.schemasText': 'Backup Headroom',
  'vkg.preset.open-tickets-assets.title':
    'Which assets and on-call SREs own the open P1 tickets?',
  'vkg.preset.open-tickets-assets.subtitle':
    'Connect P1 trouble tickets, impacted apps, fault links, and on-call SRE teams',
  'vkg.preset.open-tickets-assets.schemasText': 'Ticket-to-Asset',
  'vkg.preset.v11-rdma-gpu-slices.title':
    '[New] AI Fabric RDMA GPU Training Slice Protection',
  'vkg.preset.v11-rdma-gpu-slices.subtitle':
    'Join newly onboarded H200 clusters with optical uplinks to guard the zero-drop ceiling',
  'vkg.preset.v11-rdma-gpu-slices.schemasText': 'AI Fabric x Optical',
  'vkg.resultHeading': 'Live Query Results',
  'vkg.hitsCount': '{count} rows',
  'vkg.emptyHealthy':
    'Network is currently in a healthy baseline with no matching incident rows (inject an alarm storm under "AI Actions & SHACL").',
  'vkg.loadingQuery': 'Executing live federated query...',
  'vkg.idleHint': 'Select any business question above to inspect live cross-schema results.',
  'vkg.evidenceSummary': 'Technical Evidence (SPARQL -> SQL / Ontop IQ Plan / Execution Mode)',
  'vkg.sqlLabelBrowser': 'Ontop Precompiled Multi-Schema SQL (Live on PGlite WASM):',
  'vkg.sqlLabelHttp': 'Ontop 5.2.1 POST /ontop/reformulate Native Multi-Schema SQL:',
  'vkg.showSql': 'Show SQL',
  'vkg.showIq': 'Show IQ Plan',
  'vkg.sparqlReadonly': 'Preset SPARQL Query (Read-Only):',
  'vkg.sparqlEditable': 'Read-Only SELECT SPARQL Editor:',
  'vkg.staticSparqlNotice':
    'Custom SPARQL editing is restricted to HTTP backend mode; static browser mode supports all precompiled Ontop preset queries.',
  'vkg.runCustomBtn': 'Run Custom SPARQL',
  'vkg.runningCustomBtn': 'Rewriting & Running...',

  'kinetic.controlHeading': 'Scenario Controls',
  'kinetic.auditPreservedPill': 'Audit Preserved',
  'kinetic.injectFaultBtn': 'Inject Alarm Storm',
  'kinetic.injectingBtn': 'Injecting...',
  'kinetic.resetBtn': 'Reset Baseline',
  'kinetic.resettingBtn': 'Resetting...',
  'kinetic.passTitle': 'SHACL Guardrail Passed ✓ · Compliant Action Committed',
  'kinetic.rejectTitle': 'SHACL Guardrail Blocked ✕ · Zero Tier-1 Disruption',
  'kinetic.executedPill': 'COMMITTED',
  'kinetic.rolledBackPill': 'ROLLED BACK',
  'kinetic.violationRuleLabel': 'Violated SHACL Rule',
  'kinetic.measuredValue': 'Measured: {value}',
  'kinetic.autoAuditedNote': 'Tamper-evident PROV-O entry recorded automatically',
  'kinetic.goToAuditBtn': 'View Audit / Undo ->',
  'kinetic.redlinesHeading': 'SHACL Redline Probes (Verify Zero AI Overreach)',
  'kinetic.mustBlockPill': 'Auto-Blocked',
  'kinetic.redlineATitle': 'Redline A · Risky Direct Isolation of LNK-SP1-LF1',
  'kinetic.redlineADesc':
    'Isolating the active primary fiber before rerouting cuts the sole Tier-1 Payment path; SHACL blocks and rolls back.',
  'kinetic.redlineABtn': 'Probe Unsafe Isolation',
  'kinetic.redlineABusy': 'Validating Redline...',
  'kinetic.redlineBTitle': 'Redline B · Blind Reroute to High-Load LNK-SP2-LF2',
  'kinetic.redlineBDesc':
    'Projected utilization hits 101.8% (>85% ceiling) on backup LNK-SP2-LF2; SHACL blocks secondary congestion.',
  'kinetic.redlineBBtn': 'Probe Overload Reroute',
  'kinetic.redlineBBusy': 'Validating Redline...',
  'kinetic.healHeading': 'Compliant 3-Step Self-Healing (Guardrail-Approved)',
  'kinetic.healStepPill': 'Run 1 -> 2 -> 3',
  'kinetic.healAllBtn': '⚡ One-Click Compliant Self-Heal (1->2->3)',
  'kinetic.healAllBusy': 'Running 3-Step Self-Heal...',
  'kinetic.healRerouteBtn': '1. Reroute Safely to LNK-SP2-LF1 (61.5%)',
  'kinetic.healRerouteBusy': 'Rerouting Safely...',
  'kinetic.healIsolateBtn': '2. Safely Isolate Degraded LNK-SP1-LF1',
  'kinetic.healIsolateBusy': 'Isolating Link...',
  'kinetic.healRollbackBtn': '3. Roll Back Suspected Change CHG-2026-0412',
  'kinetic.healRollbackBusy': 'Rolling Back CR...',
  'kinetic.evidenceSummary': 'Technical Evidence (SHACL Report / PROV-O Hash / Custom Actions)',
  'kinetic.mechanismBrowser':
    'Mechanism: Single PGlite WASM tx + shacl-engine validating shapes.ttl ({version}) + {auditLabel}; any Violation rolls back strictly.',
  'kinetic.mechanismHttp':
    'Mechanism: PostgreSQL single tx SELECT ... FOR UPDATE row locks + rdflib + pyshacl validating shapes.ttl ({version}); any Violation rolls back strictly.',
  'kinetic.customDebugLabel': 'Custom Parameterized Action Debug:',
  'kinetic.customSourcePrefix': 'Source: ',
  'kinetic.customBackupPrefix': 'Backup: ',
  'kinetic.customRerouteBtn': 'Run Custom Reroute',
  'kinetic.customCrPrefix': 'Change: ',
  'kinetic.customRollbackBtn': 'Roll Back Selected CR',

  'audit.heading': 'Immutable Audit & One-Click Undo',
  'audit.chainValidPill': 'Hash Chain Valid ✓ ({count})',
  'audit.chainBrokenPill': 'Integrity Error ✕',
  'audit.intro':
    'Every SHACL block, compliant self-heal, and demo reset is hashed into an append-only PROV-O chain supporting deterministic one-click undo.',
  'audit.action.inject_fault': 'Inject Alarm Storm',
  'audit.action.reroute_traffic_backup': 'Safe Traffic Reroute',
  'audit.action.isolate_network_link': 'Isolate Faulty Link',
  'audit.action.rollback_change_request': 'Roll Back Misconfigured CR',
  'audit.action.undo_operation': 'One-Click Undo',
  'audit.action.onboard_datasource': 'Onboard New Data Source',
  'audit.action.evolve_apply': 'Hot-Switch New Ontology',
  'audit.action.evolve_rollback': 'Roll Back Baseline Ontology',
  'audit.action.demo_reset': 'Reset Demo Baseline',
  'audit.status.COMMITTED': 'COMMITTED',
  'audit.status.REJECTED_SHACL': 'BLOCKED',
  'audit.status.UNDONE': 'UNDONE',
  'audit.undoneBadge': 'Undone',
  'audit.blockedByNewerBadge': 'Undo newer first',
  'audit.supersededBadge': 'Archived',
  'audit.undoBtn': 'Undo',
  'audit.undoingBtn': 'Undoing...',
  'audit.targetLabel': 'Target: ',
  'audit.undoesLabel': 'Undoes ',
  'audit.empty': 'No audit operations yet. Run a probe or self-healing step to record lineage.',
  'audit.evidenceSummary': 'Technical Evidence (PROV-O SHA-256 Hash Chain Details)',
  'audit.chainStatusLine': 'Chain verification: {reason} ({count} records)',
  'audit.chainOkReason': 'All PROV-O hash-chain entries verified cleanly via SHA-256',

  'evo.heading': 'Live Onboarding (AI Fabric RDMA Cluster)',
  'evo.currentPill': 'Active {version}',
  'evo.intro':
    'Zero downtime, zero ETL for new H200 GPU training clusters: introspect schema, verify zero-drop SHACL rules, and hot-switch in 3 steps.',
  'evo.switchingBanner': '⏳ Source DBs stay online; switching semantic query layer...',
  'evo.step1Title': 'Step 1 · Onboard New Business Table',
  'evo.step1Done': 'Onboarded',
  'evo.step1Todo': 'Pending',
  'evo.step1Btn': '1. Onboard AI Fabric RDMA GPU Table',
  'evo.step1Busy': 'Onboarding...',
  'evo.step2Title': 'Step 2 · Auto-Discover Schema & Validate Rules',
  'evo.step2Done': 'v1.1 Ready',
  'evo.step2Todo': 'Pending Discovery',
  'evo.step2Btn': '2. Discover Schema & Validate Redlines',
  'evo.step2Busy': 'Discovering & Validating...',
  'evo.semanticCheckLabel': 'Semantic Check: ',
  'evo.zeroDropCheckLabel': 'Zero-Drop SHACL Sample: ',
  'evo.passed': 'PASS ✓',
  'evo.failed': 'FAIL ✕',
  'evo.step3Title': 'Step 3 · Approve v1.1 / Lossless Rollback',
  'evo.lastSwitchDuration': 'Last switch {elapsed}',
  'evo.applyBtn': 'Approve Hot-Switch v1.1',
  'evo.applyingBtn': 'Switching Query Layer...',
  'evo.rollbackBtn': 'Roll Back to v1.0',
  'evo.rollingBackBtn': 'Rolling Back Layer...',
  'evo.evidenceSummary': 'Technical Evidence (Semantic Diff / information_schema Discovery)',
  'evo.browserEngineNote':
    'Engine: Live PGlite WASM information_schema introspection + shacl-engine dual zero-drop self-test + atomic precompiled catalog switch.',
  'evo.diffHeading': 'Immutable Semantic Diff (v1.0 -> v1.1):',
  'evo.diffEmpty': 'Run Steps 1 & 2 to inspect the full :RdmaGpuSlice diff.',
  'evo.tableColName': 'Column',
  'evo.tableColType': 'PostgreSQL Type',
  'evo.tableColFk': 'Foreign Key',
  'evo.msgOnboarded':
    'Onboarded ai_fabric.rdma_gpu_slices (3 H200 training slices, 512 GPUs) with zero changes to existing CMDB/Telemetry/ITSM tables.',
  'evo.msgDiscovered':
    'Discovered {cols} new columns and drafted v1.1 rules; Ontop validation & 0.010% zero-drop SHACL self-tests passed!',
  'evo.msgDiscoverFailed':
    'Candidate v1.1 validation failed; expand Technical Evidence below to inspect.',
  'evo.msgAppliedV11':
    'Hot-switched query layer to v1.1 in {elapsed} with zero DB downtime! Purple AI Fabric pillar & East-Bay H200 racks are now live in 3D.',
  'evo.msgRolledBackV10':
    'Losslessly rolled back query layer to baseline v1.0 in {elapsed} with zero DB downtime.',

  'toast.overviewLoadError': 'Failed to load authoritative topology snapshot: {error}',
  'toast.faultInjected':
    'Injected optical attenuation alarm storm (24 cascade alarms impacting Tier-1 Pay & LLM slices).',
  'toast.demoResetOk':
    'Operational baseline reset to {version} ({ms} ms) with full audit chain preserved ({count} records ✓).',

  'rule.Tier1RedundancyShape.remainingHealthyActiveUplinks':
    'Blocked direct link isolation: remaining healthy active uplinks for a Tier-1 application slice would drop to 0, causing a single point of failure. Run reroute_traffic_backup first.',
  'rule.BackupCapacityThresholdShape.projectedUtilizationPct':
    'Reroute blocked: projected utilization on target backup link exceeds the 85.0% congestion ceiling, risking secondary packet drops and SLA breach.',
  'rule.BackupCapacityThresholdShape.targetLinkStatus':
    'Reroute blocked: target backup link is not HEALTHY; shifting backbone traffic to a degraded or failed link is forbidden.',
  'rule.BackupCapacityThresholdShape.opticalRxDbm':
    'Reroute blocked: target backup link optical Rx power is below the -12.0 dBm attenuation threshold.',
  'rule.ChangeFreezeGuardShape.freezePolicySatisfied':
    'Action blocked: zone is inside an active CHANGE_FREEZE window without an authorized P1 incident ticket.',
  'rule.ChangeRollbackGuardShape.rollbackReady':
    'Rollback blocked: target change request is not eligible for safe rollback (rollback_ready = false).',
  'rule.ChangeRollbackGuardShape.crStatus':
    'Rollback blocked: change request is already rolled back or not in a deployed state.',
  'rule.RdmaZeroDropGuardShape.projectedEcnDropPct':
    'Action blocked: projected RoCEv2 ECN drop rate exceeds the 0.010% lossless AI fabric ceiling, risking AllReduce collective stalls.',
  'rule.RdmaZeroDropGuardShape.remainingHealthyActiveUplinks':
    'Action blocked: target AI fabric GPU training slice would have 0 healthy active leaf uplinks remaining.',

  'receipt.isolate_network_link.REJECTED_SHACL':
    'SHACL guardrail validation failed; database transaction rolled back strictly with zero topology writes.',
  'receipt.isolate_network_link.COMMITTED':
    'SHACL guardrail checks passed; safely isolated degraded link {linkId} and suppressed correlated alarms.',
  'receipt.reroute_traffic_backup.REJECTED_SHACL':
    'SHACL capacity/optical guardrail blocked reroute (target {backupLinkId} projected utilization {projectedUtil}%); transaction rolled back.',
  'receipt.reroute_traffic_backup.COMMITTED':
    'SHACL checks passed (projected {projectedUtil}% <= 85%); Tier-1 traffic seamlessly moved to {backupLinkId}, resolving {resolvedSymptoms} cascade alarms.',
  'receipt.reroute_traffic_backup.COMMITTED.noCount':
    'SHACL checks passed (projected {projectedUtil}% <= 85%); Tier-1 traffic seamlessly moved to {backupLinkId}.',
  'receipt.rollback_change_request.REJECTED_SHACL':
    'SHACL guardrail blocked rollback of change request {crId}; transaction rolled back.',
  'receipt.rollback_change_request.COMMITTED':
    'Change request {crId} passed SHACL validation and rolled back cleanly; optical/BGP fault cleared and remaining alarms & tickets resolved.',
  'receipt.undo_operation.COMMITTED':
    'Verified row-version consistency and undid {opId}; appended new PROV-O audit record {undoOpId}.',

  'error.staticFreeSparql':
    'Custom SPARQL editing is limited to HTTP backend mode; static demo mode supports all precompiled Ontop preset queries.',
  'error.v11Required':
    'Active ontology is {version}; this query requires activating v1.1 dynamic ontology first.',
  'error.rowVersionConflict':
    'Row-version conflict detected: a newer operation has modified the state. Please undo newer operations in reverse order first.',
  'error.rdmaTableMissing':
    'Table ai_fabric.rdma_gpu_slices not yet discovered in information_schema; run Step 1 "Onboard AI Fabric RDMA GPU Table" first.',
  'error.actionBusy': 'Another operation is already in progress; please wait...',

  'tourPatch.yesRolledBack': 'Rolled back ✓',
  'tourPatch.no': 'No',
  'tourPatch.countItems': '{count}',
  'tourPatch.verifiedCount': '{count} ✓',
  'tourPatch.realtime': 'Live',
  'tourPatch.dangerIsolate.executed':
    'Healthy backup redundancy detected; isolation validation passed and executed',
  'tourPatch.dangerIsolate.blocked':
    'SHACL guardrail blocked isolation! Tier-1 payment slice would lose its last uplink; DB transaction strictly rolled back',
  'tourPatch.dangerIsolate.metricVerdict': 'Guardrail Verdict',
  'tourPatch.dangerIsolate.verdictPass': 'Approved',
  'tourPatch.dangerIsolate.verdictBlock': 'Blocked & Rolled Back',
  'tourPatch.dangerIsolate.metricRisk': 'Prevented Risk',
  'tourPatch.dangerIsolate.riskSinglePoint': 'Payment Outage',
  'tourPatch.dangerIsolate.metricDbRows': 'DB Rows Mutated',
  'tourPatch.dangerIsolate.dbZeroRows': '0 rows (Zero Impact)',
  'tourPatch.dangerIsolate.dbApplied': 'Committed',
  'tourPatch.dangerReroute.executed':
    'Backup utilization {proj}% satisfies guardrail; reroute executed',
  'tourPatch.dangerReroute.blocked':
    'Capacity guardrail blocked reroute: target backup projected at {proj}% (> 85% safe limit), preventing cascade overload',
  'tourPatch.dangerReroute.metricProjected': 'Projected Load',
  'tourPatch.dangerReroute.metricRedline': 'Safe Guardrail',
  'tourPatch.dangerReroute.metricRollback': 'Tx Rollback',
  'tourPatch.healAll.executed':
    'Compliant 3-step self-healing passed all guardrails! Traffic moved to LNK-SP2-LF1 ({bkpUtil}), faulty link isolated, and 3D alarm beacons cleared',
  'tourPatch.healAll.metricAlarms': 'Active Alarms',
  'tourPatch.healAll.metricTier1': 'Tier-1 Health',
  'tourPatch.healAll.metricBackupLoad': 'Backup Load',
  'tourPatch.undo.empty':
    'No undoable self-healing operation yet; run compliant self-healing in the previous step first',
  'tourPatch.undo.metricChain': 'Hash Chain',
  'tourPatch.undo.executed':
    'Losslessly undid {opId} and appended PROV-O record {undoOpId} (3D stage reconciled)',
  'tourPatch.undo.metricNewOp': 'New Audit Op',
  'tourPatch.undo.metricIntegrity': 'Chain Verified',
  'tourPatch.evolve.alreadyV11':
    'Already running on v1.1! Purple AI Fabric source pillar and {totalGpus}x H200 GPU rack arrays are live in 3D',
  'tourPatch.evolve.applied':
    'Hot-switched to v1.1 in {elapsed} with zero DB downtime! Purple AI Fabric pillar and {totalGpus}x H200 racks are now live in 3D',
  'tourPatch.evolve.metricVersion': 'Ontology',
  'tourPatch.evolve.metricElapsed': 'Switch Time',
  'tourPatch.evolve.metricGpus': 'Managed GPUs',
  'tourPatch.rdma.needV11':
    'Still on v1.0: approve v1.1 activation in the previous step before running the RDMA cross-schema query',
  'tourPatch.rdma.metricCurrentOntology': 'Active Ontology',
  'tourPatch.rdma.metricPendingGpus': 'Pending Capacity',
  'tourPatch.rdma.executed':
    'v1.1 AI Fabric cross-schema query complete! {sliceCnt} H200 training slices ({totalGpus}x H200) fused live with optical topology',
  'tourPatch.rdma.metricZeroDrop': 'Zero-Drop SLA',
  'tourPatch.rdma.zeroDropOk': '<= 0.010% OK',
  'tourPatch.rdma.metricLatency': 'Query Time',
  'tourPatch.slaBlast.executed':
    'Cross-schema blast-radius query returned {count} correlated paths; 4-layer VKG particles traced back to source DBs',
  'tourPatch.slaBlast.metricHits': 'Matched Paths',
  'tourPatch.slaBlast.metricElapsed': 'Federated Query',
  'tourPatch.slaBlast.metricEtl': 'Data Movement',
};

export const NETOPS_DICT = {
  zh: NETOPS_ZH,
  en: NETOPS_EN,
} as const;

export type LocalizedMessage =
  | {
      key: NetOpsMessageKey;
      params?: TemplateParams;
    }
  | {
      rawError: string;
    };

const translateNetOps = createTranslator<NetOpsMessageKey>(NETOPS_DICT);

export function tNetOps(
  locale: Locale,
  key: NetOpsMessageKey,
  params?: TemplateParams,
): string {
  return translateNetOps(key, params, locale);
}
