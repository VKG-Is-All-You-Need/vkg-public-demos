import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  buildPortalHref,
  checkDictionaryParity,
  findUntranslatedCjkInEn,
  toHtmlLang,
  type Locale,
} from 'vkg-i18n';
import { createTourController } from 'vkg-3d-layers/vkgTour';
import type { VkgTourController, VkgTourStepRuntimePatch } from 'vkg-3d-layers/vkgTypes';
import {
  normalizeActionResponse,
  normalizeShaclReport,
  normalizeShaclViolation,
  type RuntimeBootstrapStatus,
} from '../../api';
import { createBrowserDemoClient } from '../../engine/browserClient';
import { NETOPS_COMPILED_QUERIES, NETOPS_PRESET_ORDER } from '../../engine/compiledQueries';
import type { ActionResponse, ProvOperation, ShaclViolation } from '../../types';
import {
  buildNetOpsVkgConfig,
  buildQueryOverlayFromResult,
  buildSelectionChainForEntity,
  createNetOpsTourScenarios,
  describeVkgInfoTarget,
  getNetOpsTourCameraMarker,
  type NetOpsTourDrivers,
} from '../../vkgAdapter';
import { NETOPS_DICT, tNetOps } from '../dict';
import {
  APP_I18N_EN,
  CR_I18N_EN,
  RDMA_SLICE_I18N_EN,
  SRE_TEAM_I18N_EN,
  TICKET_I18N_EN,
  formatActionReceiptMessage,
  formatAuditChainReason,
  formatAuditModeBadge,
  formatBootstrapStatus,
  formatInspectorLayer,
  formatInspectorPropertyKey,
  formatProvSummary,
  formatQueryCellValue,
  formatQueryModeBadge,
  formatRdmaSliceName,
  formatRuntimeError,
  formatShaclViolationMessage,
} from '../domain';

const CJK_RE = /[\u4e00-\u9fff]/;

function assertNoCjk(value: unknown, context: string): void {
  if (typeof value === 'string') {
    expect(value, `${context}: unexpected CJK in "${value}"`).not.toMatch(CJK_RE);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoCjk(item, `${context}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertNoCjk(v, `${context}.${k}`);
    }
  }
}

function makeStubDrivers(
  overrides: Partial<NetOpsTourDrivers> = {},
): NetOpsTourDrivers {
  return {
    setViewWithoutFly: vi.fn(),
    setInsets: vi.fn(),
    tourCamera: vi.fn(),
    getPhysicalOverviewPose: vi.fn(() => ({
      position: new THREE.Vector3(0, 100, 200),
      target: new THREE.Vector3(0, 0, 0),
    })),
    getCurrentOverview: vi.fn(() => null),
    refreshOverview: vi.fn(async () => null),
    refreshSideChannels: vi.fn(async () => {}),
    runPresetQuery: vi.fn(async () => null),
    openDrawerToTab: vi.fn(),
    executeDangerIsolate: vi.fn(async () => ({})),
    executeDangerReroute: vi.fn(async () => ({})),
    executeHealAll: vi.fn(async () => ({})),
    executeUndoLatest: vi.fn(async () => ({})),
    executeEvolveApplyV11: vi.fn(async () => ({})),
    executeQueryRdma: vi.fn(async () => ({})),
    executeQuerySlaBlast: vi.fn(async () => ({})),
    ensureFaultReady: vi.fn(async () => null),
    ensureV11CandidateReady: vi.fn(async () => {}),
    resetToV10AndInjectFault: vi.fn(async () => ({
      overview: null,
      ticketId: 'INC-2026-8801',
      alarmsGenerated: 24,
    })),
    resetToV10Baseline: vi.fn(async () => null),
    ...overrides,
  };
}

describe('demos/netops i18n dictionary, domain formatting & live switching', () => {
  const controllersToDispose: VkgTourController[] = [];

  afterEach(() => {
    while (controllersToDispose.length > 0) {
      controllersToDispose.pop()?.dispose();
    }
    vi.useRealTimers();
  });

  it('has 100% zh/en dictionary key & interpolation param parity with zero untranslated CJK in en', () => {
    const parity = checkDictionaryParity(NETOPS_DICT);
    expect(parity.ok).toBe(true);
    expect(parity.missingInZh).toEqual([]);
    expect(parity.missingInEn).toEqual([]);
    expect(parity.placeholderMismatches).toEqual([]);
    expect(parity.emptyEntries).toEqual([]);

    const cjkLeaks = findUntranslatedCjkInEn(NETOPS_DICT.en, ['common.toggleLabel']);
    expect(cjkLeaks).toEqual([]);

    expect(tNetOps('zh', 'topbar.kpiAlarms', { count: 24 })).toContain('24');
    expect(tNetOps('en', 'topbar.kpiAlarms', { count: 24 })).toContain('24');
    expect(tNetOps('zh', 'toast.demoResetOk', { version: 'v1.0', ms: 12, count: 4 })).not.toMatch(
      /\{.+\}/,
    );
    expect(tNetOps('en', 'toast.demoResetOk', { version: 'v1.0', ms: 12, count: 4 })).not.toMatch(
      /\{.+\}/,
    );
  });

  it('provides clean vkg-i18n helpers and zero-CJK English domain lookup/formatter outputs', () => {
    expect(toHtmlLang('zh')).toBe('zh-CN');
    expect(toHtmlLang('en')).toBe('en');
    expect(buildPortalHref('zh')).toBe('../?lang=zh');
    expect(buildPortalHref('en')).toBe('../?lang=en');

    for (const [label, map] of [
      ['APP_I18N_EN', APP_I18N_EN],
      ['CR_I18N_EN', CR_I18N_EN],
      ['SRE_TEAM_I18N_EN', SRE_TEAM_I18N_EN],
      ['RDMA_SLICE_I18N_EN', RDMA_SLICE_I18N_EN],
      ['TICKET_I18N_EN', TICKET_I18N_EN],
    ] as const) {
      expect(Object.keys(map).length).toBeGreaterThan(0);
      assertNoCjk(map, label);
    }

    const stages: RuntimeBootstrapStatus[] = [
      { phase: 'idle', stage: 'idle', message: '等待' },
      { phase: 'loading', stage: 'pglite:creating', message: '启动中' },
      { phase: 'loading', stage: 'pglite:ready', message: '准备中' },
      { phase: 'loading', stage: 'pglite:executing-ddl', message: '建表' },
      { phase: 'loading', stage: 'pglite:seeding', message: '注数' },
      { phase: 'ready', stage: 'pglite:initialized', message: '就绪' },
      { phase: 'ready', stage: 'http', message: 'HTTP' },
      {
        phase: 'error',
        stage: 'pglite:error',
        message: '浏览器 VKG 数据库初始化失败: out of memory',
      },
    ];
    for (const st of stages) {
      const zhMsg = formatBootstrapStatus(st, 'zh');
      const enMsg = formatBootstrapStatus(st, 'en');
      expect(zhMsg.length).toBeGreaterThan(0);
      expect(enMsg.length).toBeGreaterThan(0);
      assertNoCjk(enMsg, `formatBootstrapStatus(${st.stage})`);
    }

    assertNoCjk(formatQueryModeBadge(undefined, true, 'en'), 'queryModeBrowser');
    assertNoCjk(formatQueryModeBadge('HTTP 后端对照模式 (Ontop 5.2.1)', false, 'en'), 'queryModeHttp');
    assertNoCjk(formatAuditModeBadge(true, 3, 'en'), 'auditModeBrowser');
    assertNoCjk(formatAuditModeBadge(false, 3, 'en'), 'auditModeHttp');
    assertNoCjk(formatAuditChainReason('OK', true, 'en'), 'auditChainReason');

    for (const err of [
      '自由编辑仅限 HTTP 后端模式，静态演示模式支持全部预置 Ontop 预编译查询',
      '当前语义版本为 v1.0，该查询需先上线 v1.1 动态本体后方可执行。',
      '检测到行版本冲突：已有更新的操作生效，请先按逆序撤回最新操作。',
      '未在 information_schema 中发现 ai_fabric.rdma_gpu_slices 表，请先执行「接入新数据源」。',
      '已有操作正在执行中，请稍候…',
      'SHACL 容量/光衰护栏拦截切流（目标链路 LNK-SP2-LF2 预计负载 101.8%），事务已回滚。',
      'SHACL 护栏校验未通过，数据库事务已严格回滚，业务拓扑未发生任何修改。',
      'SHACL 护栏拦截变更回滚 CHG-2026-0412，事务已回滚。',
    ]) {
      const formatted = formatRuntimeError(err, 'en');
      expect(formatted).toBeTruthy();
      assertNoCjk(formatted, `formatRuntimeError(${err})`);
    }

    for (const layer of ['Structural', 'Functional', 'Dynamic', 'Procedural'] as const) {
      assertNoCjk(formatInspectorLayer(layer, 'en'), `formatInspectorLayer(${layer})`);
    }
    for (const propKey of [
      'hostname',
      'optical_rx_dbm',
      'ecn_drop_pct',
      'tables',
      'open_p1',
      'ambient_anchors',
      'live_instances',
    ]) {
      assertNoCjk(formatInspectorPropertyKey(propKey, 'en'), `formatInspectorPropertyKey(${propKey})`);
    }
  });

  it(
    'produces zero-CJK 3D configs, inspector details, federated query results, and tours across v1.0 & v1.1',
    async () => {
      const client = createBrowserDemoClient({ injectInitialFault: true });
      await client.init();
      try {
      const ov10 = await client.getOverview();

      const cfg10En = buildNetOpsVkgConfig(ov10, {
        mode: 'night',
        initialView: 'layers',
        drawerOpen: true,
        locale: 'en',
      });
      assertNoCjk(cfg10En.layerLabels, 'cfg10En.layerLabels');
      assertNoCjk(cfg10En.sources, 'cfg10En.sources');
      assertNoCjk(cfg10En.classes, 'cfg10En.classes');

      await client.evolutionOnboardSource();
      await client.evolutionDiscover();
      await client.evolutionApply('v1.1');
      const ov11 = await client.getOverview();

      const cfg11En = buildNetOpsVkgConfig(ov11, {
        mode: 'night',
        initialView: 'layers',
        drawerOpen: false,
        locale: 'en',
      });
      assertNoCjk(cfg11En.layerLabels, 'cfg11En.layerLabels');
      assertNoCjk(cfg11En.sources, 'cfg11En.sources');
      assertNoCjk(cfg11En.classes, 'cfg11En.classes');

      // Inspector targets: sources, layers, classes
      for (const id of ['cmdb', 'telemetry', 'itsm', 'ai_fabric']) {
        assertNoCjk(
          describeVkgInfoTarget({ type: 'source', id }, ov11, 'en'),
          `describeVkgInfoTarget(source:${id})`,
        );
      }
      for (const layer of ['ontology', 'graph', 'mapping', 'data'] as const) {
        assertNoCjk(
          describeVkgInfoTarget({ type: 'layer', id: layer }, ov11, 'en'),
          `describeVkgInfoTarget(layer:${layer})`,
        );
      }
      for (const id of [
        ':Resource',
        ':DynamicElement',
        ':ProcedureExecution',
        ':NetworkDevice',
        ':NetworkLink',
        ':Application',
        ':EventRecord',
        ':ChangeRequest',
        ':TroubleTicket',
        ':RdmaGpuSlice',
      ]) {
        assertNoCjk(
          describeVkgInfoTarget({ type: 'class', id, name: id }, ov11, 'en'),
          `describeVkgInfoTarget(class:${id})`,
        );
      }

      // Selection chains for device, link, and RDMA GPU slice
      assertNoCjk(
        buildSelectionChainForEntity(
          {
            kind: 'device',
            id: 'DEV-SP1',
            label: 'DEV-SP1 (SPINE)',
            layer: 'Structural',
            properties: {},
          },
          ov11,
          'en',
        ),
        'chain.device',
      );
      assertNoCjk(
        buildSelectionChainForEntity(
          {
            kind: 'link',
            id: 'LNK-SP1-LF1',
            label: 'Spine-01 <-> Leaf-01',
            layer: 'Structural',
            properties: {},
          },
          ov11,
          'en',
        ),
        'chain.link',
      );
      const sl1 = ov11.rdma_slices[0];
      expect(sl1).toBeDefined();
      assertNoCjk(formatRdmaSliceName(sl1, 'en'), 'formatRdmaSliceName');
      assertNoCjk(
        buildSelectionChainForEntity(
          {
            kind: 'rdma',
            id: sl1.slice_id,
            label: formatRdmaSliceName(sl1, 'en'),
            layer: 'Functional',
            properties: {},
          },
          ov11,
          'en',
        ),
        'chain.rdma',
      );

      // Run all 5 preset SPARQL queries under v1.1 and check table formatting & 3D overlays
      for (const presetId of NETOPS_PRESET_ORDER) {
        const preset = NETOPS_COMPILED_QUERIES[presetId];
        const res = await client.runVkgQuery(preset.sparql);
        expect(res.row_count).toBeGreaterThan(0);

        for (const row of res.rows) {
          for (const col of res.variables) {
            const cell = formatQueryCellValue(col, row[col], 'en', ov11);
            assertNoCjk(cell, `query[${presetId}].cell[${col}]`);
          }
        }

        const overlayEn = buildQueryOverlayFromResult(res, ov11, presetId, 'en');
        expect(overlayEn).not.toBeNull();
        assertNoCjk(overlayEn, `overlayEn[${presetId}]`);
      }

      // All 4 Tour scenarios & camera markers in 'en'
      const scenariosEn = createNetOpsTourScenarios(makeStubDrivers(), 'en');
      expect(scenariosEn).toHaveLength(4);
      for (const scenario of scenariosEn) {
        assertNoCjk(scenario.label, `scenario.${scenario.id}.label`);
        assertNoCjk(scenario.tag, `scenario.${scenario.id}.tag`);
        assertNoCjk(scenario.summary, `scenario.${scenario.id}.summary`);
        for (const step of scenario.steps) {
          assertNoCjk(step.badge, `${scenario.id}.${step.id}.badge`);
          assertNoCjk(step.title, `${scenario.id}.${step.id}.title`);
          assertNoCjk(step.text, `${scenario.id}.${step.id}.text`);
          assertNoCjk(step.loadingText, `${scenario.id}.${step.id}.loadingText`);
          assertNoCjk(step.targetHint, `${scenario.id}.${step.id}.targetHint`);
          assertNoCjk(step.ctaLabel, `${scenario.id}.${step.id}.ctaLabel`);
          assertNoCjk(step.agentBanner, `${scenario.id}.${step.id}.agentBanner`);
          const marker = getNetOpsTourCameraMarker(scenario.id, step.id, 'en');
          if (marker) assertNoCjk(marker, `marker.${scenario.id}.${step.id}`);
        }
      }
    } finally {
      await client.dispose();
    }
  }, 30_000);

  it(
    'normalizes legacy blank-node HTTP SHACL/action receipts and keeps PROV-O hash chain immutable across locales',
    async () => {
    // 1. Legacy blank-node HTTP SHACL violations
    const tier1BlankViolation: ShaclViolation = {
      focus_node: 'urn:netops:app:APP-PAY-GW',
      path: 'ops:remainingHealthyActiveUplinks',
      value: '0',
      source_shape: 'n3-0',
      severity: 'Violation',
      message: '禁止直接隔离该链路',
    };
    const rdmaBlankViolation: ShaclViolation = {
      focus_node: 'urn:netops:rdma:RDMA-GPU-01',
      path: 'https://vkg.example.org/netops#remainingHealthyActiveUplinks',
      value: '0',
      source_shape: '_:b14',
      severity: 'Violation',
      message: '禁止操作 RDMA',
    };
    const overloadBlankViolation: ShaclViolation = {
      focus_node: 'urn:netops:link:LNK-SP2-LF2',
      path: 'ops:projectedUtilizationPct',
      value: '101.8',
      source_shape: '_:b2',
      severity: 'Violation',
      message: '拒绝切流：超过 85.0%',
    };

    const normalizedReport = normalizeShaclReport({
      semantic_version: 'v1.1',
      conforms: false,
      violation_count: 3,
      violations: [tier1BlankViolation, rdmaBlankViolation, overloadBlankViolation],
      report_text: 'raw report',
    });
    expect(normalizedReport.violations[0].rule_code).toBe(
      'Tier1RedundancyShape.remainingHealthyActiveUplinks',
    );
    expect(normalizedReport.violations[1].rule_code).toBe(
      'RdmaZeroDropGuardShape.remainingHealthyActiveUplinks',
    );
    expect(normalizedReport.violations[2].rule_code).toBe(
      'BackupCapacityThresholdShape.projectedUtilizationPct',
    );

    for (const v of normalizedReport.violations) {
      const enText = formatShaclViolationMessage(v, 'en');
      const zhText = formatShaclViolationMessage(v, 'zh');
      expect(enText.length).toBeGreaterThan(10);
      expect(zhText.length).toBeGreaterThan(5);
      assertNoCjk(enText, `shacl[${v.rule_code}]`);
    }

    const ecnViolation = normalizeShaclViolation({
      focus_node: 'urn:netops:rdma:RDMA-GPU-01',
      path: 'ops:projectedEcnDropPct',
      value: '0.18',
      source_shape: 'n3-9',
      severity: 'Violation',
      message: 'ECN 丢包超限',
    });
    expect(ecnViolation.rule_code).toBe('RdmaZeroDropGuardShape.projectedEcnDropPct');
    assertNoCjk(formatShaclViolationMessage(ecnViolation, 'en'), 'shacl.ecn');

    // 2. Legacy HTTP ActionResponse normalization (Chinese HTTP message, missing receipt_code)
    const legacyHttpReroute: ActionResponse = {
      executed: true,
      tx_rolled_back: false,
      action_type: 'reroute_traffic_backup',
      target_entity: 'LNK-SP1-LF1 -> LNK-SP2-LF1',
      projected_utilization_pct: 61.5,
      shacl: {
        semantic_version: 'v1.0',
        conforms: true,
        violation_count: 0,
        violations: [],
        report_text: 'conforms=true',
      },
      audit: {
        seq_id: 1,
        op_id: 'OP-HTTP-01',
        action_type: 'reroute_traffic_backup',
        actor: 'exec-console@netops',
        semantic_version: 'v1.0',
        target_entity: 'LNK-SP1-LF1 -> LNK-SP2-LF1',
        shacl_conforms: true,
        status: 'COMMITTED',
        undoes_op_id: null,
        prev_hash: 'GENESIS',
        op_hash: 'abc123',
        created_at: new Date().toISOString(),
      },
      message:
        'SHACL 护栏校验通过（切换后负载 61.5% <= 85%），核心业务流量已切至 LNK-SP2-LF1，收敛 18 条级联告警。',
    };

    const normHttp = normalizeActionResponse(legacyHttpReroute, 'http');
    expect(normHttp.receipt_code).toBe('reroute_traffic_backup.COMMITTED');
    expect(normHttp.receipt_params).toMatchObject({
      backup_link_id: 'LNK-SP2-LF1',
      projected_utilization_pct: 61.5,
      resolved_symptoms: 18,
    });
    const normEnReceipt = formatActionReceiptMessage(normHttp, 'en');
    expect(normEnReceipt).toContain('61.5%');
    expect(normEnReceipt).toContain('18');
    assertNoCjk(normEnReceipt, 'legacyHttpReroute.en');

    // 3. Full live lifecycle + Immutable PROV-O hash-chain verification
    const client = createBrowserDemoClient({ injectInitialFault: true });
    await client.init();
    try {
      const rBadIso = normalizeActionResponse(await client.actionIsolate('LNK-SP1-LF1'), 'browser');
      expect(rBadIso.executed).toBe(false);
      assertNoCjk(formatActionReceiptMessage(rBadIso, 'en'), 'rBadIso.en');

      const rBadRrt = normalizeActionResponse(
        await client.actionReroute('LNK-SP1-LF1', 'LNK-SP2-LF2'),
        'browser',
      );
      expect(rBadRrt.executed).toBe(false);
      assertNoCjk(formatActionReceiptMessage(rBadRrt, 'en'), 'rBadRrt.en');

      const rGoodRrt = normalizeActionResponse(
        await client.actionReroute('LNK-SP1-LF1', 'LNK-SP2-LF1'),
        'browser',
      );
      expect(rGoodRrt.executed).toBe(true);
      assertNoCjk(formatActionReceiptMessage(rGoodRrt, 'en'), 'rGoodRrt.en');

      const rGoodIso = normalizeActionResponse(await client.actionIsolate('LNK-SP1-LF1'), 'browser');
      expect(rGoodIso.executed).toBe(true);
      assertNoCjk(formatActionReceiptMessage(rGoodIso, 'en'), 'rGoodIso.en');

      const rGoodCrb = normalizeActionResponse(
        await client.actionRollbackChange('CHG-2026-0412'),
        'browser',
      );
      expect(rGoodCrb.executed).toBe(true);
      assertNoCjk(formatActionReceiptMessage(rGoodCrb, 'en'), 'rGoodCrb.en');

      const auditBeforeUndo = await client.getAuditOperations();
      const firstUndoable = auditBeforeUndo.operations.find((op) => op.can_undo);
      expect(firstUndoable).toBeDefined();
      await client.actionUndo(firstUndoable!.op_id);

      await client.evolutionOnboardSource();
      await client.evolutionDiscover();
      await client.evolutionApply('v1.1');
      await client.evolutionRollback('v1.0');

      const ov = await client.getOverview();
      const audit1 = await client.getAuditOperations();
      expect(audit1.chain_verification.valid).toBe(true);
      expect(audit1.operations.length).toBeGreaterThanOrEqual(8);

      const snapshotHashes = audit1.operations.map((op) => ({
        op_id: op.op_id,
        op_hash: op.op_hash,
        prev_hash: op.prev_hash,
      }));
      const headHashBefore = audit1.chain_verification.head_hash;

      // Freeze signed PROV-O operations and project read-only summaries in both zh and en
      for (const op of audit1.operations) {
        const frozen: ProvOperation = Object.freeze({ ...op });
        const zhSummary = formatProvSummary(frozen, 'zh', ov);
        const enSummary = formatProvSummary(frozen, 'en', ov);
        expect(zhSummary.length).toBeGreaterThan(0);
        expect(enSummary.length).toBeGreaterThan(0);
        expect(enSummary).not.toBe(zhSummary);
        assertNoCjk(enSummary, `provSummary[${op.op_id}].en`);
      }

      // Re-verify PROV-O chain & hashes remain byte-for-byte identical
      const audit2 = await client.getAuditOperations();
      expect(audit2.chain_verification.valid).toBe(true);
      expect(audit2.chain_verification.head_hash).toBe(headHashBefore);
      expect(
        audit2.operations.map((op) => ({
          op_id: op.op_id,
          op_hash: op.op_hash,
          prev_hash: op.prev_hash,
        })),
      ).toEqual(snapshotHashes);
    } finally {
      await client.dispose();
    }
  }, 30_000);

  it('switches tour locale zh <-> en in-place without resetting progress, timers, or re-running enter/autoAction', async () => {
    vi.useFakeTimers();

    const refreshOverviewSpy = vi.fn(async () => null);
    const resetAndInjectSpy = vi.fn(async () => ({
      overview: null,
      ticketId: 'INC-2026-8801',
      alarmsGenerated: 24,
    }));
    const runPresetQuerySpy = vi.fn(async () => null);
    const executeHealAllSpy = vi.fn(async (): Promise<VkgTourStepRuntimePatch> => {
      const projectForLocale = (loc: Locale): VkgTourStepRuntimePatch => ({
        agentBanner: {
          status: 'executed',
          text: tNetOps(loc, 'tourPatch.healAll.executed', { bkpUtil: '61.5%' }),
        },
        metrics: [
          {
            label: tNetOps(loc, 'tourPatch.healAll.metricAlarms'),
            value: tNetOps(loc, 'tourPatch.countItems', { count: 0 }),
            tone: 'ok',
          },
          {
            label: tNetOps(loc, 'tourPatch.healAll.metricTier1'),
            value: '3/3',
            tone: 'ok',
          },
        ],
      });
      return {
        measuredMs: 14,
        ...projectForLocale('zh'),
        projectForLocale,
      };
    });

    const drivers = makeStubDrivers({
      refreshOverview: refreshOverviewSpy,
      resetToV10AndInjectFault: resetAndInjectSpy,
      runPresetQuery: runPresetQuerySpy,
      executeHealAll: executeHealAllSpy,
    });

    const manualCtrl = createTourController({
      storageKey: 'test-netops-tour-manual-default',
      locale: 'zh',
      scenarios: createNetOpsTourScenarios(drivers, 'zh'),
      listenEscape: false,
    });
    manualCtrl.start(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(manualCtrl.getState().autoDemo).toBe(false);
    expect(manualCtrl.getState().timerDurationMs).toBe(0);
    manualCtrl.dispose();
    vi.clearAllMocks();

    const ctrl = createTourController({
      storageKey: 'test-netops-tour-seen',
      locale: 'zh',
      scenarios: createNetOpsTourScenarios(drivers, 'zh'),
      initialAutoDemo: true,
      listenEscape: false,
    });
    controllersToDispose.push(ctrl);

    // 1. Timed step fw-sense: verify partial timer progress survives zh -> en -> zh without re-entering
    ctrl.start(0);
    await vi.advanceTimersByTimeAsync(2500);

    const midStateZh = ctrl.getState();
    expect(midStateZh.active).toBe(true);
    expect(midStateZh.step?.id).toBe('fw-sense');
    expect(midStateZh.index).toBe(0);
    expect(midStateZh.locale).toBe('zh');
    const progressBeforeToggle = midStateZh.progress;
    const durationBeforeToggle = midStateZh.timerDurationMs;
    const resetCountBeforeToggle = resetAndInjectSpy.mock.calls.length;
    expect(resetCountBeforeToggle).toBe(1);
    expect(progressBeforeToggle).toBeGreaterThan(0);

    ctrl.setLocale('en', createNetOpsTourScenarios(drivers, 'en'));
    const midStateEn = ctrl.getState();
    expect(midStateEn.locale).toBe('en');
    expect(midStateEn.index).toBe(0);
    expect(midStateEn.activeScenarioId).toBe('flywheel-loop');
    expect(midStateEn.timerDurationMs).toBe(durationBeforeToggle);
    expect(midStateEn.progress).toBeCloseTo(progressBeforeToggle, 4);
    expect(midStateEn.step?.title).not.toBe(midStateZh.step?.title);
    assertNoCjk(midStateEn.step?.title, 'midTourEn.title');
    assertNoCjk(midStateEn.step?.text, 'midTourEn.text');
    expect(resetAndInjectSpy.mock.calls.length).toBe(resetCountBeforeToggle);

    ctrl.setLocale('zh', createNetOpsTourScenarios(drivers, 'zh'));
    expect(ctrl.getState().step?.title).toBe(midStateZh.step?.title);
    expect(resetAndInjectSpy.mock.calls.length).toBe(resetCountBeforeToggle);

    // 2. Interactive step fw-act (index 3): trigger CTA in zh, then toggle to en and back to zh
    ctrl.start(3);
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.getState().step?.id).toBe('fw-act');

    await ctrl.triggerStepAction();
    expect(executeHealAllSpy).toHaveBeenCalledTimes(1);
    const doneZh = ctrl.getState();
    expect(doneZh.actionState).toBe('done');
    expect(doneZh.runtimeBanner?.text).toContain('合规三步自愈');
    expect(doneZh.runtimeMetrics?.[0]?.label).toBe('活跃告警');

    ctrl.setLocale('en', createNetOpsTourScenarios(drivers, 'en'));
    const doneEn = ctrl.getState();
    expect(executeHealAllSpy).toHaveBeenCalledTimes(1);
    expect(doneEn.actionState).toBe('done');
    expect(doneEn.index).toBe(3);
    assertNoCjk(doneEn.step?.title, 'fwActEn.title');
    assertNoCjk(doneEn.runtimeBanner?.text, 'fwActEn.runtimeBanner');
    assertNoCjk(doneEn.runtimeMetrics, 'fwActEn.runtimeMetrics');
    expect(doneEn.runtimeBanner?.text).toContain('Compliant 3-step self-healing');
    expect(doneEn.runtimeMetrics?.[0]?.label).toBe('Active Alarms');

    ctrl.setLocale('zh', createNetOpsTourScenarios(drivers, 'zh'));
    const backZh = ctrl.getState();
    expect(executeHealAllSpy).toHaveBeenCalledTimes(1);
    expect(backZh.runtimeBanner?.text).toBe(doneZh.runtimeBanner?.text);
    expect(backZh.runtimeMetrics).toEqual(doneZh.runtimeMetrics);
  });
});
