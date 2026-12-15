import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTourController } from 'vkg-3d-layers/vkgTour';
import type { VkgInfoTarget, VkgTourStepRuntimePatch } from 'vkg-3d-layers/vkgTypes';
import { checkDictionaryParity, findUntranslatedCjkInEn, type Locale } from 'vkg-i18n';
import {
  BrowserDemoClient,
  normalizeKineticActionResult,
  normalizeShaclViolation,
  normalizeVkgQueryResult,
} from '../../api';
import { createFactoryBrowserEngine, type FactoryBrowserEngine } from '../../engine/browserEngine';
import { FACTORY_PRESETS } from '../../engine/compiledQueries';
import type { KineticActionResult, ProvOperation, VkgQueryResult } from '../../types';
import {
  WAREHOUSE_ASSET_ID,
  buildFactoryTourScenarios,
  buildFactoryVkgConfig,
  buildQueryOverlay,
  buildQueryOverlayLabelMaps,
  buildSelectionChain,
  describeVkgInfoTarget,
  getFactoryTourCameraMarker,
  type FactoryTourHooks,
} from '../../vkgAdapter';
import { FACTORY_DICT, tFactory } from '../dict';
import {
  ASSET_NAME_EN,
  COMPONENT_NAME_EN,
  CUSTOMER_NAME_EN,
  LINE_NAME_EN,
  SPARE_PART_NAME_EN,
  TECHNICIAN_NAME_EN,
  formatAuditModeLabel,
  formatDuration,
  formatKineticSummary,
  formatOrderStatus,
  formatPresetMeta,
  formatProvSummary,
  formatQueryCellValue,
  formatQueryModeLabel,
  formatRiskLabel,
  formatRuntimeError,
  formatShaclViolationMessage,
  formatSubmodelElementValue,
} from '../domain';

const CJK_RE = /[\u4e00-\u9fff]/;

const enginesToClose: FactoryBrowserEngine[] = [];

async function makeEngine(): Promise<FactoryBrowserEngine> {
  const engine = createFactoryBrowserEngine({ dataDir: 'memory://' });
  enginesToClose.push(engine);
  await engine.init();
  return engine;
}

afterEach(async () => {
  vi.useRealTimers();
  while (enginesToClose.length > 0) {
    const eng = enginesToClose.pop();
    if (eng) {
      await eng.close();
    }
  }
});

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
      if (
        k === 'enter' ||
        k === 'autoAction' ||
        k === 'projectForLocale' ||
        k === 'sparql' ||
        k === 'sql_text'
      ) {
        continue;
      }
      collectStrings(v, prefix ? `${prefix}.${k}` : k, out);
    }
  }
  return out;
}

function makeStubHooks(
  overrides: Partial<FactoryTourHooks> = {},
): FactoryTourHooks {
  const dummyOverview: FactoryTourHooks['refreshOverview'] extends (
    ...args: never[]
  ) => Promise<infer R>
    ? R
    : never = {
    semantic_version: 'v1.0',
    query_mode_label: 'browser',
    kpis: {
      oee_pct: 91.2,
      min_rul_hours: 14.5,
      avg_health_index: 0.78,
      critical_assets: 1,
      orders_at_risk_count: 1,
      orders_at_risk_ids: ['ORD-2026-8801'],
      zero_stock_parts: 2,
      active_work_orders: 0,
    },
    lines: [],
    assets: [],
    orders: [],
    spare_parts: [],
    technicians: [],
    work_orders: [],
    carbon_meters: [],
    evolution: {
      active_version: 'v1.0',
      source_table: 'aas_ext.energy_carbon_meters',
      source_injected: false,
      v11_generated: false,
      v11_status: 'DRAFT',
      versions: [],
    },
  };

  return {
    setViewSilent: () => {},
    setInsets: () => {},
    flyTour: () => {},
    getPhysicalOverviewPose: () => undefined,
    selectAssetSilent: () => {},
    closeDetailCard: () => {},
    setDrawer: () => {},
    setFlywheelBlocked: () => {},
    demoReset: async () => ({
      ok: true,
      switched_version: false,
      active_version: 'v1.0',
      elapsed_ms: 4,
      ontop_ready: true,
      ontop_detail: 'ready',
      summary: {},
      overview: dummyOverview,
      audit_chain: {
        valid: true,
        checked_count: 1,
        broken_at: null,
        reason: 'ok',
        head_hash: '0'.repeat(64),
      },
    }),
    injectShock: async () => ({}),
    refreshOverview: async () => dummyOverview,
    refreshAudit: async () => ({
      operations: [],
      chain: {
        valid: true,
        checked_count: 1,
        broken_at: null,
        reason: 'ok',
        head_hash: '0'.repeat(64),
      },
    }),
    runPresetQuery: async () => null,
    injectAndDiscoverEsg: async () => ({
      ok: true,
      candidate_version: 'v1.1',
      discovered_table: 'aas_ext.energy_carbon_meters',
      discovered_columns: [
        {
          table_schema: 'aas_ext',
          table_name: 'energy_carbon_meters',
          column_name: 'meter_id',
          data_type: 'text',
          is_nullable: 'NO',
          ordinal_position: 1,
        },
        {
          table_schema: 'aas_ext',
          table_name: 'energy_carbon_meters',
          column_name: 'live_power_kw',
          data_type: 'numeric',
          is_nullable: 'NO',
          ordinal_position: 2,
        },
      ],
      candidate_dir: 'semantic/v1.1',
      hashes: {},
      diffs: {},
    }),
    ensureV11Generated: async () => {},
    executeRecklessStop: async () => ({}),
    executeCompliantClosedLoop: async () => ({}),
    executeRollbackLatest: async () => ({}),
    executeValidateAndApplyV11: async () => ({}),
    ...overrides,
  };
}

describe('demos/factory i18n dictionary and English parity', () => {
  it('maintains 100% key and placeholder parity between zh and en with zero CJK leaks in en', () => {
    const parity = checkDictionaryParity(FACTORY_DICT);
    expect(parity).toEqual({
      ok: true,
      missingInEn: [],
      missingInZh: [],
      placeholderMismatches: [],
      emptyEntries: [],
    });

    const leaks = findUntranslatedCjkInEn(FACTORY_DICT.en, ['common.toggleLabel']);
    expect(leaks).toEqual([]);
    expect(tFactory('zh', 'common.toggleLabel')).toBe('中文 · EN');
    expect(tFactory('en', 'common.toggleLabel')).toBe('EN · 中文');
    expect(tFactory('zh', 'common.portalBackLabel')).toBe('← 全部演示');
    expect(tFactory('en', 'common.portalBackLabel')).toBe('← All Demos');
  });

  it('provides complete English domain maps and formatters without CJK leakage', () => {
    expect(Object.keys(ASSET_NAME_EN)).toHaveLength(6);
    expect(Object.keys(LINE_NAME_EN)).toHaveLength(2);
    expect(Object.keys(COMPONENT_NAME_EN)).toHaveLength(6);
    expect(Object.keys(SPARE_PART_NAME_EN)).toHaveLength(6);
    expect(Object.keys(TECHNICIAN_NAME_EN)).toHaveLength(4);
    expect(Object.keys(CUSTOMER_NAME_EN)).toHaveLength(6);

    const staticDomainStrings = collectStrings({
      ASSET_NAME_EN,
      LINE_NAME_EN,
      COMPONENT_NAME_EN,
      SPARE_PART_NAME_EN,
      TECHNICIAN_NAME_EN,
      CUSTOMER_NAME_EN,
    });
    expect(staticDomainStrings.filter((s) => CJK_RE.test(s.text))).toEqual([]);

    expect(
      formatSubmodelElementValue('CNC-02', 'AssetName', '五轴联动数控加工中心 CNC-02', 'en'),
    ).toBe('5-Axis CNC Machining Center CNC-02');
    expect(
      formatSubmodelElementValue('CNC-02', 'AssetName', '五轴联动数控加工中心 CNC-02', 'zh'),
    ).toBe('五轴联动数控加工中心 CNC-02');

    for (const risk of ['HEALTHY', 'WARNING', 'CRITICAL', 'MITIGATED']) {
      expect(formatRiskLabel(risk, 'RUNNING', 'en')).not.toMatch(CJK_RE);
      expect(formatRiskLabel(risk, 'RUNNING', 'zh').length).toBeGreaterThan(0);
    }
    expect(formatRiskLabel('WARNING', 'MAINTENANCE_SCHEDULED', 'en')).not.toMatch(CJK_RE);

    for (const status of ['IN_PROGRESS', 'SCHEDULED', 'REROUTED_ACTIVE']) {
      expect(formatOrderStatus(status, 'en')).not.toMatch(CJK_RE);
    }

    for (const preset of FACTORY_PRESETS) {
      const enMeta = formatPresetMeta(preset, 'en');
      expect(collectStrings(enMeta).filter((s) => CJK_RE.test(s.text))).toEqual([]);
      const zhMeta = formatPresetMeta(preset, 'zh');
      expect(zhMeta.title.length).toBeGreaterThan(0);
    }

    expect(formatQueryModeLabel('browser', 'en')).not.toMatch(CJK_RE);
    expect(formatQueryModeLabel('http', 'en')).not.toMatch(CJK_RE);
    expect(formatAuditModeLabel('browser', 'en')).not.toMatch(CJK_RE);
    expect(formatAuditModeLabel('http', 'en')).not.toMatch(CJK_RE);
    expect(formatDuration(1.4, 'en')).toBe('1.4s');
    expect(formatDuration(1.4, 'zh')).toBe('1.4 秒');

    for (const rawErr of [
      '行版本冲突：已有更新的操作修改了记录，请按倒序先撤回后续依赖操作。',
      '纯前端零后端静态模式仅支持预置 SPARQL 查询，自由编辑自定义 SPARQL 仅限 HTTP 后端模式',
      '当前本体为 v1.0，请先在动态扩展切换 v1.1',
      'v1.1 双门禁安全体检未通过',
      '未发现新表 aas_ext.energy_carbon_meters，请先接入碳排电表数据源。',
    ]) {
      const translated = formatRuntimeError(rawErr, 'en');
      expect(translated).not.toMatch(CJK_RE);
    }
  });
});

describe('demos/factory VKG adapter, tour scenarios & live query localization', () => {
  it('produces CJK-free English VKG configs, overlays, info targets, cells, and all 4 tour scenarios', async () => {
    const engine = await makeEngine();
    const ov10 = await engine.overview();

    const cfgV10En = buildFactoryVkgConfig('v1.0', 'night', 'layers', 'en');
    const cfgV10Zh = buildFactoryVkgConfig('v1.0', 'night', 'layers', 'zh');
    expect(cfgV10En.layerLabels?.ontology?.title).not.toBe(cfgV10Zh.layerLabels?.ontology?.title);
    expect(collectStrings(cfgV10En).filter((s) => CJK_RE.test(s.text))).toEqual([]);

    // Verify all 5 presets (Q1-Q4 under v1.0, Q5 under v1.1) serialize cleanly to EN overlays & table cells
    const presetsV10 = await engine.vkgPresets();
    for (const preset of presetsV10.presets.filter((p) => p.requires_version !== 'v1.1')) {
      const res = await engine.runVkgQuery(preset.sparql);
      for (const row of res.rows) {
        for (const [col, val] of Object.entries(row)) {
          const enCell = formatQueryCellValue(col, val, 'en');
          expect(enCell, `${preset.id}.${col}`).not.toMatch(CJK_RE);
        }
      }
      const overlayEn = buildQueryOverlay(
        res,
        ov10.assets,
        ov10.orders,
        ov10.spare_parts,
        'v1.0',
        'en',
      );
      expect(collectStrings(overlayEn).filter((s) => CJK_RE.test(s.text))).toEqual([]);
      const labelMapsEn = buildQueryOverlayLabelMaps(overlayEn);
      expect(collectStrings(labelMapsEn).filter((s) => CJK_RE.test(s.text))).toEqual([]);
    }

    // Evolve to v1.1 and verify v1.1 layer config + Q5 overlay
    await engine.injectCarbonSource();
    await engine.discoverV11();
    await engine.validateV11();
    await engine.applyEvolution('v1.1');
    const ov11 = await engine.overview();

    const cfgV11En = buildFactoryVkgConfig('v1.1', 'night', 'layers', 'en');
    expect(cfgV11En.sources.some((s) => s.id === 'aas_ext')).toBe(true);
    expect(collectStrings(cfgV11En).filter((s) => CJK_RE.test(s.text))).toEqual([]);

    const q5 = presetsV10.presets.find((p) => p.id === 'q5_v11_carbon_footprint')!;
    const q5Res = await engine.runVkgQuery(q5.sparql);
    const q5OverlayEn = buildQueryOverlay(
      q5Res,
      ov11.assets,
      ov11.orders,
      ov11.spare_parts,
      'v1.1',
      'en',
    );
    expect(collectStrings(q5OverlayEn).filter((s) => CJK_RE.test(s.text))).toEqual([]);

    // Selection chains & all VkgInfoTarget popovers
    const chainCncEn = buildSelectionChain(
      'CNC-02',
      ov11.assets,
      ov11.orders,
      ov11.spare_parts,
      'v1.1',
      undefined,
      'en',
    );
    const chainWarehouseEn = buildSelectionChain(
      WAREHOUSE_ASSET_ID,
      ov11.assets,
      ov11.orders,
      ov11.spare_parts,
      'v1.1',
      undefined,
      'en',
    );
    expect(collectStrings({ chainCncEn, chainWarehouseEn }).filter((s) => CJK_RE.test(s.text))).toEqual([]);

    const infoTargets: VkgInfoTarget[] = [
      { type: 'layer', id: 'ontology' },
      { type: 'layer', id: 'graph' },
      { type: 'layer', id: 'mapping' },
      { type: 'layer', id: 'data' },
      { type: 'source', id: 'aas' },
      { type: 'source', id: 'telemetry' },
      { type: 'source', id: 'mes' },
      { type: 'source', id: 'erp' },
      { type: 'source', id: 'aas_ext' },
      { type: 'class', id: 'aas:AssetAdministrationShell', name: 'AAS' },
      { type: 'class', id: 'sosa:Observation', name: 'SOSA' },
      { type: 'class', id: 'mes:ProductionOrder', name: 'Order' },
      { type: 'class', id: 'erp:SparePart', name: 'Spare' },
      { type: 'class', id: 'aas:CarbonFootprintSubmodel', name: 'ESG' },
    ];
    for (const target of infoTargets) {
      const popEn = describeVkgInfoTarget(target, 'v1.1', 'en');
      expect(collectStrings(popEn).filter((s) => CJK_RE.test(s.text))).toEqual([]);
    }

    // All 4 tour scenarios (19 steps) & camera markers
    const stubs = makeStubHooks();
    const scenariosEn = buildFactoryTourScenarios(stubs, 'en');
    const scenariosZh = buildFactoryTourScenarios(stubs, 'zh');
    expect(scenariosEn).toHaveLength(4);
    expect(scenariosEn.reduce((sum, s) => sum + s.steps.length, 0)).toBe(19);
    expect(collectStrings(scenariosEn).filter((s) => CJK_RE.test(s.text))).toEqual([]);

    for (const sc of scenariosEn) {
      for (const st of sc.steps) {
        const markerEn = getFactoryTourCameraMarker(sc.id, st.id, 'en');
        const markerZh = getFactoryTourCameraMarker(sc.id, st.id, 'zh');
        if (markerEn) expect(markerEn).not.toMatch(CJK_RE);
        if (markerZh && markerEn) expect(markerEn).not.toBe(markerZh);
      }
    }
    expect(scenariosEn[0].label).not.toBe(scenariosZh[0].label);
  });
});

describe('demos/factory receipt normalization & immutable PROV-O hash chain', () => {
  it('normalizes both browser engine receipts and legacy HTTP Chinese payloads identically', async () => {
    const engine = await makeEngine();
    const client = new BrowserDemoClient(engine);

    // 1) SHACL blocked receipt
    const blockedBrowser = await client.runKineticAction('schedule-maintenance', {
      asset_id: 'CNC-02',
      technician_id: 'TECH-03',
      part_sku: 'BRG-7014C-P4',
      part_qty: 1,
      window_start_h: 1,
      window_duration_h: 6,
      action_type: 'RECKLESS_DIRECT_STOP_TEST',
    });
    expect(blockedBrowser.ok).toBe(false);
    expect(blockedBrowser.violations.length).toBeGreaterThanOrEqual(2);
    for (const v of blockedBrowser.violations) {
      expect(v.rule_code).toBeTruthy();
      expect(formatShaclViolationMessage(v, 'en')).not.toMatch(CJK_RE);
    }

    const legacyHttpViolation = normalizeShaclViolation({
      focus_node: 'mes:CNC-02',
      path: 'mes:hasAssignedOrder',
      severity: 'sh:Violation',
      constraint: 'sh:SPARQLConstraintComponent',
      value: '1',
      message: 'SHACL 门禁拦截 [ORDER-DEADLINE]: 设备 CNC-02 存在高优在制订单。',
    });
    expect(legacyHttpViolation.rule_code).toBe('ORDER-DEADLINE');
    expect(formatShaclViolationMessage(legacyHttpViolation, 'en')).not.toMatch(CJK_RE);

    // 2) Compliant reroute & maintenance + legacy HTTP normalization parity
    const rerouteBrowser = await client.runKineticAction('reroute-order', {
      order_id: 'ORD-2026-8801',
      target_asset_id: 'WELD-01',
    });
    expect(rerouteBrowser.ok).toBe(true);
    expect(rerouteBrowser.receipt_code).toBe('reroute_production_order.COMMITTED');
    expect(formatKineticSummary(rerouteBrowser, 'en')).toContain('Aerospace Precision Group');
    expect(formatKineticSummary(rerouteBrowser, 'en')).not.toMatch(CJK_RE);
    expect(formatKineticSummary(rerouteBrowser, 'zh')).toContain('WELD-01');

    const legacyHttpReroute: KineticActionResult = normalizeKineticActionResult({
      ok: true,
      committed: true,
      blocked_by_shacl: false,
      op_id: 'op-http-1',
      action: 'reroute_production_order',
      semantic_version: 'v1.0',
      shacl_conforms: true,
      violations: [],
      summary: '已将紧急订单 ORD-2026-8801 (航天精工集团) 从 CNC-02 转产至产线 L2 备用设备 WELD-01',
      evaluated_facts: {
        order_id: 'ORD-2026-8801',
        source_asset_id: 'CNC-02',
        target_asset_id: 'WELD-01',
        target_line_id: 'L2',
      },
    });
    expect(legacyHttpReroute.receipt_code).toBe('reroute_production_order.COMMITTED');
    expect(formatKineticSummary(legacyHttpReroute, 'en')).toBe(
      formatKineticSummary(rerouteBrowser, 'en'),
    );

    const maintBrowser = await client.runKineticAction('schedule-maintenance', {
      asset_id: 'CNC-02',
      technician_id: 'TECH-01',
      part_sku: 'BRG-7014C-P4',
      part_qty: 1,
      window_start_h: 2,
      window_duration_h: 6,
      action_type: 'SPINDLE_BEARING_REPLACEMENT',
    });
    expect(maintBrowser.ok).toBe(true);
    expect(maintBrowser.receipt_code).toBe('schedule_preventive_maintenance.COMMITTED');
    expect(formatKineticSummary(maintBrowser, 'en')).not.toMatch(CJK_RE);

    // 3) VKG query normalization with legacy HTTP shape lacking query_id
    const presets = await client.vkgPresets();
    const legacyQ1 = normalizeVkgQueryResult({
      semantic_version: 'v1.0',
      sparql: presets.presets[0].sparql,
      rewritten_sql: 'SELECT ...',
      columns: ['assetId', 'assetName'],
      rows: [{ assetId: 'CNC-02', assetName: '五轴联动数控加工中心 CNC-02' }],
      row_count: 1,
      reformulate_ms: 1.2,
      sparql_ms: 2.3,
      elapsed_ms: 3.5,
      involved_schemas: ['aas'],
      hit_assets: ['CNC-02'],
      query_mode_label: 'http',
    } as VkgQueryResult);
    expect(legacyQ1.query_id).toBe('q1_closed_loop_risk');
  });

  it('keeps signed PROV-O entries frozen & intact while projecting read-only zh/en summaries', async () => {
    const engine = await makeEngine();
    const reroute = await engine.runKineticAction('reroute-order', {
      order_id: 'ORD-2026-8801',
      target_asset_id: 'WELD-01',
    });
    expect(reroute.ok).toBe(true);

    const maint = await engine.runKineticAction('schedule-maintenance', {
      asset_id: 'CNC-02',
      technician_id: 'TECH-01',
      part_sku: 'BRG-7014C-P4',
      part_qty: 1,
      window_start_h: 2,
      window_duration_h: 6,
      action_type: 'SPINDLE_BEARING_REPLACEMENT',
    });
    expect(maint.ok).toBe(true);

    if (maint.op_id) {
      await engine.rollbackOperation(maint.op_id);
    }

    const { operations, chain } = await engine.auditOperations();
    expect(chain.valid).toBe(true);
    expect(operations.length).toBeGreaterThanOrEqual(3);

    const originalSummaries = operations.map((op) => op.summary);
    const frozenOps: ProvOperation[] = operations.map((op) => Object.freeze({ ...op }));

    for (const op of frozenOps) {
      const zhSummary = formatProvSummary(op, 'zh');
      const enSummary = formatProvSummary(op, 'en');
      expect(zhSummary).toBe(op.summary);
      expect(enSummary.length).toBeGreaterThan(0);
      expect(enSummary).not.toMatch(CJK_RE);
    }

    // Confirm raw PROV-O payloads & cryptographic SHA-256 chain remain 100% intact
    expect(operations.map((op) => op.summary)).toEqual(originalSummaries);
    const reVerified = await engine.verifyAuditChain();
    expect(reVerified.valid).toBe(true);
    expect(reVerified.checked_count).toBe(chain.checked_count);
  });
});

describe('demos/factory in-place tour locale switching (no reload / no timer reset)', () => {
  it('switches zh <-> en mid-tour preserving timer progress, actionState, and projecting banners without re-running actions', async () => {
    vi.useFakeTimers();

    const demoResetSpy = vi.fn<FactoryTourHooks['demoReset']>(makeStubHooks().demoReset);
    const injectShockSpy = vi.fn<FactoryTourHooks['injectShock']>(async () => ({}));
    const recklessSpy = vi.fn<FactoryTourHooks['executeRecklessStop']>(async () => {
      const project = (loc: Locale): VkgTourStepRuntimePatch => ({
        agentBanner: {
          status: 'blocked',
          text: tFactory(loc, 'tour.exec.recklessBanner', { count: 4 }),
        },
        metrics: [
          {
            label: tFactory(loc, 'tour.exec.recklessMetricRuleLabel'),
            value: tFactory(loc, 'tour.exec.recklessMetricRuleValue', { count: 4 }),
            tone: 'danger',
          },
        ],
      });
      return {
        ...project('zh'),
        projectForLocale: project,
      };
    });
    const compliantSpy = vi.fn<FactoryTourHooks['executeCompliantClosedLoop']>(async () => ({}));
    const rollbackSpy = vi.fn<FactoryTourHooks['executeRollbackLatest']>(async () => ({}));
    const evoSpy = vi.fn<FactoryTourHooks['executeValidateAndApplyV11']>(async () => ({}));

    const hooks = makeStubHooks({
      demoReset: demoResetSpy,
      injectShock: injectShockSpy,
      executeRecklessStop: recklessSpy,
      executeCompliantClosedLoop: compliantSpy,
      executeRollbackLatest: rollbackSpy,
      executeValidateAndApplyV11: evoSpy,
    });

    const manualCtrl = createTourController({
      storageKey: 'factory-test-tour-manual-default',
      scenarios: buildFactoryTourScenarios(hooks, 'zh'),
      initialScenarioId: 'zero-etl-architecture',
      locale: 'zh',
      listenEscape: false,
    });
    manualCtrl.switchScenario('zero-etl-architecture', 1);
    await vi.advanceTimersByTimeAsync(100);
    expect(manualCtrl.getState().autoDemo).toBe(false);
    expect(manualCtrl.getState().timerDurationMs).toBe(0);
    expect(manualCtrl.getState().progress).toBe(0);
    manualCtrl.dispose();
    vi.clearAllMocks();

    const ctrl = createTourController({
      storageKey: 'factory-test-tour-seen',
      scenarios: buildFactoryTourScenarios(hooks, 'zh'),
      initialScenarioId: 'zero-etl-architecture',
      locale: 'zh',
      initialAutoDemo: true,
      listenEscape: false,
    });

    // Scenario 4 has timed steps with zero async enter blocks so progress advances deterministically
    ctrl.switchScenario('zero-etl-architecture', 1);
    await vi.advanceTimersByTimeAsync(100);
    expect(ctrl.getState().active).toBe(true);
    expect(ctrl.getState().index).toBe(1);
    const midProgress = ctrl.getState().progress;
    expect(midProgress).toBeGreaterThan(0);

    // Switch zh -> en mid-step
    ctrl.setLocale('en', buildFactoryTourScenarios(hooks, 'en'));
    const stateAfterEn = ctrl.getState();
    expect(stateAfterEn.index).toBe(1);
    expect(stateAfterEn.activeScenarioId).toBe('zero-etl-architecture');
    expect(stateAfterEn.progress).toBeGreaterThanOrEqual(midProgress);
    expect(stateAfterEn.step?.title).not.toMatch(CJK_RE);
    expect(stateAfterEn.step?.text).not.toMatch(CJK_RE);

    // Now test a live interactive step with projectForLocale patch
    ctrl.switchScenario('guardrail-safety', 0);
    await vi.advanceTimersByTimeAsync(50);
    await ctrl.triggerStepAction();
    expect(recklessSpy).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().actionState).toBe('done');
    expect(ctrl.getState().runtimeBanner?.text).not.toMatch(CJK_RE);

    // Toggle en -> zh and back zh -> en: updates banner & metrics in place without re-running action
    const resetsBeforeToggle = demoResetSpy.mock.calls.length;
    const shocksBeforeToggle = injectShockSpy.mock.calls.length;
    ctrl.setLocale('zh', buildFactoryTourScenarios(hooks, 'zh'));
    expect(ctrl.getState().actionState).toBe('done');
    expect(ctrl.getState().runtimeBanner?.text).toContain('安全红线强制拒停');
    expect(ctrl.getState().runtimeMetrics?.[0].label).toBe('红线拦截项');

    ctrl.setLocale('en', buildFactoryTourScenarios(hooks, 'en'));
    expect(ctrl.getState().actionState).toBe('done');
    expect(ctrl.getState().runtimeBanner?.text).not.toMatch(CJK_RE);
    expect(ctrl.getState().runtimeMetrics?.[0].label).toBe('Blocked Rules');

    // Confirm no action or setup side effects were re-triggered on locale toggle
    expect(recklessSpy).toHaveBeenCalledTimes(1);
    expect(demoResetSpy).toHaveBeenCalledTimes(resetsBeforeToggle);
    expect(injectShockSpy).toHaveBeenCalledTimes(shocksBeforeToggle);
    expect(compliantSpy).toHaveBeenCalledTimes(0);
    expect(rollbackSpy).toHaveBeenCalledTimes(0);
    expect(evoSpy).toHaveBeenCalledTimes(0);

    ctrl.dispose();
  });
});
