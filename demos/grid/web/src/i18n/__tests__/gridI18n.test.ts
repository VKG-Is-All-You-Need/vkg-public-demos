import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTourController } from 'vkg-3d-layers/vkgTour';
import type { VkgInfoTarget } from 'vkg-3d-layers/vkgTypes';
import { checkDictionaryParity, findUntranslatedCjkInEn } from 'vkg-i18n';
import { normalizeActionResult } from '../../api';
import { BrowserDemoClient, createBrowserDemoClient } from '../../engine/browserDemoClient';
import type { ActionResult, GridSnapshot, VkgQueryResult } from '../../types';
import {
  type GridTourScenarioActions,
  buildGridTourScenarios,
  buildQueryOverlay,
  buildSelectionChain,
  buildVkgLayerConfig,
  describeVkgInfoTarget,
  getGridTourCameraMarker,
} from '../../vkgAdapter';
import { GRID_DICT, tGrid } from '../dict';
import {
  BUS_I18N_EN,
  CREW_I18N_EN,
  PART_I18N_EN,
  TIE_LINE_I18N_EN,
  V2G_HUB_I18N_EN,
  formatActionReceiptMessage,
  formatActionTarget,
  formatBusName,
  formatCrewName,
  formatCustomerName,
  formatFaultScenarioName,
  formatLineName,
  formatPartName,
  formatProvSummary,
  formatQueryCellValue,
  formatRuntimeError,
  formatScenarioName,
  formatShaclViolationMessage,
  formatV2GHubName,
} from '../domain';

const CJK_RE = /[\u4e00-\u9fff]/;

function collectStrings(value: unknown, prefix = '', out: Array<{ path: string; text: string }> = []) {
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

describe('demos/grid i18n dictionary and static English parity', () => {
  it('keeps complete key & placeholder parity between zh and en without leaked CJK in en', () => {
    const parity = checkDictionaryParity(GRID_DICT);
    expect(parity).toEqual({
      ok: true,
      missingInEn: [],
      missingInZh: [],
      placeholderMismatches: [],
      emptyEntries: [],
    });

    const leaks = findUntranslatedCjkInEn(GRID_DICT.en, ['common.toggleLabel']);
    expect(leaks).toEqual([]);
    expect(tGrid('zh', 'common.toggleLabel')).toBe('中文 · EN');
    expect(tGrid('en', 'common.toggleLabel')).toBe('EN · 中文');
  });

  it('has complete English domain lookup maps with zero CJK leaks', () => {
    expect(Object.keys(BUS_I18N_EN)).toHaveLength(33);
    expect(Object.keys(TIE_LINE_I18N_EN)).toHaveLength(5);
    expect(Object.keys(CREW_I18N_EN)).toHaveLength(4);
    expect(Object.keys(PART_I18N_EN)).toHaveLength(4);
    expect(Object.keys(V2G_HUB_I18N_EN)).toHaveLength(3);

    const domainStrings = collectStrings({
      BUS_I18N_EN,
      TIE_LINE_I18N_EN,
      CREW_I18N_EN,
      PART_I18N_EN,
      V2G_HUB_I18N_EN,
    });
    const leaks = domainStrings.filter((entry) => CJK_RE.test(entry.text));
    expect(leaks).toEqual([]);

    expect(
      formatRuntimeError(
        '检测到行版本冲突：已有更新的操作生效，请先按逆序撤回最新操作。',
        'en',
      ),
    ).not.toMatch(CJK_RE);
    expect(formatScenarioName('夏峰 1.45× + 主干跳闸', 'en')).toBe('Summer Peak 1.45x + L06 Trip');
    expect(
      formatFaultScenarioName({ id: 'summer_peak_l6_trip', name: '夏季高峰' }, 'en'),
    ).not.toMatch(CJK_RE);
  });
});

describe('demos/grid runtime normalization, immutable PROV-O hash chain & 3D adapter', () => {
  let client: BrowserDemoClient;

  beforeAll(async () => {
    client = createBrowserDemoClient();
    await client.ensureReady();
  }, 20000);

  afterAll(async () => {
    await client.close();
  });

  it('produces English-clean VKG layer config, info cards, overlays, selection chains, and tour scenarios', async () => {
    const snap = await client.gridState();
    const { presets } = await client.vkgPresets();
    const q1 = await client.vkgQuery(presets[0].sparql);

    const cfgEn = buildVkgLayerConfig(snap, 'dark', 'layers', 'en');
    expect(cfgEn.locale).toBe('en');
    const cfgLeaks = collectStrings({
      layerLabels: cfgEn.layerLabels,
      sources: cfgEn.sources,
      classes: cfgEn.classes,
    }).filter((entry) => CJK_RE.test(entry.text));
    expect(cfgLeaks).toEqual([]);

    const overlayEn = buildQueryOverlay(q1, snap, 'en');
    expect(overlayEn).not.toBeNull();
    expect(
      collectStrings(overlayEn).filter((entry) => CJK_RE.test(entry.text)),
    ).toEqual([]);

    const chainBusEn = buildSelectionChain({ kind: 'bus', data: snap.buses[8] }, snap, 'en');
    const chainLineEn = buildSelectionChain({ kind: 'line', data: snap.lines[32] }, snap, 'en');
    expect(collectStrings({ chainBusEn, chainLineEn }).filter((e) => CJK_RE.test(e.text))).toEqual(
      [],
    );

    const targets: VkgInfoTarget[] = [
      { type: 'source', id: 'pms' },
      { type: 'source', id: 'scada' },
      { type: 'source', id: 'erp' },
      { type: 'source', id: 'der' },
      { type: 'layer', id: 'ontology' },
      { type: 'layer', id: 'graph' },
      { type: 'layer', id: 'mapping' },
      { type: 'layer', id: 'data' },
      { type: 'class', id: 'Hospital', name: 'Hospital' },
      { type: 'class', id: 'V2GChargingHub', name: 'V2GChargingHub' },
    ];
    for (const target of targets) {
      const infoEn = describeVkgInfoTarget(target, snap, q1, 'en');
      const infoLeaks = collectStrings(infoEn).filter((e) => CJK_RE.test(e.text));
      expect(infoLeaks).toEqual([]);
    }

    for (const row of q1.rows) {
      for (const col of q1.columns) {
        const rendered = formatQueryCellValue(col, row[col], 'en', snap);
        expect(rendered).not.toMatch(CJK_RE);
      }
    }

    const dummyActions = {} as GridTourScenarioActions;
    const scenariosEn = buildGridTourScenarios(dummyActions, 'en');
    expect(scenariosEn).toHaveLength(4);
    const tourLeaks = collectStrings(scenariosEn).filter((entry) => CJK_RE.test(entry.text));
    expect(tourLeaks).toEqual([]);

    for (const sc of scenariosEn) {
      for (const step of sc.steps) {
        const marker = getGridTourCameraMarker(sc.id, step.id, 'en');
        if (marker) expect(marker).not.toMatch(CJK_RE);
      }
    }

    expect(formatBusName(snap.buses[8], 'en')).toBe('B08 Hospital Dedicated');
    expect(formatCustomerName(snap.buses[8], 'en')).toBe('City General Hospital (Tier-1)');
    expect(formatLineName(snap.lines[32], 'en')).toContain('TIE-32');
    expect(formatCrewName(snap.crews[0], 'en')).not.toMatch(CJK_RE);
    expect(formatPartName(snap.spare_parts[0], 'en')).not.toMatch(CJK_RE);
    if (snap.v2g_hubs[0]) {
      expect(formatV2GHubName(snap.v2g_hubs[0], 'en')).not.toMatch(CJK_RE);
    }
  });

  it('normalizes both live BrowserDemoClient and legacy HTTP action receipts consistently and keeps PROV-O chain immutable', async () => {
    await client.demoReset('v1.0');
    await client.injectFault('summer_peak_l6_trip');

    // 1. Live SHACL violation (TIE-35 closure)
    const rawReject = await client.switchTieLine({ line_id: 35, close: true });
    const normReject = normalizeActionResult(rawReject, 'browser');
    expect(normReject.committed).toBe(false);
    expect(normReject.receipt_code).toBe('switch_tie_line.REJECTED_SHACL');
    expect(normReject.shacl_report.violations[0]?.rule_code).toBeTruthy();

    const zhRejectTarget = formatActionTarget(normReject, 'zh');
    const enRejectTarget = formatActionTarget(normReject, 'en');
    expect(zhRejectTarget).toContain('TIE-35');
    expect(enRejectTarget).not.toMatch(CJK_RE);

    const enRejectReceipt = formatActionReceiptMessage(normReject, 'en', 'browser');
    expect(enRejectReceipt).not.toMatch(CJK_RE);
    for (const v of normReject.shacl_report.violations) {
      expect(formatShaclViolationMessage(v, 'en')).not.toMatch(CJK_RE);
      expect(formatShaclViolationMessage(v, 'zh')).toBeTruthy();
    }

    // 2. Simulated legacy HTTP response (no rule_code / receipt_code / receipt_params pre-populated)
    const legacyHttpReject: ActionResult = {
      status: 'REJECTED_SHACL',
      committed: false,
      action_type: 'switch_tie_line',
      semantic_version: 'v1.0',
      target: 'TIE-35 南环末端联络 (B17-B32)',
      simulated_metrics: { max_loading_percent: 112.4 },
      shacl_report: {
        conforms: false,
        semantic_version: 'v1.0',
        shapes_file: 'shapes.ttl',
        violation_count: 1,
        report_text: 'Violation: simulatedMaxLoadingPercent > 85.0',
        violations: [
          {
            focus_node: 'http://vkg.demo/grid/line/35',
            result_path: 'http://vkg.demo/grid#simulatedMaxLoadingPercent',
            severity: 'sh:Violation',
            message: '原始后端中文报错',
            value: '112.4',
            source_shape: 'http://vkg.demo/grid#TieSwitchActionShape',
            constraint: 'sh:maxInclusive',
          },
        ],
      },
      prov: null,
      message: 'SHACL 安全护栏拦截：已回滚。',
    };
    const normLegacyHttp = normalizeActionResult(legacyHttpReject, 'http');
    expect(normLegacyHttp.shacl_report.violations[0]?.rule_code).toBe(
      'TieSwitchActionShape.simulatedMaxLoadingPercent',
    );
    expect(formatActionTarget(normLegacyHttp, 'en')).toBe('TIE-35 South Tail Tie (B17-B32)');
    expect(formatActionReceiptMessage(normLegacyHttp, 'en', 'http')).not.toMatch(CJK_RE);
    expect(formatShaclViolationMessage(normLegacyHttp.shacl_report.violations[0], 'en')).toMatch(
      /85\.0%/,
    );

    // 3. Live commit (TIE-32) + rollback -> verify PROV-O SHA-256 hash chain stays valid & immutable
    const rawCommit = await client.switchTieLine({ line_id: 32, close: true });
    const normCommit = normalizeActionResult(rawCommit, 'browser');
    expect(normCommit.committed).toBe(true);
    expect(formatActionReceiptMessage(normCommit, 'en', 'browser')).not.toMatch(CJK_RE);
    expect(formatActionReceiptMessage(normCommit, 'en', 'http')).not.toMatch(CJK_RE);

    const opId = normCommit.prov?.op_id;
    expect(opId).toBeTruthy();
    await client.rollbackOp(opId!);

    const audit = await client.audit(50);
    expect(audit.chain.valid).toBe(true);
    expect(audit.operations.length).toBeGreaterThanOrEqual(2);

    const snap = await client.gridState();
    for (const op of audit.operations) {
      const frozenCopy = Object.freeze({ ...op });
      const beforeJson = JSON.stringify(frozenCopy);
      const summaryZh = formatProvSummary(frozenCopy, 'zh', snap);
      const summaryEn = formatProvSummary(frozenCopy, 'en', snap);
      expect(summaryZh.length).toBeGreaterThan(0);
      expect(summaryEn.length).toBeGreaterThan(0);
      expect(summaryEn).not.toMatch(CJK_RE);
      expect(JSON.stringify(frozenCopy)).toBe(beforeJson);
    }

    const reAudit = await client.audit(50);
    expect(reAudit.chain.valid).toBe(true);
    expect(reAudit.chain.head_hash).toBe(audit.chain.head_hash);
  });
});

describe('demos/grid mid-tour live locale switching preservation', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('refreshes active tour step text and runtime patches on zh <-> en switch without re-firing enter or autoAction', async () => {
    vi.useFakeTimers();

    const baseSnap = {
      semantic_version: 'v1.0',
      has_v2g_table: false,
      v2g_visible_in_vkg: false,
      substation: null,
      buses: [],
      lines: [],
      events: [],
      crews: [],
      spare_parts: [],
      work_orders: [],
      v2g_hubs: [],
      sim_state: { scenario_name: '1.45', load_multiplier: 1.45, row_version: 2 },
      kpis: {
        total_load_mw: 3.7,
        total_loss_mw: 0.18,
        min_vm_pu: 0.91,
        max_loading_percent: 88.2,
        deenergized_buses: 2,
        deenergized_critical_buses: 1,
        min_critical_vm_pu: 0.0,
        overloaded_lines: 1,
        warning_lines: 1,
        tripped_lines: 1,
        v2g_hub_count: 0,
      },
    } as unknown as GridSnapshot;

    const restoredSnap: GridSnapshot = {
      ...baseSnap,
      kpis: {
        ...baseSnap.kpis,
        max_loading_percent: 69.5,
        deenergized_buses: 0,
        deenergized_critical_buses: 0,
        min_critical_vm_pu: 0.964,
        overloaded_lines: 0,
        tripped_lines: 0,
      },
    };

    const injectPeakFault = vi.fn(async () => baseSnap);
    const runPresetQueryById = vi.fn(
      async (_presetId: string): Promise<VkgQueryResult> => ({
        sparql: 'SELECT * WHERE {}',
        sql: 'SELECT 1',
        iq_plan: 'IQ',
        cross_schema: true,
        schemas_touched: ['pms', 'scada'],
        tables_touched: ['pms.buses', 'scada.bus_telemetry'],
        columns: ['busName'],
        rows: [{ busName: 'B08 医院专用母线' }],
        row_count: 2,
        duration_ms: 4.2,
        semantic_version: 'v1.0',
      }),
    );
    const executeTieSwitch = vi.fn(async (lineId: number, close: boolean) => ({
      actionResult: normalizeActionResult(
        {
          status: lineId === 35 ? 'REJECTED_SHACL' : 'COMMITTED',
          committed: lineId !== 35,
          action_type: 'switch_tie_line',
          semantic_version: 'v1.0',
          target: `TIE-${lineId}`,
          simulated_metrics: {
            max_loading_percent: lineId === 35 ? 112.0 : 69.5,
            min_critical_vm_pu: lineId === 35 ? 0.89 : 0.964,
          },
          shacl_report: {
            conforms: lineId !== 35,
            semantic_version: 'v1.0',
            shapes_file: 'shapes.ttl',
            violation_count: lineId === 35 ? 1 : 0,
            report_text: '',
            violations:
              lineId === 35
                ? [
                    {
                      focus_node: 'http://vkg.demo/grid/line/35',
                      result_path: 'simulatedMaxLoadingPercent',
                      severity: 'sh:Violation',
                      message: '超过 85%',
                      value: '112.0',
                      source_shape: 'TieSwitchActionShape',
                      constraint: 'sh:maxInclusive',
                    },
                  ]
                : [],
          },
          prov:
            lineId === 35
              ? null
              : {
                  seq_id: 1,
                  op_id: 'OP-TOUR-01',
                  action_type: 'switch_tie_line',
                  status: 'COMMITTED',
                  semantic_version: 'v1.0',
                  activity_uri: 'urn:act',
                  agent_uri: 'urn:agent',
                  entity_uri: 'urn:ent',
                  parent_op_id: null,
                  payload: { line_id: lineId, close },
                  after_state: {},
                  prev_hash: '0'.repeat(64),
                  op_hash: '1'.repeat(64),
                  rolled_back: false,
                  created_at: new Date().toISOString(),
                },
          message: 'ok',
        },
        'browser',
      ),
      snapshot: lineId === 35 ? baseSnap : restoredSnap,
    }));

    const demoReset = vi.fn(async () => ({
      status: 'ok',
      semantic_version: 'v1.0',
      ontop_ready: true,
      version_switched: false,
      duration_ms: 10,
      result: {},
      state: baseSnap,
      evolution: {
        active_version: 'v1.0',
        source_injected: false,
        candidate_v11_generated: false,
        versions: [],
        discovered: { discovered: false, table: null, columns: [] },
        diffs: {},
      },
      audit: {
        chain: {
          valid: true,
          total_records: 0,
          broken_at: null,
          head_hash: '0'.repeat(64),
          reason: 'ok',
        },
        operations: [],
      },
    }));

    const actions: GridTourScenarioActions = {
      setViewNoFly: vi.fn(),
      setDrawerTab: vi.fn(),
      setTourInsets: vi.fn(),
      getPhysicalOverviewPose: () => undefined,
      getLiveSnapshot: () => baseSnap,
      getLiveAudit: () => null,
      tourCamera: vi.fn(),
      demoReset,
      injectPeakFault,
      runPresetQueryById,
      executeTieSwitch,
      refreshAudit: vi.fn(async () => ({
        chain: {
          valid: true,
          total_records: 1,
          broken_at: null,
          head_hash: '1'.repeat(64),
          reason: 'ok',
        },
        operations: [],
      })),
      rollbackLatestOp: vi.fn(async () => ({
        rolledBack: false,
        targetOpId: null,
        rollbackOpId: null,
        snapshot: baseSnap,
        audit: null,
        message: '',
      })),
      prepareV2GCandidate: vi.fn(async () => ({
        discoveredColumns: 6,
        evolution: {
          active_version: 'v1.0',
          source_injected: true,
          candidate_v11_generated: true,
          versions: [],
          discovered: {
            discovered: true,
            table: { table_schema: 'der', table_name: 'v2g_charging_hubs', table_type: 'BASE TABLE' },
            columns: [],
          },
          diffs: {},
        },
        snapshot: baseSnap,
      })),
      applyV11Evolution: vi.fn(async () => ({
        switched: true,
        elapsedSec: 0.4,
        evolution: {
          active_version: 'v1.1',
          source_injected: true,
          candidate_v11_generated: true,
          versions: [],
          discovered: {
            discovered: true,
            table: { table_schema: 'der', table_name: 'v2g_charging_hubs', table_type: 'BASE TABLE' },
            columns: [],
          },
          diffs: {},
        },
        snapshot: baseSnap,
        message: '',
      })),
      markLoopCompleted: vi.fn(),
    };

    const flushPromises = async () => {
      for (let i = 0; i < 8; i += 1) {
        await Promise.resolve();
      }
    };

    const manualCtrl = createTourController({
      storageKey: 'test-grid-tour-manual-default',
      locale: 'zh',
      scenarios: buildGridTourScenarios(actions, 'zh'),
      listenEscape: false,
    });
    manualCtrl.switchScenario('flywheel-loop', 0);
    await flushPromises();
    expect(manualCtrl.getState().autoDemo).toBe(false);
    expect(manualCtrl.getState().timerDurationMs).toBe(0);
    manualCtrl.dispose();
    vi.clearAllMocks();

    const ctrl = createTourController({
      storageKey: 'test-grid-tour-i18n',
      locale: 'zh',
      scenarios: buildGridTourScenarios(actions, 'zh'),
      initialAutoDemo: true,
      listenEscape: false,
    });

    // 1. Timed step (s1-sense): verify live locale switch preserves timer/progress and does NOT re-fire enter()
    ctrl.switchScenario('flywheel-loop', 0);
    await flushPromises();
    expect(ctrl.getState().status).toBe('ready');
    expect(ctrl.getState().timerDurationMs).toBe(9000);
    expect(injectPeakFault).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(3000);
    ctrl.setLocale('en', buildGridTourScenarios(actions, 'en'));
    expect(injectPeakFault).toHaveBeenCalledTimes(1);
    expect(demoReset).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().index).toBe(0);
    expect(ctrl.getState().timerDurationMs).toBe(9000);
    expect(ctrl.getState().progress).toBeCloseTo(3000 / 9000, 2);
    expect(ctrl.getState().step?.title).not.toMatch(CJK_RE);
    expect(ctrl.getState().runtimeBanner?.text).not.toMatch(CJK_RE);

    // 2. Action step (s1-act): switch back to zh, trigger CTA, toggle en <-> zh without re-firing autoAction
    ctrl.setLocale('zh', buildGridTourScenarios(actions, 'zh'));
    ctrl.goTo(3);
    await flushPromises();
    expect(ctrl.getState().status).toBe('ready');
    expect(ctrl.getState().step?.id).toBe('s1-act');

    await ctrl.triggerStepAction();
    expect(executeTieSwitch).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().runtimeBanner?.text).toContain('已合环转供并留痕');

    // Switch zh -> en in place
    ctrl.setLocale('en', buildGridTourScenarios(actions, 'en'));
    expect(executeTieSwitch).toHaveBeenCalledTimes(1);
    expect(injectPeakFault).toHaveBeenCalledTimes(1);
    const enState = ctrl.getState();
    expect(enState.index).toBe(3);
    expect(enState.paused).toBe(false);
    expect(enState.step?.id).toBe('s1-act');
    expect(enState.step?.title).not.toMatch(CJK_RE);
    expect(enState.step?.text).not.toMatch(CJK_RE);
    expect(enState.runtimeBanner?.text).toContain('TIE-32 closed and audited');
    expect(enState.runtimeBanner?.text).not.toMatch(CJK_RE);
    expect(enState.runtimeMetrics?.[0]?.label).toBe('Peak Load');
    for (const m of enState.runtimeMetrics ?? []) {
      expect(m.label).not.toMatch(CJK_RE);
      expect(m.value).not.toMatch(CJK_RE);
    }

    // Switch back en -> zh in place
    ctrl.setLocale('zh', buildGridTourScenarios(actions, 'zh'));
    expect(executeTieSwitch).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().index).toBe(3);
    expect(ctrl.getState().runtimeBanner?.text).toContain('已合环转供并留痕');

    ctrl.dispose();
  });
});
