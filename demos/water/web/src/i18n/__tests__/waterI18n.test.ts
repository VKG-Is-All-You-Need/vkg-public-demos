import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTourController } from 'vkg-3d-layers/vkgTour';
import type { VkgInfoTarget, VkgTourStepRuntimePatch } from 'vkg-3d-layers/vkgTypes';
import { checkDictionaryParity, findUntranslatedCjkInEn, type Locale } from 'vkg-i18n';
import {
  normalizeActionResponse,
  normalizeShaclReport,
  wrapWithNormalization,
  type DemoApiClient,
} from '../../api';
import { BrowserDemoClient } from '../../engine/browserDemoClient';
import type { ActionResponse, SelectedEntity, Snapshot } from '../../types';
import {
  WATER_TOUR_MARKERS,
  type WaterTourHooks,
  buildWaterLayerConfig,
  buildWaterQueryOverlay,
  buildWaterQueryOverlayLabelMaps,
  buildWaterSelectionChain,
  buildWaterTourScenarios,
  describeVkgInfoTarget,
  getWaterTourCameraMarker,
} from '../../vkgAdapter';
import { WATER_DICT, tWater } from '../dict';
import {
  CREW_I18N_EN,
  DRAIN_I18N_EN,
  FACILITY_I18N_EN,
  NODE_I18N_EN,
  PIPE_I18N_EN,
  PUMP_I18N_EN,
  VALVE_I18N_EN,
  ZONE_I18N_EN,
  formatActionReceiptMessage,
  formatActionTypeLabel,
  formatCrewName,
  formatCrewSpecialty,
  formatDrainName,
  formatEntityNameFromShacl,
  formatFacilityName,
  formatFacilityType,
  formatNodeName,
  formatNodeType,
  formatPipeClass,
  formatPipeMaterial,
  formatPipeName,
  formatPresetSubtitle,
  formatPresetTitle,
  formatProvSummary,
  formatPumpName,
  formatQueryCellValue,
  formatRuntimeError,
  formatShaclViolationMessage,
  formatStatusLabel,
  formatSwitchDuration,
  formatValveName,
  formatValveRole,
  formatValveTeam,
  formatZoneName,
} from '../domain';

const CJK_RE = /[\u4e00-\u9fff]/;

function collectStrings(
  value: unknown,
  prefix = '',
  out: Array<{ path: string; text: string }> = [],
): Array<{ path: string; text: string }> {
  if (typeof value === 'string') {
    out.push({ path: prefix, text: value });
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => collectStrings(item, `${prefix}[${idx}]`, out));
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'enter' || k === 'autoAction' || k === 'projectForLocale') continue;
      collectStrings(v, prefix ? `${prefix}.${k}` : k, out);
    }
  }
  return out;
}

describe('demos/water i18n dictionary and static English parity', () => {
  it('keeps complete key & placeholder parity between zh and en without leaked CJK in en', () => {
    const report = checkDictionaryParity(WATER_DICT);
    expect(report.missingInEn).toEqual([]);
    expect(report.missingInZh).toEqual([]);
    expect(report.placeholderMismatches).toEqual([]);
    expect(report.emptyEntries).toEqual([]);
    expect(report.ok).toBe(true);

    const leaks = findUntranslatedCjkInEn(WATER_DICT.en, ['common.toggleLabel']);
    expect(leaks).toEqual([]);

    // Preserve Playwright verification script (scripts/verify-browser.mjs) Chinese UI anchors
    expect(WATER_DICT.zh['drawer.tabQuery']).toBe('业务洞察');
    expect(WATER_DICT.zh['drawer.tabKinetic']).toBe('AI 处置与红线');
    expect(WATER_DICT.zh['drawer.tabAudit']).toBe('操作追溯');
    expect(WATER_DICT.zh['topbar.drawerExpand']).toContain('展开工作台');
    expect(WATER_DICT.zh['kinetic.tagBlocked']).toBe('红线拦截 · 已回滚');
    expect(WATER_DICT.zh['kinetic.tagAccepted']).toBe('合规放行 · 已生效');

    expect(tWater('zh', 'toast.v11Applied', { duration: '240 ms', count: 6 })).toContain('240 ms');
    expect(tWater('en', 'toast.v11Applied', { duration: '240 ms', count: 6 })).not.toMatch(CJK_RE);
  });

  it('has complete English domain lookup maps and formatters with zero CJK leaks', () => {
    const enMaps = {
      ZONE_I18N_EN,
      NODE_I18N_EN,
      PIPE_I18N_EN,
      VALVE_I18N_EN,
      PUMP_I18N_EN,
      FACILITY_I18N_EN,
      CREW_I18N_EN,
      DRAIN_I18N_EN,
    };
    const cjkInMaps = collectStrings(enMaps).filter((entry) => CJK_RE.test(entry.text));
    expect(cjkInMaps).toEqual([]);

    expect(formatZoneName('ZONE-CENTER', '城中核心医疗商业片区', 'en')).toBe(
      'Central Hospital & CBD Zone',
    );
    expect(formatNodeName({ node_id: 'N-10', name: '水厂出流总节点 N10' }, 'en')).toBe(
      'Plant Outlet Junction J10',
    );
    expect(formatPipeName({ pipe_id: 'P-21', name: '中环核心配水主干 P21' }, 'en')).toBe(
      'Central Ring Core Trunk P21',
    );
    expect(formatPipeMaterial('球墨铸铁 DN300', 'en')).toBe('Ductile Iron DN300');
    expect(formatValveName({ valve_id: 'V-ISO-21A', name: '中环主干西侧隔离阀 V21A' }, 'en')).not.toMatch(CJK_RE);
    expect(formatValveTeam('城中阀门精控班', 'en')).toBe('Central Precision Valve Team');
    expect(formatPumpName({ pump_id: 'PUMP-9', name: '西郊主加压泵站 PUMP-9' }, 'en')).not.toMatch(CJK_RE);
    expect(formatFacilityName({ facility_id: 'FAC-HOSP-01', name: '市中心三甲医院' }, 'en')).toBe(
      'Central General Hospital (Tier-1)',
    );
    expect(formatCrewName({ crew_id: 'CREW-01', name: '城中突击抢修一队' }, 'en')).not.toMatch(CJK_RE);
    expect(formatCrewSpecialty({ crew_id: 'CREW-01', specialty: 'DN300+主干爆管抢修' }, 'en')).not.toMatch(CJK_RE);
    expect(formatDrainName({ drain_id: 'DRAIN-01', name: '中环医院北侧雨水井 #01' }, 'en')).not.toMatch(CJK_RE);

    expect(formatFacilityType('hospital', 'en')).toBe('Hospital');
    expect(formatValveRole('trunk_main', 'en')).toBe('Trunk Main');
    expect(formatPipeClass('trunk', 'en')).toBe('Trunk Main');
    expect(formatNodeType('tank', 'en')).toBe('Elevated Tank');
    expect(formatStatusLabel('FLOOD_ALERT', 'en')).toBe('FLOOD_ALERT');
    expect(formatActionTypeLabel('emergency_bundle', 'en')).not.toMatch(CJK_RE);
    expect(formatPresetTitle('leak_affected_facilities', 'fallback', 'en')).not.toMatch(CJK_RE);
    expect(formatPresetSubtitle('stormwater_v11_coupled', 'fallback', 'en')).not.toMatch(CJK_RE);
    expect(formatSwitchDuration(0.35, 'en')).toBe('350 ms');
    expect(formatSwitchDuration(2.4, 'en')).toBe('2.4 s');

    expect(formatQueryCellValue('facilityName', '市中心三甲医院', 'en')).toBe(
      FACILITY_I18N_EN['FAC-HOSP-01'],
    );
    expect(formatQueryCellValue('valveName', '中环主干西侧隔离阀 V21A', 'en')).toBe(
      VALVE_I18N_EN['V-ISO-21A'],
    );
    expect(formatQueryCellValue('crewName', '城中突击抢修一队', 'en')).toBe(
      CREW_I18N_EN['CREW-01'].name,
    );
    expect(formatQueryCellValue('crewTeam', '城中阀门精控班', 'en')).toBe(
      'Central Precision Valve Team',
    );
    expect(formatQueryCellValue('zoneName', '城中核心医疗商业片区', 'en')).toBe(
      ZONE_I18N_EN['ZONE-CENTER'],
    );
    expect(formatQueryCellValue('pipeName', '中环核心配水主干 P21', 'en')).toBe(
      PIPE_I18N_EN['P-21'],
    );
    expect(formatQueryCellValue('drainName', '中环医院北侧雨水井 #01', 'en')).toBe(
      DRAIN_I18N_EN['DRAIN-01'],
    );
    expect(formatQueryCellValue('drainStatus', 'FLOOD_ALERT', 'en')).toBe('FLOOD_ALERT');
    expect(formatRuntimeError('当前为纯前端静态模式', 'en')).not.toMatch(CJK_RE);

    for (const stepId of Object.keys(WATER_TOUR_MARKERS)) {
      const enMarker = getWaterTourCameraMarker(stepId, 'en');
      expect(enMarker).toBeTruthy();
      expect(enMarker!).not.toMatch(CJK_RE);
    }
  });
});

describe('demos/water runtime normalization, immutable PROV-O hash chain & 3D adapter', () => {
  let rawClient: BrowserDemoClient;
  let client: DemoApiClient;

  beforeAll(async () => {
    rawClient = new BrowserDemoClient({ initialBurst: true });
    client = wrapWithNormalization(rawClient);
    await client.snapshot();
  }, 60_000);

  afterAll(async () => {
    await rawClient.close();
  });

  it('normalizes legacy HTTP action receipts & SHACL reports identically to browser WASM receipts', async () => {
    const legacyHttpResponse: ActionResponse = {
      accepted: false,
      rolled_back_tx: true,
      op_id: null,
      action_type: 'close_valves',
      shacl_report: {
        conforms: false,
        violations: [
          {
            focus_node: 'water:FAC-HOSP-01',
            entity_id: 'FAC-HOSP-01',
            entity_name: '市中心三甲医院',
            result_path: 'simulatedPressureM',
            value: 0.66,
            severity: 'sh:Violation',
            message: '原始后端中文消息：医院跌破 15m 红线',
            source_shape: 'CriticalFacilityPressureShape',
          },
        ],
        summary_text: 'SHACL 校验未通过',
        graph_triples: 64,
        shapes_file: 'semantic/v1.0/shapes.ttl',
        active_version: 'v1.0',
      },
      simulated_leak_flow_lps: 0.0,
      simulated_min_junction_pressure_m: 0.66,
      critical_facilities: [
        {
          facility_id: 'FAC-HOSP-01',
          name: '市中心三甲医院',
          facility_type: 'hospital',
          served_by_node_id: 'J-12',
          simulated_pressure_m: 0.66,
          min_pressure_m: 15.0,
          compliant: false,
        },
      ],
      message: '原始后端中文消息：已回滚',
    };

    const normalizedHttp = normalizeActionResponse(legacyHttpResponse, 'http');
    expect(normalizedHttp.receipt_code).toBe('close_valves.REJECTED_SHACL');
    expect(normalizedHttp.shacl_report.violations[0].rule_code).toBe(
      'CriticalFacilityMinPressureProp.simulatedPressureM',
    );
    expect(formatActionReceiptMessage(normalizedHttp, 'en', 'http')).not.toMatch(CJK_RE);
    expect(formatActionReceiptMessage(normalizedHttp, 'zh', 'http')).toContain('回滚');
    expect(
      formatShaclViolationMessage(normalizedHttp.shacl_report.violations[0], 'en'),
    ).not.toMatch(CJK_RE);
    expect(
      formatEntityNameFromShacl(normalizedHttp.shacl_report.violations[0], 'en'),
    ).toBe('Central General Hospital (Tier-1)');

    const normalizedReport = normalizeShaclReport({
      conforms: false,
      violations: [
        {
          focus_node: 'water:PUMP-9',
          entity_id: 'PUMP-9',
          entity_name: 'PUMP-9',
          result_path: 'water:speedMultiplier',
          value: 1.5,
          severity: 'sh:Violation',
          message: 'Pump speed too high',
          source_shape: 'https://vkg.city/water#PumpMaxSpeedProp',
        },
      ],
      summary_text: 'rejected',
      graph_triples: 12,
      shapes_file: 'shapes.ttl',
      active_version: 'v1.0',
    });
    expect(normalizedReport.violations[0].rule_code).toBe('PumpMaxSpeedProp.speedMultiplier');
    expect(formatShaclViolationMessage(normalizedReport.violations[0], 'en')).toContain('1.35x');

    // Run live reckless close + safe bundle + rollback + v1.1 hot evolution & verify PROV-O immutability
    const liveReckless = await client.closeValves(['V-TRUNK-111', 'V-TRUNK-112'], 'CLOSED');
    expect(liveReckless.accepted).toBe(false);
    expect(liveReckless.receipt_code).toBe('close_valves.REJECTED_SHACL');
    expect(liveReckless.shacl_report.violations[0]?.rule_code).toBe(
      'CriticalFacilityMinPressureProp.simulatedPressureM',
    );
    expect(formatActionReceiptMessage(liveReckless, 'en', 'browser')).not.toMatch(CJK_RE);

    const liveSafe = await client.emergencyBundle({
      valve_ids: ['V-ISO-21A', 'V-ISO-21B'],
      valve_target_status: 'CLOSED',
      pump_id: 'PUMP-9',
      pump_speed_multiplier: 1.15,
      crew_id: 'CREW-01',
      work_order_summary: 'Isolate P-21',
    });
    expect(liveSafe.accepted).toBe(true);
    expect(liveSafe.receipt_code).toBe('emergency_bundle.ACCEPTED');
    expect(formatActionReceiptMessage(liveSafe, 'en', 'browser')).not.toMatch(CJK_RE);

    await client.rollbackOp(liveSafe.op_id!);
    await client.evolutionProvision();
    await client.evolutionDiscover();
    await client.evolutionValidateApprove();
    await client.evolutionApply('v1.1');

    const v11Snap = await client.snapshot();
    const auditBeforeReadOnlyProj = await client.auditOperations();
    expect(auditBeforeReadOnlyProj.chain.valid).toBe(true);
    expect(auditBeforeReadOnlyProj.operations.length).toBeGreaterThanOrEqual(4);

    const snapshotClone = JSON.parse(JSON.stringify(auditBeforeReadOnlyProj.operations));
    for (const op of auditBeforeReadOnlyProj.operations) {
      const zhSummary = formatProvSummary(op, 'zh', v11Snap);
      const enSummary = formatProvSummary(op, 'en', v11Snap);
      expect(zhSummary.length).toBeGreaterThan(0);
      expect(enSummary.length).toBeGreaterThan(0);
      expect(enSummary).not.toMatch(CJK_RE);
    }

    // Read-only PROV-O projection must NEVER mutate any entry or invalidate the SHA-256 chain
    expect(auditBeforeReadOnlyProj.operations).toEqual(snapshotClone);
    const reAudit = await client.auditOperations();
    expect(reAudit.chain.valid).toBe(true);
    expect(reAudit.chain.head_hash).toBe(auditBeforeReadOnlyProj.chain.head_hash);

    // Check 3D VKG layer config, info cards, query overlays & selection chains in v1.1 English
    const layerConfigEn = buildWaterLayerConfig(v11Snap, 'night', 'layers', 'en');
    const cjkInLayers = collectStrings(layerConfigEn).filter((e) => CJK_RE.test(e.text));
    expect(cjkInLayers).toEqual([]);

    const queryIds = [
      'leak_affected_facilities',
      'nearby_isolation_valves',
      'nearest_idle_crew',
      'low_pressure_zone_overlay',
      'stormwater_v11_coupled',
    ];
    for (const qid of queryIds) {
      const qRes = await client.executeQuery(qid);
      const overlay = buildWaterQueryOverlay(qRes, v11Snap, 'en');
      const maps = buildWaterQueryOverlayLabelMaps(overlay);
      const cjkInOverlay = collectStrings({ overlay, maps }).filter((e) => CJK_RE.test(e.text));
      expect(cjkInOverlay).toEqual([]);
      for (const row of qRes.rows) {
        for (const col of qRes.columns) {
          const formatted = formatQueryCellValue(col, row[col], 'en', v11Snap);
          expect(formatted).not.toMatch(CJK_RE);
        }
      }
    }

    const sampleEntities: SelectedEntity[] = [
      { kind: 'facility', data: v11Snap.facilities[0] },
      { kind: 'valve', data: v11Snap.valves[0] },
      { kind: 'pipe', data: v11Snap.pipes[0] },
      { kind: 'node', data: v11Snap.nodes[0] },
      { kind: 'crew', data: v11Snap.crews[0] },
      { kind: 'drain', data: v11Snap.drains[0] },
      { kind: 'leak', data: v11Snap.leaks[0] },
    ];
    for (const sel of sampleEntities) {
      const chain = buildWaterSelectionChain(sel, v11Snap, 'en');
      expect(collectStrings(chain).filter((e) => CJK_RE.test(e.text))).toEqual([]);
    }

    const infoTargets: VkgInfoTarget[] = [
      { type: 'layer', id: 'ontology' },
      { type: 'layer', id: 'graph' },
      { type: 'layer', id: 'mapping' },
      { type: 'layer', id: 'data' },
      { type: 'source', id: 'gis' },
      { type: 'source', id: 'hydraulic' },
      { type: 'source', id: 'ops' },
      { type: 'source', id: 'hydro' },
      { type: 'class', id: ':WaterAsset', name: ':WaterAsset' },
      { type: 'class', id: ':GeoFeature', name: ':GeoFeature' },
      { type: 'class', id: ':PipeSegment', name: ':PipeSegment' },
      { type: 'class', id: ':Valve', name: ':Valve' },
      { type: 'class', id: ':Junction', name: ':Junction' },
      { type: 'class', id: ':LeakEvent', name: ':LeakEvent' },
      { type: 'class', id: ':SensitiveFacility', name: ':SensitiveFacility' },
      { type: 'class', id: ':RepairCrew', name: ':RepairCrew' },
      { type: 'class', id: ':StormwaterDrain', name: ':StormwaterDrain' },
    ];
    for (const tgt of infoTargets) {
      const details = describeVkgInfoTarget(tgt, v11Snap, 'en');
      expect(collectStrings(details).filter((e) => CJK_RE.test(e.text))).toEqual([]);
    }
  }, 60_000);
});

describe('demos/water mid-tour live locale switching preservation', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('updates both static tour step copy and dynamic projectForLocale metrics on zh <-> en without re-firing enter or autoAction', async () => {
    vi.useFakeTimers();

    const baseSnap = {
      semantic_version: 'v1.0',
      query_mode_label: 'browser',
      world: { width_m: 1200, height_m: 1060, critical_min_pressure_m: 15.0 },
      kpis: {
        min_critical_pressure_m: 18.4,
        critical_compliant: true,
        active_leak_count: 1,
        total_leak_flow_lps: 217.2,
        closed_valves_count: 0,
        dispatched_crews_count: 0,
        pump_speed_multiplier: 1.0,
        stormwater_drain_count: 0,
        prov_chain_valid: true,
        prov_chain_length: 3,
      },
      nodes: [],
      pipes: [],
      valves: [],
      pumps: [],
      facilities: [
        {
          facility_id: 'FAC-HOSP-01',
          name: '市中心三甲医院',
          facility_type: 'hospital',
          is_critical: true,
          min_pressure_m: 15.0,
          height_m: 38,
          population: 2800,
          served_by_node_id: 'J-12',
          zone_id: 'ZONE-CORE',
          city_x: 530,
          city_y: 520,
          lon: 120.15,
          lat: 30.25,
          width_m: 44,
          depth_m: 36,
          pressure_m: 18.4,
          pressure_drop_m: 38.2,
          alert_level: 'LOW_PRESSURE',
        },
      ],
      leaks: [
        {
          leak_id: 'LEAK-21',
          pipe_id: 'P-21',
          city_x: 660,
          city_y: 460,
          lon: 120.15,
          lat: 30.25,
          leak_flow_lps: 217.2,
          pressure_drop_m: 38.2,
          status: 'ACTIVE',
        },
      ],
      crews: [],
      work_orders: [],
      drains: [],
    } as unknown as Snapshot;

    let currentLocale: Locale = 'zh';
    const demoReset = vi.fn(async () => ({
      ok: true,
      previous_version: 'v1.0',
      active_version: 'v1.0',
      switched_version: false,
      ontop_probe: {
        ready: true,
        version: 'v1.0',
        sample_bindings: 4,
        postgis_functions: ['ST_DistanceSphere'],
      },
      audit_chain: { valid: true, length: 2, broken_at: null, head_hash: null },
      snapshot: baseSnap,
      latency_ms: 8.5,
    }));
    const injectBurst = vi.fn(async () => ({
      leak_flow_lps: 217.2,
      pressure_drop_m: 38.2,
      min_junction_pressure_m: 18.4,
    }));
    const syncSnapshot = vi.fn(async () => baseSnap);
    const refreshAll = vi.fn(async () => baseSnap);
    const runRecklessCloseAction = vi.fn(async (): Promise<VkgTourStepRuntimePatch> => {
      const project = (loc: Locale): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => ({
        agentBanner: {
          status: 'blocked',
          text:
            loc === 'en'
              ? 'SHACL Hard Block: Crash to 0.66 mH₂O rolled back (0 writes)!'
              : '红线硬拦截：跌至 0.66 mH₂O 已回滚零改库！',
        },
        metrics: [
          {
            label: loc === 'en' ? 'Forecast Hospital Pressure' : '医院预演水压',
            value: '0.66 mH₂O (<15m)',
            tone: 'danger',
          },
          {
            label: loc === 'en' ? 'Production Mutations' : '生产库修改',
            value: loc === 'en' ? '0 rows (Rolled back)' : '0 行（严格回滚）',
            tone: 'ok',
          },
        ],
      });
      return { ...project(currentLocale), projectForLocale: project };
    });

    const hooks: WaterTourHooks = {
      getLocale: () => currentLocale,
      getSnapshot: () => baseSnap,
      isV11Approved: () => false,
      setViewNoFly: vi.fn(),
      setInsets: vi.fn(),
      tourCamera: vi.fn(),
      setDrawerState: vi.fn(),
      clearInspector: vi.fn(),
      demoReset,
      injectBurst,
      syncSnapshot,
      refreshAll,
      executePresetQuery: vi.fn(async () => ({
        query_id: 'leak_affected_facilities',
        title: 't',
        subtitle: 's',
        schemas_touched: ['gis', 'hydraulic'],
        spatial_focus: null,
        semantic_version: 'v1.0',
        query_mode: 'browser',
        sparql: 'SELECT * WHERE {}',
        rewritten_sql: 'SELECT 1',
        postgis_functions: ['ST_DistanceSphere'],
        columns: ['facilityId'],
        rows: [{ facilityId: 'FAC-HOSP-01', isCritical: true }],
        row_count: 5,
        latency_ms: 4.5,
      })),
      prepareV11Candidate: vi.fn(async () => ({
        rowsSeeded: 6,
        discoveredColumns: 12,
        validatedPassed: true,
      })),
      runRecklessCloseAction,
      runSafeBundleAction: vi.fn(async () => ({})),
      runRollbackLatestAction: vi.fn(async () => ({})),
      runApplyV11Action: vi.fn(async () => ({})),
    };

    const enScenarios = buildWaterTourScenarios(hooks, 'en');
    expect(enScenarios).toHaveLength(4);
    expect(collectStrings(enScenarios).filter((e) => CJK_RE.test(e.text))).toEqual([]);

    const flushPromises = async () => {
      for (let i = 0; i < 8; i += 1) {
        await Promise.resolve();
      }
    };

    const manualCtrl = createTourController({
      storageKey: 'test-water-tour-manual-default',
      locale: 'zh',
      scenarios: buildWaterTourScenarios(hooks, 'zh'),
      listenEscape: false,
    });
    manualCtrl.switchScenario('water-flywheel-loop', 0);
    await flushPromises();
    expect(manualCtrl.getState().autoDemo).toBe(false);
    expect(manualCtrl.getState().timerDurationMs).toBe(0);
    manualCtrl.dispose();
    vi.clearAllMocks();

    const ctrl = createTourController({
      storageKey: 'test-water-tour-i18n',
      locale: 'zh',
      scenarios: buildWaterTourScenarios(hooks, 'zh'),
      initialAutoDemo: true,
      listenEscape: false,
    });

    // 1. Timed step (fw-sense): preserve timer/progress & never re-fire enter() on zh -> en switch
    ctrl.switchScenario('water-flywheel-loop', 0);
    await flushPromises();
    expect(ctrl.getState().status).toBe('ready');
    expect(ctrl.getState().timerDurationMs).toBe(9000);
    expect(demoReset).toHaveBeenCalledTimes(1);
    expect(injectBurst).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(3000);
    currentLocale = 'en';
    ctrl.setLocale('en', buildWaterTourScenarios(hooks, 'en'));
    expect(demoReset).toHaveBeenCalledTimes(1);
    expect(injectBurst).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().index).toBe(0);
    expect(ctrl.getState().timerDurationMs).toBe(9000);
    expect(ctrl.getState().progress).toBeCloseTo(3000 / 9000, 2);
    expect(ctrl.getState().step?.title).not.toMatch(CJK_RE);
    expect(ctrl.getState().runtimeBanner?.text).not.toMatch(CJK_RE);
    for (const m of ctrl.getState().runtimeMetrics ?? []) {
      expect(m.label).not.toMatch(CJK_RE);
      expect(m.value).not.toMatch(CJK_RE);
    }

    // 2. Interactive action step (fw-guard): trigger CTA once, then flip en <-> zh without re-firing autoAction
    currentLocale = 'zh';
    ctrl.setLocale('zh', buildWaterTourScenarios(hooks, 'zh'));
    ctrl.goTo(2);
    await flushPromises();
    expect(ctrl.getState().status).toBe('ready');
    expect(ctrl.getState().step?.id).toBe('fw-guard');

    await ctrl.triggerStepAction();
    expect(runRecklessCloseAction).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().runtimeBanner?.text).toContain('红线硬拦截');

    currentLocale = 'en';
    ctrl.setLocale('en', buildWaterTourScenarios(hooks, 'en'));
    expect(runRecklessCloseAction).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().index).toBe(2);
    expect(ctrl.getState().step?.id).toBe('fw-guard');
    expect(ctrl.getState().step?.title).not.toMatch(CJK_RE);
    expect(ctrl.getState().step?.text).not.toMatch(CJK_RE);
    expect(ctrl.getState().runtimeBanner?.text).toContain('SHACL Hard Block');
    expect(ctrl.getState().runtimeBanner?.text).not.toMatch(CJK_RE);
    for (const m of ctrl.getState().runtimeMetrics ?? []) {
      expect(m.label).not.toMatch(CJK_RE);
      expect(m.value).not.toMatch(CJK_RE);
    }

    currentLocale = 'zh';
    ctrl.setLocale('zh', buildWaterTourScenarios(hooks, 'zh'));
    expect(runRecklessCloseAction).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().runtimeBanner?.text).toContain('红线硬拦截');

    ctrl.dispose();
  });
});
