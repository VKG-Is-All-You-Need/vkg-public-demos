import { createTranslator, type Locale, type TemplateParams } from 'vkg-i18n';

const GRID_ZH = {
  'page.title': '智能配电网 VKG + 动态本体 3D 工业演示台 · IEEE 33-Bus',

  'common.toggleLabel': '中文 · EN',
  'common.portalBackLabel': '← 全部演示',
  'common.portalBackTitle': '返回全部工业演示门户',

  'topbar.heading': '智能配电网 · 动态本体 AI 指挥台',
  'topbar.kpisAria': '核心运行态势',
  'topbar.kpiCriticalLabel': '受威胁关键负荷',
  'topbar.kpiCriticalTitle': '医院、轨交、智算中心等一级保电关键负荷受威胁数',
  'topbar.kpiCriticalOutage': '{count} 处失电',
  'topbar.kpiCriticalLowVolt': '电压越限',
  'topbar.kpiCriticalSafe': '0 处安全',
  'topbar.kpiLoadLabel': '主干最高负载率',
  'topbar.kpiLoadTitle': '配电网主干及支线最高负载率（安全红线 ≤ 85%）',
  'topbar.kpiVersionBrowser': '本地本体',
  'topbar.kpiVersionHttp': '本体版本',
  'topbar.kpiVersionBrowserTitle':
    '纯前端本地运行：预编译改写 + 本地多 Schema 实时查询（PGlite WASM） · 浏览器极坐标交流潮流求解器（Newton-Raphson） · 本地可校验审计（SHA-256 PROV-O）',
  'topbar.kpiVersionHttpTitle': '当前在线本体版本与服务健康状态',
  'topbar.tourBtn': '导览剧本 (4)',
  'topbar.tourBtnTitle': '开启 4 套交互式导览剧本',
  'topbar.viewAria': '3D 视角切换',
  'topbar.viewPhysical': '3D 现场',
  'topbar.viewLayers': '架构分层',
  'topbar.resetBtn': '复位演练',
  'topbar.resettingBtn': '复位中…',
  'topbar.resetBtnTitle': '复位电网工况至干净初始态（完整保留操作追溯与审计链）',
  'topbar.themeLight': '白天',
  'topbar.themeDark': '夜间',
  'topbar.themeToggleTitle': '切换白天 / 夜间模式',
  'topbar.drawerCollapse': '收起',
  'topbar.drawerExpand': '工作台',
  'topbar.drawerCollapseTitle': '收起右侧工作台',
  'topbar.drawerExpandTitle': '展开右侧工作台',

  'toast.switchingVersion': '原业务库继续服务，查询层正在切换回 {version}…',
  'toast.resetting': '正在复位电网演练基态（保留操作追溯链）…',
  'toast.resetSwitched': '已复位至基态并切回 {version}（实测耗时 {sec} 秒，追溯链完整保留）',
  'toast.resetDone': '已复位至健康基态（耗时 {sec} 秒，{count} 条追溯留痕保留）',

  'runtime.idle': '准备初始化本地运行环境…',
  'runtime.pgliteCreating': '正在本地加载 PostgreSQL (PGlite WASM) 引擎…',
  'runtime.pgliteReady': 'PGlite WASM 就绪，正在创建多 Schema 业务表…',
  'runtime.pgliteExecutingDdl': '正在初始化 pms / scada / erp / audit 关系表…',
  'runtime.gridSeeding': '正在求解 IEEE 33 节点交流潮流基态并写入遥测…',
  'runtime.gridReady': '本地 PGlite + 浏览器潮流引擎已就绪',
  'runtime.httpReady': 'HTTP 后端模式已连接',

  'drawer.ariaLabel': '智能配电网指挥台工作区',
  'drawer.tabVkg': '业务洞察',
  'drawer.tabActions': 'AI 处置与红线',
  'drawer.tabAudit': '操作追溯',
  'drawer.tabEvolution': '动态扩展',

  'stage.stepsAria': '跨系统实时查询执行阶段',
  'stage.step1': '业务规则推理',
  'stage.step2': '跨库语义翻译',
  'stage.step3': '多系统查询',
  'stage.step4': '实时融合结果',
  'stage.resetCameraTitle': '复位相机视角',
  'stage.resetCamera': '复位视角',
  'stage.replayQueryTitle': '重播跨系统实时查询粒子流',
  'stage.replayQuery': '重播查询流',
  'stage.fullscreenEnterTitle': '全屏 3D 沙盘',
  'stage.fullscreenExitTitle': '退出全屏',
  'stage.fullscreenEnter': '全屏',
  'stage.fullscreenExit': '退出',
  'stage.legendNormal': '正常 (<70%)',
  'stage.legendWarn': '预警 / 联络',
  'stage.legendOverload': '过载 / 失电',
  'stage.legendV2g': '复电 / 合环 / V2G',
  'stage.legendOnto': '业务规则与概念',
  'stage.legendGraph': '虚拟一张图（白环=跨库融合）',
  'stage.legendMap': '跨系统语义翻译',
  'stage.closeInfoAria': '关闭架构说明',
  'stage.closeAssetAria': '关闭属性卡',
  'stage.assetBusTag': '配电母线 · {mrid}',
  'stage.assetLineTag': '配电线路 · {mrid}',
  'stage.assetV2gTag': 'V2G 充电站 · {hubId}',
  'stage.assetCustomer': '重点单位',
  'stage.assetTier': '保电等级',
  'stage.assetTierSubstation': '主变电源',
  'stage.assetTier1': '一级保电负荷',
  'stage.assetTierN': 'Tier-{tier}',
  'stage.assetVoltage': '实时电压',
  'stage.assetOutage': '0.0000 p.u. (失电)',
  'stage.assetEndpoints': '起止节点',
  'stage.assetStatus': '当前状态',
  'stage.assetClosed': '合',
  'stage.assetOpen': '分',
  'stage.assetLoading': '实时负载率',
  'stage.tieOpenAction': '断开该联络开关',
  'stage.tieCloseAction': '通过红线尝试合环转供',
  'stage.v2gBus': '挂接节点',
  'stage.v2gSoc': '电池电量 (≥20%)',
  'stage.v2gDischarge': '反向放电功率',
  'stage.expandLayers': '展开架构分层查看跨库对应链',

  'flywheel.aria': '数据飞轮与业务闭环',
  'flywheel.title': '数据飞轮 · 业务闭环',
  'flywheel.loops': '已完成 {count} 轮',
  'flywheel.stepCenter': 'STEP {step}/{total}',
  'flywheel.readyCenter': 'VKG LOOP',
  'flywheel.readyLabel': '就绪',
  'flywheel.readyNote': '点击导览或飞轮节点查看 5 环闭环。',

  'tour.scenariosAria': '交互式导览剧本切换',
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

  'vkg.intro': '数据留在原有业务库不搬家：直接点选业务问题，系统实时穿透多套业务库返回最新全景结果。',
  'vkg.resultSummary': '实时命中 {rows} 条 · 跨 {schemas} 套业务库',
  'vkg.v10EmptyHint': '当前为 v1.0 本体，请前往「动态扩展」完成 v1.1 热上线后再查 V2G 站点。',
  'vkg.noRows': '无匹配记录',
  'vkg.preset.critical_line_impact.title': '受威胁重点单位与跳闸影响面',
  'vkg.preset.critical_line_impact.subtitle': '跨资产台账与实时遥测秒级定位停电风险',
  'vkg.preset.tie_transfer_erp_check.title': '可支援联络开关与抢修班组盘点',
  'vkg.preset.tie_transfer_erp_check.subtitle': '跨拓扑、遥测与班组备件三库联合核查',
  'vkg.preset.voltage_risk_ranking.title': '低电压风险区与可安全削峰负荷',
  'vkg.preset.voltage_risk_ranking.subtitle': '优先保一级负荷，定位可调节容量',
  'vkg.preset.workorder_and_grid_status.title': '抢修工单进度与目标线路负载',
  'vkg.preset.workorder_and_grid_status.subtitle': '实时对齐运维工单与线路潮流状态',
  'vkg.preset.v2g_charging_hubs_v11.title': '[v1.1] V2G 充电站反向保电能力',
  'vkg.preset.v2g_charging_hubs_v11.subtitle': '新业务热接入后跨 V2G/资产/遥测联合盘点',
  'vkg.evidenceBrowser': '查看底层技术证据（预编译改写 + 本地多 Schema 实时查询 · PGlite WASM）',
  'vkg.evidenceHttp': '查看底层技术证据（SPARQL → SQL 实时改写）',
  'vkg.sparqlReadonly': 'SPARQL 预置查询（静态模式只读）',
  'vkg.sparqlEditable': 'SPARQL 只读查询（支持编辑）',
  'vkg.executing': '执行中...',
  'vkg.execute': '执行',
  'vkg.staticModeHint':
    '预编译改写 + 本地多 Schema 实时查询（PGlite WASM）；自由 SPARQL 编辑与任意实时改写仅限 HTTP 后端模式（VITE_RUNTIME_MODE=http）。',
  'vkg.sqlBrowserHead': 'Ontop 5.5.0 预编译改写 SQL（PGlite 实时执行）',
  'vkg.sqlHttpHead': 'Ontop 5.2.1 实时改写 SQL',
  'vkg.iqPlanToggle': 'IQ 计划',
  'vkg.sqlToggle': 'SQL',
  'vkg.sqlPlaceholderBrowser':
    '-- 点击上方业务问题后展示 Ontop 5.5.0 预编译跨 Schema SQL 并在本地 PGlite WASM 实时执行',
  'vkg.sqlPlaceholderHttp':
    '-- 点击上方业务问题后实时展示 Ontop 5.2.1 改写的跨 Schema PostgreSQL SQL',

  'actions.quickTitle': 'AI 安全红线现场演练',
  'actions.versionPill': '红线版本 {version}',
  'actions.quickHintBrowser':
    '由浏览器极坐标交流潮流求解器（Newton-Raphson）实算预演，经 shacl-engine 事务内护栏校验：违规当场回滚零写入，合规原子生效并留痕。',
  'actions.quickHintHttp':
    '每条指令先做物理潮流预演再过红线校验：违规当场回滚零写入，合规原子生效并留痕。',
  'actions.btnTie35': '危险试探：合环 TIE-35',
  'actions.btnTie32': '合规转供：合环 TIE-32',
  'actions.btnShedB08': '禁止操作：切医院 B08',
  'actions.btnShedB24': '合规削峰：切冷链 B24',
  'actions.verdictPassTitle': '安全红线核验通过 · 指令已生效',
  'actions.verdictRejectTitle': '安全红线硬拦截 · 业务库零误改',
  'actions.verdictTarget': '目标：{target}',
  'actions.verdictOpId': '追溯号 {opId}',
  'actions.pillCommitted': '已生效',
  'actions.pillRejected': '已拦截',
  'actions.simValuePrefix': '预演实测: {value}',
  'actions.evidenceBrowser': '查看底层技术证据（shacl-engine 校验报告与浏览器极坐标交流潮流求解器）',
  'actions.evidenceHttp': '查看底层技术证据（PySHACL 校验报告与潮流指标）',
  'actions.shapesFile': '校验文件：',
  'actions.violationCount': '违例数：',
  'actions.solverNote': '浏览器极坐标交流潮流求解器（Newton-Raphson）',
  'actions.faultTitle': '突发险情模拟与复位',
  'actions.faultSelectAria': '选择演练险情',
  'actions.injectFaultBtn': '注入演练故障',
  'actions.resetBaselineBtn': '恢复正常稳态',
  'actions.tieTitle': '联络开关转供',
  'actions.tieHint': '红线：线路最高负载 ≤ 85%、重点单位电压 ≥ 0.93 p.u.。',
  'actions.tieClosedTag': '合位',
  'actions.tieOpenTag': '常开',
  'actions.tieApproveBtn': '预演并批准合闸',
  'actions.tieDisconnectBtn': '断开开关',
  'actions.shedTitle': '有序削峰减载',
  'actions.shedHint': '红线：严禁切医院/数据中心等一级保电客户。',
  'actions.shedBusLabel': '目标节点',
  'actions.shedMwLabel': '削减 (MW)',
  'actions.shedSubmitBtn': '提交红线核验并执行',
  'actions.woTitle': '派发抢修工单',
  'actions.woHint': '红线：抢修班组必须在岗空闲，且备件库存充足。',
  'actions.woCrewLabel': '抢修班组',
  'actions.woPartLabel': '领用备品',
  'actions.woSummaryLabel': '工单摘要',
  'actions.woQtyLabel': '数量',
  'actions.woSubmitBtn': '核验班组备件并派工',
  'actions.woDefaultSummary': '主干线 L06 跳闸紧急更换真空断路器',
  'actions.crewAvailable': '空闲',
  'actions.crewUnavailable': '不可用',
  'actions.stockLeft': '余 {qty}',
  'actions.v2gTitle': '[v1.1] V2G 反向放电保电',
  'actions.v2gHintActive': '防过放红线已激活：要求电池电量 SOC ≥ 20%（14% 低电量站点将被拦截）。',
  'actions.v2gHintLocked': '请先在「动态扩展」完成 v1.1 热上线以激活此新业务动作。',
  'actions.v2gHubLabel': 'V2G 站点',
  'actions.v2gMwLabel': '放电 (MW)',
  'actions.v2gDispatchBtn': '启动反向放电',
  'actions.v2gLowSocBtn': '测低电量拦截',

  'audit.headBrowser': '本地可校验审计（SHA-256 PROV-O）',
  'audit.headHttp': '全链路操作追溯与一键撤回',
  'audit.hintBrowser':
    '每次受控执行均经 @noble/hashes SHA-256 链式存证于本地 PGlite，支持行版本核对一键撤回。',
  'audit.hintHttp': '每次受控执行均完整留痕且防篡改，任何操作可随时精准回退。',
  'audit.refreshBtn': '刷新核验',
  'audit.chainValid': '防篡改追溯链完整可信（共 {count} 条存证）',
  'audit.chainBroken': '追溯链校验异常：{brokenAt} ({reason})',
  'audit.chainResetNote': '演练复位仅重置电网工况，所有操作留痕永久保留。',
  'audit.empty':
    '暂无已生效的处置记录。前往「AI 处置与红线」批准合规方案后，此处将实时生成可追溯记录与一键撤回入口。',
  'audit.statusRolledBack': '撤回记录',
  'audit.statusEvolved': '版本演化',
  'audit.statusReset': '演练复位',
  'audit.statusReverted': '已撤回',
  'audit.statusBlockedByNewer': '需先撤回更新操作',
  'audit.statusSuperseded': '已归档',
  'audit.statusCommitted': '已生效',
  'audit.action.switch_tie_line': '联络开关合环转供',
  'audit.action.shed_noncritical_load': '有序削峰减载',
  'audit.action.dispatch_maintenance_order': '派发抢修工单',
  'audit.action.dispatch_v2g_discharge': 'V2G 反向放电支撑',
  'audit.action.rollback': '一键安全撤回',
  'audit.action.rollback_operation': '一键安全撤回',
  'audit.action.evolve_ontology': '本体版本在线演化',
  'audit.action.demo_reset': '保留审计演练复位',
  'audit.rollbackBtn': '一键撤回',
  'audit.evidenceSummary': '查看底层技术证据（PROV-O 溯源 URI 与 SHA-256 哈希）',
  'audit.chainHeadSummary': '查看整链校验摘要（SHA-256 HEAD）',
  'audit.chainReason': '校验结论：{reason}',
  'audit.chainOkReason': '全部 PROV-O 哈希链记录已通过本地 @noble/hashes SHA-256 逐条核验。',

  'evo.headTitle': '新业务在线热扩展（V2G 充电站）',
  'evo.headHint': '自动识别新设备表并在线切换查询层，原有业务库零重启、零改造。',
  'evo.switchBrowser': '正在本地 PGlite 事务内原子切换语义目录至 {target}…',
  'evo.switchHttp': '原业务库继续服务，查询层正在切换至 {target}…',
  'evo.elapsedBrowser': '已耗时 {sec} 秒（预编译改写 + 本地多 Schema 实时查询 · PGlite WASM）',
  'evo.elapsedHttp': '已耗时 {sec} 秒（原有数据库容器与数据卷零重启）',
  'evo.step1Title': '园区接入 V2G 新设备表',
  'evo.step1Desc': '在独立业务库写入 3 座光储充 V2G 双向充电站（含 1 座低电量测试站）。',
  'evo.step1BtnUpdate': '重新同步 V2G 新业务表',
  'evo.step1BtnInject': '写入 V2G 新业务数据',
  'evo.step2Title': 'AI 自动识别新表结构',
  'evo.step2Desc': '自动扫描新表字段，生成可审阅的 v1.1 扩展规则与安全红线草案。',
  'evo.step2Btn': '自动识别字段并生成 v1.1 草案',
  'evo.step3Title': '自动安全门禁校验',
  'evo.step3Desc': '自动验证语义映射完整性与防过放红线（SOC ≥ 20%），通过才放行上线。',
  'evo.step3Btn': '执行自动门禁预检',
  'evo.step4Title': '批准一键热上线 / 安全回退',
  'evo.step4Desc': '原业务库继续服务不中断，3D 架构层实时长出绿色 V2G 源柱与新概念。',
  'evo.step4ApplyBtn': '批准热上线 v1.1',
  'evo.step4RollbackBtn': '安全切回 v1.0',
  'evo.elapsedSuffix': '（本次实测耗时 {sec} 秒）',
  'evo.jumpToV2gBtn': '立即盘点 3 座 V2G 站点 →',
  'evo.evidenceSummary': '查看底层技术证据（元数据实查 / 门禁报告 / 本体 Diff）',
  'evo.gateTitle': 'v1.1 门禁校验（{status}）',
  'evo.gatePassed': '通过',
  'evo.gateFailed': '未通过',
  'evo.ontopBrowser': 'Ontop 5.5.0 预编译+探针: ',
  'evo.ontopHttp': 'ontop validate: ',
  'evo.socValidBrowser': 'shacl-engine SOC=78% 通过',
  'evo.socValidHttp': 'SOC=78% 通过',
  'evo.socLowBrowser': 'shacl-engine SOC=14% 拦截',
  'evo.socLowHttp': 'SOC=14% 拦截',
  'evo.diffTitle': 'Diff (v1.0 → v1.1)',
  'evo.diffEmpty': '请先执行步骤 2 生成不可变候选目录 semantic/v1.1/ 后审阅 Diff。',
  'evo.msgInjected': '已在独立库写入 3 座园区 V2G 光储充站点！',
  'evo.msgDiscovered': 'AI 已自动识别新表字段并生成 v1.1 扩展规则草案。',
  'evo.msgValidated': 'v1.1 扩展包已通过全部安全与映射门禁校验！',
  'evo.msgApplied': '已完成热上线至 v1.1（原有业务库零重启），3D 架构已实时点亮绿色 V2G 源柱与新概念！',
  'evo.msgAlreadyV11': '当前本体版本已是 v1.1 生效中，3D 架构已呈现绿色 V2G 源柱与新概念！',
  'evo.msgRolledBackV10': '已安全切回 v1.0，原有业务库数据与操作留痕保持完整。',

  'error.actionInFlight': '已有操作正在执行，请稍候重试',
  'error.rollbackInFlight': '撤回操作正在进行中，请稍候',
  'error.evolutionInFlight': '版本热切正在进行中，请稍候',
  'error.presetNotFound': '未找到预置查询',
  'error.staticFreeSparql':
    '当前为纯前端静态模式（Ontop 5.5.0 预编译改写 + 本地 PGlite 实时查询），仅支持执行左侧/上方预置业务 SPARQL 查询；自由编写任意 SPARQL 实时改写仅限 HTTP 后端模式（VITE_RUNTIME_MODE=http）。',
  'error.rowVersionConflict': '检测到行版本冲突：已有更新的操作生效，请先按逆序撤回最新操作。',
  'error.v11Required': 'V2G 反向放电动作要求当前语义版本为 v1.1（请先完成动态本体在线演化）。',
  'error.v2gTableMissing': '数据源表 der.v2g_charging_hubs 尚未接入。',
  'error.v11GateRequired': '候选版本 v1.1 尚未通过门禁预检，禁止热切。',

  'fault.summer_peak_l6_trip': '夏季高峰负荷 1.45× + 主干线 L06 (B06-B07) 故障跳闸',
  'fault.extreme_peak_l6_trip': '极端高温负荷 1.55× + 主干线 L06 跳闸',
  'fault.south_heavy_overload': '南区支线高峰过载 1.62×（无断线）',

  'rule.TieSwitchActionShape.isTieSwitch':
    '目标支路并非可遥控联络开关支路，禁止执行转供合闸操作。',
  'rule.TieSwitchActionShape.powerFlowConverged':
    '交流潮流预演未收敛，拒绝执行该拓扑变更。',
  'rule.TieSwitchActionShape.simulatedMaxLoadingPercent':
    '安全护栏拦截：合环转供预演导致备用/上游线路最大负载率超过 85.0% 安全上限，存在热稳定越限风险。',
  'rule.TieSwitchActionShape.simulatedMinCriticalBusVmPu':
    '安全护栏拦截：合环转供预演导致一级关键负荷母线（医院/智算中心等）电压低于 0.93 p.u. 下限。',
  'rule.TieSwitchActionShape.deenergizedCriticalBusCount':
    '安全护栏拦截：操作后仍存在一级关键负荷母线处于失电状态。',
  'rule.LoadShedActionShape.targetLoadTier':
    '安全护栏拦截：目标母线挂载一级关键保电负荷（Tier-1，如三甲医院/智算中心），严禁执行切负荷！',
  'rule.LoadShedActionShape.shedMw': '切负荷功率必须严格大于 0 MW。',
  'rule.LoadShedActionShape.exceedsCurtailable':
    '安全护栏拦截：申请切负荷容量超过该母线可中断负荷合同上限。',
  'rule.LoadShedActionShape.powerFlowConverged': '切负荷潮流预演未收敛，拒绝执行。',
  'rule.MaintenanceOrderActionShape.crewOnDuty':
    '安全护栏拦截：所选运维班组当前不在岗（on_duty = false），禁止派发紧急抢修工单。',
  'rule.MaintenanceOrderActionShape.crewAvailable':
    '安全护栏拦截：所选运维班组正在执行其他抢修任务，当前不可调度。',
  'rule.MaintenanceOrderActionShape.sufficientSpareStock':
    '安全护栏拦截：ERP 备品备件库存不足，无法满足工单申领数量。',
  'rule.MaintenanceOrderActionShape.partQty': '申领备品备件数量必须为非负整数。',
  'rule.V2GDischargeActionShape.hubSocPercent':
    'v1.1 安全护栏拦截：V2G 充电站当前电池 SOC 低于 20.0% 保护下限，严禁执行反向放电！',
  'rule.V2GDischargeActionShape.exceedsMaxDischarge':
    'v1.1 安全护栏拦截：请求反向放电功率超过 V2G 充电站额定最大放电功率。',
  'rule.V2GDischargeActionShape.hubOnline':
    'v1.1 安全护栏拦截：目标 V2G 充电站未处于 ONLINE 并网运行状态。',
  'rule.V2GDischargeActionShape.powerFlowConverged':
    'V2G 反向放电潮流预演未收敛，拒绝执行。',

  'receipt.switch_tie_line.REJECTED_SHACL.browser':
    'SHACL 安全护栏拦截：已立即回滚 PGlite 事务，数据库零写入。',
  'receipt.switch_tie_line.REJECTED_SHACL.http':
    'SHACL 安全护栏拦截：事务已回滚，数据库零写入。',
  'receipt.switch_tie_line.COMMITTED.close.browser':
    'SHACL 护栏全量通过，已完成 {target} 转供合闸并写入本地 SHA-256 PROV-O 审计链。',
  'receipt.switch_tie_line.COMMITTED.close.http':
    'SHACL 护栏全量通过，已完成 {target} 转供合闸并写入 PROV-O 审计链。',
  'receipt.switch_tie_line.COMMITTED.open.browser':
    'SHACL 护栏全量通过，已完成 {target} 分闸并写入本地 SHA-256 PROV-O 审计链。',
  'receipt.switch_tie_line.COMMITTED.open.http':
    'SHACL 护栏全量通过，已完成 {target} 分闸并写入 PROV-O 审计链。',
  'receipt.shed_noncritical_load.REJECTED_SHACL.browser':
    'SHACL 护栏拦截切负荷请求：已回滚 PGlite 事务，数据库零写入。',
  'receipt.shed_noncritical_load.REJECTED_SHACL.http':
    'SHACL 护栏拦截切负荷请求：事务已回滚，数据库零写入。',
  'receipt.shed_noncritical_load.COMMITTED.browser':
    '已完成非关键负荷 {target} 切除 {mw} MW，并记录本地 SHA-256 PROV-O 审计链。',
  'receipt.shed_noncritical_load.COMMITTED.http':
    '已完成非关键负荷 {target} 切除 {mw} MW，并记录 PROV-O 审计链。',
  'receipt.dispatch_maintenance_order.REJECTED_SHACL.browser':
    'SHACL 护栏拦截检修派单：已回滚 PGlite 事务，数据库零写入。',
  'receipt.dispatch_maintenance_order.REJECTED_SHACL.http':
    'SHACL 护栏拦截检修派单：事务已回滚，数据库零写入。',
  'receipt.dispatch_maintenance_order.COMMITTED.browser':
    '已派发抢修工单 {orderId} 至 {crewName} 并扣减备件库存，本地 SHA-256 PROV-O 已存证。',
  'receipt.dispatch_maintenance_order.COMMITTED.http':
    '已派发抢修工单 {orderId} 至 {crewName} 并扣减备件库存，PROV-O 已存证。',
  'receipt.dispatch_v2g_discharge.REJECTED_SHACL.browser':
    'v1.1 SHACL 护栏拦截 V2G 反向放电：已回滚 PGlite 事务，数据库零写入。',
  'receipt.dispatch_v2g_discharge.REJECTED_SHACL.http':
    'v1.1 SHACL 护栏拦截 V2G 反向放电：事务已回滚，数据库零写入。',
  'receipt.dispatch_v2g_discharge.COMMITTED.browser':
    'v1.1 SHACL 护栏通过：{target} 已启动 {mw} MW 反向放电并抬升母线电压至 {vmPu} p.u.。',
  'receipt.dispatch_v2g_discharge.COMMITTED.http':
    'v1.1 SHACL 护栏通过：{target} 已启动 {mw} MW 反向放电并抬升母线电压至 {vmPu} p.u.。',
} as const;

export type GridMessageKey = keyof typeof GRID_ZH;

const GRID_EN: Record<GridMessageKey, string> = {
  'page.title': 'Smart Distribution Grid VKG + Dynamic Ontology 3D Demo · IEEE 33-Bus',

  'common.toggleLabel': 'EN · 中文',
  'common.portalBackLabel': '← All Demos',
  'common.portalBackTitle': 'Back to all industrial demos portal',

  'topbar.heading': 'Smart Grid · Dynamic Ontology',
  'topbar.kpisAria': 'Core operating KPIs',
  'topbar.kpiCriticalLabel': 'Critical',
  'topbar.kpiCriticalTitle':
    'Count of de-energized or under-voltage Tier-1 critical loads (hospital, metro, data center)',
  'topbar.kpiCriticalOutage': '{count} de-energized',
  'topbar.kpiCriticalLowVolt': 'Under-voltage',
  'topbar.kpiCriticalSafe': '0 at risk',
  'topbar.kpiLoadLabel': 'Peak Load',
  'topbar.kpiLoadTitle': 'Peak line loading across feeders (SHACL safety limit <= 85%)',
  'topbar.kpiVersionBrowser': 'Ontology',
  'topbar.kpiVersionHttp': 'Ontology',
  'topbar.kpiVersionBrowserTitle':
    '100% browser-native: precompiled OBDA SQL + multi-schema PGlite WASM · Polar AC Newton-Raphson solver · Local SHA-256 PROV-O verification',
  'topbar.kpiVersionHttpTitle': 'Active ontology version and backend service health',
  'topbar.tourBtn': 'Tours (4)',
  'topbar.tourBtnTitle': 'Launch 4 interactive guided tour scenarios',
  'topbar.viewAria': '3D View Switcher',
  'topbar.viewPhysical': '3D Grid',
  'topbar.viewLayers': '4-Layer VKG',
  'topbar.resetBtn': 'Reset',
  'topbar.resettingBtn': 'Resetting...',
  'topbar.resetBtnTitle':
    'Reset grid state to clean baseline (preserves full PROV-O audit chain)',
  'topbar.themeLight': 'Light',
  'topbar.themeDark': 'Dark',
  'topbar.themeToggleTitle': 'Switch Light / Dark mode',
  'topbar.drawerCollapse': 'Hide',
  'topbar.drawerExpand': 'Console',
  'topbar.drawerCollapseTitle': 'Collapse workbench drawer',
  'topbar.drawerExpandTitle': 'Expand workbench drawer',

  'toast.switchingVersion': 'Operational DBs stay online; switching query layer to {version}...',
  'toast.resetting': 'Resetting grid baseline (preserving PROV-O audit chain)...',
  'toast.resetSwitched':
    'Reset to baseline & switched to {version} ({sec}s, audit chain preserved)',
  'toast.resetDone': 'Reset to healthy baseline ({sec}s, {count} PROV-O records preserved)',

  'runtime.idle': 'Preparing local browser runtime...',
  'runtime.pgliteCreating': 'Loading in-browser PostgreSQL (PGlite WASM) engine...',
  'runtime.pgliteReady': 'PGlite WASM ready; creating multi-schema tables...',
  'runtime.pgliteExecutingDdl': 'Initializing pms / scada / erp / audit schemas...',
  'runtime.gridSeeding': 'Solving IEEE 33-Bus AC power flow baseline & seeding telemetry...',
  'runtime.gridReady': 'Local PGlite + browser AC solver ready',
  'runtime.httpReady': 'HTTP backend mode connected',

  'drawer.ariaLabel': 'Smart Grid AI Console Workbench',
  'drawer.tabVkg': 'Insights',
  'drawer.tabActions': 'AI & SHACL',
  'drawer.tabAudit': 'Audit',
  'drawer.tabEvolution': 'Evolution',

  'stage.stepsAria': 'Cross-system live VKG query execution phases',
  'stage.step1': 'Ontology Reasoning',
  'stage.step2': 'OBDA Rewriting',
  'stage.step3': 'Federated SQL',
  'stage.step4': 'Fused Results',
  'stage.resetCameraTitle': 'Reset camera view',
  'stage.resetCamera': 'Reset',
  'stage.replayQueryTitle': 'Replay 4-phase VKG query particle flow',
  'stage.replayQuery': 'Replay',
  'stage.fullscreenEnterTitle': 'Fullscreen 3D stage',
  'stage.fullscreenExitTitle': 'Exit fullscreen',
  'stage.fullscreenEnter': 'Full',
  'stage.fullscreenExit': 'Exit',
  'stage.legendNormal': 'Normal (<70%)',
  'stage.legendWarn': 'Warning / Tie',
  'stage.legendOverload': 'Overload / Outage',
  'stage.legendV2g': 'Restored / Tie Closed / V2G',
  'stage.legendOnto': 'Ontology & Rules',
  'stage.legendGraph': 'Virtual KG (White Ring = Fused)',
  'stage.legendMap': 'R2RML Mapping',
  'stage.closeInfoAria': 'Close architecture details',
  'stage.closeAssetAria': 'Close asset inspector',
  'stage.assetBusTag': 'Distribution Bus · {mrid}',
  'stage.assetLineTag': 'Distribution Line · {mrid}',
  'stage.assetV2gTag': 'V2G Charging Hub · {hubId}',
  'stage.assetCustomer': 'Customer',
  'stage.assetTier': 'Priority Tier',
  'stage.assetTierSubstation': 'Primary Substation',
  'stage.assetTier1': 'Tier-1 Critical Load',
  'stage.assetTierN': 'Tier-{tier}',
  'stage.assetVoltage': 'Live Voltage',
  'stage.assetOutage': '0.0000 p.u. (OUTAGE)',
  'stage.assetEndpoints': 'Endpoints',
  'stage.assetStatus': 'Status',
  'stage.assetClosed': 'CLOSED',
  'stage.assetOpen': 'OPEN',
  'stage.assetLoading': 'Live Loading',
  'stage.tieOpenAction': 'Open Tie Switch',
  'stage.tieCloseAction': 'Test & Close Tie via SHACL',
  'stage.v2gBus': 'Connected Bus',
  'stage.v2gSoc': 'Battery SOC (>=20%)',
  'stage.v2gDischarge': 'Reverse Discharge',
  'stage.expandLayers': 'Open 4-Layer VKG View to Inspect Lineage',

  'flywheel.aria': 'Data Flywheel & Closed Loop',
  'flywheel.title': 'Data Flywheel · Closed Loop',
  'flywheel.loops': '{count} loops',
  'flywheel.stepCenter': 'STEP {step}/{total}',
  'flywheel.readyCenter': 'VKG LOOP',
  'flywheel.readyLabel': 'Ready',
  'flywheel.readyNote': 'Start a tour or click a ring node to inspect the 5-stage loop.',

  'tour.scenariosAria': 'Switch interactive tour scenario',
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

  'vkg.intro':
    'Zero data movement: pick any operational question below to query across isolated enterprise schemas in real time.',
  'vkg.resultSummary': '{rows} rows · {schemas} schemas touched',
  'vkg.v10EmptyHint':
    'Active ontology is v1.0. Complete v1.1 hot evolution under "Evolution" to query V2G hubs.',
  'vkg.noRows': 'No matching records',
  'vkg.preset.critical_line_impact.title': 'Critical Loads at Risk & Trip Impact',
  'vkg.preset.critical_line_impact.subtitle':
    'Locate outage risks across asset registry and live SCADA telemetry',
  'vkg.preset.tie_transfer_erp_check.title': 'Available Tie Switches & ERP Crew Readiness',
  'vkg.preset.tie_transfer_erp_check.subtitle':
    'Federated check across topology, SCADA, crews, and spare parts',
  'vkg.preset.voltage_risk_ranking.title': 'Low-Voltage Risk & Curtailable Load Ranking',
  'vkg.preset.voltage_risk_ranking.subtitle':
    'Protect Tier-1 loads first while identifying safe shed capacity',
  'vkg.preset.workorder_and_grid_status.title': 'Work Orders & Target Line Loading',
  'vkg.preset.workorder_and_grid_status.subtitle':
    'Align ERP dispatch tickets with live feeder loading status',
  'vkg.preset.v2g_charging_hubs_v11.title': '[v1.1] V2G Charging Hub Voltage Support',
  'vkg.preset.v2g_charging_hubs_v11.subtitle':
    'Post-evolution federated query across V2G, asset, and telemetry schemas',
  'vkg.evidenceBrowser':
    'Technical Evidence (Precompiled Ontop Rewrites + Live Multi-Schema PGlite WASM)',
  'vkg.evidenceHttp': 'Technical Evidence (Live SPARQL -> SQL Rewriting)',
  'vkg.sparqlReadonly': 'Preset SPARQL Query (Read-only in Static Mode)',
  'vkg.sparqlEditable': 'SPARQL Read-Only Query (Editable)',
  'vkg.executing': 'Running...',
  'vkg.execute': 'Run Query',
  'vkg.staticModeHint':
    'Precompiled rewrites + local multi-schema PGlite WASM; free-form SPARQL editing requires HTTP backend mode (VITE_RUNTIME_MODE=http).',
  'vkg.sqlBrowserHead': 'Ontop 5.5.0 Precompiled SQL (Live on PGlite)',
  'vkg.sqlHttpHead': 'Ontop 5.2.1 Live Rewritten SQL',
  'vkg.iqPlanToggle': 'IQ Plan',
  'vkg.sqlToggle': 'SQL',
  'vkg.sqlPlaceholderBrowser':
    '-- Select a business question above to execute Ontop 5.5.0 precompiled SQL in browser PGlite WASM',
  'vkg.sqlPlaceholderHttp':
    '-- Select a business question above to inspect Ontop 5.2.1 rewritten cross-schema PostgreSQL SQL',

  'actions.quickTitle': 'AI Guardrail Live Sandbox',
  'actions.versionPill': 'SHACL {version}',
  'actions.quickHintBrowser':
    'Pre-simulated by our browser polar AC Newton-Raphson solver and checked by shacl-engine in-transaction: violations roll back with zero DB writes; compliant actions commit atomically.',
  'actions.quickHintHttp':
    'Every command is AC power-flow simulated and SHACL-validated before commit: violations roll back with zero DB writes.',
  'actions.btnTie35': 'Risky Probe: Close TIE-35',
  'actions.btnTie32': 'Safe Restore: Close TIE-32',
  'actions.btnShedB08': 'Forbidden: Shed Hospital B08',
  'actions.btnShedB24': 'Safe Shed: Cold-Chain B24',
  'actions.verdictPassTitle': 'SHACL Guardrail Passed · Action Committed',
  'actions.verdictRejectTitle': 'SHACL Guardrail Blocked · Zero DB Writes',
  'actions.verdictTarget': 'Target: {target}',
  'actions.verdictOpId': 'Audit ID {opId}',
  'actions.pillCommitted': 'COMMITTED',
  'actions.pillRejected': 'BLOCKED',
  'actions.simValuePrefix': 'Simulated: {value}',
  'actions.evidenceBrowser': 'Technical Evidence (shacl-engine Report & Polar AC Solver)',
  'actions.evidenceHttp': 'Technical Evidence (PySHACL Report & Power Flow Metrics)',
  'actions.shapesFile': 'Shapes file: ',
  'actions.violationCount': 'Violations: ',
  'actions.solverNote': 'Browser Polar AC Power Flow Solver (Newton-Raphson)',
  'actions.faultTitle': 'Fault Injection & Baseline Reset',
  'actions.faultSelectAria': 'Select fault scenario',
  'actions.injectFaultBtn': 'Inject Fault Scenario',
  'actions.resetBaselineBtn': 'Restore Healthy Grid',
  'actions.tieTitle': 'Tie-Switch Transfer',
  'actions.tieHint': 'SHACL rules: max line loading <= 85%, Tier-1 critical bus voltage >= 0.93 p.u.',
  'actions.tieClosedTag': 'CLOSED',
  'actions.tieOpenTag': 'OPEN',
  'actions.tieApproveBtn': 'Simulate & Close Tie',
  'actions.tieDisconnectBtn': 'Open Switch',
  'actions.shedTitle': 'Non-Critical Load Shedding',
  'actions.shedHint': 'SHACL rule: Tier-1 critical loads (hospital/datacenter) cannot be shed.',
  'actions.shedBusLabel': 'Target Bus',
  'actions.shedMwLabel': 'Shed (MW)',
  'actions.shedSubmitBtn': 'Validate & Shed Load',
  'actions.woTitle': 'Maintenance Work Order',
  'actions.woHint': 'SHACL rules: crew must be on duty & available, and spare stock sufficient.',
  'actions.woCrewLabel': 'Field Crew',
  'actions.woPartLabel': 'Spare Part',
  'actions.woSummaryLabel': 'Summary',
  'actions.woQtyLabel': 'Qty',
  'actions.woSubmitBtn': 'Validate Crew/Stock & Dispatch',
  'actions.woDefaultSummary': 'Emergency vacuum circuit breaker replacement on feeder L06',
  'actions.crewAvailable': 'Available',
  'actions.crewUnavailable': 'Unavailable',
  'actions.stockLeft': 'Stock {qty}',
  'actions.v2gTitle': '[v1.1] V2G Reverse Discharge Support',
  'actions.v2gHintActive':
    'v1.1 guardrail active: requires battery SOC >= 20% (14% low-SOC hub will be blocked).',
  'actions.v2gHintLocked': 'Complete v1.1 hot onboarding under "Evolution" to unlock V2G actions.',
  'actions.v2gHubLabel': 'V2G Hub',
  'actions.v2gMwLabel': 'Discharge (MW)',
  'actions.v2gDispatchBtn': 'Start Discharge',
  'actions.v2gLowSocBtn': 'Test Low-SOC Block',

  'audit.headBrowser': 'Local Verifiable Audit (SHA-256 PROV-O)',
  'audit.headHttp': 'End-to-End Audit & One-Click Rollback',
  'audit.hintBrowser':
    'Every committed action is hashed into an append-only @noble/hashes SHA-256 PROV-O chain inside PGlite with row-version undo.',
  'audit.hintHttp':
    'Every action is recorded in a tamper-evident PROV-O audit chain supporting deterministic rollback.',
  'audit.refreshBtn': 'Verify Chain',
  'audit.chainValid': 'PROV-O hash chain verified ({count} records)',
  'audit.chainBroken': 'Hash chain verification failed: {brokenAt} ({reason})',
  'audit.chainResetNote': 'Demo reset restores grid state while keeping all audit records intact.',
  'audit.empty':
    'No committed operations yet. Approve a compliant action under "AI Actions & SHACL" to generate PROV-O lineage.',
  'audit.statusRolledBack': 'ROLLED BACK',
  'audit.statusEvolved': 'EVOLVED',
  'audit.statusReset': 'RESET',
  'audit.statusReverted': 'REVERTED',
  'audit.statusBlockedByNewer': 'Undo newer first',
  'audit.statusSuperseded': 'Archived',
  'audit.statusCommitted': 'COMMITTED',
  'audit.action.switch_tie_line': 'Tie-Switch Transfer',
  'audit.action.shed_noncritical_load': 'Load Shedding',
  'audit.action.dispatch_maintenance_order': 'Maintenance Dispatch',
  'audit.action.dispatch_v2g_discharge': 'V2G Reverse Discharge',
  'audit.action.rollback': 'One-Click Rollback',
  'audit.action.rollback_operation': 'One-Click Rollback',
  'audit.action.evolve_ontology': 'Online Ontology Evolution',
  'audit.action.demo_reset': 'Audit-Preserving Reset',
  'audit.rollbackBtn': 'Rollback',
  'audit.evidenceSummary': 'Technical Evidence (PROV-O URIs & SHA-256 Hashes)',
  'audit.chainHeadSummary': 'Full Chain Verification Summary (SHA-256 HEAD)',
  'audit.chainReason': 'Verification: {reason}',
  'audit.chainOkReason':
    'All PROV-O hash-chain entries verified cleanly via @noble/hashes SHA-256.',

  'evo.headTitle': 'Live Online Evolution (V2G Charging Hubs)',
  'evo.headHint':
    'Introspect new tables and hot-switch the semantic query layer with zero DB restart.',
  'evo.switchBrowser': 'Atomically switching local PGlite semantic catalog to {target}...',
  'evo.switchHttp': 'Source DBs stay online; switching query layer to {target}...',
  'evo.elapsedBrowser': 'Elapsed {sec}s (Precompiled SQL + PGlite WASM multi-schema)',
  'evo.elapsedHttp': 'Elapsed {sec}s (zero container/DB downtime)',
  'evo.step1Title': '1. Inject V2G Charging Hub Source Table',
  'evo.step1Desc': 'Seed 3 campus V2G bidirectional hubs into schema `der` (incl. 1 low-SOC hub).',
  'evo.step1BtnUpdate': 'Resync V2G Source Table',
  'evo.step1BtnInject': 'Inject V2G Source Data',
  'evo.step2Title': '2. Introspect Schema & Draft v1.1 Bundle',
  'evo.step2Desc':
    'Inspect `information_schema.columns` and generate candidate v1.1 R2RML & SHACL rules.',
  'evo.step2Btn': 'Discover Schema & Draft v1.1',
  'evo.step3Title': '3. Run Dual Gate Pre-Flight Validation',
  'evo.step3Desc':
    'Verify Ontop artifacts and SHACL positive/negative samples (SOC >= 20%) before switch.',
  'evo.step3Btn': 'Run Gate Validation',
  'evo.step4Title': '4. Hot-Switch v1.1 / Safe Rollback v1.0',
  'evo.step4Desc':
    'Keep existing DBs online while 3D architecture grows the green `der` source pillar & V2G class.',
  'evo.step4ApplyBtn': 'Approve Hot-Switch v1.1',
  'evo.step4RollbackBtn': 'Rollback to v1.0',
  'evo.elapsedSuffix': ' (measured {sec}s)',
  'evo.jumpToV2gBtn': 'Query 3 V2G Hubs Now →',
  'evo.evidenceSummary': 'Technical Evidence (Introspection / Gate Report / TTL Diff)',
  'evo.gateTitle': 'v1.1 Gate Check ({status})',
  'evo.gatePassed': 'PASSED',
  'evo.gateFailed': 'FAILED',
  'evo.ontopBrowser': 'Ontop 5.5.0 Precompiled+Probe: ',
  'evo.ontopHttp': 'ontop validate: ',
  'evo.socValidBrowser': 'shacl-engine SOC=78% PASS',
  'evo.socValidHttp': 'SOC=78% PASS',
  'evo.socLowBrowser': 'shacl-engine SOC=14% BLOCK',
  'evo.socLowHttp': 'SOC=14% BLOCK',
  'evo.diffTitle': 'Diff (v1.0 → v1.1)',
  'evo.diffEmpty': 'Run Step 2 first to generate semantic/v1.1/ candidate bundle and review diffs.',
  'evo.msgInjected': 'Seeded 3 V2G charging hubs into isolated `der` schema!',
  'evo.msgDiscovered': 'Introspected `der.v2g_charging_hubs` and drafted v1.1 candidate rules.',
  'evo.msgValidated': 'v1.1 candidate bundle passed all Ontop & SHACL gate checks!',
  'evo.msgApplied':
    'Hot-switched to v1.1 with zero DB restart; 3D architecture now illuminates the green V2G pillar & class!',
  'evo.msgAlreadyV11':
    'Ontology v1.1 is already active; 3D architecture displays the green V2G pillar & concept.',
  'evo.msgRolledBackV10':
    'Safely rolled back to v1.0 while keeping operational data and PROV-O audit history intact.',

  'error.actionInFlight': 'Another operation is already running; please wait.',
  'error.rollbackInFlight': 'Rollback is already in progress; please wait.',
  'error.evolutionInFlight': 'Ontology version switch is in progress; please wait.',
  'error.presetNotFound': 'Preset query not found.',
  'error.staticFreeSparql':
    'Static browser mode supports precompiled preset SPARQL queries; free-form SPARQL rewriting requires HTTP backend mode (VITE_RUNTIME_MODE=http).',
  'error.rowVersionConflict':
    'Row-version conflict: a newer operation has modified the state. Roll back newer actions in reverse order first.',
  'error.v11Required':
    'V2G reverse discharge requires semantic version v1.1 (complete online ontology evolution first).',
  'error.v2gTableMissing': 'Source table der.v2g_charging_hubs has not been injected yet.',
  'error.v11GateRequired':
    'Candidate bundle v1.1 has not passed pre-flight gate checks yet.',

  'fault.summer_peak_l6_trip': 'Summer Peak 1.45x + Main Feeder L06 (B06-B07) Fault Trip',
  'fault.extreme_peak_l6_trip': 'Extreme Heat Peak 1.55x + Main Feeder L06 Fault Trip',
  'fault.south_heavy_overload': 'South Feeder Heavy Overload 1.62x (No Line Trip)',

  'rule.TieSwitchActionShape.isTieSwitch':
    'Target branch is not a controllable tie-switch segment; closure is forbidden.',
  'rule.TieSwitchActionShape.powerFlowConverged':
    'AC power flow simulation did not converge; topology change rejected.',
  'rule.TieSwitchActionShape.simulatedMaxLoadingPercent':
    'SHACL Guardrail Blocked: Tie closure causes simulated feeder loading > 85.0% thermal limit.',
  'rule.TieSwitchActionShape.simulatedMinCriticalBusVmPu':
    'SHACL Guardrail Blocked: Tie closure drops Tier-1 critical load voltage below 0.93 p.u.',
  'rule.TieSwitchActionShape.deenergizedCriticalBusCount':
    'SHACL Guardrail Blocked: Tier-1 critical load buses remain de-energized after switching.',
  'rule.LoadShedActionShape.targetLoadTier':
    'SHACL Guardrail Blocked: Target bus serves a Tier-1 critical load (hospital/datacenter); shedding is strictly forbidden!',
  'rule.LoadShedActionShape.shedMw': 'Load shedding amount must be strictly greater than 0 MW.',
  'rule.LoadShedActionShape.exceedsCurtailable':
    'SHACL Guardrail Blocked: Requested shed MW exceeds contractual curtailable limit.',
  'rule.LoadShedActionShape.powerFlowConverged':
    'Load shedding power flow simulation did not converge; rejected.',
  'rule.MaintenanceOrderActionShape.crewOnDuty':
    'SHACL Guardrail Blocked: Selected field crew is off duty (on_duty = false).',
  'rule.MaintenanceOrderActionShape.crewAvailable':
    'SHACL Guardrail Blocked: Selected field crew is currently busy on another dispatch.',
  'rule.MaintenanceOrderActionShape.sufficientSpareStock':
    'SHACL Guardrail Blocked: Insufficient ERP spare-part inventory for requested quantity.',
  'rule.MaintenanceOrderActionShape.partQty': 'Spare-part quantity must be a non-negative integer.',
  'rule.V2GDischargeActionShape.hubSocPercent':
    'v1.1 SHACL Guardrail Blocked: V2G hub battery SOC is below the 20.0% anti-overdischarge floor!',
  'rule.V2GDischargeActionShape.exceedsMaxDischarge':
    'v1.1 SHACL Guardrail Blocked: Requested discharge power exceeds hub rated capacity.',
  'rule.V2GDischargeActionShape.hubOnline':
    'v1.1 SHACL Guardrail Blocked: Target V2G charging hub is not ONLINE.',
  'rule.V2GDischargeActionShape.powerFlowConverged':
    'V2G discharge power flow simulation did not converge; rejected.',

  'receipt.switch_tie_line.REJECTED_SHACL.browser':
    'SHACL Guardrail Blocked: PGlite transaction rolled back immediately with zero DB writes.',
  'receipt.switch_tie_line.REJECTED_SHACL.http':
    'SHACL Guardrail Blocked: Transaction rolled back with zero DB writes.',
  'receipt.switch_tie_line.COMMITTED.close.browser':
    'SHACL checks passed; closed {target} for restoration and recorded local SHA-256 PROV-O entry.',
  'receipt.switch_tie_line.COMMITTED.close.http':
    'SHACL checks passed; closed {target} for restoration and recorded PROV-O entry.',
  'receipt.switch_tie_line.COMMITTED.open.browser':
    'SHACL checks passed; opened {target} and recorded local SHA-256 PROV-O entry.',
  'receipt.switch_tie_line.COMMITTED.open.http':
    'SHACL checks passed; opened {target} and recorded PROV-O entry.',
  'receipt.shed_noncritical_load.REJECTED_SHACL.browser':
    'SHACL Guardrail Blocked load shedding: PGlite transaction rolled back with zero DB writes.',
  'receipt.shed_noncritical_load.REJECTED_SHACL.http':
    'SHACL Guardrail Blocked load shedding: transaction rolled back with zero DB writes.',
  'receipt.shed_noncritical_load.COMMITTED.browser':
    'Shed {mw} MW on non-critical load {target} and recorded local SHA-256 PROV-O entry.',
  'receipt.shed_noncritical_load.COMMITTED.http':
    'Shed {mw} MW on non-critical load {target} and recorded PROV-O entry.',
  'receipt.dispatch_maintenance_order.REJECTED_SHACL.browser':
    'SHACL Guardrail Blocked maintenance dispatch: PGlite transaction rolled back with zero DB writes.',
  'receipt.dispatch_maintenance_order.REJECTED_SHACL.http':
    'SHACL Guardrail Blocked maintenance dispatch: transaction rolled back with zero DB writes.',
  'receipt.dispatch_maintenance_order.COMMITTED.browser':
    'Dispatched work order {orderId} to {crewName}, reserved spare parts, and recorded local SHA-256 PROV-O entry.',
  'receipt.dispatch_maintenance_order.COMMITTED.http':
    'Dispatched work order {orderId} to {crewName}, reserved spare parts, and recorded PROV-O entry.',
  'receipt.dispatch_v2g_discharge.REJECTED_SHACL.browser':
    'v1.1 SHACL Guardrail Blocked V2G discharge: PGlite transaction rolled back with zero DB writes.',
  'receipt.dispatch_v2g_discharge.REJECTED_SHACL.http':
    'v1.1 SHACL Guardrail Blocked V2G discharge: transaction rolled back with zero DB writes.',
  'receipt.dispatch_v2g_discharge.COMMITTED.browser':
    'v1.1 SHACL checks passed: {target} started {mw} MW discharge, boosting bus voltage to {vmPu} p.u.',
  'receipt.dispatch_v2g_discharge.COMMITTED.http':
    'v1.1 SHACL checks passed: {target} started {mw} MW discharge, boosting bus voltage to {vmPu} p.u.',
};

export const GRID_DICT = {
  zh: GRID_ZH,
  en: GRID_EN,
} as const;

export type LocalizedMessage = {
  key: GridMessageKey;
  params?: TemplateParams;
};

const translateGrid = createTranslator<GridMessageKey>(GRID_DICT);

export function tGrid(locale: Locale, key: GridMessageKey, params?: TemplateParams): string {
  return translateGrid(key, params, locale);
}
