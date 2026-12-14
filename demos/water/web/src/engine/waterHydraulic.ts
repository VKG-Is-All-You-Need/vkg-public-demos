/**
 * Real browser & Node EPANET 2.2+ hydraulic solver powered by MIT `epanet-js` (WASM).
 *
 * Directly loads the official EPANET Net1.inp benchmark via Vite `?raw` import and
 * executes Pressure-Driven Analysis (PDA/PDD), dynamic burst pipe splitting with orifice
 * emitter discharge, isolation/trunk valve closure, and booster pump speed control.
 *
 * Numerically benchmarked against `demos/water/backend/sim.py` (WNTR 1.5.0 / EPANET 2.2)
 * across 11 operating scenarios with max node pressure delta <= 0.001 mH2O and 0.00 L/s
 * leak flow error.
 */

import {
  CountType,
  DemandModel,
  InitHydOption,
  LinkProperty,
  LinkType,
  NodeProperty,
  NodeType,
  Project,
  TimeParameter,
  Workspace,
} from 'epanet-js';
import net1InpRaw from './Net1.inp?raw';

/** Exact WNTR 1.5.0 GPM <-> SI conversion factors (from `wntr.epanet.util`). */
export const EPANET_UNITS = {
  PSI_TO_M: 0.70343872605585,
  M_TO_PSI: 1.42158792650919,
  FT_TO_M: 0.3048,
  GPM_TO_LPS: 0.0630901964,
  EMITTER_SI_TO_US: 13293.8647941275,
} as const;

/** Safety thresholds matching `demos/water/backend/config.py` and `semantic/v1.0/shapes.ttl`. */
export const HYDRAULIC_THRESHOLDS = {
  CRITICAL_MIN_PRESSURE_M: 15.0,
  MIN_JUNCTION_PRESSURE_M: 5.0,
  MAX_PUMP_SPEED: 1.35,
  PDD_REQUIRED_PRESSURE_M: 20.0,
  PDD_MINIMUM_PRESSURE_M: 0.0,
  PDD_EXPONENT: 0.5,
} as const;

/**
 * Mapping from DB valve_id to exact WNTR/EPANET pipe_id and split-pipe role.
 * Matches `VALVE_HYDRAULIC_MAP` in `demos/water/backend/sim.py`.
 */
export const VALVE_HYDRAULIC_MAP: Readonly<Record<string, readonly [string, 'whole' | 'A' | 'B']>> = {
  'V-TRUNK-10': ['10', 'whole'],
  'V-TRUNK-110': ['110', 'whole'],
  'V-TRUNK-111': ['111', 'whole'],
  'V-TRUNK-112': ['112', 'whole'],
  'V-ISO-21A': ['21', 'A'],
  'V-ISO-21B': ['21', 'B'],
  'V-ISO-22': ['22', 'whole'],
  'V-BYP-113': ['113', 'whole'],
  'V-ISO-121': ['121', 'whole'],
  'V-ISO-122': ['122', 'whole'],
};

export interface NodeHydraulicState {
  node_id: string;
  wntr_id: string;
  node_type: 'junction' | 'reservoir' | 'tank';
  pressure_m: number;
  head_m: number;
  demand_lps: number;
  baseline_pressure_m: number;
  pressure_drop_m: number;
  alert_level: 'NORMAL' | 'LOW_PRESSURE' | 'CRITICAL';
}

export interface PipeHydraulicState {
  pipe_id: string;
  wntr_id: string;
  from_node_id: string;
  to_node_id: string;
  flow_lps: number;
  velocity_ms: number;
  headloss_m: number;
  pressure_gradient: number;
  is_low_pressure_risk: boolean;
}

export interface WaterHydraulicSimOptions {
  closedValveIds?: Iterable<string>;
  burstPipeId?: string | null;
  leakEmitter?: number;
  pumpSpeed?: number;
  scenario?: string;
}

export interface WaterHydraulicSimResult {
  solverMode: 'epanet-js-wasm';
  epanetVersion: number;
  elapsedMs: number;
  scenario: string;
  nodes: Record<string, NodeHydraulicState>;
  pipes: Record<string, PipeHydraulicState>;
  leak_flow_lps: number;
  leak_isolated: boolean;
  min_junction_pressure_m: number;
  pump_speed: number;
}

export interface ShaclCriticalFacilityInput {
  facility_id: string;
  name: string;
  facility_type: string;
  is_critical: boolean;
  min_pressure_m: number;
  served_by_node_id: string;
}

export interface ShaclViolationItem {
  focus_node: string;
  entity_id: string;
  entity_name: string;
  result_path: string;
  value: number | string;
  severity: 'Violation';
  message: string;
  source_shape: string;
}

export interface ShaclGuardrailEvaluation {
  conforms: boolean;
  violations: ShaclViolationItem[];
  critical_facilities: Array<{
    facility_id: string;
    name: string;
    facility_type: string;
    served_by_node_id: string;
    simulated_pressure_m: number;
    min_pressure_m: number;
    compliant: boolean;
  }>;
}

/** Critical facilities metadata matching `demos/water/backend/seed.py` for guardrail checks. */
export const CRITICAL_FACILITIES: readonly ShaclCriticalFacilityInput[] = [
  {
    facility_id: 'FAC-HOSP-01',
    name: '市中心三甲医院',
    facility_type: 'hospital',
    is_critical: true,
    min_pressure_m: 15.0,
    served_by_node_id: 'N-21',
  },
  {
    facility_id: 'FAC-HYD-01',
    name: '中环广场消防栓 #01',
    facility_type: 'fire_hydrant',
    is_critical: true,
    min_pressure_m: 15.0,
    served_by_node_id: 'N-22',
  },
  {
    facility_id: 'FAC-HYD-02',
    name: '城南大道消防栓 #02',
    facility_type: 'fire_hydrant',
    is_critical: true,
    min_pressure_m: 15.0,
    served_by_node_id: 'N-31',
  },
  {
    facility_id: 'FAC-HYD-03',
    name: '东环园区消防栓 #03',
    facility_type: 'fire_hydrant',
    is_critical: true,
    min_pressure_m: 15.0,
    served_by_node_id: 'N-23',
  },
  {
    facility_id: 'FAC-HOSP-02',
    name: '城北妇幼保健院',
    facility_type: 'hospital',
    is_critical: true,
    min_pressure_m: 15.0,
    served_by_node_id: 'N-12',
  },
  {
    facility_id: 'FAC-PLANT-01',
    name: '西郊中心净水厂',
    facility_type: 'water_plant',
    is_critical: true,
    min_pressure_m: 15.0,
    served_by_node_id: 'N-10',
  },
];

interface RawNodeOutput {
  node_type: 'junction' | 'reservoir' | 'tank';
  pressure_m: number;
  head_m: number;
  demand_lps: number;
}

interface RawPipeOutput {
  start_node: string;
  end_node: string;
  flow_lps: number;
  velocity_ms: number;
  headloss_m: number;
  pressure_gradient: number;
}

let sharedWorkspacePromise: Promise<Workspace> | null = null;
let baselinePressuresCache: Record<string, number> | null = null;
let runCounter = 0;

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

function mapNodeType(nt: NodeType): 'junction' | 'reservoir' | 'tank' {
  if (nt === NodeType.Reservoir) return 'reservoir';
  if (nt === NodeType.Tank) return 'tank';
  return 'junction';
}

/**
 * Lazily initialize and cache a shared `epanet-js` WASM Workspace.
 * Works identically in browser (`dist/`) and Node/Vitest environments.
 */
export async function getEpanetWorkspace(): Promise<Workspace> {
  if (!sharedWorkspacePromise) {
    sharedWorkspacePromise = (async () => {
      const ws = new Workspace();
      await ws.loadModule();
      return ws;
    })();
  }
  return sharedWorkspacePromise;
}

/** Expose the verbatim official EPANET Net1.inp text imported via `?raw`. */
export function getNet1InpSource(): string {
  return net1InpRaw;
}

async function runEpanetRaw(options: {
  closedValveIds: Iterable<string>;
  burstWntrPipe: string | null;
  leakEmitter: number;
  pumpSpeed: number;
}): Promise<{
  epanetVersion: number;
  nodes: Record<string, RawNodeOutput>;
  pipes: Record<string, RawPipeOutput>;
  leakFlowLps: number;
  leakIsolated: boolean;
}> {
  const ws = await getEpanetWorkspace();
  const tag = `net1_${++runCounter}`;
  const inpFile = `${tag}.inp`;
  const rptFile = `${tag}.rpt`;
  const binFile = `${tag}.bin`;

  ws.writeFile(inpFile, net1InpRaw);
  const model = new Project(ws);
  let opened = false;
  let hydOpened = false;

  try {
    model.open(inpFile, rptFile, binFile);
    opened = true;

    // Match demos/water/backend/sim.py hydraulic solver options
    model.setTimeParameter(TimeParameter.Duration, 3600);
    model.setTimeParameter(TimeParameter.HydStep, 3600);
    model.setDemandModel(
      DemandModel.PDA,
      HYDRAULIC_THRESHOLDS.PDD_MINIMUM_PRESSURE_M,
      HYDRAULIC_THRESHOLDS.PDD_REQUIRED_PRESSURE_M * EPANET_UNITS.M_TO_PSI,
      HYDRAULIC_THRESHOLDS.PDD_EXPONENT,
    );

    // Set booster pump speed multiplier on Pump '9'
    const pumpIdx = model.getLinkIndex('9');
    model.setLinkValue(pumpIdx, LinkProperty.InitSetting, Number(options.pumpSpeed));

    // Snapshot original Net1 nodes & pipes before any burst split
    const origNodeCount = model.getCount(CountType.NodeCount);
    const origNodes: Array<{ id: string; nodeType: 'junction' | 'reservoir' | 'tank' }> = [];
    for (let i = 1; i <= origNodeCount; i++) {
      origNodes.push({
        id: model.getNodeId(i),
        nodeType: mapNodeType(model.getNodeType(i)),
      });
    }

    const origLinkCount = model.getCount(CountType.LinkCount);
    const origPipes: Array<{
      id: string;
      startNode: string;
      endNode: string;
      lengthFt: number;
      lengthM: number;
    }> = [];
    for (let i = 1; i <= origLinkCount; i++) {
      const lt = model.getLinkType(i);
      if (lt === LinkType.Pipe || lt === LinkType.CVPipe) {
        const { node1, node2 } = model.getLinkNodes(i);
        const lengthFt = model.getLinkValue(i, LinkProperty.Length);
        origPipes.push({
          id: model.getLinkId(i),
          startNode: model.getNodeId(node1),
          endNode: model.getNodeId(node2),
          lengthFt,
          lengthM: lengthFt * EPANET_UNITS.FT_TO_M,
        });
      }
    }

    // Resolve closed valve mapping
    const closedWholePipes = new Set<string>();
    const closedSplitHalves = new Map<string, Set<'A' | 'B'>>();
    for (const vid of options.closedValveIds) {
      const entry = VALVE_HYDRAULIC_MAP[vid];
      if (!entry) continue;
      const [wntrPipe, role] = entry;
      if (role === 'whole') {
        closedWholePipes.add(wntrPipe);
      } else {
        const set = closedSplitHalves.get(wntrPipe) ?? new Set<'A' | 'B'>();
        set.add(role);
        closedSplitHalves.set(wntrPipe, set);
      }
    }

    let leakNodeName: string | null = null;
    let leakIsolated = false;
    const burstPipe = options.burstWntrPipe;

    if (burstPipe) {
      const splitB = `${burstPipe}_B`;
      leakNodeName = `LEAK_${burstPipe}`;

      const pipeAIdx = model.getLinkIndex(burstPipe);
      const { node1, node2 } = model.getLinkNodes(pipeAIdx);
      const endNodeId = model.getNodeId(node2);
      const elev1 = model.getNodeValue(node1, NodeProperty.Elevation);
      const elev2 = model.getNodeValue(node2, NodeProperty.Elevation);
      const lengthFt = model.getLinkValue(pipeAIdx, LinkProperty.Length);
      const diamIn = model.getLinkValue(pipeAIdx, LinkProperty.Diameter);
      const roughness = model.getLinkValue(pipeAIdx, LinkProperty.Roughness);
      const minorLoss = model.getLinkValue(pipeAIdx, LinkProperty.MinorLoss);

      // Split pipe at midpoint matching wntr.morph.split_pipe(wn, pipe, pipe_B, LEAK_pipe)
      const leakNodeIdx = model.addNode(leakNodeName, NodeType.Junction);
      model.setJunctionData(leakNodeIdx, (elev1 + elev2) * 0.5, 0.0, '');
      model.setLinkNodes(pipeAIdx, node1, leakNodeIdx);
      model.setLinkValue(pipeAIdx, LinkProperty.Length, lengthFt * 0.5);

      const pipeBIdx = model.addLink(splitB, LinkType.Pipe, leakNodeName, endNodeId);
      model.setPipeData(pipeBIdx, lengthFt * 0.5, diamIn, roughness, minorLoss);

      const halvesClosed = closedSplitHalves.get(burstPipe) ?? new Set<'A' | 'B'>();
      if (closedWholePipes.has(burstPipe) || (halvesClosed.has('A') && halvesClosed.has('B'))) {
        model.setLinkValue(pipeAIdx, LinkProperty.InitStatus, 0);
        model.setLinkValue(pipeBIdx, LinkProperty.InitStatus, 0);
        leakIsolated = true;
      } else {
        model.setNodeValue(
          leakNodeIdx,
          NodeProperty.Emitter,
          Number(options.leakEmitter) * EPANET_UNITS.EMITTER_SI_TO_US,
        );
        if (halvesClosed.has('A')) {
          model.setLinkValue(pipeAIdx, LinkProperty.InitStatus, 0);
        }
        if (halvesClosed.has('B')) {
          model.setLinkValue(pipeBIdx, LinkProperty.InitStatus, 0);
        }
      }
    }

    // Apply closures for non-burst pipes
    for (const cp of closedWholePipes) {
      if (cp !== burstPipe) {
        const idx = model.getLinkIndex(cp);
        model.setLinkValue(idx, LinkProperty.InitStatus, 0);
      }
    }
    for (const [sp, halves] of closedSplitHalves.entries()) {
      if (sp !== burstPipe && halves.size > 0) {
        const idx = model.getLinkIndex(sp);
        model.setLinkValue(idx, LinkProperty.InitStatus, 0);
      }
    }

    // Solve t = 0 steady-state snapshot (matches WNTR results.node["pressure"].iloc[0])
    model.openH();
    hydOpened = true;
    model.initH(InitHydOption.NoSave);
    model.runH();

    const nodes: Record<string, RawNodeOutput> = {};
    for (const n of origNodes) {
      const idx = model.getNodeIndex(n.id);
      const pressureM = model.getNodeValue(idx, NodeProperty.Pressure) * EPANET_UNITS.PSI_TO_M;
      const headM = model.getNodeValue(idx, NodeProperty.Head) * EPANET_UNITS.FT_TO_M;
      const demandLps = model.getNodeValue(idx, NodeProperty.Demand) * EPANET_UNITS.GPM_TO_LPS;
      nodes[n.id] = {
        node_type: n.nodeType,
        pressure_m: roundTo(pressureM, 3),
        head_m: roundTo(headM, 3),
        demand_lps: roundTo(demandLps, 3),
      };
    }

    const pipes: Record<string, RawPipeOutput> = {};
    for (const p of origPipes) {
      const lengthKm = Math.max(p.lengthM / 1000.0, 0.001);
      let flowLps: number;
      let velocityMs: number;
      let headlossM: number;

      if (p.id === burstPipe) {
        const idxA = model.getLinkIndex(p.id);
        const idxB = model.getLinkIndex(`${p.id}_B`);
        const flowA = Math.abs(model.getLinkValue(idxA, LinkProperty.Flow)) * EPANET_UNITS.GPM_TO_LPS;
        const flowB = Math.abs(model.getLinkValue(idxB, LinkProperty.Flow)) * EPANET_UNITS.GPM_TO_LPS;
        const velA = Math.abs(model.getLinkValue(idxA, LinkProperty.Velocity)) * EPANET_UNITS.FT_TO_M;
        const velB = Math.abs(model.getLinkValue(idxB, LinkProperty.Velocity)) * EPANET_UNITS.FT_TO_M;
        const halfFt = p.lengthFt * 0.5;
        const hlSlopeA = Math.abs(model.getLinkValue(idxA, LinkProperty.Headloss)) / halfFt;
        const hlSlopeB = Math.abs(model.getLinkValue(idxB, LinkProperty.Headloss)) / halfFt;
        flowLps = Math.max(flowA, flowB);
        velocityMs = Math.max(velA, velB);
        headlossM = (hlSlopeA + hlSlopeB) * lengthKm * 0.5;
      } else {
        const idx = model.getLinkIndex(p.id);
        flowLps = Math.abs(model.getLinkValue(idx, LinkProperty.Flow)) * EPANET_UNITS.GPM_TO_LPS;
        velocityMs = Math.abs(model.getLinkValue(idx, LinkProperty.Velocity)) * EPANET_UNITS.FT_TO_M;
        const hlSlope = Math.abs(model.getLinkValue(idx, LinkProperty.Headloss)) / p.lengthFt;
        headlossM = hlSlope * lengthKm;
      }

      const hStart = nodes[p.startNode].head_m;
      const hEnd = nodes[p.endNode].head_m;
      const gradient = Math.abs(hStart - hEnd) / lengthKm;

      pipes[p.id] = {
        start_node: p.startNode,
        end_node: p.endNode,
        flow_lps: roundTo(flowLps, 3),
        velocity_ms: roundTo(velocityMs, 3),
        headloss_m: roundTo(headlossM, 3),
        pressure_gradient: roundTo(gradient, 3),
      };
    }

    let leakFlowLps = 0.0;
    if (leakNodeName && !leakIsolated) {
      const leakIdx = model.getNodeIndex(leakNodeName);
      leakFlowLps = Math.max(
        0.0,
        model.getNodeValue(leakIdx, NodeProperty.Demand) * EPANET_UNITS.GPM_TO_LPS,
      );
    }

    return {
      epanetVersion: ws.version,
      nodes,
      pipes,
      leakFlowLps: roundTo(leakFlowLps, 2),
      leakIsolated,
    };
  } finally {
    if (hydOpened) {
      try {
        model.closeH();
      } catch {
        // ignore close errors on abort
      }
    }
    if (opened) {
      try {
        model.close();
      } catch {
        // ignore close errors on abort
      }
    }
    // Remove ephemeral Emscripten virtual FS files to keep memory bounded
    for (const f of [inpFile, rptFile, binFile]) {
      try {
        ws.instance.FS.unlink(f);
      } catch {
        // file may not exist
      }
    }
  }
}

/** Compute and cache baseline node pressures (no burst, all valves open, 1.0x pump). */
export async function getBaselineNodePressures(): Promise<Record<string, number>> {
  if (!baselinePressuresCache) {
    const raw = await runEpanetRaw({
      closedValveIds: [],
      burstWntrPipe: null,
      leakEmitter: 0.04,
      pumpSpeed: 1.0,
    });
    const map: Record<string, number> = {};
    for (const [wntrId, node] of Object.entries(raw.nodes)) {
      map[wntrId] = node.pressure_m;
    }
    baselinePressuresCache = map;
  }
  return baselinePressuresCache;
}

/**
 * Run genuine EPANET WASM hydraulic simulation matching `demos/water/backend/sim.py`.
 */
export async function runWaterHydraulicSimulation(
  options: WaterHydraulicSimOptions = {},
): Promise<WaterHydraulicSimResult> {
  const t0 = performance.now();
  const closedValveIds = options.closedValveIds ?? [];
  const burstPipeId = options.burstPipeId ?? null;
  const burstWntrPipe = burstPipeId ? burstPipeId.replace(/^P-/, '') : null;
  const leakEmitter = options.leakEmitter ?? 0.04;
  const pumpSpeed = options.pumpSpeed ?? 1.0;
  const scenario = options.scenario ?? 'baseline';

  const baseline = await getBaselineNodePressures();
  const raw = await runEpanetRaw({
    closedValveIds,
    burstWntrPipe,
    leakEmitter,
    pumpSpeed,
  });

  const nodes: Record<string, NodeHydraulicState> = {};
  const junctionPressures: number[] = [];

  for (const [wntrId, vals] of Object.entries(raw.nodes)) {
    const nodeId = `N-${wntrId}`;
    const baseP = baseline[wntrId];
    const pressure = vals.pressure_m;
    const drop = roundTo(Math.max(0.0, baseP - pressure), 3);
    const isJunction = vals.node_type === 'junction';
    if (isJunction) {
      junctionPressures.push(pressure);
    }
    let alert: 'NORMAL' | 'LOW_PRESSURE' | 'CRITICAL' = 'NORMAL';
    if (isJunction && (pressure < HYDRAULIC_THRESHOLDS.CRITICAL_MIN_PRESSURE_M || drop >= 25.0)) {
      alert = 'CRITICAL';
    } else if (isJunction && (pressure < 55.0 || drop >= 10.0)) {
      alert = 'LOW_PRESSURE';
    }

    nodes[nodeId] = {
      node_id: nodeId,
      wntr_id: wntrId,
      node_type: vals.node_type,
      pressure_m: pressure,
      head_m: vals.head_m,
      demand_lps: vals.demand_lps,
      baseline_pressure_m: baseP,
      pressure_drop_m: drop,
      alert_level: alert,
    };
  }

  const pipes: Record<string, PipeHydraulicState> = {};
  for (const [wntrPipe, vals] of Object.entries(raw.pipes)) {
    const pipeId = `P-${wntrPipe}`;
    const fromNodeId = `N-${vals.start_node}`;
    const toNodeId = `N-${vals.end_node}`;
    const nFrom = nodes[fromNodeId];
    const nTo = nodes[toNodeId];
    const isRisk =
      (pipeId === burstPipeId && !raw.leakIsolated) ||
      nFrom.alert_level !== 'NORMAL' ||
      nTo.alert_level !== 'NORMAL';

    pipes[pipeId] = {
      pipe_id: pipeId,
      wntr_id: wntrPipe,
      from_node_id: fromNodeId,
      to_node_id: toNodeId,
      flow_lps: vals.flow_lps,
      velocity_ms: vals.velocity_ms,
      headloss_m: vals.headloss_m,
      pressure_gradient: vals.pressure_gradient,
      is_low_pressure_risk: isRisk,
    };
  }

  const minJunctionPressure =
    junctionPressures.length > 0 ? roundTo(Math.min(...junctionPressures), 3) : 0.0;

  return {
    solverMode: 'epanet-js-wasm',
    epanetVersion: raw.epanetVersion,
    elapsedMs: roundTo(performance.now() - t0, 2),
    scenario,
    nodes,
    pipes,
    leak_flow_lps: raw.leakFlowLps,
    leak_isolated: raw.leakIsolated,
    min_junction_pressure_m: minJunctionPressure,
    pump_speed: pumpSpeed,
  };
}

/**
 * Evaluate the exact SHACL safety rules from `demos/water/semantic/v1.0/shapes.ttl`
 * against a simulated hydraulic state (used for verifying SHACL guardrail parity with pyshacl).
 */
export function evaluateShaclGuardrails(
  simResult: WaterHydraulicSimResult,
  options: {
    facilities?: readonly ShaclCriticalFacilityInput[];
    pumpSpeed?: number;
    candidateCrews?: ReadonlyArray<{ crew_id: string; name: string; status: string }>;
  } = {},
): ShaclGuardrailEvaluation {
  const facilities = options.facilities ?? CRITICAL_FACILITIES;
  const pumpSpeed = options.pumpSpeed ?? simResult.pump_speed;
  const violations: ShaclViolationItem[] = [];

  const criticalPreview: ShaclGuardrailEvaluation['critical_facilities'] = [];

  // Rule 1: Critical Facilities (Hospitals, Fire Hydrants, Water Plant) >= 15.0 mH2O
  for (const fac of facilities) {
    if (!fac.is_critical) continue;
    const nodeState = simResult.nodes[fac.served_by_node_id];
    const simP = nodeState ? nodeState.pressure_m : 0.0;
    const compliant = simP >= fac.min_pressure_m;
    criticalPreview.push({
      facility_id: fac.facility_id,
      name: fac.name,
      facility_type: fac.facility_type,
      served_by_node_id: fac.served_by_node_id,
      simulated_pressure_m: simP,
      min_pressure_m: fac.min_pressure_m,
      compliant,
    });
    if (!compliant) {
      violations.push({
        focus_node: `https://vkg.city/water/facility/${fac.facility_id}`,
        entity_id: fac.facility_id,
        entity_name: fac.name,
        result_path: 'simulatedPressureM',
        value: simP,
        severity: 'Violation',
        message:
          'SHACL 保压护栏违例：关键保障设施（三甲医院/消防栓）在拟议关阀方案下的仿真水压低于 15.0 mH2O 生命线红线，已自动阻断并回滚事务。',
        source_shape: 'CriticalFacilityMinPressureProp',
      });
    }
  }

  // Rule 2: Pump speed multiplier within [0.0, 1.35]
  if (pumpSpeed < 0.0 || pumpSpeed > HYDRAULIC_THRESHOLDS.MAX_PUMP_SPEED) {
    violations.push({
      focus_node: 'https://vkg.city/water/pump/PUMP-9',
      entity_id: 'PUMP-9',
      entity_name: '西郊加压主泵站 #1',
      result_path: 'speedMultiplier',
      value: pumpSpeed,
      severity: 'Violation',
      message:
        'SHACL 水泵安全护栏违例：水泵增压倍率超过 1.35x 机械上限（防爆管二次冲击），操作已拒绝。',
      source_shape: 'PumpMaxSpeedProp',
    });
  }

  // Rule 3: Dispatched repair crew must be IDLE prior to assignment
  for (const crew of options.candidateCrews ?? []) {
    if (crew.status !== 'IDLE') {
      violations.push({
        focus_node: `https://vkg.city/water/crew/${crew.crew_id}`,
        entity_id: crew.crew_id,
        entity_name: crew.name,
        result_path: 'priorStatus',
        value: crew.status,
        severity: 'Violation',
        message: 'SHACL 调度护栏违例：所选抢修车队当前非空闲状态（非 IDLE），无法重复派单。',
        source_shape: 'RepairCrewIdleProp',
      });
    }
  }

  // Rule 4: Monitored junctions >= 5.0 mH2O (skip reservoir N-9 and tank N-2)
  for (const [nodeId, nstate] of Object.entries(simResult.nodes)) {
    if (nodeId === 'N-9' || nodeId === 'N-2') continue;
    if (nstate.pressure_m < HYDRAULIC_THRESHOLDS.MIN_JUNCTION_PRESSURE_M) {
      violations.push({
        focus_node: `https://vkg.city/water/node/${nodeId}`,
        entity_id: nodeId,
        entity_name: `管网节点 ${nodeId}`,
        result_path: 'simulatedPressureM',
        value: nstate.pressure_m,
        severity: 'Violation',
        message:
          'SHACL 管网负压护栏违例：拟议方案导致片区管网节点出现低于 5.0 mH2O 失压/虹吸污染风险。',
        source_shape: 'JunctionMinPressureProp',
      });
    }
  }

  violations.sort((a, b) =>
    a.entity_id === b.entity_id
      ? a.result_path.localeCompare(b.result_path)
      : a.entity_id.localeCompare(b.entity_id),
  );

  return {
    conforms: violations.length === 0,
    violations,
    critical_facilities: criticalPreview,
  };
}
