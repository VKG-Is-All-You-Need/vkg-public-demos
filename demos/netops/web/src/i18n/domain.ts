import type { Locale } from 'vkg-i18n';
import type { RuntimeBootstrapStatus } from '../api';
import type {
  ActionResponse,
  ApplicationSlice,
  OverviewData,
  ProvOperation,
  RdmaGpuSlice,
  SelectedEntity,
  ShaclViolation,
} from '../types';
import { type NetOpsMessageKey, tNetOps } from './dict';

export const APP_I18N_EN: Readonly<Record<string, { name: string }>> = {
  'APP-PAY-GW': { name: 'Core Payment Gateway Slice' },
  'APP-LLM-INF': { name: 'Online LLM Inference Slice' },
  'APP-TELCO-5G': { name: '5G Core UPF Slice' },
  'APP-OBS-LAKE': { name: 'Full-Stack Telemetry & Log Lake' },
};

export const CR_I18N_EN: Readonly<Record<string, { title: string; description: string }>> = {
  'CHG-2026-0412': {
    title: 'Spine-01 400G Optical FEC Tuning & BGP MED Rollout',
    description:
      'Applied non-standard RS-FEC tuning and BGP MED weights on Spine-01 et-0/0/1 covering primary uplink LNK-SP1-LF1.',
  },
  'CHG-2026-0408': {
    title: 'Leaf-03 EOS Firmware Security Patch Upgrade',
    description: 'Routine Zone-B microcode maintenance, verified and closed (non-rollbackable).',
  },
};

export const SRE_TEAM_I18N_EN: Readonly<
  Record<string, { teamName: string; onCallEngineer: string }>
> = {
  'TEAM-CORE-NET': {
    teamName: 'Core Optical & Clos Fabric Team',
    onCallEngineer: 'Zhiyuan Lin (SRE Lead)',
  },
  'TEAM-AI-FABRIC': {
    teamName: 'AI Fabric & Inference Acceleration Team',
    onCallEngineer: 'Xinghe Chen (AI NetOps)',
  },
  'TEAM-PAY-SRE': {
    teamName: 'Payment Gateway Reliability Team',
    onCallEngineer: 'Mingyue Su (Tier-1 SRE)',
  },
};

export const RDMA_SLICE_I18N_EN: Readonly<Record<string, { sliceName: string }>> = {
  'RDMA-GPU-01': { sliceName: 'AI Training Slice A · H200x256' },
  'RDMA-GPU-02': { sliceName: 'Multimodal Pretrain Slice B · H200x128' },
  'RDMA-GPU-03': { sliceName: 'Online SFT & RLHF Slice C · H200x128' },
};

export const TICKET_I18N_EN: Readonly<Record<string, { title: string; summary: string }>> = {
  'INC-2026-8801': {
    title:
      '[P1] Tier-1 Payment & LLM Inference SLA Degradation — Spine-01->Leaf-01 Optical Attenuation & Alarm Storm',
    summary:
      '24 cascade alarms point to LNK-SP1-LF1 optical attenuation (-16.8 dBm) and recent change CHG-2026-0412; reroute to healthy backup LNK-SP2-LF1 before isolating link and rolling back CR.',
  },
};

const ZH_APP_NAMES: Readonly<Record<string, string>> = {
  核心支付网关切片: 'APP-PAY-GW',
  在线大模型推理切片: 'APP-LLM-INF',
  '5G 核心网 UPF 切片': 'APP-TELCO-5G',
  全栈遥测与日志数据湖: 'APP-OBS-LAKE',
};

const ZH_CR_TITLES: Readonly<Record<string, string>> = {
  'Spine-01 400G 光模块 FEC 调优与 BGP MED 路由权重发布': 'CHG-2026-0412',
  'Leaf-03 EOS 固件安全补丁例行升级': 'CHG-2026-0408',
};

const ZH_TEAM_NAMES: Readonly<Record<string, string>> = {
  '核心光网与 Clos 架构组': 'TEAM-CORE-NET',
  智算网络与推理加速组: 'TEAM-AI-FABRIC',
  金融支付网关稳定性组: 'TEAM-PAY-SRE',
};

const ZH_ENGINEERS: Readonly<Record<string, string>> = {
  '林致远 (SRE Lead)': 'TEAM-CORE-NET',
  '陈星河 (AI NetOps)': 'TEAM-AI-FABRIC',
  '苏明月 (Tier-1 SRE)': 'TEAM-PAY-SRE',
};

const ZH_RDMA_SLICE_NAMES: Readonly<Record<string, string>> = {
  '智算万卡训练切片 A · H200×256': 'RDMA-GPU-01',
  '多模态预训练切片 B · H200×128': 'RDMA-GPU-02',
  '在线微调与强化学习切片 C · H200×128': 'RDMA-GPU-03',
};

export function formatApplicationName(
  app: Pick<ApplicationSlice, 'app_id' | 'app_name'>,
  locale: Locale,
): string {
  if (locale === 'en') {
    return APP_I18N_EN[app.app_id]?.name ?? app.app_name;
  }
  return app.app_name;
}

export function formatApplicationNameByText(
  appId: string | null | undefined,
  rawName: string | null | undefined,
  locale: Locale,
): string {
  if (locale === 'en') {
    if (appId && APP_I18N_EN[appId]) return APP_I18N_EN[appId].name;
    if (rawName && ZH_APP_NAMES[rawName]) {
      return APP_I18N_EN[ZH_APP_NAMES[rawName]]?.name ?? rawName;
    }
  }
  return rawName ?? appId ?? '—';
}

export function formatRdmaSliceName(
  slice: Pick<RdmaGpuSlice, 'slice_id' | 'slice_name'>,
  locale: Locale,
): string {
  if (locale === 'en') {
    return RDMA_SLICE_I18N_EN[slice.slice_id]?.sliceName ?? slice.slice_name;
  }
  return slice.slice_name;
}

export function formatQueryCellValue(
  col: string,
  val: unknown,
  locale: Locale,
  overview?: OverviewData | null,
): string {
  if (val === null || val === undefined) return '—';
  const str = String(val);
  if (locale === 'zh') return str;

  if (col === 'appName') {
    const appId = ZH_APP_NAMES[str] ?? overview?.applications.find((a) => a.app_name === str)?.app_id;
    if (appId && APP_I18N_EN[appId]) return APP_I18N_EN[appId].name;
  }
  if (col === 'crTitle') {
    const crId =
      ZH_CR_TITLES[str] ?? overview?.change_requests.find((c) => c.title === str)?.cr_id;
    if (crId && CR_I18N_EN[crId]) return CR_I18N_EN[crId].title;
  }
  if (col === 'teamName') {
    const teamId = ZH_TEAM_NAMES[str];
    if (teamId && SRE_TEAM_I18N_EN[teamId]) return SRE_TEAM_I18N_EN[teamId].teamName;
  }
  if (col === 'onCallEngineer') {
    const teamId = ZH_ENGINEERS[str];
    if (teamId && SRE_TEAM_I18N_EN[teamId]) return SRE_TEAM_I18N_EN[teamId].onCallEngineer;
  }
  if (col === 'sliceName') {
    const sliceId =
      ZH_RDMA_SLICE_NAMES[str] ??
      overview?.rdma_slices.find((s) => s.slice_name === str)?.slice_id;
    if (sliceId && RDMA_SLICE_I18N_EN[sliceId]) return RDMA_SLICE_I18N_EN[sliceId].sliceName;
  }

  return str;
}

export function formatShaclViolationMessage(v: ShaclViolation, locale: Locale): string {
  if (locale === 'zh' && v.message) {
    return v.message;
  }
  if (v.rule_code) {
    const key = `rule.${v.rule_code}` as NetOpsMessageKey;
    const translated = tNetOps(locale, key);
    if (translated !== key) {
      return translated;
    }
  }
  return v.message || v.rule_code || 'SHACL constraint violated';
}

export function formatActionReceiptMessage(res: ActionResponse, locale: Locale): string {
  const params = res.receipt_params ?? {};
  const code =
    res.receipt_code ?? `${res.action_type}.${res.executed ? 'COMMITTED' : 'REJECTED_SHACL'}`;

  if (code === 'isolate_network_link.REJECTED_SHACL') {
    return tNetOps(locale, 'receipt.isolate_network_link.REJECTED_SHACL');
  }
  if (code === 'isolate_network_link.COMMITTED') {
    return tNetOps(locale, 'receipt.isolate_network_link.COMMITTED', {
      linkId: String(params.link_id ?? res.target_entity ?? ''),
    });
  }
  if (code === 'reroute_traffic_backup.REJECTED_SHACL') {
    const backupLinkId = String(
      params.backup_link_id ?? res.target_entity.split('->')[1]?.trim() ?? '',
    );
    const projectedUtil = String(
      params.projected_utilization_pct ?? res.projected_utilization_pct ?? '—',
    );
    return tNetOps(locale, 'receipt.reroute_traffic_backup.REJECTED_SHACL', {
      backupLinkId,
      projectedUtil,
    });
  }
  if (code === 'reroute_traffic_backup.COMMITTED') {
    const backupLinkId = String(
      params.backup_link_id ?? res.target_entity.split('->')[1]?.trim() ?? '',
    );
    const projectedUtil = String(
      params.projected_utilization_pct ?? res.projected_utilization_pct ?? '—',
    );
    const resolvedSymptoms = params.resolved_symptoms;
    if (resolvedSymptoms !== undefined && resolvedSymptoms !== null) {
      return tNetOps(locale, 'receipt.reroute_traffic_backup.COMMITTED', {
        backupLinkId,
        projectedUtil,
        resolvedSymptoms: Number(resolvedSymptoms),
      });
    }
    return tNetOps(locale, 'receipt.reroute_traffic_backup.COMMITTED.noCount', {
      backupLinkId,
      projectedUtil,
    });
  }
  if (code === 'rollback_change_request.REJECTED_SHACL') {
    return tNetOps(locale, 'receipt.rollback_change_request.REJECTED_SHACL', {
      crId: String(params.cr_id ?? res.target_entity ?? ''),
    });
  }
  if (code === 'rollback_change_request.COMMITTED') {
    return tNetOps(locale, 'receipt.rollback_change_request.COMMITTED', {
      crId: String(params.cr_id ?? res.target_entity ?? ''),
    });
  }

  return res.message;
}

/**
 * Read-only display projection of an immutable PROV-O operation record.
 * NEVER mutates `op` or any signed payload fields hashed by `buildProvEntry`.
 */
export function formatProvSummary(
  op: ProvOperation,
  locale: Locale,
  overview?: OverviewData | null,
): string {
  const req = op.request_payload ?? {};
  const after = op.after_snapshot ?? {};
  const isRejected = op.status === 'REJECTED_SHACL';

  if (op.action_type === 'inject_fault') {
    const alarmCount =
      typeof after.active_alarms === 'number'
        ? after.active_alarms
        : (overview?.kpis.total_alarm_count ?? 24);
    const ticketId = typeof after.ticket_id === 'string' ? after.ticket_id : 'INC-2026-8801';
    return locale === 'en'
      ? `Injected optical attenuation alarm storm (${alarmCount} cascade alarms + P1 ${ticketId})`
      : `注入核心光路光衰告警风暴 (${alarmCount} 条级联告警 + P1 工单 ${ticketId})`;
  }

  if (op.action_type === 'isolate_network_link') {
    const linkId = String(req.link_id ?? op.target_entity ?? 'LNK-SP1-LF1');
    if (isRejected) {
      return locale === 'en'
        ? `SHACL guardrail blocked unsafe isolation of ${linkId}; tx rolled back`
        : `SHACL 护栏拦截违规隔离 ${linkId}，业务事务已严格回滚`;
    }
    const evs = after['telemetry.event_records'];
    const suppressedCount = Array.isArray(evs) ? evs.length : 0;
    return locale === 'en'
      ? `Safely isolated degraded link ${linkId} & suppressed ${suppressedCount} alarms`
      : `安全隔离劣化故障链路 ${linkId} 并抑制 ${suppressedCount} 条关联告警`;
  }

  if (op.action_type === 'reroute_traffic_backup') {
    const parts = String(op.target_entity ?? '').split('->');
    const src = String(req.source_link_id ?? parts[0]?.trim() ?? '');
    const bkp = String(req.backup_link_id ?? parts[1]?.trim() ?? '');
    const projRaw = after.projected_utilization_pct;
    const linksArr = after['cmdb.network_links'];
    const bkpAfter = Array.isArray(linksArr)
      ? (linksArr.find((l) => (l as { link_id?: string }).link_id === bkp) as
          | { utilization_pct?: number }
          | undefined)
      : undefined;
    const util =
      typeof projRaw === 'number'
        ? projRaw
        : typeof bkpAfter?.utilization_pct === 'number'
          ? bkpAfter.utilization_pct
          : undefined;
    if (isRejected) {
      return locale === 'en'
        ? `SHACL capacity guardrail blocked reroute ${src} -> ${bkp}${util !== undefined ? ` (projected ${util}%)` : ''}; tx rolled back`
        : `SHACL 容量红线拦截切流 ${src} -> ${bkp}${util !== undefined ? `（预计负载 ${util}%）` : ''}，事务已回滚`;
    }
    const evs = after['telemetry.event_records'];
    const resolvedCount = Array.isArray(evs) ? evs.length : 0;
    return locale === 'en'
      ? `Safely rerouted ${src} -> ${bkp}${util !== undefined ? ` (${util}% <= 85%)` : ''}, resolving ${resolvedCount} cascade alarms`
      : `安全切流 ${src} -> ${bkp}${util !== undefined ? `（预计负载 ${util}% ≤ 85%）` : ''}，收敛 ${resolvedCount} 条级联告警`;
  }

  if (op.action_type === 'rollback_change_request') {
    const crId = String(req.cr_id ?? op.target_entity ?? 'CHG-2026-0412');
    if (isRejected) {
      return locale === 'en'
        ? `SHACL guardrail blocked rollback of ${crId}; tx rolled back`
        : `SHACL 护栏拦截变更回滚 ${crId}，事务已回滚`;
    }
    return locale === 'en'
      ? `Rolled back suspected misconfiguration ${crId}, cleared remaining alarms & resolved tickets`
      : `回滚疑似误变更 ${crId}，清除剩余告警并关闭工单`;
  }

  if (op.action_type === 'undo_operation') {
    const targetOpId = String(req.undoes_op_id ?? op.undoes_op_id ?? '');
    return locale === 'en'
      ? `Verified row versions, losslessly undid ${targetOpId} & logged ${op.op_id}`
      : `无损撤回操作 ${targetOpId} 并追加防篡改溯源记录 ${op.op_id}`;
  }

  if (op.action_type === 'onboard_datasource') {
    const rowCount =
      typeof after.row_count === 'number' ? after.row_count : (overview?.rdma_slices.length ?? 3);
    return locale === 'en'
      ? `Onboarded ${op.target_entity} (${rowCount} H200 RDMA GPU slices)`
      : `在本地多 Schema 数据库新建 ${op.target_entity}（${rowCount} 个 H200 切片）`;
  }

  if (op.action_type === 'evolve_apply') {
    const toVer = String(req.to_version ?? op.semantic_version ?? 'v1.1');
    return locale === 'en'
      ? `Hot-switched ontology catalog to ${toVer} with zero DB downtime`
      : `热切激活本体版本 ${toVer}（原业务表零中断）`;
  }

  if (op.action_type === 'evolve_rollback') {
    const toVer = String(req.to_version ?? op.semantic_version ?? 'v1.0');
    return locale === 'en'
      ? `Losslessly rolled back ontology catalog to ${toVer}`
      : `无损切回基线本体版本 ${toVer}`;
  }

  if (op.action_type === 'demo_reset') {
    const ver = String(req.semantic_version ?? op.semantic_version ?? 'v1.0');
    return locale === 'en'
      ? `Reset operational baseline to ${ver} (tamper-evident audit chain preserved)`
      : `复位业务基线至 ${ver}（完整保留防篡改审计链）`;
  }

  return `${op.action_type} (${op.target_entity})`;
}

export function formatAuditChainReason(reason: string, valid: boolean, locale: Locale): string {
  if (valid && (reason === 'OK' || reason.toLowerCase() === 'ok' || !reason)) {
    return tNetOps(locale, 'audit.chainOkReason');
  }
  return reason;
}

const STAGE_TO_KEY: Readonly<Record<string, NetOpsMessageKey>> = {
  idle: 'runtime.idle',
  'pglite:creating': 'runtime.pgliteCreating',
  'pglite:ready': 'runtime.pgliteReady',
  'pglite:executing-ddl': 'runtime.pgliteExecutingDdl',
  'pglite:seeding': 'runtime.pgliteSeeding',
  'pglite:initialized': 'runtime.pgliteInitialized',
  http: 'runtime.httpReady',
};

export function formatBootstrapStatus(status: RuntimeBootstrapStatus, locale: Locale): string {
  if (status.phase === 'error' || status.stage === 'pglite:error') {
    const detail = status.message.replace(/^浏览器 VKG 数据库初始化失败:\s*/, '');
    return tNetOps(locale, 'runtime.pgliteError', { detail });
  }
  const key = STAGE_TO_KEY[status.stage];
  if (key) {
    return tNetOps(locale, key);
  }
  if (locale === 'en' && /[\u4e00-\u9fff]/.test(status.message)) {
    return tNetOps(locale, 'runtime.pgliteCreating');
  }
  return status.message;
}

export function formatQueryModeBadge(
  rawBadge: string | undefined,
  isBrowser: boolean,
  locale: Locale,
): string {
  if (isBrowser) {
    return tNetOps(locale, 'runtime.queryModeBrowser');
  }
  if (locale === 'zh' && rawBadge) {
    return rawBadge;
  }
  return tNetOps(locale, 'runtime.queryModeHttpBadge');
}

export function formatAuditModeBadge(
  isBrowser: boolean,
  recordCount: number,
  locale: Locale,
): string {
  if (isBrowser) {
    return tNetOps(locale, 'runtime.auditModeBrowser');
  }
  return tNetOps(locale, 'runtime.auditModeHttp', { count: recordCount });
}

export function formatRuntimeError(rawError: string | null, locale: Locale): string | null {
  if (!rawError) return null;
  if (locale === 'zh') return rawError;

  if (rawError.includes('自由编辑仅限 HTTP 后端模式')) {
    return tNetOps('en', 'error.staticFreeSparql');
  }
  if (rawError.includes('需先上线 v1.1 动态本体后方可执行')) {
    const verMatch = rawError.match(/v\d+\.\d+/);
    return tNetOps('en', 'error.v11Required', { version: verMatch?.[0] ?? 'v1.0' });
  }
  if (rawError.includes('行版本冲突')) {
    return tNetOps('en', 'error.rowVersionConflict');
  }
  if (rawError.includes('ai_fabric.rdma_gpu_slices')) {
    return tNetOps('en', 'error.rdmaTableMissing');
  }
  if (rawError.includes('已有操作正在执行')) {
    return tNetOps('en', 'error.actionBusy');
  }
  if (rawError.includes('SHACL 容量/光衰护栏拦截切流')) {
    const bkpMatch = rawError.match(/LNK-[A-Z0-9-]+/);
    const pctMatch = rawError.match(/([0-9]+(?:\.[0-9]+)?)%/);
    return tNetOps('en', 'receipt.reroute_traffic_backup.REJECTED_SHACL', {
      backupLinkId: bkpMatch?.[0] ?? 'backup',
      projectedUtil: pctMatch?.[1] ?? '—',
    });
  }
  if (rawError.includes('SHACL 护栏校验未通过')) {
    return tNetOps('en', 'receipt.isolate_network_link.REJECTED_SHACL');
  }
  if (rawError.includes('SHACL 护栏拦截变更回滚')) {
    const crMatch = rawError.match(/CHG-[0-9-]+/);
    return tNetOps('en', 'receipt.rollback_change_request.REJECTED_SHACL', {
      crId: crMatch?.[0] ?? 'CR',
    });
  }
  return rawError;
}

export function formatInspectorLayer(layer: SelectedEntity['layer'], locale: Locale): string {
  switch (layer) {
    case 'Structural':
      return tNetOps(locale, 'stage.layerStructural');
    case 'Functional':
      return tNetOps(locale, 'stage.layerFunctional');
    case 'Dynamic':
      return tNetOps(locale, 'stage.layerDynamic');
    case 'Procedural':
      return tNetOps(locale, 'stage.layerProcedural');
    default:
      return layer;
  }
}

const PROPERTY_KEY_LABELS: Readonly<Record<string, { zh: string; en: string }>> = {
  hostname: { zh: '主机名', en: 'Hostname' },
  role: { zh: '设备角色', en: 'Device Role' },
  vendor_model: { zh: '厂商型号', en: 'Vendor / Model' },
  rack_id: { zh: '机柜编号', en: 'Rack ID' },
  zone: { zh: '所属区域', en: 'Zone' },
  operational_status: { zh: '运行状态', en: 'Operational Status' },
  admin_status: { zh: '管理状态', en: 'Admin Status' },
  link_id: { zh: '链路 ID', en: 'Link ID' },
  path: { zh: '起止节点', en: 'Path' },
  status: { zh: '链路状态', en: 'Status' },
  traffic_role: { zh: '流量角色', en: 'Traffic Role' },
  active_forwarding: { zh: '转发状态', en: 'Forwarding' },
  utilization_pct: { zh: '利用率', en: 'Utilization' },
  optical_rx_dbm: { zh: '接收光功率', en: 'Optical Rx' },
  packet_loss_pct: { zh: '丢包率', en: 'Packet Loss' },
  latency_ms: { zh: '时延', en: 'Latency' },
  redundancy_group: { zh: '冗余组', en: 'Redundancy Group' },
  slice_id: { zh: '切片 ID', en: 'Slice ID' },
  ontology_class: { zh: '本体类', en: 'Ontology Class' },
  gpu_model: { zh: 'GPU 型号', en: 'GPU Model' },
  gpu_count: { zh: 'GPU 数量', en: 'GPU Count' },
  roce_version: { zh: 'RoCE 协议', en: 'RoCE Version' },
  attached_leaf: { zh: '挂载 Leaf', en: 'Attached Leaf' },
  uplink: { zh: '上联链路', en: 'Uplink' },
  ecn_drop_pct: { zh: 'ECN 丢包 / 上限', en: 'ECN Drop / Limit' },
  pfc_pause_rate: { zh: 'PFC 暂停率', en: 'PFC Pause Rate' },
  schema: { zh: 'Schema', en: 'Schema' },
  devices: { zh: '设备数', en: 'Devices' },
  links: { zh: '链路数', en: 'Links' },
  applications: { zh: '业务切片数', en: 'Applications' },
  rbac: { zh: '只读权限', en: 'RBAC' },
  tables: { zh: '数据表', en: 'Tables' },
  active_alarms: { zh: '活跃告警', en: 'Active Alarms' },
  total_events: { zh: '告警总数', en: 'Total Events' },
  worst_rx_dbm: { zh: '最差光功率', en: 'Worst Optical Rx' },
  change_requests: { zh: '变更发布单', en: 'Change Requests' },
  trouble_tickets: { zh: '故障工单', en: 'Trouble Tickets' },
  open_p1: { zh: '未关闭 P1', en: 'Open P1 Tickets' },
  rdma_slices: { zh: 'RDMA 切片', en: 'RDMA Slices' },
  total_gpus: { zh: '纳管算力', en: 'Total GPUs' },
  protocol: { zh: '无损协议', en: 'Protocol' },
  standard: { zh: '本体规范', en: 'Standard' },
  active_version: { zh: '当前版本', en: 'Active Version' },
  classes: { zh: '语义类数', en: 'Classes' },
  phase: { zh: '执行阶段', en: 'Execution Phase' },
  materialization: { zh: '物化策略', en: 'Materialization' },
  ambient_anchors: { zh: '虚拟锚点数', en: 'Ambient Anchors' },
  fusion_ring: { zh: '跨源融合标识', en: 'Fusion Ring' },
  engine: { zh: '改写引擎', en: 'Engine' },
  mappings: { zh: '映射规则', en: 'Mappings' },
  instance: { zh: '数据库实例', en: 'Instance' },
  schemas: { zh: '联邦 Schema', en: 'Schemas' },
  iri_class: { zh: '语义类 IRI', en: 'IRI Class' },
  subClassOf: { zh: 'rdfs:subClassOf', en: 'rdfs:subClassOf' },
  r2rml_mapping: { zh: 'R2RML 映射', en: 'R2RML Mapping' },
  live_instances: { zh: '实时实例数', en: 'Live Instances' },
};

export function formatInspectorPropertyKey(key: string, locale: Locale): string {
  const entry = PROPERTY_KEY_LABELS[key];
  return entry ? entry[locale] : key;
}
