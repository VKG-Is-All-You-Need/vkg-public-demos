/**
 * Read-only bilingual domain formatters for `demos/city`.
 *
 * IMPORTANT: Formatters here MUST NEVER mutate input objects (especially PROV-O
 * audit records, whose SHA-256 hash chain verifies against canonical stored values).
 */
import type { ShaclViolationItem } from 'vkg-browser-runtime/shaclRuntime';
import type { Locale } from 'vkg-i18n';
import type { CityProvRecord } from '../engine/cityProv';

const CJK_REGEX = /[\u4e00-\u9fff]/;

const SHACL_RULE_MESSAGES: Array<{
  match: (path: string, shape: string, message: string) => boolean;
  zh: string;
  en: string;
}> = [
  {
    match: (path, shape, msg) =>
      path.includes('openAmbulanceRoutes') ||
      shape.includes('HospitalLifeline') ||
      shape.includes('HospitalMinAmbulanceRoutes') ||
      msg.includes('Hospital lifeline violation'),
    zh: '医院生命线护栏拦截：必须保留至少 1 条开放的急救救护车通道（严禁孤立市立医院）',
    en: 'Hospital lifeline violation: at least 1 emergency ambulance access corridor must remain open (cannot isolate City Hospital)',
  },
  {
    match: (path, shape, msg) =>
      path.includes('greenSeconds') ||
      shape.includes('SignalGreenRange') ||
      msg.includes('greenSeconds'),
    zh: '信号配时安全护栏拦截：绿灯时长必须在 15s 至 50s 之间，防止垂直方向交通死锁',
    en: 'Signal safety violation: greenSeconds must remain between 15s and 50s to prevent perpendicular gridlock',
  },
  {
    match: (path, shape, msg) =>
      path.includes('pedestrianClearanceSec') ||
      shape.includes('SignalPedestrianMin') ||
      msg.includes('pedestrianClearanceSec'),
    zh: '行人清道安全护栏拦截：行人过街清道时长不得低于 8s',
    en: 'Signal safety violation: pedestrianClearanceSec must be >= 8s',
  },
  {
    match: (path, shape, msg) =>
      path.includes('corridorClearanceOk') ||
      shape.includes('CorridorClearance') ||
      msg.includes('selected bypass segment is blocked or flooded'),
    zh: '急救走廊通行护栏拦截：所选绕行路段存在封闭或深积水阻断',
    en: 'Emergency corridor violation: selected bypass segment is blocked or flooded',
  },
  {
    match: (path, shape, msg) =>
      path.includes('bypassCapacityPct') ||
      shape.includes('BypassCapacity') ||
      msg.includes('bypass corridor effective capacity'),
    zh: '急救走廊通行能力护栏拦截：绕行走廊有效通行能力不得低于 40%',
    en: 'Emergency corridor violation: bypass corridor effective capacity must be >= 40%',
  },
  {
    match: (path, shape, msg) =>
      path.includes('pumpPowerPct') ||
      shape.includes('PumpPowerRange') ||
      msg.includes('pumpPowerPct'),
    zh: '排涝泵站功率护栏拦截：泵站运行功率必须在 [0, 100] 安全区间内',
    en: 'Pump safety violation: pumpPowerPct must stay within [0, 100]',
  },
  {
    match: (path, shape, msg) =>
      path.includes('gridHeadroomOk') ||
      shape.includes('PumpGridHeadroom') ||
      msg.includes('grid headroom'),
    zh: '变电站电网余量护栏拦截：当前电网余量不足以支撑峰值协同抽排',
    en: 'Pump safety violation: substation grid headroom is insufficient for simultaneous peak pumping',
  },
  {
    match: (path, shape, msg) =>
      path.includes('waterDepthCm') ||
      shape.includes('FloodSensorDepthRange') ||
      msg.includes('waterDepthCm'),
    zh: '内涝传感遥测护栏拦截 (v1.1)：积水深度读数必须在 [0.0, 250.0] cm 有效量程内',
    en: 'Flood sensor telemetry violation (v1.1): waterDepthCm must be within [0.0, 250.0] cm sensor range',
  },
  {
    match: (path, shape, msg) =>
      path.includes('sensorStatus') ||
      shape.includes('FloodSensorStatusEnum') ||
      msg.includes('sensorStatus'),
    zh: '内涝传感状态护栏拦截 (v1.1)：传感器状态必须为 online、alert 或 maintenance',
    en: 'Flood sensor violation (v1.1): sensorStatus must be one of online, alert, or maintenance',
  },
  {
    match: (path, shape, msg) =>
      path.includes('linkedPumpOperational') ||
      shape.includes('FloodSensorLinkedPump') ||
      msg.includes('linked drainage pump must remain operational'),
    zh: '内涝联动护栏拦截 (v1.1)：传感器处于激活状态时关联排涝泵站必须保持可用',
    en: 'Flood sensor violation (v1.1): linked drainage pump must remain operational when sensor is active',
  },
];

export function formatShaclViolation(
  result: Pick<ShaclViolationItem, 'message' | 'path' | 'sourceShape'> | undefined,
  locale: Locale,
): string {
  if (!result) {
    return locale === 'en'
      ? 'SHACL guardrail violation detected; transaction rolled back.'
      : 'W3C SHACL 护栏校验未通过，事务已回滚。';
  }
  const path = result.path ?? '';
  const shape = result.sourceShape ?? '';
  const msg = result.message ?? '';
  for (const rule of SHACL_RULE_MESSAGES) {
    if (rule.match(path, shape, msg)) {
      return locale === 'en' ? rule.en : rule.zh;
    }
  }
  if (locale === 'en') {
    return msg && !CJK_REGEX.test(msg)
      ? msg
      : 'SHACL guardrail violation detected; transaction rolled back.';
  }
  if (msg && CJK_REGEX.test(msg)) return msg;
  return msg ? `SHACL 安全护栏违例：${msg}` : 'W3C SHACL 护栏校验未通过，事务已回滚。';
}

const OP_STATUS_LABELS: Record<string, { zh: string; en: string }> = {
  standby: { zh: '待命', en: 'standby' },
  en_route: { zh: '出动中', en: 'en_route' },
  active: { zh: '运行中', en: 'active' },
  open: { zh: '畅通', en: 'open' },
  closed: { zh: '已封闭', en: 'closed' },
  normal: { zh: '常规配时', en: 'normal' },
  optimized: { zh: '动态优化', en: 'optimized' },
  online: { zh: '在线', en: 'online' },
  alert: { zh: '积水预警', en: 'alert' },
  maintenance: { zh: '维护中', en: 'maintenance' },
  fault: { zh: '故障', en: 'fault' },
};

export function formatOperationalStatus(status: string, locale: Locale): string {
  const entry = OP_STATUS_LABELS[status];
  if (entry) return locale === 'en' ? entry.en : entry.zh;
  return status;
}

const CLOSURE_REASONS_ZH: Record<string, string> = {
  'Simulated illegal closure blocking sole hospital ambulance corridor':
    '模拟封闭医院唯一急救生命线通道',
  'Guardrail test: block hospital access': '护栏测试：尝试封闭医院通道',
  'Unplanned construction closure test': '计划外施工封路测试',
  'Temporary traffic restriction': '临时交通管制',
  'Temporary traffic control': '临时交通管控',
};

export function formatClosureReason(reason: string, locale: Locale): string {
  if (locale === 'en') return reason;
  return CLOSURE_REASONS_ZH[reason] ?? reason;
}

const PROV_ACTION_LABELS: Record<string, { zh: string; en: string }> = {
  undo_action: { zh: '撤回操作', en: 'Undo action' },
  adjust_signal_timing: { zh: '信号配时优化', en: 'adjust_signal_timing' },
  activate_emergency_corridor: { zh: '急救绿波走廊', en: 'activate_emergency_corridor' },
  dispatch_drainage_pump: { zh: '排涝泵站调度', en: 'dispatch_drainage_pump' },
  dispatch_flood_sensor_pump: { zh: '水位联动排涝', en: 'dispatch_flood_sensor_pump' },
  close_road_corridor: { zh: '路段封闭校验', en: 'close_road_corridor' },
  evolve_ontology_v1_1: { zh: '本体演进 v1.1', en: 'evolve_ontology_v1_1' },
  apply_ontology_packs: { zh: '本体动态演进', en: 'Ontology update' },
  switch_semantic_version: { zh: '语义版本切换', en: 'switch_semantic_version' },
};

export function formatProvActionLabel(actionType: string, locale: Locale): string {
  const entry = PROV_ACTION_LABELS[actionType];
  if (entry) return locale === 'en' ? entry.en : entry.zh;
  return actionType;
}

const PROV_STATUS_BADGES: Record<string, { zh: string; en: string }> = {
  committed: { zh: '已提交', en: 'COMMITTED' },
  rejected: { zh: '已拦截', en: 'REJECTED' },
  evolved: { zh: '已演进', en: 'EVOLVED' },
  rolled_back: { zh: '已回滚', en: 'ROLLED BACK' },
};

export function formatProvStatusBadge(status: string, locale: Locale): string {
  const entry = PROV_STATUS_BADGES[status];
  if (entry) return locale === 'en' ? entry.en : entry.zh;
  return status.toUpperCase();
}

function asObj(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

export function formatProvRecordSummary(
  record: Readonly<CityProvRecord>,
  locale: Locale,
): string {
  const before = asObj(record.beforeState);
  const after = asObj(record.afterState);
  const req = asObj(record.requestPayload);
  const reqArgs = asObj(req?.args);

  switch (record.actionType) {
    case 'undo_action':
      return locale === 'en' ? `Restored ${record.targetEntity} to its state before ${req?.auditId}.` : record.summary;
    case 'adjust_signal_timing': {
      const bInt = asObj(before?.intersection);
      const aInt = asObj(after?.intersection);
      const nameZh = String(bInt?.name_zh ?? record.targetEntity);
      const nameEn = String(bInt?.name_en ?? record.targetEntity);
      const bNs = Number(bInt?.green_ns_sec ?? 25);
      const aNs = Number(aInt?.green_ns_sec ?? reqArgs?.greenNsSec ?? bNs);
      if (record.status === 'rejected') {
        const msg = formatShaclViolation(record.shaclReport?.results?.[0], locale);
        return locale === 'en'
          ? `GUARDRAIL BLOCKED: Optimize Signal Timing at ${nameEn} — ${msg}`
          : `护栏拦截：优化 ${nameZh} 信号配时 — ${msg}`;
      }
      return locale === 'en'
        ? `Optimize Signal Timing at ${nameEn} (Green ${bNs}s → ${aNs}s${before?.queue != null ? ' · Queue ' + before.queue + ' → ' + after?.queue : ''})`
        : `优化 ${nameZh} 信号配时（绿灯 ${bNs}s → ${aNs}s${before?.queue != null ? ' · 排队 ' + before.queue + ' → ' + after?.queue : ''}）`;
    }

    case 'activate_emergency_corridor': {
      const bEv = asObj(before?.emergencyVehicle);
      const aEv = asObj(after?.emergencyVehicle);
      const vehId = String(reqArgs?.vehicleId ?? bEv?.id ?? record.targetEntity);
      const bEta = bEv?.eta_minutes ?? '?';
      const aEta = aEv?.eta_minutes ?? '?';
      if (record.status === 'rejected') {
        const msg = formatShaclViolation(record.shaclReport?.results?.[0], locale);
        return locale === 'en'
          ? `GUARDRAIL BLOCKED: Activate Emergency Corridor for ${vehId} — ${msg}`
          : `护栏拦截：激活 ${vehId} 急救走廊 — ${msg}`;
      }
      return locale === 'en'
        ? `Activate Emergency Green-Wave Corridor for ${vehId} (ETA ${bEta}m → ${aEta}m · Corridor active)`
        : `激活 ${vehId} 急救绿色通道（ETA ${bEta}m → ${aEta}m · 走廊畅通）`;
    }

    case 'dispatch_drainage_pump':
    case 'dispatch_flood_sensor_pump': {
      const bPump = asObj(before?.pump);
      const aPump = asObj(after?.pump);
      const pumpId = String(bPump?.id ?? reqArgs?.pumpId ?? record.targetEntity);
      const nameZh = String(bPump?.name_zh ?? pumpId);
      const nameEn = String(bPump?.name_en ?? pumpId);
      const sensorId = reqArgs?.sensorId ? String(reqArgs.sensorId) : undefined;
      const bPct = Number(bPump?.power_pct ?? 0);
      const aPct = Number(aPump?.power_pct ?? reqArgs?.targetPowerPct ?? bPct);
      if (record.status === 'rejected') {
        const msg = formatShaclViolation(record.shaclReport?.results?.[0], locale);
        return locale === 'en'
          ? `GUARDRAIL BLOCKED: Dispatch ${nameEn} — ${msg}`
          : `护栏拦截：调度 ${nameZh} — ${msg}`;
      }
      if (sensorId) {
        return locale === 'en'
          ? `v1.1 Sensor-Triggered Pump Dispatch (${sensorId} → ${pumpId}) (Pump ${bPct}% → ${aPct}%${before?.depth != null ? ' · Water ' + before.depth + ' → ' + after?.depth + ' cm' : ''})`
          : `v1.1 联动 ${sensorId} 启动 ${nameZh}（泵站功率 ${bPct}% → ${aPct}%${before?.depth != null ? ' · 积水 ' + before.depth + ' → ' + after?.depth + ' cm' : ''}）`;
      }
      return locale === 'en'
        ? `Dispatch ${nameEn} (Pump ${bPct}% → ${aPct}%${before?.depth != null ? ' · Water ' + before.depth + ' → ' + after?.depth + ' cm' : ''})`
        : `启动 ${nameZh} 应急排涝（泵站功率 ${bPct}% → ${aPct}%${before?.depth != null ? ' · 积水 ' + before.depth + ' → ' + after?.depth + ' cm' : ''}）`;
    }

    case 'close_road_corridor': {
      const bRoad = asObj(before?.road);
      const roadNameZh = String(bRoad?.name_zh ?? record.targetEntity);
      const roadNameEn = String(bRoad?.name_en ?? record.targetEntity);
      if (record.status === 'rejected') {
        const msg = formatShaclViolation(record.shaclReport?.results?.[0], locale);
        return locale === 'en'
          ? `GUARDRAIL BLOCKED: Propose Road Closure: ${roadNameEn} — ${msg}`
          : `护栏拦截：拟议封闭路段 ${roadNameZh} — ${msg}`;
      }
      return locale === 'en'
        ? `Road Closure: ${roadNameEn}`
        : `拟议封闭路段：${roadNameZh}`;
    }

    case 'evolve_ontology_v1_1': {
      const fromVer = String(req?.fromVersion ?? before?.activeVersion ?? 'v1.0');
      const count = Number(req?.sensorCount ?? after?.hydroSensors ?? 4);
      return locale === 'en'
        ? `${fromVer} → v1.1 · ${count} flood sensors`
        : `${fromVer} → v1.1 · 接入 ${count} 个水位计`;
    }

    case 'apply_ontology_packs': {
      const codes = Array.isArray(req?.activeCodes) ? req.activeCodes.join(' + ') : '';
      return locale === 'en' ? 'Active · ' + (codes || 'v1.0') : '当前启用 · ' + (codes || 'v1.0');
    }
    case 'switch_semantic_version': {
      const fromVer = String(req?.fromVersion ?? before?.activeVersion ?? 'v1.1');
      const toVer = String(req?.toVersion ?? after?.activeVersion ?? record.semanticVersion);
      return locale === 'en'
        ? `Switched active semantic version ${fromVer} → ${toVer} (hydro_ext data & audit history preserved)`
        : `切换语义版本 ${fromVer} → ${toVer}（保留 hydro_ext 历史数据与审计链）`;
    }

    default: {
      if (locale === 'en') {
        return !CJK_REGEX.test(record.summary)
          ? record.summary
          : `${formatProvActionLabel(record.actionType, 'en')} (${record.targetEntity} · ${record.semanticVersion})`;
      }
      return CJK_REGEX.test(record.summary)
        ? record.summary
        : `${formatProvActionLabel(record.actionType, 'zh')} (${record.targetEntity} · ${record.semanticVersion})`;
    }
  }
}

export function formatByokError(message: string, locale: Locale): string {
  const tr = (zh: string, en: string) => locale === 'zh' ? zh : en;
  const http = /^HTTP (\d{3})(?: (.*))?$/.exec(message);
  if (http) {
    const [, status, reason] = http;
    const guidance = status === '401' || status === '403'
      ? tr('请核对密钥和模型访问权限。', 'Check the API key and model permissions.')
      : status === '404' ? tr('请核对 /v1 地址和模型名。', 'Check the /v1 URL and model ID.')
      : tr('请检查模型是否支持工具调用，或尝试内置助手。', 'Check tool-calling support or try the built-in assistant.');
    return 'HTTP ' + status + (reason ? tr('（' + reason + '）', ' (' + reason + ')') : '') + tr('。', '. ') + guidance;
  }
  if (/required|Missing credentials/.test(message)) return tr('请填写地址、模型名和密钥。', 'Enter the base URL, model and key.');
  if (/mixed content/.test(message)) return tr('HTTPS 页面不能连接 HTTP 服务。请为网关开启 HTTPS，或在 HTTP 局域网页面中使用本地服务。', 'An HTTPS page cannot call HTTP. Use an HTTPS gateway or open the local preview over HTTP.');
  if (/Only HTTPS/.test(message)) return tr('HTTP 仅支持本机或局域网 IPv4 地址，公网服务请用 HTTPS。','Use HTTPS for public hosts. HTTP is limited to loopback and private IPv4 gateways.');
  if (/Base URL|Unsupported protocol/.test(message)) return tr('地址无效。请填写服务根地址（通常以 /v1 结尾），不要在地址中放密钥或查询参数。', 'Invalid URL. Use the API base, usually ending in /v1, without credentials or query parameters.');
  if (/CORS|Failed to fetch|NetworkError/i.test(message)) return tr('无法连接。请确认服务地址、端口和网络可达，并允许本站跨域访问（CORS），包括 Authorization 请求头。', 'Cannot connect. Check the host, port and network. Allow this site and the Authorization header in the server’s CORS policy.');
  if (/401|403/.test(message)) return tr('认证失败。请核对密钥和模型访问权限。','Access denied. Check the API key and model permissions.');
  if (/404/.test(message)) return tr('找不到接口或模型。请核对 /v1 地址和模型名。','Endpoint or model not found. Check the /v1 URL and model ID.');
  if (/timed out|timeout/i.test(message)) return tr('服务响应超时，请检查网络或换一个模型重试。','Request timed out. Check the network or try another model.');
  if (/Cancelled/.test(message)) return tr('已停止本轮对话。','Turn stopped.');
  if (/Privacy/.test(message)) return tr('聚合模式已隐藏个人信息。请切换到明细。','Personal information is hidden. Switch to Detail.');
  if (/SQL|SELECT|permission denied/i.test(message)) return tr('只允许查询当前可见数据的单条只读 SELECT。请检查表名和权限。','Use one read-only SELECT on visible data. Check tables and permissions.');
  if (/00:00|06:00/.test(message)) return tr('模拟时间范围为 00:00–23:59。','Use a time between 00:00 and 23:59.');
  if (/disconnected/.test(message)) return tr('请先在数据源面板接入所需数据。','Enable the required data sources first.');
  if (/Unknown entity/.test(message)) return tr('未找到对象，请试试完整名称或编号。','No match. Try a full name or ID.');
  return tr('请求未完成。请检查模型是否支持工具调用，或尝试内置助手。','Request failed. Check tool-calling support or try the built-in assistant.');
}
