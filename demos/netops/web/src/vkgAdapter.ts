/**
 * Thin business adapter bridging demo-netops NORIA-O / PostgreSQL / Ontop SPARQL data
 * to the shared `vkg-3d-layers` engine (derived verbatim from VKG-Is-All-You-Need @ 9b4614b / 699c3cc).
 */
import { api, isBrowserRuntime } from './api';
import { BROWSER_QUERY_MODE_LABEL } from './engine/browserClient';
import type {
  NetworkDevice,
  NetworkLink,
  OverviewData,
  RdmaGpuSlice,
  SelectedEntity,
  VkgQueryResult,
} from './types';
import { VKG_FLAT_SCALE } from 'vkg-3d-layers/vkgLayers';
import type {
  VkgAmbientAnchor,
  VkgCameraPose,
  VkgClassSpec,
  VkgEntityOverlay,
  VkgFlywheelStage,
  VkgInfoTarget,
  VkgInsets,
  VkgLayerConfig,
  VkgLayerKey,
  VkgMode,
  VkgQueryOverlay,
  VkgRelationOverlay,
  VkgSelectionChain,
  VkgSourceSpec,
  VkgTourCameraStep,
  VkgTourEnterContext,
  VkgTourScenario,
  VkgTourStepRuntimePatch,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';

/**
 * Reference-aligned engineering world bounds matching VKG-Is-All-You-Need city scale:
 * - Physical Clos fabric & East RDMA bay comfortably span X ∈ [-460, +460], Z ∈ [-310, +310]
 * - Layer heights default to { mapping: 190, graph: 380, ontology: 570 }
 * - Database 3-disc pillars sit at Z = halfD + pillarZOffset = 440
 */
export const NETOPS_VKG_BOUNDS = {
  halfW: 510,
  halfD: 370,
  ontologyHalfW: 500,
  ontologyHalfD: 210,
  pillarTop: 40,
  pillarZOffset: 70,
} as const;

export const WORLD_SCALE_X = 1.95;
export const WORLD_OFFSET_X = -70;
export const WORLD_SCALE_Z = 2.15;
export const WORLD_OFFSET_Z = 15;

export function toWorldXZ(rawX: number, rawZ: number): { x: number; z: number } {
  return {
    x: rawX * WORLD_SCALE_X + WORLD_OFFSET_X,
    z: rawZ * WORLD_SCALE_Z + WORLD_OFFSET_Z,
  };
}

export function getDeviceRackHeight(role: NetworkDevice['device_role']): number {
  switch (role) {
    case 'SpineSwitch':
      return 72;
    case 'BorderGateway':
      return 48;
    case 'LeafSwitch':
      return 46;
    case 'ComputeNode':
    default:
      return 62;
  }
}

export const RDMA_RACK_HEIGHT = 74;

const BASE_SOURCES: readonly VkgSourceSpec[] = [
  {
    id: 'cmdb',
    catalog: 'cmdb',
    label: '资产与业务切片',
    color: '#49bbdd',
    enabled: true,
    tables: [
      'cmdb.network_devices',
      'cmdb.network_interfaces',
      'cmdb.network_links',
      'cmdb.applications',
      'cmdb.application_link_deps',
    ],
  },
  {
    id: 'telemetry',
    catalog: 'telemetry',
    label: '实时监控与告警',
    color: '#f05a5b',
    enabled: true,
    tables: ['telemetry.event_records', 'telemetry.metric_samples'],
  },
  {
    id: 'itsm',
    catalog: 'itsm',
    label: '变更与故障工单',
    color: '#e6c07b',
    enabled: true,
    tables: ['itsm.change_requests', 'itsm.trouble_tickets', 'itsm.sre_teams'],
  },
];

const V11_AI_FABRIC_SOURCE: VkgSourceSpec = {
  id: 'ai_fabric',
  catalog: 'ai_fabric',
  label: '智算 RDMA GPU',
  color: '#a78bfa',
  enabled: true,
  isNew: true,
  tables: ['ai_fabric.rdma_gpu_slices'],
};

const BASE_CLASSES: readonly VkgClassSpec[] = [
  { id: ':Resource', label: ':Resource', isParent: true },
  { id: ':DynamicElement', label: ':DynamicElement', isParent: true },
  { id: ':ProcedureExecution', label: ':ProcedureExecution', isParent: true },
  { id: ':NetworkDevice', label: ':NetworkDevice' },
  { id: ':NetworkLink', label: ':NetworkLink' },
  { id: ':Application', label: ':Application' },
  { id: ':EventRecord', label: ':EventRecord' },
  { id: ':ChangeRequest', label: ':ChangeRequest' },
  { id: ':TroubleTicket', label: ':TroubleTicket' },
];

const V11_RDMA_CLASS: VkgClassSpec = {
  id: ':RdmaGpuSlice',
  label: ':RdmaGpuSlice',
  isNew: true,
};

const BASE_SUBCLASSES: readonly [string, string][] = [
  [':NetworkDevice', ':Resource'],
  [':NetworkLink', ':Resource'],
  [':Application', ':Resource'],
  [':EventRecord', ':DynamicElement'],
  [':ChangeRequest', ':ProcedureExecution'],
  [':TroubleTicket', ':ProcedureExecution'],
];

const CLASS_PARENT_MAP: Record<string, string> = {
  ':NetworkDevice': ':Resource',
  ':NetworkLink': ':Resource',
  ':Application': ':Resource',
  ':RdmaGpuSlice': ':Resource',
  ':EventRecord': ':DynamicElement',
  ':ChangeRequest': ':ProcedureExecution',
  ':TroubleTicket': ':ProcedureExecution',
};

const FALLBACK_AMBIENT_ANCHORS: readonly VkgAmbientAnchor[] = [
  { id: 'gw-1', ...toWorldXZ(-95, -132) },
  { id: 'gw-2', ...toWorldXZ(95, -132) },
  { id: 'sp-1', ...toWorldXZ(-95, -52) },
  { id: 'sp-2', ...toWorldXZ(95, -52) },
  { id: 'lf-1', ...toWorldXZ(-165, 36) },
  { id: 'lf-2', ...toWorldXZ(-55, 36) },
  { id: 'lf-3', ...toWorldXZ(55, 36) },
  { id: 'lf-4', ...toWorldXZ(165, 36) },
  { id: 'k8s-1', ...toWorldXZ(-165, 122) },
  { id: 'k8s-2', ...toWorldXZ(-55, 122) },
  { id: 'k8s-3', ...toWorldXZ(55, 122) },
  { id: 'k8s-4', ...toWorldXZ(165, 122) },
];

export function isV11Active(overview: OverviewData | null): boolean {
  return Boolean(
    overview && (overview.active_semantic_version === 'v1.1' || overview.rdma_semantic_active),
  );
}

function getDeviceAnchorMap(overview: OverviewData): Map<string, { x: number; z: number; h: number }> {
  const map = new Map<string, { x: number; z: number; h: number }>();
  for (const dev of overview.devices) {
    const pos = toWorldXZ(dev.x_pos, dev.z_pos);
    map.set(dev.device_id, {
      x: pos.x,
      z: pos.z,
      h: getDeviceRackHeight(dev.device_role),
    });
  }
  return map;
}

export function getLinkWorldMidpoint(
  link: NetworkLink,
  overview: OverviewData,
): { x: number; z: number } {
  const src = overview.devices.find((d) => d.device_id === link.src_device_id);
  const dst = overview.devices.find((d) => d.device_id === link.dst_device_id);
  if (src && dst) {
    const a = toWorldXZ(src.x_pos, src.z_pos);
    const b = toWorldXZ(dst.x_pos, dst.z_pos);
    return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  }
  return { x: -240, z: 0 };
}

export function buildAmbientAnchors(overview: OverviewData | null): VkgAmbientAnchor[] {
  if (!overview) return [...FALLBACK_AMBIENT_ANCHORS];
  const anchors: VkgAmbientAnchor[] = [];
  const devMap = getDeviceAnchorMap(overview);

  for (const dev of overview.devices) {
    const pos = devMap.get(dev.device_id)!;
    anchors.push({ id: `dev:${dev.device_id}`, x: pos.x, z: pos.z });
  }

  for (const lnk of overview.links) {
    const a = devMap.get(lnk.src_device_id);
    const b = devMap.get(lnk.dst_device_id);
    if (!a || !b) continue;
    anchors.push({
      id: `lnk:${lnk.link_id}`,
      x: (a.x + b.x) / 2,
      z: (a.z + b.z) / 2,
    });
  }

  for (const app of overview.applications) {
    const pos = toWorldXZ(app.x_pos, app.z_pos);
    anchors.push({ id: `app:${app.app_id}`, x: pos.x, z: pos.z });
  }

  if (isV11Active(overview)) {
    for (const sl of overview.rdma_slices) {
      const pos = toWorldXZ(sl.rack_x, sl.rack_z);
      anchors.push({ id: `rdma:${sl.slice_id}`, x: pos.x, z: pos.z });
    }
  }

  return anchors;
}

export function buildNetOpsVkgConfig(
  overview: OverviewData | null,
  options?: { mode?: VkgMode; initialView?: VkgView; drawerOpen?: boolean },
): VkgLayerConfig {
  const v11 = isV11Active(overview);
  const sources: VkgSourceSpec[] = v11
    ? [...BASE_SOURCES.map((s) => ({ ...s })), { ...V11_AI_FABRIC_SOURCE }]
    : BASE_SOURCES.map((s) => ({ ...s }));

  const classes: VkgClassSpec[] = v11
    ? [...BASE_CLASSES, { ...V11_RDMA_CLASS }]
    : [...BASE_CLASSES];

  const subclasses: [string, string][] = v11
    ? [...BASE_SUBCLASSES, [':RdmaGpuSlice', ':Resource']]
    : [...BASE_SUBCLASSES];

  return {
    bounds: { ...NETOPS_VKG_BOUNDS },
    layerLabels: {
      ontology: {
        title: '业务规则与概念',
        note: v11
          ? '核心网络、业务切片与智算 GPU 规则 (v1.1)'
          : '核心网络、业务切片与安全红线规则 (v1.0)',
      },
      graph: {
        title: '虚拟业务一张图',
        note: '告警、变更与业务按同一实体实时融合',
      },
      mapping: {
        title: '跨系统语义翻译',
        note: '提问实时翻译为各库语句，零拷贝对齐',
      },
      data: {
        title: '原有运维系统 · 数据不搬家',
        note: v11 ? '资产库 / 监控库 / 工单库 / 智算 GPU 库' : '资产库 / 监控库 / 工单库（原库直连）',
      },
    },
    sources,
    classes,
    subclasses,
    ambientAnchors: buildAmbientAnchors(overview),
    mode: options?.mode ?? 'night',
    initialView: options?.initialView ?? 'physical',
    insets: getNetOpsStageInsets(options?.drawerOpen ?? false),
    manageFog: true,
  };
}

/**
 * Build a VKG correspondence chain when a user clicks a physical 3D rack, optical link,
 * or RDMA GPU cabinet in the Clos data center stage.
 */
export function buildSelectionChainForEntity(
  entity: SelectedEntity | null,
  overview: OverviewData | null,
): VkgSelectionChain | null {
  if (!entity || !overview) return null;
  const v11 = isV11Active(overview);

  if (entity.kind === 'device') {
    const dev = overview.devices.find((d) => d.device_id === entity.id);
    if (!dev) return null;
    const pos = toWorldXZ(dev.x_pos, dev.z_pos);
    const sources: string[] = ['cmdb'];
    const hasAlarm =
      overview.alarms.some((a) => a.status === 'ACTIVE' && a.resource_id === dev.device_id) ||
      overview.links.some(
        (l) =>
          l.link_status === 'DEGRADED' &&
          (l.src_device_id === dev.device_id || l.dst_device_id === dev.device_id),
      );
    if (hasAlarm || dev.operational_status !== 'UP') sources.push('telemetry');
    if (overview.change_requests.some((cr) => cr.target_device_id === dev.device_id)) {
      sources.push('itsm');
    }
    if (v11 && overview.rdma_slices.some((sl) => sl.leaf_device_id === dev.device_id)) {
      sources.push('ai_fabric');
    }

    return {
      assetId: dev.device_id,
      label: `${dev.device_id} · ${dev.device_role}`,
      anchor: {
        x: pos.x,
        z: pos.z,
        dataY: getDeviceRackHeight(dev.device_role) * VKG_FLAT_SCALE,
      },
      classes: [':NetworkDevice', ':Resource'],
      sources,
      mapping: 'map:DeviceMap',
    };
  }

  if (entity.kind === 'link') {
    const lnk = overview.links.find((l) => l.link_id === entity.id);
    if (!lnk) return null;
    const mid = getLinkWorldMidpoint(lnk, overview);
    const sources: string[] = ['cmdb', 'telemetry'];
    const inItsm =
      overview.change_requests.some((cr) => cr.target_link_id === lnk.link_id) ||
      overview.trouble_tickets.some((tk) => tk.root_cause_link_id === lnk.link_id);
    if (inItsm) sources.push('itsm');
    if (v11 && overview.rdma_slices.some((sl) => sl.uplink_link_id === lnk.link_id)) {
      sources.push('ai_fabric');
    }

    return {
      assetId: lnk.link_id,
      label: `${lnk.link_id} (${lnk.optical_rx_dbm} dBm)`,
      anchor: { x: mid.x, z: mid.z, dataY: 16 },
      classes: [':NetworkLink', ':Resource'],
      sources,
      mapping: 'map:LinkMap',
    };
  }

  if (entity.kind === 'rdma') {
    const sl: RdmaGpuSlice | undefined = overview.rdma_slices.find((s) => s.slice_id === entity.id);
    if (!sl) return null;
    const pos = toWorldXZ(sl.rack_x, sl.rack_z);
    return {
      assetId: sl.slice_id,
      label: `${sl.slice_id} · ${sl.gpu_count}×H200`,
      anchor: { x: pos.x, z: pos.z, dataY: RDMA_RACK_HEIGHT * VKG_FLAT_SCALE },
      classes: v11 ? [':RdmaGpuSlice', ':Resource'] : [':Application', ':Resource'],
      sources: v11 ? ['ai_fabric', 'cmdb'] : ['cmdb'],
      mapping: 'map:RdmaGpuSliceMap',
    };
  }

  return null;
}

function finalizeOverlay(
  entities: VkgEntityOverlay[],
  relations: VkgRelationOverlay[],
  allowedClassIds: Set<string>,
): VkgQueryOverlay | null {
  if (entities.length === 0) return null;
  const classSet = new Set<string>();
  const subclassPairs: [string, string][] = [];
  const subclassSeen = new Set<string>();

  for (const e of entities) {
    const allCls = [e.cls, ...(e.classes ?? [])];
    for (const c of allCls) {
      if (allowedClassIds.has(c)) classSet.add(c);
      const parent = CLASS_PARENT_MAP[c];
      if (parent && allowedClassIds.has(c) && allowedClassIds.has(parent)) {
        classSet.add(parent);
        const key = `${c}<${parent}`;
        if (!subclassSeen.has(key)) {
          subclassSeen.add(key);
          subclassPairs.push([c, parent]);
        }
      }
    }
  }

  const validIds = new Set(entities.map((e) => e.id));
  const validRelations = relations.filter(
    (r) => validIds.has(r.from) && validIds.has(r.to) && r.from !== r.to,
  );

  return {
    classes: Array.from(classSet),
    subclass: subclassPairs,
    entities,
    relations: validRelations,
  };
}

function detectSqlSchemas(sql: string, allowAiFabric: boolean): string[] {
  const lower = sql.toLowerCase();
  const found: string[] = [];
  if (lower.includes('"cmdb"') || lower.includes('cmdb.')) found.push('cmdb');
  if (lower.includes('"telemetry"') || lower.includes('telemetry.')) found.push('telemetry');
  if (lower.includes('"itsm"') || lower.includes('itsm.')) found.push('itsm');
  if (allowAiFabric && (lower.includes('"ai_fabric"') || lower.includes('ai_fabric.'))) {
    found.push('ai_fabric');
  }
  return found.length > 0 ? found : ['cmdb'];
}

/**
 * Map real Ontop 5.2.1 SPARQL query results (`VkgQueryResult`) + live topology (`OverviewData`)
 * into a 4-phase animated `VkgQueryOverlay` with real physical coordinates, multi-source fusion
 * halos (`sources.length >= 2`), and arched semantic relations.
 */
export function buildQueryOverlayFromResult(
  result: VkgQueryResult | null,
  overview: OverviewData | null,
  presetId?: string | null,
): VkgQueryOverlay | null {
  if (!result || !overview || result.rows.length === 0) return null;

  const v11 = isV11Active(overview);
  const allowedClasses = new Set<string>([
    ...BASE_CLASSES.map((c) => c.id),
    ...(v11 ? [':RdmaGpuSlice'] : []),
  ]);
  const entityMap = new Map<string, VkgEntityOverlay>();
  const relations: VkgRelationOverlay[] = [];
  const relationSeen = new Set<string>();

  const addEntity = (entity: VkgEntityOverlay) => {
    const existing = entityMap.get(entity.id);
    if (!existing) {
      entityMap.set(entity.id, entity);
      return;
    }
    const mergedSources = Array.from(new Set([...existing.sources, ...entity.sources]));
    entityMap.set(entity.id, {
      ...existing,
      hit: existing.hit || entity.hit,
      labeled: existing.labeled || entity.labeled,
      sources: mergedSources,
    });
  };

  const addRelation = (rel: VkgRelationOverlay) => {
    const key = `${rel.from}->${rel.to}:${rel.label}`;
    if (relationSeen.has(key)) return;
    relationSeen.add(key);
    relations.push(rel);
  };

  const vars = new Set(result.variables);
  const rows = result.rows;

  // ---------------------------------------------------------------------------
  // 1. Alarm Storm Root Cause (telemetry × cmdb × itsm)
  // ---------------------------------------------------------------------------
  if (presetId === 'alarm-storm-root-cause' || (vars.has('rootLinkId') && vars.has('crId'))) {
    for (const row of rows.slice(0, 3)) {
      const linkId = row.rootLinkId;
      const crId = row.crId;
      const alarmCnt = row.activeAlarmCount ?? '24';
      const rxDbm = row.opticalRxDbm;
      const lnk = overview.links.find((l) => l.link_id === linkId);
      const mid = lnk ? getLinkWorldMidpoint(lnk, overview) : { x: -320, z: 0 };

      if (linkId) {
        addEntity({
          id: linkId,
          label: rxDbm ? `${linkId} · ${rxDbm} dBm` : linkId,
          cls: ':NetworkLink',
          classes: [':NetworkLink', ':Resource'],
          sources: ['cmdb', 'telemetry', 'itsm'],
          mapping: 'map:LinkMap',
          hit: true,
          labeled: true,
          anchor: { x: mid.x, z: mid.z, dataY: 16 },
        });
      }

      const stormId = `EVT-STORM-${linkId ?? 'CORE'}`;
      addEntity({
        id: stormId,
        label: `级联告警风暴 (${alarmCnt}条)`,
        cls: ':EventRecord',
        classes: [':EventRecord', ':DynamicElement'],
        sources: ['telemetry', 'cmdb'],
        mapping: 'map:EventRecordMap',
        hit: true,
        labeled: true,
        anchor: { x: Math.max(-440, mid.x - 75), z: mid.z + 150, dataY: 12 },
      });

      if (linkId) {
        addRelation({
          from: stormId,
          to: linkId,
          label: ':causedBy',
          hit: true,
          labeled: true,
        });
      }

      if (crId) {
        const cr = overview.change_requests.find((c) => c.cr_id === crId);
        const targetDev = cr
          ? overview.devices.find((d) => d.device_id === cr.target_device_id)
          : undefined;
        const crPos = targetDev
          ? toWorldXZ(targetDev.x_pos, targetDev.z_pos)
          : { x: mid.x + 140, z: mid.z - 160 };
        addEntity({
          id: crId,
          label: `${crId} · 疑似根因变更`,
          cls: ':ChangeRequest',
          classes: [':ChangeRequest', ':ProcedureExecution'],
          sources: ['itsm', 'cmdb'],
          mapping: 'map:ChangeRequestMap',
          hit: true,
          labeled: true,
          anchor: { x: crPos.x + 70, z: crPos.z - 80, dataY: 18 },
        });
        if (linkId) {
          addRelation({
            from: linkId,
            to: crId,
            label: ':causedBy',
            hit: true,
            labeled: true,
          });
        }
      }

      // Link affected Tier-1 SLA application from live dependency graph
      if (linkId) {
        const affectedDep = overview.app_link_deps.find(
          (d) => d.link_id === linkId && d.dependency_role === 'ACTIVE_PATH',
        );
        const app = affectedDep
          ? overview.applications.find((a) => a.app_id === affectedDep.app_id)
          : undefined;
        if (app) {
          const appPos = toWorldXZ(app.x_pos, app.z_pos);
          addEntity({
            id: app.app_id,
            label: `${app.app_name} (${app.current_status})`,
            cls: ':Application',
            classes: [':Application', ':Resource'],
            sources: ['cmdb', 'telemetry'],
            mapping: 'map:ApplicationMap',
            hit: true,
            labeled: true,
            anchor: { x: appPos.x + 170, z: appPos.z + 60, dataY: 14 },
          });
          addRelation({
            from: linkId,
            to: app.app_id,
            label: ':affectsSLA',
            hit: true,
            labeled: true,
          });
        }
      }
    }

    return finalizeOverlay(Array.from(entityMap.values()), relations, allowedClasses);
  }

  // ---------------------------------------------------------------------------
  // 2. Tier-1 SLA Blast Radius (cmdb × telemetry × itsm)
  // ---------------------------------------------------------------------------
  if (presetId === 'tier1-sla-blast-radius' || (vars.has('appId') && vars.has('linkId'))) {
    let labeledCount = 0;
    const prioritize = [...rows].sort((a, b) => {
      const aBad = a.linkStatus === 'DEGRADED' || a.appStatus === 'DEGRADED' ? 0 : 1;
      const bBad = b.linkStatus === 'DEGRADED' || b.appStatus === 'DEGRADED' ? 0 : 1;
      if (aBad !== bBad) return aBad - bBad;
      const aT1 = a.slaTier === 'Tier-1' ? 0 : 1;
      const bT1 = b.slaTier === 'Tier-1' ? 0 : 1;
      return aT1 - bT1;
    });

    for (const row of prioritize) {
      const appId = row.appId;
      const linkId = row.linkId;
      const isActive = row.depRole === 'ACTIVE_PATH';
      const isDegraded = row.linkStatus === 'DEGRADED' || row.appStatus === 'DEGRADED';

      if (appId) {
        const app = overview.applications.find((a) => a.app_id === appId);
        const pos = app ? toWorldXZ(app.x_pos, app.z_pos) : { x: -160, z: 180 };
        const shouldLabel =
          !entityMap.has(appId) && (isDegraded || row.slaTier === 'Tier-1') && labeledCount < 5;
        if (shouldLabel) labeledCount++;
        addEntity({
          id: appId,
          label: `${row.appName ?? appId} (${row.appStatus ?? 'OK'})`,
          cls: ':Application',
          classes: [':Application', ':Resource'],
          sources: isDegraded ? ['cmdb', 'telemetry', 'itsm'] : ['cmdb', 'telemetry'],
          mapping: 'map:ApplicationMap',
          hit: isDegraded || row.slaTier === 'Tier-1',
          labeled: shouldLabel,
          anchor: { x: pos.x, z: pos.z, dataY: 14 },
        });
      }

      if (linkId) {
        const lnk = overview.links.find((l) => l.link_id === linkId);
        const mid = lnk ? getLinkWorldMidpoint(lnk, overview) : { x: -240, z: 0 };
        const shouldLabel = !entityMap.has(linkId) && (isDegraded || labeledCount < 5);
        if (shouldLabel) labeledCount++;
        addEntity({
          id: linkId,
          label: row.latencyMs ? `${linkId} · ${row.latencyMs}ms` : linkId,
          cls: ':NetworkLink',
          classes: [':NetworkLink', ':Resource'],
          sources: ['cmdb', 'telemetry'],
          mapping: 'map:LinkMap',
          hit: isDegraded || isActive,
          labeled: shouldLabel,
          anchor: { x: mid.x, z: mid.z, dataY: 16 },
        });
      }

      if (linkId && appId) {
        addRelation({
          from: linkId,
          to: appId,
          label: isActive ? ':affectsSLA' : ':backupPath',
          hit: isDegraded || isActive,
          labeled: isDegraded || relations.length < 3,
        });
      }
    }

    return finalizeOverlay(Array.from(entityMap.values()), relations, allowedClasses);
  }

  // ---------------------------------------------------------------------------
  // 3. Backup Path & Capacity Inspection (cmdb)
  // ---------------------------------------------------------------------------
  if (presetId === 'backup-path-capacity' || vars.has('backupLinkId')) {
    const keyLinkIds = new Set(['LNK-SP1-LF1', 'LNK-SP2-LF1', 'LNK-SP2-LF2']);
    let labeledLinks = 0;
    for (const row of rows) {
      const linkId = row.backupLinkId;
      if (!linkId) continue;
      const lnk = overview.links.find((l) => l.link_id === linkId);
      const mid = lnk ? getLinkWorldMidpoint(lnk, overview) : { x: 0, z: 0 };
      const util = Number(row.utilizationPct ?? lnk?.utilization_pct ?? 0);
      const isFault = row.linkStatus === 'DEGRADED';
      const isSafeBackup = !isFault && util < 40;
      const showLabel = keyLinkIds.has(linkId) || labeledLinks < 4;
      if (showLabel) labeledLinks++;

      addEntity({
        id: linkId,
        label: `${linkId} · ${util.toFixed(1)}%`,
        cls: ':NetworkLink',
        classes: [':NetworkLink', ':Resource'],
        sources: isFault ? ['cmdb', 'telemetry'] : ['cmdb', 'telemetry'],
        mapping: 'map:LinkMap',
        hit: isSafeBackup || isFault,
        labeled: showLabel,
        anchor: { x: mid.x, z: mid.z, dataY: 16 },
      });

      if (lnk && (keyLinkIds.has(linkId) || isFault)) {
        const srcDev = overview.devices.find((d) => d.device_id === lnk.src_device_id);
        const dstDev = overview.devices.find((d) => d.device_id === lnk.dst_device_id);
        if (srcDev) {
          const p = toWorldXZ(srcDev.x_pos, srcDev.z_pos);
          addEntity({
            id: srcDev.device_id,
            label: srcDev.device_id,
            cls: ':NetworkDevice',
            classes: [':NetworkDevice', ':Resource'],
            sources: ['cmdb'],
            mapping: 'map:DeviceMap',
            hit: false,
            labeled: srcDev.device_id === 'SPINE-02',
            anchor: { x: p.x, z: p.z, dataY: getDeviceRackHeight(srcDev.device_role) * VKG_FLAT_SCALE },
          });
          addRelation({
            from: srcDev.device_id,
            to: linkId,
            label: ':backupPath',
            hit: isSafeBackup,
            labeled: linkId === 'LNK-SP2-LF1',
          });
        }
        if (dstDev && dstDev.device_id === 'LEAF-01') {
          const p = toWorldXZ(dstDev.x_pos, dstDev.z_pos);
          addEntity({
            id: dstDev.device_id,
            label: dstDev.device_id,
            cls: ':NetworkDevice',
            classes: [':NetworkDevice', ':Resource'],
            sources: ['cmdb'],
            mapping: 'map:DeviceMap',
            hit: true,
            labeled: true,
            anchor: { x: p.x, z: p.z, dataY: getDeviceRackHeight(dstDev.device_role) * VKG_FLAT_SCALE },
          });
          addRelation({
            from: linkId,
            to: dstDev.device_id,
            label: isFault ? ':degradedUplink' : ':backupPath',
            hit: isSafeBackup || isFault,
            labeled: linkId === 'LNK-SP2-LF1' || linkId === 'LNK-SP1-LF1',
          });
        }
      }
    }

    return finalizeOverlay(Array.from(entityMap.values()), relations, allowedClasses);
  }

  // ---------------------------------------------------------------------------
  // 4. Open Trouble Tickets & SRE Ownership (itsm × cmdb)
  // ---------------------------------------------------------------------------
  if (presetId === 'open-tickets-assets' || vars.has('ticketId')) {
    for (const row of rows.slice(0, 4)) {
      const ticketId = row.ticketId;
      const linkId = row.linkId;
      const crId = row.crId;
      const appName = row.appName;
      const app = overview.applications.find((a) => a.app_name === appName);
      const lnk = overview.links.find((l) => l.link_id === linkId);
      const linkMid = lnk ? getLinkWorldMidpoint(lnk, overview) : { x: -300, z: 0 };

      if (ticketId) {
        addEntity({
          id: ticketId,
          label: `${ticketId} [${row.severity ?? 'P1'}] · ${row.ticketStatus ?? 'OPEN'}`,
          cls: ':TroubleTicket',
          classes: [':TroubleTicket', ':ProcedureExecution'],
          sources: ['itsm', 'cmdb'],
          mapping: 'map:TroubleTicketMap',
          hit: true,
          labeled: true,
          anchor: { x: 180, z: 120, dataY: 18 },
        });
      }

      if (linkId) {
        addEntity({
          id: linkId,
          label: `${linkId} (${row.linkStatus ?? 'DEGRADED'})`,
          cls: ':NetworkLink',
          classes: [':NetworkLink', ':Resource'],
          sources: ['cmdb', 'telemetry', 'itsm'],
          mapping: 'map:LinkMap',
          hit: true,
          labeled: true,
          anchor: { x: linkMid.x, z: linkMid.z, dataY: 16 },
        });
        if (ticketId) {
          addRelation({
            from: ticketId,
            to: linkId,
            label: ':causedBy',
            hit: true,
            labeled: true,
          });
        }
      }

      if (app) {
        const appPos = toWorldXZ(app.x_pos, app.z_pos);
        addEntity({
          id: app.app_id,
          label: app.app_name,
          cls: ':Application',
          classes: [':Application', ':Resource'],
          sources: ['cmdb', 'itsm'],
          mapping: 'map:ApplicationMap',
          hit: true,
          labeled: true,
          anchor: { x: appPos.x, z: appPos.z, dataY: 14 },
        });
        if (ticketId) {
          addRelation({
            from: ticketId,
            to: app.app_id,
            label: ':affectsSLA',
            hit: true,
            labeled: true,
          });
        }
      }

      if (crId) {
        const cr = overview.change_requests.find((c) => c.cr_id === crId);
        const dev = cr
          ? overview.devices.find((d) => d.device_id === cr.target_device_id)
          : undefined;
        const pos = dev ? toWorldXZ(dev.x_pos, dev.z_pos) : { x: -160, z: -140 };
        addEntity({
          id: crId,
          label: `${crId} (${row.crStatus ?? 'SUSPECTED'})`,
          cls: ':ChangeRequest',
          classes: [':ChangeRequest', ':ProcedureExecution'],
          sources: ['itsm', 'cmdb'],
          mapping: 'map:ChangeRequestMap',
          hit: true,
          labeled: true,
          anchor: { x: pos.x + 60, z: pos.z - 80, dataY: 18 },
        });
        if (ticketId) {
          addRelation({
            from: ticketId,
            to: crId,
            label: ':suspectedChange',
            hit: true,
            labeled: true,
          });
        }
      }
    }

    return finalizeOverlay(Array.from(entityMap.values()), relations, allowedClasses);
  }

  // ---------------------------------------------------------------------------
  // 5. v1.1 Evolution: AI Fabric RDMA RoCEv2 GPU Slices (ai_fabric × cmdb)
  // ---------------------------------------------------------------------------
  if (presetId === 'v11-rdma-gpu-slices' || vars.has('sliceId')) {
    for (const row of rows) {
      const sliceId = row.sliceId;
      const uplinkId = row.uplinkId;
      const leafHost = row.leafHost;
      if (!sliceId) continue;

      const sl = overview.rdma_slices.find((s) => s.slice_id === sliceId);
      const pos = sl ? toWorldXZ(sl.rack_x, sl.rack_z) : { x: 420, z: 60 };
      const gpuCount = row.gpuCount ?? String(sl?.gpu_count ?? 128);

      addEntity({
        id: sliceId,
        label: `${sliceId} · ${gpuCount}×H200`,
        cls: v11 ? ':RdmaGpuSlice' : ':Application',
        classes: v11 ? [':RdmaGpuSlice', ':Resource'] : [':Application', ':Resource'],
        sources: v11 ? ['ai_fabric', 'cmdb'] : ['cmdb'],
        mapping: 'map:RdmaGpuSliceMap',
        hit: true,
        labeled: true,
        anchor: { x: pos.x, z: pos.z, dataY: RDMA_RACK_HEIGHT * VKG_FLAT_SCALE },
      });

      const leaf = overview.devices.find(
        (d) =>
          (leafHost && d.hostname === leafHost) || (sl && d.device_id === sl.leaf_device_id),
      );
      if (leaf) {
        const lPos = toWorldXZ(leaf.x_pos, leaf.z_pos);
        addEntity({
          id: leaf.device_id,
          label: leaf.device_id,
          cls: ':NetworkDevice',
          classes: [':NetworkDevice', ':Resource'],
          sources: v11 ? ['cmdb', 'ai_fabric'] : ['cmdb'],
          mapping: 'map:DeviceMap',
          hit: true,
          labeled: leaf.device_id === 'LEAF-02' || leaf.device_id === 'LEAF-03',
          anchor: { x: lPos.x, z: lPos.z, dataY: getDeviceRackHeight(leaf.device_role) * VKG_FLAT_SCALE },
        });
        addRelation({
          from: sliceId,
          to: leaf.device_id,
          label: ':attachedLeaf',
          hit: true,
          labeled: relations.length < 3,
        });
      }

      if (uplinkId) {
        const lnk = overview.links.find((l) => l.link_id === uplinkId);
        const mid = lnk ? getLinkWorldMidpoint(lnk, overview) : { x: 40, z: -20 };
        addEntity({
          id: uplinkId,
          label: row.uplinkUtilPct ? `${uplinkId} · ${row.uplinkUtilPct}%` : uplinkId,
          cls: ':NetworkLink',
          classes: [':NetworkLink', ':Resource'],
          sources: ['cmdb', 'telemetry'],
          mapping: 'map:LinkMap',
          hit: false,
          labeled: false,
          anchor: { x: mid.x, z: mid.z, dataY: 16 },
        });
        addRelation({
          from: sliceId,
          to: uplinkId,
          label: ':usesUplink',
          hit: true,
          labeled: false,
        });
      }
    }

    return finalizeOverlay(Array.from(entityMap.values()), relations, allowedClasses);
  }

  // ---------------------------------------------------------------------------
  // 6. Generic / Custom SPARQL Query Fallback (auto-matches live entities & SQL schemas)
  // ---------------------------------------------------------------------------
  const sqlSchemas = detectSqlSchemas(result.reformulated_sql, v11);
  const devById = new Map(overview.devices.map((d) => [d.device_id, d]));
  const devByHost = new Map(overview.devices.map((d) => [d.hostname, d]));
  const linkById = new Map(overview.links.map((l) => [l.link_id, l]));
  const appById = new Map(overview.applications.map((a) => [a.app_id, a]));
  const appByName = new Map(overview.applications.map((a) => [a.app_name, a]));
  const crById = new Map(overview.change_requests.map((c) => [c.cr_id, c]));
  const tkById = new Map(overview.trouble_tickets.map((t) => [t.ticket_id, t]));
  const rdmaById = new Map(overview.rdma_slices.map((s) => [s.slice_id, s]));

  let genericLabeled = 0;
  for (const row of rows.slice(0, 24)) {
    const rowEntityIds: string[] = [];
    for (const rawVal of Object.values(row)) {
      if (!rawVal) continue;
      const token = rawVal.includes('/') ? rawVal.slice(rawVal.lastIndexOf('/') + 1) : rawVal;

      const lnk = linkById.get(token);
      if (lnk) {
        const mid = getLinkWorldMidpoint(lnk, overview);
        const showLabel = !entityMap.has(lnk.link_id) && genericLabeled < 5;
        if (showLabel) genericLabeled++;
        addEntity({
          id: lnk.link_id,
          label: lnk.link_id,
          cls: ':NetworkLink',
          classes: [':NetworkLink', ':Resource'],
          sources: sqlSchemas.length >= 2 ? sqlSchemas.slice(0, 3) : ['cmdb', 'telemetry'],
          mapping: 'map:LinkMap',
          hit: true,
          labeled: showLabel,
          anchor: { x: mid.x, z: mid.z, dataY: 16 },
        });
        rowEntityIds.push(lnk.link_id);
        continue;
      }

      const dev = devById.get(token) ?? devByHost.get(rawVal);
      if (dev) {
        const p = toWorldXZ(dev.x_pos, dev.z_pos);
        const showLabel = !entityMap.has(dev.device_id) && genericLabeled < 5;
        if (showLabel) genericLabeled++;
        addEntity({
          id: dev.device_id,
          label: dev.device_id,
          cls: ':NetworkDevice',
          classes: [':NetworkDevice', ':Resource'],
          sources: sqlSchemas,
          mapping: 'map:DeviceMap',
          hit: true,
          labeled: showLabel,
          anchor: { x: p.x, z: p.z, dataY: getDeviceRackHeight(dev.device_role) * VKG_FLAT_SCALE },
        });
        rowEntityIds.push(dev.device_id);
        continue;
      }

      const app = appById.get(token) ?? appByName.get(rawVal);
      if (app) {
        const p = toWorldXZ(app.x_pos, app.z_pos);
        const showLabel = !entityMap.has(app.app_id) && genericLabeled < 5;
        if (showLabel) genericLabeled++;
        addEntity({
          id: app.app_id,
          label: app.app_name,
          cls: ':Application',
          classes: [':Application', ':Resource'],
          sources: sqlSchemas,
          mapping: 'map:ApplicationMap',
          hit: true,
          labeled: showLabel,
          anchor: { x: p.x, z: p.z, dataY: 14 },
        });
        rowEntityIds.push(app.app_id);
        continue;
      }

      const cr = crById.get(token);
      if (cr) {
        const devTarget = devById.get(cr.target_device_id);
        const p = devTarget ? toWorldXZ(devTarget.x_pos, devTarget.z_pos) : { x: -120, z: -180 };
        const showLabel = !entityMap.has(cr.cr_id) && genericLabeled < 5;
        if (showLabel) genericLabeled++;
        addEntity({
          id: cr.cr_id,
          label: cr.cr_id,
          cls: ':ChangeRequest',
          classes: [':ChangeRequest', ':ProcedureExecution'],
          sources: Array.from(new Set(['itsm', ...sqlSchemas])),
          mapping: 'map:ChangeRequestMap',
          hit: true,
          labeled: showLabel,
          anchor: { x: p.x + 60, z: p.z - 80, dataY: 18 },
        });
        rowEntityIds.push(cr.cr_id);
        continue;
      }

      const tk = tkById.get(token);
      if (tk) {
        const showLabel = !entityMap.has(tk.ticket_id) && genericLabeled < 5;
        if (showLabel) genericLabeled++;
        addEntity({
          id: tk.ticket_id,
          label: tk.ticket_id,
          cls: ':TroubleTicket',
          classes: [':TroubleTicket', ':ProcedureExecution'],
          sources: Array.from(new Set(['itsm', ...sqlSchemas])),
          mapping: 'map:TroubleTicketMap',
          hit: true,
          labeled: showLabel,
          anchor: { x: 180, z: 120, dataY: 18 },
        });
        rowEntityIds.push(tk.ticket_id);
        continue;
      }

      const sl = rdmaById.get(token);
      if (sl) {
        const p = toWorldXZ(sl.rack_x, sl.rack_z);
        const showLabel = !entityMap.has(sl.slice_id) && genericLabeled < 5;
        if (showLabel) genericLabeled++;
        addEntity({
          id: sl.slice_id,
          label: sl.slice_id,
          cls: v11 ? ':RdmaGpuSlice' : ':Application',
          classes: v11 ? [':RdmaGpuSlice', ':Resource'] : [':Application', ':Resource'],
          sources: v11 ? ['ai_fabric', 'cmdb'] : ['cmdb'],
          mapping: 'map:RdmaGpuSliceMap',
          hit: true,
          labeled: showLabel,
          anchor: { x: p.x, z: p.z, dataY: RDMA_RACK_HEIGHT * VKG_FLAT_SCALE },
        });
        rowEntityIds.push(sl.slice_id);
      }
    }

    for (let i = 1; i < rowEntityIds.length && relations.length < 8; i++) {
      addRelation({
        from: rowEntityIds[i - 1],
        to: rowEntityIds[i],
        label: ':linkedTo',
        hit: true,
        labeled: relations.length < 3,
      });
    }
  }

  return finalizeOverlay(Array.from(entityMap.values()), relations, allowedClasses);
}

export interface VkgInfoDetail {
  badge: string;
  title: string;
  description: string;
  properties: Record<string, string>;
}

/**
 * Translate clicks on VKG database pillars, layer corner badges, or ontology class nodes
 * into structured Inspector cards for the stage HUD.
 */
export function describeVkgInfoTarget(
  target: VkgInfoTarget,
  overview: OverviewData | null,
): VkgInfoDetail {
  const v11 = isV11Active(overview);
  if (target.type === 'source') {
    const allSources = v11 ? [...BASE_SOURCES, V11_AI_FABRIC_SOURCE] : [...BASE_SOURCES];
    const spec = allSources.find((s) => s.id === target.id);
    const counts: Record<string, string> =
      target.id === 'cmdb'
        ? {
            schema: 'PostgreSQL · cmdb',
            devices: String(overview?.devices.length ?? 12),
            links: String(overview?.links.length ?? 15),
            applications: String(overview?.applications.length ?? 4),
            rbac: 'ontop_ro (SELECT 只读)',
          }
        : target.id === 'telemetry'
          ? {
              schema: 'PostgreSQL · telemetry',
              active_alarms: String(overview?.kpis.active_alarm_count ?? 0),
              total_events: String(overview?.kpis.total_alarm_count ?? 0),
              worst_rx_dbm: `${overview?.kpis.worst_optical_dbm ?? '-3.1'} dBm`,
              rbac: 'ontop_ro (SELECT 只读)',
            }
          : target.id === 'itsm'
            ? {
                schema: 'PostgreSQL · itsm',
                change_requests: String(overview?.change_requests.length ?? 0),
                trouble_tickets: String(overview?.trouble_tickets.length ?? 0),
                open_p1: String(overview?.kpis.open_p1_tickets ?? 0),
                rbac: 'ontop_ro (SELECT 只读)',
              }
            : {
                schema: 'PostgreSQL · ai_fabric (v1.1 演化新增)',
                rdma_slices: String(overview?.rdma_slices.length ?? 0),
                total_gpus: `${overview?.kpis.rdma_gpu_count ?? 0} × H200`,
                protocol: 'RoCEv2 无损智算网络',
                rbac: 'ontop_ro (SELECT 只读)',
              };

    return {
      badge: isBrowserRuntime
        ? `PGLITE MULTI-SCHEMA · ${target.id.toUpperCase()}`
        : `POSTGRESQL SCHEMA · ${target.id.toUpperCase()}`,
      title: spec ? `${spec.catalog} · ${spec.label}` : target.id,
      description: isBrowserRuntime
        ? '浏览器内嵌入式 PGlite WASM 通过独立 Schema 隔离业务孤岛，由 Ontop 预编译改写 SQL 实时直查多 Schema 表。'
        : '单一 PostgreSQL 16 实例通过独立 Schema 隔离业务孤岛，由 Ontop 5.2.1 实时改写为跨 Schema 原生 SQL。',
      properties: {
        ...counts,
        tables: spec?.tables?.join(', ') ?? '—',
      },
    };
  }

  if (target.type === 'layer') {
    const layerInfo: Record<VkgLayerKey, VkgInfoDetail> = {
      ontology: {
        badge: 'VKG LAYER 3 · TBOX',
        title: `本体层 (NORIA-O ${overview?.active_semantic_version ?? 'v1.0'})`,
        description: 'OWL 2 QL 本体定义网络资源、遥测告警、运维流程类及 rdfs:subClassOf 推理层次，查询 Phase 0 先在此展开子类。',
        properties: {
          standard: 'NORIA-O + OTel + PROV-O',
          active_version: overview?.active_semantic_version ?? 'v1.0',
          classes: v11 ? '10 类 (含 v1.1 :RdmaGpuSlice)' : '9 类 (3 父类 + 6 子类)',
          phase: 'Phase 1 · 本体推理',
        },
      },
      graph: {
        badge: 'VKG LAYER 2 · VIRTUAL GRAPH',
        title: '虚拟知识图谱层 (零物化融合)',
        description: '不复制数据到三元组库；每次查询按需生成 RDF 实体，带双色/三色外环的节点表示同一 IRI 跨多 Schema 实时融合。',
        properties: {
          materialization: 'Virtual (On-Demand)',
          ambient_anchors: String(buildAmbientAnchors(overview).length),
          fusion_ring: 'sources ≥ 2 自动渲染跨源融合外环',
          phase: 'Phase 4 · 返回结果与持续回流',
        },
      },
      mapping: {
        badge: 'VKG LAYER 1 · R2RML / OBDA',
        title: isBrowserRuntime
          ? 'R2RML 映射改写层 (Ontop 预编译 SQL)'
          : 'R2RML 映射改写层 (Ontop 5.2.1)',
        description: isBrowserRuntime
          ? '通过 Ontop 离线预编译的 R2RML 真实改写 SQL 直接查询本地多 Schema PGlite，并在 SQL 透视窗完整展示原 SPARQL 与 SQL。'
          : '通过 R2RML TriplesMap 将本体类与关系实时改写为多 Schema PostgreSQL JOIN SQL，并在下方 SQL 透视窗完整展示。',
        properties: {
          engine: isBrowserRuntime ? BROWSER_QUERY_MODE_LABEL : 'Ontop 5.2.1 (/ontop/reformulate)',
          mappings: v11 ? 'DeviceMap / LinkMap / EventRecordMap / RdmaGpuSliceMap ...' : 'DeviceMap / LinkMap / ApplicationMap / EventRecordMap ...',
          phase: 'Phase 2 · 映射改写',
        },
      },
      data: {
        badge: 'VKG LAYER 0 · DATA SOURCES',
        title: isBrowserRuntime
          ? '底层物理机房 & 本地多 Schema (PGlite WASM)'
          : '底层物理机房 & PostgreSQL 多 Schema',
        description: '底部展示物理 Clos 机房 3D 沙盘，前方三层叠盘柱体代表实时被联邦改写访问的 PostgreSQL Schema 数据源。',
        properties: {
          instance: isBrowserRuntime
            ? 'PGlite WASM (in-browser PostgreSQL)'
            : 'PostgreSQL 16 (127.0.0.1:19203)',
          schemas: v11 ? 'cmdb, telemetry, itsm, ai_fabric' : 'cmdb, telemetry, itsm',
          phase: 'Phase 3 · 跨 Schema SQL 执行',
        },
      },
    };
    return layerInfo[target.id] ?? layerInfo.data;
  }

  // target.type === 'class'
  const classMeta: Record<string, { mapping: string; count: string; desc: string }> = {
    ':Resource': {
      mapping: '抽象父类 (Structural + Functional)',
      count: String((overview?.devices.length ?? 0) + (overview?.links.length ?? 0) + (overview?.applications.length ?? 0)),
      desc: 'NORIA-O 顶层资源父类，涵盖网络设备、光链路、业务 SLA 切片及 v1.1 智算 RDMA 切片。',
    },
    ':DynamicElement': {
      mapping: '抽象父类 (Dynamic)',
      count: String(overview?.kpis.total_alarm_count ?? 0),
      desc: 'NORIA-O 动态遥测父类，聚合 OpenTelemetry 指标异常与级联告警事件。',
    },
    ':ProcedureExecution': {
      mapping: '抽象父类 (Procedural)',
      count: String((overview?.change_requests.length ?? 0) + (overview?.trouble_tickets.length ?? 0)),
      desc: 'NORIA-O 运维流程父类，统一管理变更发布单、P1 故障工单与 PROV-O 审计动作。',
    },
    ':NetworkDevice': {
      mapping: 'map:DeviceMap -> cmdb.network_devices',
      count: String(overview?.devices.length ?? 12),
      desc: 'Clos 架构边界网关、400G Spine、Leaf 汇聚交换机与 K8s 计算节点。',
    },
    ':NetworkLink': {
      mapping: 'map:LinkMap -> cmdb.network_links',
      count: String(overview?.links.length ?? 15),
      desc: '400G/100G 光纤互连链路，融合光功率 Rx dBm、丢包率、P99 时延与主备冗余角色。',
    },
    ':Application': {
      mapping: 'map:ApplicationMap -> cmdb.applications',
      count: String(overview?.applications.length ?? 4),
      desc: 'Tier-1/Tier-2 业务 SLA 切片（支付网关、大模型推理、5G UPF、遥测湖）。',
    },
    ':EventRecord': {
      mapping: 'map:EventRecordMap -> telemetry.event_records',
      count: `${overview?.kpis.active_alarm_count ?? 0} 活跃 / ${overview?.kpis.total_alarm_count ?? 0} 总计`,
      desc: '带 OpenTelemetry Trace ID 的级联告警事件记录，支持根因归并溯源。',
    },
    ':ChangeRequest': {
      mapping: 'map:ChangeRequestMap -> itsm.change_requests',
      count: String(overview?.change_requests.length ?? 0),
      desc: 'ITSM 变更发布单，与光模块衰减告警自动关联锁定根因变更 CHG-2026-0412。',
    },
    ':TroubleTicket': {
      mapping: 'map:TroubleTicketMap -> itsm.trouble_tickets',
      count: `${overview?.kpis.open_p1_tickets ?? 0} 未关闭 P1 / ${overview?.trouble_tickets.length ?? 0} 总计`,
      desc: 'ITSM 故障工单，贯穿受影响业务 SLA、根因光链路与值班 SRE 班组。',
    },
    ':RdmaGpuSlice': {
      mapping: 'map:RdmaGpuSliceMap -> ai_fabric.rdma_gpu_slices',
      count: `${overview?.rdma_slices.length ?? 0} 切片 (${overview?.kpis.rdma_gpu_count ?? 0}×H200)`,
      desc: 'v1.1 动态本体演化热切新增类，纳管 RoCEv2 无损智算训练切片与 0.010% ECN 零丢包护栏。',
    },
  };
  const info = classMeta[target.id] ?? {
    mapping: 'NORIA-O Ontology Class',
    count: '—',
    desc: 'NORIA-O 本体语义类节点。',
  };
  const parent = CLASS_PARENT_MAP[target.id];

  return {
    badge: 'NORIA-O ONTOLOGY CLASS',
    title: target.name,
    description: info.desc,
    properties: {
      iri_class: target.id,
      subClassOf: parent ?? 'owl:Thing (父类)',
      r2rml_mapping: info.mapping,
      live_instances: info.count,
    },
  };
}

// =============================================================================
// 交互式 4 套导览剧本 + 5 环数据飞轮联动（聚光引导 / 一键自动模拟 / 单飞防重触发）
// =============================================================================

export type NetOpsWorkbenchTab = 'vkg' | 'kinetic' | 'audit' | 'evolution';

export type NetOpsTourActionKey =
  | 'danger-isolate'
  | 'danger-reroute'
  | 'heal-all'
  | 'undo-latest'
  | 'evolve-apply-v11'
  | 'query-rdma'
  | 'query-sla-blast';

export const TOUR_STEP_ACTION_MAP: Readonly<Record<string, NetOpsTourActionKey>> = {
  'fw-guard': 'danger-isolate',
  'fw-act': 'heal-all',
  'fw-evolve': 'undo-latest',
  'rdma-evolve': 'evolve-apply-v11',
  'rdma-act': 'query-rdma',
  'guard-single-point': 'danger-isolate',
  'guard-overload': 'danger-reroute',
  'guard-heal': 'heal-all',
  'guard-undo': 'undo-latest',
  'val-ontology': 'query-sla-blast',
};

export const NETOPS_TOUR_STORAGE_KEY = 'vkg-exec-tour-seen-netops';

export const FLYWHEEL_STAGE_TO_SCENARIO1_STEP: Record<VkgFlywheelStage, number> = {
  sense: 0,
  reason: 1,
  guard: 2,
  act: 3,
  evolve: 4,
};

export function getNetOpsStageInsets(
  drawerOpen: boolean,
  options?: { touringBottom?: boolean },
): Partial<VkgInsets> {
  return {
    left: options?.touringBottom ? 264 : 24,
    right: drawerOpen ? 410 : 24,
    top: 64,
    bottom: options?.touringBottom ? 228 : 24,
  };
}

export function getFaultLinkTourFocus(): { x: number; y: number; z: number; markerY: number } {
  const sp1 = toWorldXZ(-95, -52);
  const lf1 = toWorldXZ(-165, 36);
  return {
    x: (sp1.x + lf1.x) / 2,
    y: 38,
    z: (sp1.z + lf1.z) / 2,
    markerY: 74,
  };
}

export function getRdmaBayTourFocus(): { x: number; y: number; z: number; markerY: number } {
  const bay = toWorldXZ(252, 24);
  return {
    x: bay.x,
    y: 42,
    z: bay.z,
    markerY: 86,
  };
}

export interface NetOpsTourDrivers {
  setViewWithoutFly: (view: VkgView) => void;
  setInsets: (insets: Partial<VkgInsets>) => void;
  tourCamera: (step: VkgTourCameraStep | null) => void;
  getPhysicalOverviewPose: () => VkgCameraPose;
  getCurrentOverview: () => OverviewData | null;
  refreshOverview: (options?: {
    signal?: AbortSignal;
    preloaded?: OverviewData;
    clearHighlights?: boolean;
  }) => Promise<OverviewData | null>;
  refreshSideChannels: (options?: { signal?: AbortSignal }) => Promise<void>;
  runPresetQuery: (presetId: string, signal?: AbortSignal) => Promise<VkgQueryResult | null>;
  openDrawerToTab: (tab: NetOpsWorkbenchTab) => void;
  /** Shared single-flight guarded business action runners (reused by drawer buttons, Tour CTA & autoDemo) */
  executeDangerIsolate: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeDangerReroute: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeHealAll: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeUndoLatest: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeEvolveApplyV11: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeQueryRdma: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeQuerySlaBlast: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  ensureFaultReady: (signal?: AbortSignal) => Promise<OverviewData | null>;
  ensureV11CandidateReady: (signal?: AbortSignal) => Promise<void>;
  resetToV10AndInjectFault: (
    actor: string,
    signal?: AbortSignal,
  ) => Promise<{
    overview: OverviewData | null;
    ticketId: string;
    alarmsGenerated: number;
  }>;
  resetToV10Baseline: (actor: string, signal?: AbortSignal) => Promise<OverviewData | null>;
}

/**
 * 4 Executive Presentation Tour Scenarios:
 * 1. 数据飞轮与 AI 自愈闭环 (推荐 · 6 步)
 * 2. 新业务 10 秒热接入：智算 RDMA 集群 (动态本体 · 4 步)
 * 3. 为什么敢把变更权限交给 AI：红线专题 (安全兜底 · 4 步)
 * 4. 零搬家全局指挥：四层直观解构 (商业价值 · 5 步)
 */
export function createNetOpsTourScenarios(drivers: NetOpsTourDrivers): VkgTourScenario[] {
  const faultFocus = getFaultLinkTourFocus();
  const rdmaFocus = getRdmaBayTourFocus();
  const autoInsets = getNetOpsStageInsets(false, { touringBottom: true });
  const interactiveInsets = getNetOpsStageInsets(true, { touringBottom: true });

  return [
    // =========================================================================
    // 剧本 1（默认首播 · 推荐）：数据飞轮与 AI 自愈闭环 (6 步)
    // =========================================================================
    {
      id: 'flywheel-loop',
      label: '数据飞轮与 AI 自愈',
      tag: '推荐',
      summary:
        '从告警风暴触发、1 秒跨库定根因、红线拦截冒险断链，到合规自愈与全程追溯的完整 5 环业务闭环。',
      steps: [
        {
          id: 'fw-sense',
          badge: '第 1 环 · 感知触发',
          flywheelStage: 'sense',
          title: '告警风暴瞬间唤醒 AI Agent',
          text: '核心 400G 光路突发严重光衰与路由误变更，1 秒内引爆 24 条级联告警并冲击核心支付与大模型推理业务——传统人工跨系统排查常耗时半小时以上。',
          loadingText: '正在复位业务基线并触发核心光路故障风暴…',
          duration: 9,
          async enter({ signal }) {
            drivers.setInsets(autoInsets);
            drivers.setViewWithoutFly('physical');
            drivers.tourCamera({
              focus: { ...faultFocus, distance: 350 },
              marker: '告警风暴根因链路 LNK-SP1-LF1',
            });

            const { overview: ov, ticketId, alarmsGenerated } =
              await drivers.resetToV10AndInjectFault('tour-presenter@netops', signal);

            const activeAlarms = ov?.kpis.active_alarm_count ?? alarmsGenerated;
            const degradedApps = ov?.kpis.tier1_degraded ?? 2;
            const worstDbm = ov?.kpis.worst_optical_dbm ?? -16.8;

            return {
              agentBanner: {
                status: 'triggered',
                text: `AI 运维 Agent 已被唤醒：捕获 ${activeAlarms} 条级联告警与 P1 工单 ${ticketId}，立即启动跨系统定因`,
              },
              metrics: [
                { label: '活跃告警', value: `${activeAlarms} 条`, tone: 'danger' },
                { label: '受影响核心业务', value: `${degradedApps} 个切片`, tone: 'danger' },
                { label: '最差光功率', value: `${worstDbm} dBm`, tone: 'warn' },
              ],
            };
          },
        },
        {
          id: 'fw-reason',
          badge: '第 2 环 · 语义认知',
          flywheelStage: 'reason',
          title: '数据不搬家，跨三套运维系统 1 秒锁定唯一根因',
          text: '无需建数仓、不搬动原有资产库/监控库/工单库：AI 通过动态本体实时翻译业务提问，1 秒内将 24 条表面告警收敛为唯一劣化光路与高危变更单。',
          loadingText: '正在跨资产、监控、工单三套原库实时定位唯一根因…',
          duration: 10,
          async enter({ signal }) {
            drivers.setInsets(autoInsets);
            drivers.setViewWithoutFly('layers');
            drivers.tourCamera({ layer: 'overview' });

            const res = await drivers.runPresetQuery('alarm-storm-root-cause', signal);
            const row = res?.rows?.[0];
            const linkId = row?.rootLinkId ?? 'LNK-SP1-LF1';
            const crId = row?.crId ?? 'CHG-2026-0412';
            const alarmCnt = row?.activeAlarmCount ?? '24';
            const ms = res ? `${res.elapsed_ms} ms` : '< 100 ms';

            return {
              agentBanner: {
                status: 'info',
                text: `三库联查一步锁定唯一根因：劣化光路 ${linkId} ← 疑似误变更 ${crId}`,
              },
              metrics: [
                { label: '跨三库耗时', value: ms, tone: 'ok' },
                { label: '告警收敛', value: `${alarmCnt} 条 → 1 根因`, tone: 'ok' },
                { label: '根因变更单', value: crId, tone: 'warn' },
              ],
            };
          },
        },
        {
          id: 'fw-guard',
          badge: '第 3 环 · 红线决策 · 互动',
          flywheelStage: 'guard',
          title: '安全红线拦截 AI 冒险隔离（零业务中断）',
          text: '面对故障光路，若直接隔离断链，核心支付网关将失去唯一通道。请点击高亮的「试探违规直接断链」或下方按钮，实测安全红线当场拦截并回滚事务。',
          loadingText: '正在校准故障演练现场并打开安全红线工作台…',
          duration: 0,
          targetSelector: '[data-tour-target="action-danger-isolate"]',
          targetHint: '点击试探危险直接断链，验证安全红线当场拦截回滚',
          ctaLabel: '试探违规直接断链（触发红线拦截）',
          agentBanner: {
            status: 'info',
            text: '已高亮右侧「试探违规直接断链」：点击体验 SHACL 护栏在落库前拦截冒险隔离',
          },
          metrics: [
            { label: '目标链路', value: 'LNK-SP1-LF1', tone: 'warn' },
            { label: '保护红线', value: '核心支付防单点中断', tone: 'danger' },
          ],
          async enter({ signal }) {
            drivers.setInsets(interactiveInsets);
            drivers.openDrawerToTab('kinetic');
            drivers.setViewWithoutFly('physical');
            drivers.tourCamera({
              focus: { ...faultFocus, distance: 360 },
              marker: '实测红线拦截冒险隔离 LNK-SP1-LF1',
            });
            await drivers.ensureFaultReady(signal);
          },
          autoAction: (ctx) => drivers.executeDangerIsolate(ctx),
        },
        {
          id: 'fw-act',
          badge: '第 4 环 · 受控执行 · 互动',
          flywheelStage: 'act',
          title: '合规三步自愈：3D 告警红灯秒变青绿',
          text: '安全备链 LNK-SP2-LF1 切流后负载仅 61.5%（≤ 85%）。点击高亮的「一键合规三步自愈」或下方快捷按钮，亲眼见证 3D 流量平滑迁移至健康备链、24 条告警全部清零。',
          loadingText: '正在准备故障链路现场以便演练合规三步自愈…',
          duration: 0,
          targetSelector: '[data-tour-target="action-heal-all"]',
          targetHint: '点击一键执行合规 1→2→3 自愈，看 3D 红灯秒变青绿',
          ctaLabel: '执行合规三步自愈（1→2→3）',
          agentBanner: {
            status: 'info',
            text: '等待执行合规 1→2→3 自愈：安全切流至 LNK-SP2-LF1 → 隔离故障链 → 回滚误变更',
          },
          metrics: [
            { label: '安全备链', value: 'LNK-SP2-LF1', tone: 'ok' },
            { label: '切流后负载', value: '61.5% ≤ 85%', tone: 'ok' },
          ],
          async enter({ signal }) {
            drivers.setInsets(interactiveInsets);
            drivers.openDrawerToTab('kinetic');
            drivers.setViewWithoutFly('physical');
            drivers.tourCamera({
              focus: { ...faultFocus, distance: 380 },
              marker: '点击高亮按钮执行合规 1→2→3 自愈',
            });
            await drivers.ensureFaultReady(signal);
          },
          autoAction: (ctx) => drivers.executeHealAll(ctx),
        },
        {
          id: 'fw-evolve',
          badge: '第 5 环 · 数据反哺 · 互动',
          flywheelStage: 'evolve',
          title: '全程防篡改留痕，支持一键撤回并反哺飞轮',
          text: '右侧「操作追溯」完整记录了红线拦截与合规自愈的每一步。点击高亮的「一键撤回」验证金融级可逆留痕与 3D 现场实时对账，历史哈希链永不篡改。',
          loadingText: '正在同步最新 PROV-O 操作追溯链…',
          duration: 0,
          targetSelector: '[data-tour-target="action-undo-latest"]',
          targetHint: '点击一键撤回最新自愈记录，验证可逆留痕与 3D 同步',
          ctaLabel: '一键撤回最新自愈操作',
          agentBanner: {
            status: 'evolved',
            text: '每步动作防篡改上链留痕，可点击高亮「一键撤回」无损复原并追加新溯源记录',
          },
          async enter({ signal }) {
            drivers.setInsets(interactiveInsets);
            drivers.openDrawerToTab('audit');
            drivers.setViewWithoutFly('physical');
            drivers.tourCamera({
              focus: { ...faultFocus, distance: 400 },
              marker: '可随时一键撤回并即时刷新 3D 现场',
            });
            await drivers.refreshSideChannels({ signal });
          },
          autoAction: (ctx) => drivers.executeUndoLatest(ctx),
        },
        {
          id: 'fw-summary',
          badge: '闭环达成',
          flywheelStage: 'evolve',
          title: '数据飞轮已跑通 1 轮完整自愈闭环',
          text: '我们用一套不搬数据的动态本体，跑通了「感知触发 → 语义认知 → 红线决策 → 受控执行 → 数据反哺」全链路。点击上方「新业务 10 秒热接入」看智算集群如何秒级纳管！',
          duration: 0,
          agentBanner: {
            status: 'evolved',
            text: '数据飞轮 +1 轮：推荐接着切换上方剧本 2，观看新上线智算 RDMA GPU 集群 10 秒热接入',
          },
          metrics: [
            { label: '数据搬家成本', value: '0 ETL', tone: 'ok' },
            { label: 'AI 越权风险', value: '红线兜底', tone: 'ok' },
            { label: '审计可追溯', value: '100% 留痕', tone: 'ok' },
          ],
          enter() {
            drivers.setInsets(autoInsets);
            drivers.setViewWithoutFly('layers');
            drivers.tourCamera({ layer: 'overview' });
          },
        },
      ],
    },

    // =========================================================================
    // 剧本 2（动态本体）：新业务 10 秒热接入（智算 RDMA 集群）(4 步)
    // =========================================================================
    {
      id: 'rdma-hot-onboard',
      label: '新业务 10 秒热接入',
      tag: '动态本体',
      summary:
        '机房新上线智算 RDMA GPU 训练集群时，如何免改代码在 10 秒内自动发现、规则校验并热切纳管。',
      steps: [
        {
          id: 'rdma-sense',
          badge: '新业务挑战',
          flywheelStage: 'sense',
          title: '新上线智算 RDMA GPU 集群：传统对接要数周',
          text: '机房东侧刚上架一批 512 张 H200 智算训练卡（RoCEv2 无损网络）。传统网管系统遇到新设备与新指标，必须停机改库表、写 ETL 与前端代码，往往耗时数周。',
          loadingText: '正在将演练基线切回 v1.0 以便完整演示热接入过程…',
          duration: 8,
          agentBanner: {
            status: 'info',
            text: '东侧智算区等待纳管：3 个 H200 训练切片，要求端到端 ECN 丢包率严格 ≤ 0.010%',
          },
          async enter({ signal }) {
            drivers.setInsets(autoInsets);
            drivers.setViewWithoutFly('physical');
            drivers.tourCamera({
              focus: { ...rdmaFocus, distance: 420 },
              marker: '东侧新上架智算 RDMA GPU 区',
            });
            if (drivers.getCurrentOverview()?.active_semantic_version === 'v1.1') {
              await drivers.resetToV10Baseline('tour-rdma@netops', signal);
            }
          },
        },
        {
          id: 'rdma-reason',
          badge: '自动发现与校验',
          flywheelStage: 'reason',
          title: 'AI 自动识别新业务表结构与零丢包规则',
          text: '新业务表刚接入数据库，系统自动探测表结构与外键关系，即时生成 v1.1 语义扩展包与 0.010% 零丢包红线规则，并自动完成正反样例双重校验。',
          loadingText: '正在接入智算 GPU 业务表并自动识别字段与校验规则…',
          duration: 9,
          async enter({ signal }) {
            drivers.setInsets(autoInsets);
            drivers.setViewWithoutFly('layers');
            drivers.tourCamera({
              layer: 'ontology',
              marker: '自动扩展新业务概念 :RdmaGpuSlice',
            });

            await api.evolutionOnboardSource(signal);
            const disc = await api.evolutionDiscover(signal);
            await drivers.refreshOverview({ signal });
            await drivers.refreshSideChannels({ signal });

            return {
              agentBanner: {
                status: 'evolved',
                text: `AI 自动识别 ${disc.discovery.columns.length} 个新业务字段与外键关联，v1.1 候选规则校验全部通过`,
              },
              metrics: [
                { label: '发现字段', value: `${disc.discovery.columns.length} 列`, tone: 'ok' },
                {
                  label: '语义校验',
                  value: disc.ontop_validate.valid ? '通过 ✓' : '失败',
                  tone: disc.ontop_validate.valid ? 'ok' : 'danger',
                },
                {
                  label: '红线样例',
                  value: disc.pyshacl_sample_validate.passed ? '通过 ✓' : '失败',
                  tone: disc.pyshacl_sample_validate.passed ? 'ok' : 'danger',
                },
              ],
            };
          },
        },
        {
          id: 'rdma-evolve',
          badge: '零停机热切 · 互动',
          flywheelStage: 'evolve',
          title: '一键批准热切 v1.1：原业务库继续服务',
          text: '点击高亮的「批准上线 v1.1」或下方按钮：原业务库持续在线不受影响，约 10 秒完成查询层切换，3D 舞台将实时浮现紫色智算数据源柱体与东侧 512×H200 GPU 机柜阵列！',
          loadingText: '正在确认 v1.1 候选规则包就绪状态…',
          duration: 0,
          targetSelector: '[data-tour-target="action-evolve-apply"]',
          targetHint: '点击批准热切 v1.1（原业务库继续服务，约 10 秒生效）',
          ctaLabel: '批准上线 v1.1（热切智算本体）',
          agentBanner: {
            status: 'evolved',
            text: '点击高亮「批准上线 v1.1」观察紫色智算数据源柱体与东侧 H200 机柜实时显现',
          },
          async enter({ signal }) {
            drivers.setInsets(interactiveInsets);
            drivers.openDrawerToTab('evolution');
            drivers.setViewWithoutFly('layers');
            drivers.tourCamera({
              layer: 'data',
              marker: '批准后此处长出紫色智算数据源与 H200 机柜',
            });
            await drivers.ensureV11CandidateReady(signal);
          },
          autoAction: (ctx) => drivers.executeEvolveApplyV11(ctx),
          postActionHoldMs: 4800,
        },
        {
          id: 'rdma-act',
          badge: '新算力纳管闭环 · 互动',
          flywheelStage: 'act',
          title: '新算力集群立刻纳入 AI 零丢包护航闭环',
          text: '已切至右侧「业务洞察」：点击高亮的「[新业务] 智算 RDMA GPU 训练切片保障状态」，实跑跨智算库与原有光网的实时联合查询，验证 512×H200 零丢包护航闭环。',
          loadingText: '正在刷新 v1.1 解锁的智算联合查询列表…',
          duration: 0,
          targetSelector: '[data-tour-target="preset-v11-rdma-gpu-slices"]',
          targetHint: '点击实跑 512×H200 与光纤拓扑的跨库零丢包联查',
          ctaLabel: '实跑 512×H200 零丢包跨库联查',
          agentBanner: {
            status: 'info',
            text: '点击高亮新业务查询按钮，在 3D 分层舞台实时展示智算 GPU 与光纤拓扑融合流向',
          },
          async enter({ signal }) {
            drivers.setInsets(interactiveInsets);
            drivers.openDrawerToTab('vkg');
            drivers.setViewWithoutFly('layers');
            drivers.tourCamera({ layer: 'overview' });
            await drivers.refreshOverview({ signal });
            await drivers.refreshSideChannels({ signal });
          },
          autoAction: (ctx) => drivers.executeQueryRdma(ctx),
        },
      ],
    },

    // =========================================================================
    // 剧本 3（安全兜底）：为什么敢把变更权限交给 AI（红线专题）(4 步)
    // =========================================================================
    {
      id: 'ai-safety-guardrails',
      label: 'AI 安全红线专题',
      tag: '安全兜底',
      summary:
        '直击管理层最关心的安全问题：双红线实测拦截单点中断与 101.8% 过载切流，并验证全程可撤回。',
      steps: [
        {
          id: 'guard-single-point',
          badge: '红线 1 · 防单点中断 · 互动',
          flywheelStage: 'guard',
          title: '红线 1：严禁切掉核心业务的最后一条活路',
          text: '如果 AI 盲目直接隔离故障链路，核心支付网关将瞬间断网。点击高亮的「试探违规直接断链」，验证系统在数据库事务提交前当场拦截并回滚，业务零中断。',
          loadingText: '正在复位演练现场并注入故障风暴以便实测红线 1…',
          duration: 0,
          targetSelector: '[data-tour-target="action-danger-isolate"]',
          targetHint: '点击试探直接断链，验证防单点中断红线拦截',
          ctaLabel: '实测红线 1：试探违规直接断链',
          agentBanner: {
            status: 'info',
            text: '已准备故障现场：点击高亮「试探违规直接断链」实测单点中断红线拦截回滚',
          },
          async enter({ signal }) {
            drivers.setInsets(interactiveInsets);
            drivers.openDrawerToTab('kinetic');
            drivers.setViewWithoutFly('physical');
            drivers.tourCamera({
              focus: { ...faultFocus, distance: 350 },
              marker: '红线 1：拦截核心支付单点中断风险',
            });
            await drivers.resetToV10AndInjectFault('tour-guard@netops', signal);
          },
          autoAction: (ctx) => drivers.executeDangerIsolate(ctx),
        },
        {
          id: 'guard-overload',
          badge: '红线 2 · 防过载雪崩 · 互动',
          flywheelStage: 'guard',
          title: '红线 2：拦截盲目切流至过载备链（101.8% 爆仓）',
          text: '即便 AI 想到先切流，若错选已达 58.6% 的高负载备链 LNK-SP2-LF2，切流后预计飙升至 101.8% 引发雪崩。点击高亮按钮实测 >85% 容量红线精准拦停！',
          loadingText: '正在核对故障现场并高亮过载切流试探按钮…',
          duration: 0,
          targetSelector: '[data-tour-target="action-danger-reroute"]',
          targetHint: '点击试探切往 58.6% 高载备链，验证 >85% 容量红线拦截',
          ctaLabel: '实测红线 2：试探违规过载切流 (101.8%)',
          agentBanner: {
            status: 'info',
            text: '点击高亮「试探违规过载切流」：实测预计负载 101.8% 触发容量红线并回滚事务',
          },
          async enter({ signal }) {
            drivers.setInsets(interactiveInsets);
            drivers.openDrawerToTab('kinetic');
            drivers.setViewWithoutFly('physical');
            drivers.tourCamera({
              focus: { ...faultFocus, distance: 420 },
              marker: '红线 2：拦截 101.8% 过载切流',
            });
            await drivers.ensureFaultReady(signal);
          },
          autoAction: (ctx) => drivers.executeDangerReroute(ctx),
        },
        {
          id: 'guard-heal',
          badge: '合规自愈 · 互动',
          flywheelStage: 'act',
          title: '只有通过全部红线的合规方案才允许执行',
          text: '对比之下，健康备链 LNK-SP2-LF1 切流后负载仅 61.5%（≤ 85%）。点击高亮的「一键合规三步自愈」，观察红线自动放行、3D 告警红灯瞬间转青绿。',
          loadingText: '正在核对故障现场准备合规三步自愈…',
          duration: 0,
          targetSelector: '[data-tour-target="action-heal-all"]',
          targetHint: '点击合规 1→2→3 自愈，体验违规必拦、合规秒放',
          ctaLabel: '执行合规三步自愈（1→2→3）',
          agentBanner: {
            status: 'info',
            text: '点击高亮按钮体验「违规必拦、合规秒放」的受控 AI 自愈闭环',
          },
          async enter({ signal }) {
            drivers.setInsets(interactiveInsets);
            drivers.openDrawerToTab('kinetic');
            drivers.setViewWithoutFly('physical');
            drivers.tourCamera({
              focus: { ...faultFocus, distance: 380 },
              marker: '安全备链 LNK-SP2-LF1 (61.5%)',
            });
            await drivers.ensureFaultReady(signal);
          },
          autoAction: (ctx) => drivers.executeHealAll(ctx),
        },
        {
          id: 'guard-undo',
          badge: '一键撤回 · 互动',
          flywheelStage: 'evolve',
          title: '每步变更均可一键撤回、历史永不篡改',
          text: '已切至右侧「操作追溯」：所有红线拦截与放行记录均带防篡改指纹。点击高亮的「一键撤回」验证秒级回退与 3D 现场同步，彻底打消权限下放顾虑。',
          loadingText: '正在同步最新 PROV-O 操作追溯记录…',
          duration: 0,
          targetSelector: '[data-tour-target="action-undo-latest"]',
          targetHint: '点击一键撤回最新自愈操作，验证金融级可逆审计',
          ctaLabel: '一键撤回最新自愈操作',
          agentBanner: {
            status: 'evolved',
            text: '支持随时一键撤回已执行操作，撤回动作同样作为新记录留痕，满足金融级合规审计',
          },
          async enter({ signal }) {
            drivers.setInsets(interactiveInsets);
            drivers.openDrawerToTab('audit');
            drivers.setViewWithoutFly('physical');
            drivers.tourCamera({
              focus: { ...faultFocus, distance: 400 },
              marker: '点击右侧一键撤回验证可逆留痕',
            });
            await drivers.refreshSideChannels({ signal });
          },
          autoAction: (ctx) => drivers.executeUndoLatest(ctx),
        },
      ],
    },

    // =========================================================================
    // 剧本 4（商业价值）：零搬家全局指挥（四层直观解构）(5 步)
    // =========================================================================
    {
      id: 'zero-copy-layers',
      label: '零搬家四层解构',
      tag: '商业价值',
      summary:
        '用纯大白话拆解四层架构，看懂为什么无需漫长 ETL 数仓建设即可实现跨系统全局智能指挥。',
      steps: [
        {
          id: 'val-overview',
          badge: '全局价值',
          flywheelStage: 'reason',
          title: '为什么不需要再花半年建“大一统数据中台”？',
          text: '传统方案要把资产、监控、工单全量拷贝进新库，项目周期长、数据永远延迟。动态本体直接在原有数据库上方叠加一层语义大脑，提问即直连现网数据。',
          loadingText: '正在展开四层全局指挥架构并触发实时跨库演示…',
          duration: 8,
          async enter({ signal }) {
            drivers.setInsets(autoInsets);
            drivers.setViewWithoutFly('layers');
            drivers.tourCamera({ layer: 'overview' });
            const res = await drivers.runPresetQuery('alarm-storm-root-cause', signal);
            if (!res || res.row_count === 0) {
              await drivers.runPresetQuery('tier1-sla-blast-radius', signal);
            }
            return {
              agentBanner: {
                status: 'info',
                text: '零搬家、零拷贝、实时鲜活：从下到上四层各司其职，1 分钟看懂核心架构价值',
              },
            };
          },
        },
        {
          id: 'val-data',
          badge: '第 1 层 · 原有系统',
          flywheelStage: 'sense',
          title: '第 1 层：原有运维系统原地不动，保护历史投资',
          text: '前排每座发光柱体代表企业已有的一套数据库（资产库、监控库、工单库）。既不需要改造老系统，也不需要复制数据，只读直连确保绝对安全。',
          duration: 8,
          enter() {
            drivers.setInsets(autoInsets);
            drivers.setViewWithoutFly('layers');
            drivers.tourCamera({
              layer: 'data',
              marker: '原有运维系统 · 数据不搬家',
            });
          },
        },
        {
          id: 'val-mapping',
          badge: '第 2 层 · 语义翻译',
          flywheelStage: 'reason',
          title: '第 2 层：跨系统实时翻译，消灭“口径不一致”',
          text: '不同系统的表名、字段名五花八门。语义翻译层充当“同声传译”，每次提问自动把业务语言翻译为各库精准语句，并把同一台设备与光路精准对齐。',
          duration: 8,
          enter() {
            drivers.setInsets(autoInsets);
            drivers.setViewWithoutFly('layers');
            drivers.tourCamera({
              layer: 'mapping',
              marker: '跨系统实时语义翻译',
            });
          },
        },
        {
          id: 'val-graph',
          badge: '第 3 层 · 业务一张图',
          flywheelStage: 'act',
          title: '第 3 层：按需拼出“虚拟业务一张图”',
          text: '带双色/三色外环的节点代表跨多套系统实时拼合出的完整画像：一条光路同时关联了设备拓扑、光衰告警、疑似变更与受影响支付业务，粒子回流清晰呈现数据去向。',
          duration: 9,
          enter() {
            drivers.setInsets(autoInsets);
            drivers.setViewWithoutFly('layers');
            drivers.tourCamera({
              layer: 'graph',
              marker: '告警、变更与业务一张图融合',
            });
          },
        },
        {
          id: 'val-ontology',
          badge: '第 4 层 · 规则大脑 · 互动',
          flywheelStage: 'evolve',
          title: '第 4 层：统一业务规则大脑，一键跨库实测联动',
          text: '顶层定义了清晰的业务概念、上下级关系与安全红线。点击右侧高亮的「故障光路波及了哪些核心业务？」，亲眼看四层粒子从规则大脑一路穿透到原库并实时回流！',
          duration: 0,
          targetSelector: '[data-tour-target="preset-tier1-sla-blast-radius"]',
          targetHint: '点击实跑跨库业务影响面联查，观看四层粒子联动',
          ctaLabel: '实跑跨库业务影响面联查',
          agentBanner: {
            status: 'evolved',
            text: '点击高亮业务提问按钮，零搬家实时跨库返回核心业务 SLA 影响面',
          },
          enter() {
            drivers.setInsets(interactiveInsets);
            drivers.openDrawerToTab('vkg');
            drivers.setViewWithoutFly('layers');
            drivers.tourCamera({
              layer: 'ontology',
              marker: '业务规则与安全红线大脑',
            });
          },
          autoAction: (ctx) => drivers.executeQuerySlaBlast(ctx),
        },
      ],
    },
  ];
}

