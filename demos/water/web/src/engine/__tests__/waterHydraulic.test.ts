import { describe, expect, it } from 'vitest';
import {
  evaluateShaclGuardrails,
  getNet1InpSource,
  runWaterHydraulicSimulation,
  type WaterHydraulicSimOptions,
} from '../waterHydraulic';

interface WntrScenarioBenchmark {
  name: string;
  inputs: WaterHydraulicSimOptions;
  expected: {
    leak_flow_lps: number;
    leak_isolated: boolean;
    min_junction_pressure_m: number;
    nodesP: Record<string, number>;
    pipesV: Record<string, number>;
    pipesQ: Record<string, number>;
    shaclConforms: boolean;
    shaclViolations: number;
  };
}

/**
 * Exact reference values computed by `demos/water/backend/sim.py` (WNTR 1.5.0 / EPANET 2.2)
 * + `demos/water/backend/shacl.py` (rdflib + pyshacl).
 */
const WNTR_BENCHMARKS: readonly WntrScenarioBenchmark[] = [
  {
    name: 'baseline',
    inputs: { closedValveIds: [], burstPipeId: null, leakEmitter: 0.04, pumpSpeed: 1.0, scenario: 'baseline' },
    expected: {
      leak_flow_lps: 0.0,
      leak_isolated: false,
      min_junction_pressure_m: 77.934,
      nodesP: {
        'N-10': 89.717,
        'N-11': 83.89,
        'N-12': 82.317,
        'N-13': 83.476,
        'N-2': 36.576,
        'N-21': 82.767,
        'N-22': 83.539,
        'N-23': 84.931,
        'N-31': 81.501,
        'N-32': 77.934,
        'N-9': 0.0,
      },
      pipesV: {
        'P-10': 0.717,
        'P-11': 0.784,
        'P-110': 0.294,
        'P-111': 0.6,
        'P-112': 0.163,
        'P-113': 0.057,
        'P-12': 0.161,
        'P-121': 0.274,
        'P-122': 0.205,
        'P-21': 0.238,
        'P-22': 0.104,
        'P-31': 0.141,
      },
      pipesQ: {
        'P-10': 117.737,
        'P-11': 77.866,
        'P-110': 48.338,
        'P-111': 30.408,
        'P-112': 11.905,
        'P-113': 1.851,
        'P-12': 8.16,
        'P-121': 8.884,
        'P-122': 3.734,
        'P-21': 12.06,
        'P-22': 7.613,
        'P-31': 2.575,
      },
      shaclConforms: true,
      shaclViolations: 0,
    },
  },
  {
    name: 'burst_p21',
    inputs: { closedValveIds: [], burstPipeId: 'P-21', leakEmitter: 0.04, pumpSpeed: 1.0, scenario: 'burst_P-21' },
    expected: {
      leak_flow_lps: 217.22,
      leak_isolated: false,
      min_junction_pressure_m: 44.511,
      nodesP: {
        'N-10': 85.633,
        'N-11': 79.247,
        'N-12': 82.094,
        'N-13': 76.385,
        'N-2': 36.576,
        'N-21': 44.54,
        'N-22': 59.445,
        'N-23': 62.178,
        'N-31': 44.543,
        'N-32': 44.511,
        'N-9': 0.0,
      },
      pipesV: {
        'P-10': 0.753,
        'P-11': 0.144,
        'P-110': 0.992,
        'P-111': 1.972,
        'P-112': 1.738,
        'P-113': 1.068,
        'P-12': 0.808,
        'P-121': 0.011,
        'P-122': 0.711,
        'P-21': 2.495,
        'P-22': 0.345,
        'P-31': 0.365,
      },
      pipesQ: {
        'P-10': 123.702,
        'P-11': 14.334,
        'P-110': 162.913,
        'P-111': 99.905,
        'P-112': 126.848,
        'P-113': 34.626,
        'P-12': 40.935,
        'P-121': 0.351,
        'P-122': 12.969,
        'P-21': 126.423,
        'P-22': 25.162,
        'P-31': 6.66,
      },
      shaclConforms: true,
      shaclViolations: 0,
    },
  },
  {
    name: 'reckless_close_trunks',
    inputs: {
      closedValveIds: ['V-TRUNK-111', 'V-TRUNK-112'],
      burstPipeId: 'P-21',
      leakEmitter: 0.04,
      pumpSpeed: 1.0,
      scenario: 'action_close_valves',
    },
    expected: {
      leak_flow_lps: 47.4,
      leak_isolated: false,
      min_junction_pressure_m: -0.087,
      nodesP: {
        'N-10': 92.573,
        'N-11': 87.139,
        'N-12': 82.301,
        'N-13': 63.342,
        'N-2': 36.576,
        'N-21': 0.659,
        'N-22': 6.5,
        'N-23': 13.641,
        'N-31': 0.946,
        'N-32': -0.087,
        'N-9': 0.0,
      },
      pipesV: {
        'P-10': 0.691,
        'P-11': 1.046,
        'P-110': 0.138,
        'P-111': 0.0,
        'P-112': 0.0,
        'P-113': 2.02,
        'P-12': 1.417,
        'P-121': 0.123,
        'P-122': 0.294,
        'P-21': 0.891,
        'P-22': 0.791,
        'P-31': 0.294,
      },
      pipesQ: {
        'P-10': 113.38,
        'P-11': 103.917,
        'P-110': 22.643,
        'P-111': 0.0,
        'P-112': 0.0,
        'P-113': 65.501,
        'P-12': 71.81,
        'P-121': 3.984,
        'P-122': 5.357,
        'P-21': 45.135,
        'P-22': 57.685,
        'P-31': 5.357,
      },
      shaclConforms: false,
      shaclViolations: 7,
    },
  },
  {
    name: 'single_close_v_iso_21a',
    inputs: {
      closedValveIds: ['V-ISO-21A'],
      burstPipeId: 'P-21',
      leakEmitter: 0.04,
      pumpSpeed: 1.0,
      scenario: 'single_close_v_iso_21a',
    },
    expected: {
      leak_flow_lps: 154.35,
      leak_isolated: false,
      min_junction_pressure_m: 57.899,
      nodesP: {
        'N-10': 89.571,
        'N-11': 83.724,
        'N-12': 82.205,
        'N-13': 76.066,
        'N-2': 36.576,
        'N-21': 82.42,
        'N-22': 57.899,
        'N-23': 60.75,
        'N-31': 75.826,
        'N-32': 58.632,
        'N-9': 0.0,
      },
      pipesV: {
        'P-10': 0.718,
        'P-11': 0.779,
        'P-110': 0.644,
        'P-111': 0.614,
        'P-112': 1.802,
        'P-113': 1.108,
        'P-12': 0.833,
        'P-121': 0.668,
        'P-122': 0.495,
        'P-21': 3.046,
        'P-22': 0.363,
        'P-31': 0.841,
      },
      pipesQ: {
        'P-10': 117.955,
        'P-11': 77.376,
        'P-110': 105.791,
        'P-111': 31.115,
        'P-112': 131.471,
        'P-113': 35.923,
        'P-12': 42.232,
        'P-121': 21.652,
        'P-122': 9.034,
        'P-21': 154.347,
        'P-22': 26.46,
        'P-31': 15.343,
      },
      shaclConforms: true,
      shaclViolations: 0,
    },
  },
  {
    name: 'single_close_v_iso_21b',
    inputs: {
      closedValveIds: ['V-ISO-21B'],
      burstPipeId: 'P-21',
      leakEmitter: 0.04,
      pumpSpeed: 1.0,
      scenario: 'single_close_v_iso_21b',
    },
    expected: {
      leak_flow_lps: 116.36,
      leak_isolated: false,
      min_junction_pressure_m: 32.738,
      nodesP: {
        'N-10': 85.601,
        'N-11': 79.212,
        'N-12': 82.262,
        'N-13': 82.653,
        'N-2': 36.576,
        'N-21': 32.738,
        'N-22': 81.426,
        'N-23': 82.948,
        'N-31': 34.362,
        'N-32': 47.444,
        'N-9': 0.0,
      },
      pipesV: {
        'P-10': 0.754,
        'P-11': 0.014,
        'P-110': 0.378,
        'P-111': 2.283,
        'P-112': 0.495,
        'P-113': 0.269,
        'P-12': 0.297,
        'P-121': 0.313,
        'P-122': 1.249,
        'P-21': 2.296,
        'P-22': 0.01,
        'P-31': 0.903,
      },
      pipesQ: {
        'P-10': 123.747,
        'P-11': 1.382,
        'P-110': 62.015,
        'P-111': 115.666,
        'P-112': 36.12,
        'P-113': 8.739,
        'P-12': 15.049,
        'P-121': 10.16,
        'P-122': 22.778,
        'P-21': 116.362,
        'P-22': 0.724,
        'P-31': 16.469,
      },
      shaclConforms: true,
      shaclViolations: 0,
    },
  },
  {
    name: 'safe_isolate_pump_1_0',
    inputs: {
      closedValveIds: ['V-ISO-21A', 'V-ISO-21B'],
      burstPipeId: 'P-21',
      leakEmitter: 0.04,
      pumpSpeed: 1.0,
      scenario: 'safe_isolate_pump_1_0',
    },
    expected: {
      leak_flow_lps: 0.0,
      leak_isolated: true,
      min_junction_pressure_m: 78.469,
      nodesP: {
        'N-10': 90.522,
        'N-11': 84.805,
        'N-12': 82.316,
        'N-13': 83.298,
        'N-2': 36.576,
        'N-21': 85.713,
        'N-22': 83.111,
        'N-23': 84.559,
        'N-31': 83.589,
        'N-32': 78.469,
        'N-9': 0.0,
      },
      pipesV: {
        'P-10': 0.71,
        'P-11': 0.864,
        'P-110': 0.287,
        'P-111': 0.419,
        'P-112': 0.263,
        'P-113': 0.117,
        'P-12': 0.2,
        'P-121': 0.362,
        'P-122': 0.048,
        'P-21': 0.0,
        'P-22': 0.078,
        'P-31': 0.298,
      },
      pipesQ: {
        'P-10': 116.527,
        'P-11': 85.853,
        'P-110': 47.127,
        'P-111': 21.21,
        'P-112': 19.154,
        'P-113': 3.8,
        'P-12': 10.109,
        'P-121': 11.746,
        'P-122': 0.872,
        'P-21': 0.0,
        'P-22': 5.663,
        'P-31': 5.437,
      },
      shaclConforms: true,
      shaclViolations: 0,
    },
  },
  {
    name: 'safe_bundle_pump_1_15',
    inputs: {
      closedValveIds: ['V-ISO-21A', 'V-ISO-21B'],
      burstPipeId: 'P-21',
      leakEmitter: 0.04,
      pumpSpeed: 1.15,
      scenario: 'action_emergency_bundle',
    },
    expected: {
      leak_flow_lps: 0.0,
      leak_isolated: true,
      min_junction_pressure_m: 78.973,
      nodesP: {
        'N-10': 98.149,
        'N-11': 89.046,
        'N-12': 82.351,
        'N-13': 83.388,
        'N-2': 36.576,
        'N-21': 89.433,
        'N-22': 83.285,
        'N-23': 84.718,
        'N-31': 86.338,
        'N-32': 78.973,
        'N-9': 0.0,
      },
      pipesV: {
        'P-10': 0.912,
        'P-11': 1.173,
        'P-110': 0.49,
        'P-111': 0.471,
        'P-112': 0.234,
        'P-113': 0.099,
        'P-12': 0.188,
        'P-121': 0.444,
        'P-122': 0.097,
        'P-21': 0.0,
        'P-22': 0.085,
        'P-31': 0.443,
      },
      pipesQ: {
        'P-10': 149.807,
        'P-11': 116.488,
        'P-110': 80.407,
        'P-111': 23.856,
        'P-112': 17.081,
        'P-113': 3.227,
        'P-12': 9.536,
        'P-121': 14.392,
        'P-122': 1.774,
        'P-21': 0.0,
        'P-22': 6.237,
        'P-31': 8.083,
      },
      shaclConforms: true,
      shaclViolations: 0,
    },
  },
  {
    name: 'burst_pump_1_45_overlimit',
    inputs: {
      closedValveIds: [],
      burstPipeId: 'P-21',
      leakEmitter: 0.04,
      pumpSpeed: 1.45,
      scenario: 'burst_pump_1_45_overlimit',
    },
    expected: {
      leak_flow_lps: 221.61,
      leak_isolated: false,
      min_junction_pressure_m: 46.713,
      nodesP: {
        'N-10': 105.302,
        'N-11': 86.946,
        'N-12': 82.251,
        'N-13': 76.693,
        'N-2': 36.576,
        'N-21': 47.558,
        'N-22': 60.183,
        'N-23': 62.874,
        'N-31': 47.548,
        'N-32': 46.713,
        'N-9': 0.0,
      },
      pipesV: {
        'P-10': 1.333,
        'P-11': 1.036,
        'P-110': 0.44,
        'P-111': 2.1,
        'P-112': 1.716,
        'P-113': 1.053,
        'P-12': 0.799,
        'P-121': 0.021,
        'P-122': 0.655,
        'P-21': 2.473,
        'P-22': 0.338,
        'P-31': 0.309,
      },
      pipesQ: {
        'P-10': 218.774,
        'P-11': 102.897,
        'P-110': 72.231,
        'P-111': 106.413,
        'P-112': 125.194,
        'P-113': 34.162,
        'P-12': 40.471,
        'P-121': 0.674,
        'P-122': 11.944,
        'P-21': 125.329,
        'P-22': 24.698,
        'P-31': 5.635,
      },
      shaclConforms: false,
      shaclViolations: 1,
    },
  },
  {
    name: 'baseline_close_trunk_10',
    inputs: {
      closedValveIds: ['V-TRUNK-10'],
      burstPipeId: null,
      leakEmitter: 0.04,
      pumpSpeed: 1.0,
      scenario: 'baseline_close_trunk_10',
    },
    expected: {
      leak_flow_lps: 0.0,
      leak_isolated: false,
      min_junction_pressure_m: 76.515,
      nodesP: {
        'N-10': 129.033,
        'N-11': 78.739,
        'N-12': 82.254,
        'N-13': 83.045,
        'N-2': 36.576,
        'N-21': 80.904,
        'N-22': 82.546,
        'N-23': 84.032,
        'N-31': 79.832,
        'N-32': 76.515,
        'N-9': 0.0,
      },
      pipesV: {
        'P-10': 0.0,
        'P-11': 0.228,
        'P-110': 0.423,
        'P-111': 0.259,
        'P-112': 0.349,
        'P-113': 0.172,
        'P-12': 0.235,
        'P-121': 0.25,
        'P-122': 0.247,
        'P-21': 0.088,
        'P-22': 0.053,
        'P-31': 0.099,
      },
      pipesQ: {
        'P-10': 0.0,
        'P-11': 22.609,
        'P-110': 69.4,
        'P-111': 13.146,
        'P-112': 25.43,
        'P-113': 5.588,
        'P-12': 11.897,
        'P-121': 8.118,
        'P-122': 4.5,
        'P-21': 4.436,
        'P-22': 3.876,
        'P-31': 1.809,
      },
      shaclConforms: true,
      shaclViolations: 0,
    },
  },
  {
    name: 'baseline_pump_1_20',
    inputs: {
      closedValveIds: [],
      burstPipeId: null,
      leakEmitter: 0.04,
      pumpSpeed: 1.2,
      scenario: 'baseline_pump_1_20',
    },
    expected: {
      leak_flow_lps: 0.0,
      leak_isolated: false,
      min_junction_pressure_m: 78.762,
      nodesP: {
        'N-10': 99.005,
        'N-11': 88.443,
        'N-12': 82.367,
        'N-13': 83.661,
        'N-2': 36.576,
        'N-21': 84.422,
        'N-22': 83.857,
        'N-23': 85.185,
        'N-31': 82.836,
        'N-32': 78.762,
        'N-9': 0.0,
      },
      pipesV: {
        'P-10': 0.989,
        'P-11': 1.132,
        'P-110': 0.566,
        'P-111': 0.798,
        'P-112': 0.05,
        'P-113': 0.002,
        'P-12': 0.126,
        'P-121': 0.309,
        'P-122': 0.142,
        'P-21': 0.413,
        'P-22': 0.129,
        'P-31': 0.204,
      },
      pipesQ: {
        'P-10': 162.325,
        'P-11': 112.431,
        'P-110': 92.925,
        'P-111': 40.431,
        'P-112': 3.683,
        'P-113': 0.05,
        'P-12': 6.359,
        'P-121': 10.031,
        'P-122': 2.587,
        'P-21': 20.936,
        'P-22': 9.413,
        'P-31': 3.722,
      },
      shaclConforms: true,
      shaclViolations: 0,
    },
  },
];

describe('epanet-js WASM hydraulic solver vs WNTR 1.5.0 benchmarks', () => {
  it('loads the verbatim official EPANET Net1.inp via ?raw', () => {
    const inp = getNet1InpSource();
    expect(inp).toContain('EPANET Example Network 1');
    expect(inp).toContain('[JUNCTIONS]');
    expect(inp).toContain('[PUMPS]');
    expect(inp).toContain('HEAD 1');
  });

  it.each(WNTR_BENCHMARKS.map((b) => [b.name, b] as const))(
    'matches WNTR 1.5.0 hydraulics & SHACL verdict on scenario %s (ΔP <= 0.002 mH2O)',
    async (_name, bm) => {
      const res = await runWaterHydraulicSimulation(bm.inputs);
      expect(res.solverMode).toBe('epanet-js-wasm');
      expect(res.epanetVersion).toBeGreaterThanOrEqual(20200);
      expect(res.leak_isolated).toBe(bm.expected.leak_isolated);
      expect(Math.abs(res.leak_flow_lps - bm.expected.leak_flow_lps)).toBeLessThanOrEqual(0.01);
      expect(
        Math.abs(res.min_junction_pressure_m - bm.expected.min_junction_pressure_m),
      ).toBeLessThanOrEqual(0.002);

      for (const [nodeId, expP] of Object.entries(bm.expected.nodesP)) {
        const actual = res.nodes[nodeId];
        expect(actual, `missing node ${nodeId}`).toBeDefined();
        expect(Math.abs(actual.pressure_m - expP)).toBeLessThanOrEqual(0.002);
      }

      for (const [pipeId, expV] of Object.entries(bm.expected.pipesV)) {
        const actual = res.pipes[pipeId];
        expect(actual, `missing pipe ${pipeId}`).toBeDefined();
        expect(Math.abs(actual.velocity_ms - expV)).toBeLessThanOrEqual(0.002);
      }

      for (const [pipeId, expQ] of Object.entries(bm.expected.pipesQ)) {
        const actual = res.pipes[pipeId];
        expect(Math.abs(actual.flow_lps - expQ)).toBeLessThanOrEqual(0.002);
      }

      const shacl = evaluateShaclGuardrails(res, { pumpSpeed: bm.inputs.pumpSpeed });
      expect(shacl.conforms).toBe(bm.expected.shaclConforms);
      expect(shacl.violations.length).toBe(bm.expected.shaclViolations);
    },
  );

  it('reproduces full lifecycle: baseline -> burst -> reckless block -> safe bundle -> rollback -> reset', async () => {
    // 1. Baseline
    const baseline = await runWaterHydraulicSimulation({ scenario: 'baseline' });
    expect(baseline.leak_flow_lps).toBe(0);
    expect(baseline.nodes['N-21'].pressure_m).toBeCloseTo(82.767, 2);

    // 2. Inject burst on P-21
    const burst = await runWaterHydraulicSimulation({
      burstPipeId: 'P-21',
      leakEmitter: 0.04,
      pumpSpeed: 1.0,
      scenario: 'burst_P-21',
    });
    expect(burst.leak_flow_lps).toBeCloseTo(217.22, 2);
    expect(burst.nodes['N-21'].pressure_m).toBeCloseTo(44.54, 2);
    expect(burst.nodes['N-21'].alert_level).toBe('CRITICAL');

    // 3. Reckless trunk valve closure -> SHACL hard block (hospital drops to 0.659 mH2O < 15m)
    const reckless = await runWaterHydraulicSimulation({
      closedValveIds: ['V-TRUNK-111', 'V-TRUNK-112'],
      burstPipeId: 'P-21',
      leakEmitter: 0.04,
      pumpSpeed: 1.0,
      scenario: 'reckless_close',
    });
    const recklessShacl = evaluateShaclGuardrails(reckless);
    expect(recklessShacl.conforms).toBe(false);
    expect(recklessShacl.violations.length).toBe(7);
    const hospPreview = recklessShacl.critical_facilities.find((f) => f.facility_id === 'FAC-HOSP-01');
    expect(hospPreview?.compliant).toBe(false);
    expect(hospPreview?.simulated_pressure_m).toBeCloseTo(0.659, 2);

    // 4. Safe emergency bundle (V-ISO-21A/B + 1.15x pump + IDLE CREW-01) -> leak 0, hospital 89.433 mH2O
    const safeBundle = await runWaterHydraulicSimulation({
      closedValveIds: ['V-ISO-21A', 'V-ISO-21B'],
      burstPipeId: 'P-21',
      leakEmitter: 0.04,
      pumpSpeed: 1.15,
      scenario: 'safe_bundle',
    });
    const safeShacl = evaluateShaclGuardrails(safeBundle, {
      pumpSpeed: 1.15,
      candidateCrews: [{ crew_id: 'CREW-01', name: '城中突击抢修一队', status: 'IDLE' }],
    });
    expect(safeShacl.conforms).toBe(true);
    expect(safeBundle.leak_isolated).toBe(true);
    expect(safeBundle.leak_flow_lps).toBe(0);
    expect(safeBundle.nodes['N-21'].pressure_m).toBeCloseTo(89.433, 2);

    // Non-IDLE crew triggers SHACL Rule 3 violation
    const busyCrewShacl = evaluateShaclGuardrails(safeBundle, {
      pumpSpeed: 1.15,
      candidateCrews: [{ crew_id: 'CREW-04', name: '城东综合抢修四队', status: 'ON_SITE' }],
    });
    expect(busyCrewShacl.conforms).toBe(false);
    expect(busyCrewShacl.violations[0].source_shape).toBe('RepairCrewIdleProp');

    // 5. Rollback to burst & reset to baseline produce bit-exact repeatable results
    const rolledBack = await runWaterHydraulicSimulation({
      closedValveIds: [],
      burstPipeId: 'P-21',
      leakEmitter: 0.04,
      pumpSpeed: 1.0,
      scenario: 'rollback',
    });
    expect(rolledBack.leak_flow_lps).toBe(burst.leak_flow_lps);
    expect(rolledBack.nodes['N-21'].pressure_m).toBe(burst.nodes['N-21'].pressure_m);

    const reset = await runWaterHydraulicSimulation({ scenario: 'baseline' });
    expect(reset.nodes['N-21'].pressure_m).toBe(baseline.nodes['N-21'].pressure_m);
    expect(reset.min_junction_pressure_m).toBe(baseline.min_junction_pressure_m);
  });
});
