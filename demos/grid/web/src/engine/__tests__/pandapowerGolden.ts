// Auto-generated golden benchmark from real pandapower 3.5.6 (demos/grid/backend/sim.py) + pyshacl (shapes.ttl)
// DO NOT hand-edit numeric expectations.

export interface PandapowerGoldenBus {
  bus_id: number;
  vm_pu: number;
  va_degree: number;
  p_mw: number;
  q_mvar: number;
  voltage_status: string;
  is_energized: boolean;
}

export interface PandapowerGoldenLine {
  line_id: number;
  is_closed: boolean;
  loading_percent: number;
  i_from_ka: number;
  p_from_mw: number;
  q_from_mvar: number;
  pl_mw: number;
  line_status: string;
}

export interface PandapowerGoldenCase {
  id: string;
  description: string;
  params: {
    loadMultiplier: number;
    trippedLines: number[];
    closedTies: number[];
    shedLoads: Record<string, number>;
    v2gDispatch: Record<string, number>;
  };
  expected: {
    converged: boolean;
    totalLoadMw: number;
    totalLossMw: number;
    minVmPu: number;
    maxLoadingPercent: number;
    minCriticalVmPu: number;
    deenergizedBuses: number[];
    deenergizedCriticalBuses: number[];
    overloadedLines: number[];
    buses: PandapowerGoldenBus[];
    lines: PandapowerGoldenLine[];
  };
  expectedTieShacl: {
    lineId: number;
    conforms: boolean;
    violationPaths: string[];
  } | null;
}

export const PANDAPOWER_GOLDEN_CASES: readonly PandapowerGoldenCase[] = [
  {
    "id": "baseline_1x",
    "description": "初始基准态 (1.00x, 联络线常开)",
    "params": {
      "loadMultiplier": 1.0,
      "trippedLines": [],
      "closedTies": [],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 3.715,
      "totalLossMw": 0.1873,
      "minVmPu": 0.9515,
      "maxLoadingPercent": 56.23,
      "minCriticalVmPu": 0.96001,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -3.90225,
          "q_mvar": -2.42484,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03214,
          "va_degree": 0.0134,
          "p_mw": 0.1,
          "q_mvar": 0.06,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01859,
          "va_degree": 0.0891,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.0114,
          "va_degree": 0.1498,
          "p_mw": 0.12,
          "q_mvar": 0.08,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00429,
          "va_degree": 0.2115,
          "p_mw": 0.06,
          "q_mvar": 0.03,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.98661,
          "va_degree": 0.1239,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98327,
          "va_degree": -0.0891,
          "p_mw": 0.2,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.97861,
          "va_degree": -0.0559,
          "p_mw": 0.2,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.97259,
          "va_degree": -0.1235,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.96701,
          "va_degree": -0.1812,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.96618,
          "va_degree": -0.1746,
          "p_mw": 0.045,
          "q_mvar": 0.03,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.96474,
          "va_degree": -0.164,
          "p_mw": 0.06,
          "q_mvar": 0.035,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.95888,
          "va_degree": -0.2482,
          "p_mw": 0.06,
          "q_mvar": 0.035,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.9567,
          "va_degree": -0.3208,
          "p_mw": 0.12,
          "q_mvar": 0.08,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.95535,
          "va_degree": -0.3555,
          "p_mw": 0.06,
          "q_mvar": 0.01,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.95403,
          "va_degree": -0.3769,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.95209,
          "va_degree": -0.4481,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.9515,
          "va_degree": -0.4569,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.03163,
          "va_degree": 0.0033,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02818,
          "va_degree": -0.0591,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.0275,
          "va_degree": -0.0772,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.02688,
          "va_degree": -0.0962,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01513,
          "va_degree": 0.0602,
          "p_mw": 0.09,
          "q_mvar": 0.05,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.0087,
          "va_degree": -0.0223,
          "p_mw": 0.42,
          "q_mvar": 0.2,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 1.00549,
          "va_degree": -0.0629,
          "p_mw": 0.42,
          "q_mvar": 0.2,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98476,
          "va_degree": 0.1604,
          "p_mw": 0.06,
          "q_mvar": 0.025,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.9823,
          "va_degree": 0.2124,
          "p_mw": 0.06,
          "q_mvar": 0.025,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.97132,
          "va_degree": 0.2891,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.96342,
          "va_degree": 0.3611,
          "p_mw": 0.12,
          "q_mvar": 0.07,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.96001,
          "va_degree": 0.4582,
          "p_mw": 0.2,
          "q_mvar": 0.6,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.95601,
          "va_degree": 0.3804,
          "p_mw": 0.15,
          "q_mvar": 0.07,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.95514,
          "va_degree": 0.3591,
          "p_mw": 0.21,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.95486,
          "va_degree": 0.352,
          "p_mw": 0.06,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 56.23,
          "i_from_ka": 0.20243,
          "p_from_mw": 3.90225,
          "q_from_mvar": 2.42484,
          "pl_mw": 0.01133,
          "line_status": "NORMAL"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 50.0,
          "i_from_ka": 0.17999,
          "p_from_mw": 3.42986,
          "q_from_mvar": 2.19805,
          "pl_mw": 0.04792,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 49.76,
          "i_from_ka": 0.12936,
          "p_from_mw": 2.353,
          "q_from_mvar": 1.67691,
          "pl_mw": 0.01838,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 47.26,
          "i_from_ka": 0.12287,
          "p_from_mw": 2.21463,
          "q_from_mvar": 1.58755,
          "pl_mw": 0.01726,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 46.1,
          "i_from_ka": 0.11986,
          "p_from_mw": 2.13737,
          "q_from_mvar": 1.54876,
          "pl_mw": 0.0353,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 38.69,
          "i_from_ka": 0.05611,
          "p_from_mw": 1.09369,
          "q_from_mvar": 0.5265,
          "pl_mw": 0.00177,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": true,
          "loading_percent": 31.54,
          "i_from_ka": 0.04574,
          "p_from_mw": 0.89192,
          "q_from_mvar": 0.42066,
          "pl_mw": 0.00446,
          "line_status": "NORMAL"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 24.36,
          "i_from_ka": 0.03532,
          "p_from_mw": 0.68746,
          "q_from_mvar": 0.31918,
          "pl_mw": 0.00385,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 30.83,
          "i_from_ka": 0.03238,
          "p_from_mw": 0.6236,
          "q_from_mvar": 0.29641,
          "pl_mw": 0.00328,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 28.02,
          "i_from_ka": 0.02942,
          "p_from_mw": 0.56032,
          "q_from_mvar": 0.27408,
          "pl_mw": 0.00051,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 25.61,
          "i_from_ka": 0.02689,
          "p_from_mw": 0.51481,
          "q_from_mvar": 0.24392,
          "pl_mw": 0.00081,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 22.49,
          "i_from_ka": 0.02362,
          "p_from_mw": 0.454,
          "q_from_mvar": 0.20865,
          "pl_mw": 0.00246,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 19.37,
          "i_from_ka": 0.02033,
          "p_from_mw": 0.39154,
          "q_from_mvar": 0.17171,
          "pl_mw": 0.00067,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 12.97,
          "i_from_ka": 0.01362,
          "p_from_mw": 0.27087,
          "q_from_mvar": 0.09083,
          "pl_mw": 0.00033,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 10.25,
          "i_from_ka": 0.01076,
          "p_from_mw": 0.21054,
          "q_from_mvar": 0.08054,
          "pl_mw": 0.00026,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 7.37,
          "i_from_ka": 0.00774,
          "p_from_mw": 0.15028,
          "q_from_mvar": 0.06035,
          "pl_mw": 0.00023,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 4.5,
          "i_from_ka": 0.00472,
          "p_from_mw": 0.09005,
          "q_from_mvar": 0.04004,
          "pl_mw": 5e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 12.05,
          "i_from_ka": 0.01747,
          "p_from_mw": 0.36106,
          "q_from_mvar": 0.16101,
          "pl_mw": 0.00015,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 9.04,
          "i_from_ka": 0.01311,
          "p_from_mw": 0.27091,
          "q_from_mvar": 0.12086,
          "pl_mw": 0.00078,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 6.03,
          "i_from_ka": 0.00875,
          "p_from_mw": 0.18013,
          "q_from_mvar": 0.08016,
          "pl_mw": 9e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 3.02,
          "i_from_ka": 0.00437,
          "p_from_mw": 0.09004,
          "q_from_mvar": 0.04005,
          "pl_mw": 4e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 32.24,
          "i_from_ka": 0.04675,
          "p_from_mw": 0.93894,
          "q_from_mvar": 0.45673,
          "pl_mw": 0.00296,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 29.06,
          "i_from_ka": 0.04213,
          "p_from_mw": 0.84598,
          "q_from_mvar": 0.40471,
          "pl_mw": 0.00478,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 14.55,
          "i_from_ka": 0.0211,
          "p_from_mw": 0.4212,
          "q_from_mvar": 0.20094,
          "pl_mw": 0.0012,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 54.58,
          "i_from_ka": 0.06276,
          "p_from_mw": 0.94838,
          "q_from_mvar": 0.97179,
          "pl_mw": 0.0024,
          "line_status": "NORMAL"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 52.18,
          "i_from_ka": 0.06001,
          "p_from_mw": 0.88598,
          "q_from_mvar": 0.94557,
          "pl_mw": 0.00307,
          "line_status": "NORMAL"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 49.8,
          "i_from_ka": 0.05727,
          "p_from_mw": 0.82291,
          "q_from_mvar": 0.91901,
          "pl_mw": 0.01042,
          "line_status": "NORMAL"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 47.58,
          "i_from_ka": 0.05471,
          "p_from_mw": 0.75249,
          "q_from_mvar": 0.88982,
          "pl_mw": 0.00722,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 42.23,
          "i_from_ka": 0.04857,
          "p_from_mw": 0.62527,
          "q_from_mvar": 0.81353,
          "pl_mw": 0.00359,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 21.35,
          "i_from_ka": 0.02241,
          "p_from_mw": 0.42168,
          "q_from_mvar": 0.2117,
          "pl_mw": 0.00147,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 13.83,
          "i_from_ka": 0.01452,
          "p_from_mw": 0.27021,
          "q_from_mvar": 0.14025,
          "pl_mw": 0.0002,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 3.28,
          "i_from_ka": 0.00344,
          "p_from_mw": 0.06001,
          "q_from_mvar": 0.04002,
          "pl_mw": 1e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": null
  },
  {
    "id": "summer_peak_l6_trip",
    "description": "夏季高峰 1.45x + L06 故障跳闸 (11母线失电)",
    "params": {
      "loadMultiplier": 1.45,
      "trippedLines": [
        6
      ],
      "closedTies": [],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 4.118,
      "totalLossMw": 0.2163,
      "minVmPu": 0.94079,
      "maxLoadingPercent": 80.08,
      "minCriticalVmPu": 0.0,
      "deenergizedBuses": [
        7,
        8,
        9,
        10,
        11,
        12,
        13,
        14,
        15,
        16,
        17
      ],
      "deenergizedCriticalBuses": [
        8,
        11
      ],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -4.33425,
          "q_mvar": -2.88304,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03177,
          "va_degree": 0.0208,
          "p_mw": 0.145,
          "q_mvar": 0.087,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01701,
          "va_degree": 0.1376,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.01025,
          "va_degree": 0.231,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00376,
          "va_degree": 0.3258,
          "p_mw": 0.087,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.98745,
          "va_degree": 0.3462,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98654,
          "va_degree": 0.2903,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 8,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 9,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 10,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 11,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 12,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 13,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 14,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 15,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 16,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 17,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 18,
          "vm_pu": 1.03103,
          "va_degree": 0.0061,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02601,
          "va_degree": -0.0847,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.02502,
          "va_degree": -0.111,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.02413,
          "va_degree": -0.1387,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01197,
          "va_degree": 0.0956,
          "p_mw": 0.1305,
          "q_mvar": 0.0725,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00258,
          "va_degree": -0.0252,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.99789,
          "va_degree": -0.0849,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98473,
          "va_degree": 0.3995,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.98111,
          "va_degree": 0.4754,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.96498,
          "va_degree": 0.5872,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.95338,
          "va_degree": 0.6931,
          "p_mw": 0.174,
          "q_mvar": 0.1015,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.94836,
          "va_degree": 0.8373,
          "p_mw": 0.29,
          "q_mvar": 0.87,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.94249,
          "va_degree": 0.7214,
          "p_mw": 0.2175,
          "q_mvar": 0.1015,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.94119,
          "va_degree": 0.6897,
          "p_mw": 0.3045,
          "q_mvar": 0.145,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.94079,
          "va_degree": 0.6791,
          "p_mw": 0.087,
          "q_mvar": 0.058,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 63.71,
          "i_from_ka": 0.22937,
          "p_from_mw": 4.33425,
          "q_from_mvar": 2.88304,
          "pl_mw": 0.01455,
          "line_status": "NORMAL"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 54.7,
          "i_from_ka": 0.19693,
          "p_from_mw": 3.65046,
          "q_from_mvar": 2.5545,
          "pl_mw": 0.05736,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 47.64,
          "i_from_ka": 0.12387,
          "p_from_mw": 2.09506,
          "q_from_mvar": 1.80043,
          "pl_mw": 0.01685,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 44.04,
          "i_from_ka": 0.11451,
          "p_from_mw": 1.90421,
          "q_from_mvar": 1.67585,
          "pl_mw": 0.01499,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 42.4,
          "i_from_ka": 0.11024,
          "p_from_mw": 1.80222,
          "q_from_mvar": 1.62472,
          "pl_mw": 0.02986,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 10.34,
          "i_from_ka": 0.01499,
          "p_from_mw": 0.29013,
          "q_from_mvar": 0.14542,
          "pl_mw": 0.00013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 17.5,
          "i_from_ka": 0.02538,
          "p_from_mw": 0.52424,
          "q_from_mvar": 0.23413,
          "pl_mw": 0.00032,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 13.15,
          "i_from_ka": 0.01906,
          "p_from_mw": 0.39342,
          "q_from_mvar": 0.17582,
          "pl_mw": 0.00164,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 8.77,
          "i_from_ka": 0.01271,
          "p_from_mw": 0.26128,
          "q_from_mvar": 0.11635,
          "pl_mw": 0.0002,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.39,
          "i_from_ka": 0.00636,
          "p_from_mw": 0.13059,
          "q_from_mvar": 0.05811,
          "pl_mw": 9e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 47.05,
          "i_from_ka": 0.06822,
          "p_from_mw": 1.36755,
          "q_from_mvar": 0.66685,
          "pl_mw": 0.0063,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 42.42,
          "i_from_ka": 0.06151,
          "p_from_mw": 1.23075,
          "q_from_mvar": 0.59005,
          "pl_mw": 0.01019,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 21.26,
          "i_from_ka": 0.03083,
          "p_from_mw": 0.61155,
          "q_from_mvar": 0.292,
          "pl_mw": 0.00255,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 80.08,
          "i_from_ka": 0.09209,
          "p_from_mw": 1.39523,
          "q_from_mvar": 1.42452,
          "pl_mw": 0.00516,
          "line_status": "WARNING"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 76.6,
          "i_from_ka": 0.08809,
          "p_from_mw": 1.30307,
          "q_from_mvar": 1.38564,
          "pl_mw": 0.00662,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 73.14,
          "i_from_ka": 0.08411,
          "p_from_mw": 1.20945,
          "q_from_mvar": 1.34603,
          "pl_mw": 0.02248,
          "line_status": "WARNING"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 69.89,
          "i_from_ka": 0.08038,
          "p_from_mw": 1.09997,
          "q_from_mvar": 1.29721,
          "pl_mw": 0.01559,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 62.06,
          "i_from_ka": 0.07137,
          "p_from_mw": 0.91039,
          "q_from_mvar": 1.18213,
          "pl_mw": 0.00776,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 31.41,
          "i_from_ka": 0.03298,
          "p_from_mw": 0.61263,
          "q_from_mvar": 0.30818,
          "pl_mw": 0.00318,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 20.35,
          "i_from_ka": 0.02137,
          "p_from_mw": 0.39195,
          "q_from_mvar": 0.20354,
          "pl_mw": 0.00043,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 4.83,
          "i_from_ka": 0.00507,
          "p_from_mw": 0.08703,
          "q_from_mvar": 0.05804,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": null
  },
  {
    "id": "summer_peak_l6_tie35_danger",
    "description": "1.45x + L06 跳闸 + 危险闭合 TIE-35 (过载+欠压拒停)",
    "params": {
      "loadMultiplier": 1.45,
      "trippedLines": [
        6
      ],
      "closedTies": [
        35
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 5.3868,
      "totalLossMw": 0.7329,
      "minVmPu": 0.7668,
      "maxLoadingPercent": 155.44,
      "minCriticalVmPu": 0.7701,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [
        0,
        24,
        25,
        26,
        27,
        28,
        29,
        30,
        35
      ],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -6.11962,
          "q_mvar": -3.87307,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.0305,
          "va_degree": 0.0233,
          "p_mw": 0.145,
          "q_mvar": 0.087,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.00894,
          "va_degree": 0.1548,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 0.99717,
          "va_degree": 0.2607,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 0.98546,
          "va_degree": 0.3697,
          "p_mw": 0.087,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.95622,
          "va_degree": 0.2355,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.95528,
          "va_degree": 0.1759,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.7668,
          "va_degree": -2.0374,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.7701,
          "va_degree": -1.9979,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.77435,
          "va_degree": -1.9395,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.7752,
          "va_degree": -1.9455,
          "p_mw": 0.06525,
          "q_mvar": 0.0435,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.77705,
          "va_degree": -1.9616,
          "p_mw": 0.087,
          "q_mvar": 0.05075,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.78716,
          "va_degree": -1.7997,
          "p_mw": 0.087,
          "q_mvar": 0.05075,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.79225,
          "va_degree": -1.6181,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.79838,
          "va_degree": -1.512,
          "p_mw": 0.087,
          "q_mvar": 0.0145,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.80625,
          "va_degree": -1.4195,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.82418,
          "va_degree": -0.7871,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.8333,
          "va_degree": -0.6556,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.02976,
          "va_degree": 0.0086,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02473,
          "va_degree": -0.0825,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.02374,
          "va_degree": -0.1088,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.02284,
          "va_degree": -0.1366,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.00385,
          "va_degree": 0.1122,
          "p_mw": 0.1305,
          "q_mvar": 0.0725,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 0.99438,
          "va_degree": -0.0106,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.98966,
          "va_degree": -0.0713,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.95075,
          "va_degree": 0.2971,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.94328,
          "va_degree": 0.3854,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.91049,
          "va_degree": 0.2806,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.88632,
          "va_degree": 0.2225,
          "p_mw": 0.174,
          "q_mvar": 0.1015,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.8745,
          "va_degree": 0.3937,
          "p_mw": 0.29,
          "q_mvar": 0.87,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.8535,
          "va_degree": -0.0506,
          "p_mw": 0.2175,
          "q_mvar": 0.1015,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.84718,
          "va_degree": -0.2269,
          "p_mw": 0.3045,
          "q_mvar": 0.145,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.84073,
          "va_degree": -0.483,
          "p_mw": 0.087,
          "q_mvar": 0.058,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 88.64,
          "i_from_ka": 0.31911,
          "p_from_mw": 6.11962,
          "q_from_mvar": 3.87307,
          "pl_mw": 0.02817,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 79.59,
          "i_from_ka": 0.28651,
          "p_from_mw": 5.42221,
          "q_from_mvar": 3.53758,
          "pl_mw": 0.12141,
          "line_status": "WARNING"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 81.59,
          "i_from_ka": 0.21213,
          "p_from_mw": 3.80244,
          "q_from_mvar": 2.75065,
          "pl_mw": 0.04941,
          "line_status": "WARNING"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 77.91,
          "i_from_ka": 0.20257,
          "p_from_mw": 3.57903,
          "q_from_mvar": 2.60949,
          "pl_mw": 0.04691,
          "line_status": "WARNING"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 76.21,
          "i_from_ka": 0.19813,
          "p_from_mw": 3.44511,
          "q_from_mvar": 2.54209,
          "pl_mw": 0.09645,
          "line_status": "WARNING"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 10.67,
          "i_from_ka": 0.01548,
          "p_from_mw": 0.29013,
          "q_from_mvar": 0.14544,
          "pl_mw": 0.00013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 13.3,
          "i_from_ka": 0.01928,
          "p_from_mw": -0.29,
          "q_from_mvar": -0.145,
          "pl_mw": 0.00115,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 23.5,
          "i_from_ka": 0.02467,
          "p_from_mw": -0.37815,
          "q_from_mvar": -0.17483,
          "pl_mw": 0.00191,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 28.61,
          "i_from_ka": 0.03004,
          "p_from_mw": -0.46706,
          "q_from_mvar": -0.20518,
          "pl_mw": 0.00053,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 32.95,
          "i_from_ka": 0.0346,
          "p_from_mw": -0.53284,
          "q_from_mvar": -0.24885,
          "pl_mw": 0.00134,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 38.56,
          "i_from_ka": 0.04049,
          "p_from_mw": -0.62118,
          "q_from_mvar": -0.30005,
          "pl_mw": 0.00722,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 44.1,
          "i_from_ka": 0.04631,
          "p_from_mw": -0.7154,
          "q_from_mvar": -0.35648,
          "pl_mw": 0.00348,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 55.5,
          "i_from_ka": 0.05827,
          "p_from_mw": -0.89289,
          "q_from_mvar": -0.47706,
          "pl_mw": 0.00602,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 60.06,
          "i_from_ka": 0.06306,
          "p_from_mw": -0.98591,
          "q_from_mvar": -0.49692,
          "pl_mw": 0.0089,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 64.95,
          "i_from_ka": 0.0682,
          "p_from_mw": -1.08181,
          "q_from_mvar": -0.53242,
          "pl_mw": 0.01799,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 69.74,
          "i_from_ka": 0.07322,
          "p_from_mw": -1.1868,
          "q_from_mvar": -0.58544,
          "pl_mw": 0.01177,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 17.52,
          "i_from_ka": 0.02541,
          "p_from_mw": 0.52425,
          "q_from_mvar": 0.23413,
          "pl_mw": 0.00032,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 13.16,
          "i_from_ka": 0.01908,
          "p_from_mw": 0.39343,
          "q_from_mvar": 0.17583,
          "pl_mw": 0.00164,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 8.78,
          "i_from_ka": 0.01273,
          "p_from_mw": 0.26129,
          "q_from_mvar": 0.11635,
          "pl_mw": 0.0002,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.39,
          "i_from_ka": 0.00637,
          "p_from_mw": 0.13059,
          "q_from_mvar": 0.05811,
          "pl_mw": 9e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 47.44,
          "i_from_ka": 0.06879,
          "p_from_mw": 1.36786,
          "q_from_mvar": 0.66709,
          "pl_mw": 0.00641,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 42.77,
          "i_from_ka": 0.06202,
          "p_from_mw": 1.23096,
          "q_from_mvar": 0.59021,
          "pl_mw": 0.01036,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 21.44,
          "i_from_ka": 0.03108,
          "p_from_mw": 0.6116,
          "q_from_mvar": 0.29203,
          "pl_mw": 0.0026,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 155.44,
          "i_from_ka": 0.17876,
          "p_from_mw": 2.97152,
          "q_from_mvar": 2.28438,
          "pl_mw": 0.01946,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 151.65,
          "i_from_ka": 0.17439,
          "p_from_mw": 2.86506,
          "q_from_mvar": 2.23822,
          "pl_mw": 0.02593,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 147.83,
          "i_from_ka": 0.17,
          "p_from_mw": 2.75213,
          "q_from_mvar": 2.18877,
          "pl_mw": 0.09182,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 144.08,
          "i_from_ka": 0.16569,
          "p_from_mw": 2.57331,
          "q_from_mvar": 2.07881,
          "pl_mw": 0.06624,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 135.18,
          "i_from_ka": 0.15545,
          "p_from_mw": 2.33308,
          "q_from_mvar": 1.91961,
          "pl_mw": 0.03679,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 112.03,
          "i_from_ka": 0.11763,
          "p_from_mw": 2.00628,
          "q_from_mvar": 1.03087,
          "pl_mw": 0.04045,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 99.82,
          "i_from_ka": 0.10481,
          "p_from_mw": 1.74834,
          "q_from_mvar": 0.88939,
          "pl_mw": 0.01023,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 82.53,
          "i_from_ka": 0.08666,
          "p_from_mw": 1.4336,
          "q_from_mvar": 0.73247,
          "pl_mw": 0.00768,
          "line_status": "WARNING"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": true,
          "loading_percent": 85.3,
          "i_from_ka": 0.08103,
          "p_from_mw": -1.32907,
          "q_from_mvar": -0.65267,
          "pl_mw": 0.00985,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 35,
      "conforms": false,
      "violationPaths": [
        "simulatedMaxLoadingPercent",
        "simulatedMinCriticalBusVmPu"
      ]
    }
  },
  {
    "id": "summer_peak_l6_tie32_safe",
    "description": "1.45x + L06 跳闸 + 合规闭合 TIE-32 (全网复电放行)",
    "params": {
      "loadMultiplier": 1.45,
      "trippedLines": [
        6
      ],
      "closedTies": [
        32
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 5.3868,
      "totalLossMw": 0.3245,
      "minVmPu": 0.93425,
      "maxLoadingPercent": 82.45,
      "minCriticalVmPu": 0.94731,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -5.71119,
          "q_mvar": -3.5716,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03081,
          "va_degree": 0.0204,
          "p_mw": 0.145,
          "q_mvar": 0.087,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01604,
          "va_degree": 0.1374,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.00927,
          "va_degree": 0.231,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00277,
          "va_degree": 0.326,
          "p_mw": 0.087,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.98644,
          "va_degree": 0.3464,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98553,
          "va_degree": 0.2904,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.9742,
          "va_degree": -1.0672,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.96534,
          "va_degree": -1.1663,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.95712,
          "va_degree": -1.2515,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.9559,
          "va_degree": -1.2415,
          "p_mw": 0.06525,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.95378,
          "va_degree": -1.2255,
          "p_mw": 0.087,
          "q_mvar": 0.05075,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.94513,
          "va_degree": -1.3507,
          "p_mw": 0.087,
          "q_mvar": 0.05075,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.94192,
          "va_degree": -1.4591,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.93992,
          "va_degree": -1.5111,
          "p_mw": 0.087,
          "q_mvar": 0.0145,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.93798,
          "va_degree": -1.5432,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.93511,
          "va_degree": -1.6501,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.93425,
          "va_degree": -1.6634,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.02807,
          "va_degree": -0.0287,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.00502,
          "va_degree": -0.4071,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 0.9987,
          "va_degree": -0.5665,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 0.99778,
          "va_degree": -0.5956,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01099,
          "va_degree": 0.0954,
          "p_mw": 0.1305,
          "q_mvar": 0.0725,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00159,
          "va_degree": -0.0257,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.9969,
          "va_degree": -0.0855,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98372,
          "va_degree": 0.3998,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.9801,
          "va_degree": 0.4759,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.96394,
          "va_degree": 0.588,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.95234,
          "va_degree": 0.6941,
          "p_mw": 0.174,
          "q_mvar": 0.1015,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.94731,
          "va_degree": 0.8386,
          "p_mw": 0.29,
          "q_mvar": 0.87,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.94143,
          "va_degree": 0.7225,
          "p_mw": 0.2175,
          "q_mvar": 0.1015,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.94013,
          "va_degree": 0.6907,
          "p_mw": 0.3045,
          "q_mvar": 0.145,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.93973,
          "va_degree": 0.6801,
          "p_mw": 0.087,
          "q_mvar": 0.058,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 82.45,
          "i_from_ka": 0.2968,
          "p_from_mw": 5.71119,
          "q_from_mvar": 3.5716,
          "pl_mw": 0.02437,
          "line_status": "WARNING"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 54.76,
          "i_from_ka": 0.19714,
          "p_from_mw": 3.65089,
          "q_from_mvar": 2.55479,
          "pl_mw": 0.05748,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 47.69,
          "i_from_ka": 0.124,
          "p_from_mw": 2.09533,
          "q_from_mvar": 1.80063,
          "pl_mw": 0.01688,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 44.09,
          "i_from_ka": 0.11463,
          "p_from_mw": 1.90444,
          "q_from_mvar": 1.67603,
          "pl_mw": 0.01502,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 42.45,
          "i_from_ka": 0.11036,
          "p_from_mw": 1.80242,
          "q_from_mvar": 1.62488,
          "pl_mw": 0.02993,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 10.35,
          "i_from_ka": 0.015,
          "p_from_mw": 0.29013,
          "q_from_mvar": 0.14542,
          "pl_mw": 0.00013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 35.83,
          "i_from_ka": 0.05196,
          "p_from_mw": 1.00577,
          "q_from_mvar": 0.46942,
          "pl_mw": 0.00834,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 45.39,
          "i_from_ka": 0.04766,
          "p_from_mw": 0.91043,
          "q_from_mvar": 0.43442,
          "pl_mw": 0.00711,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 41.26,
          "i_from_ka": 0.04332,
          "p_from_mw": 0.81631,
          "q_from_mvar": 0.40038,
          "pl_mw": 0.00111,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 37.73,
          "i_from_ka": 0.03962,
          "p_from_mw": 0.74996,
          "q_from_mvar": 0.35651,
          "pl_mw": 0.00176,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 33.16,
          "i_from_ka": 0.03482,
          "p_from_mw": 0.66119,
          "q_from_mvar": 0.30518,
          "pl_mw": 0.00534,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 28.56,
          "i_from_ka": 0.02999,
          "p_from_mw": 0.56885,
          "q_from_mvar": 0.25023,
          "pl_mw": 0.00146,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 19.14,
          "i_from_ka": 0.0201,
          "p_from_mw": 0.39339,
          "q_from_mvar": 0.13231,
          "pl_mw": 0.00072,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 15.13,
          "i_from_ka": 0.01588,
          "p_from_mw": 0.30568,
          "q_from_mvar": 0.11717,
          "pl_mw": 0.00056,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 10.89,
          "i_from_ka": 0.01143,
          "p_from_mw": 0.21811,
          "q_from_mvar": 0.08776,
          "pl_mw": 0.00051,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 6.64,
          "i_from_ka": 0.00697,
          "p_from_mw": 0.13061,
          "q_from_mvar": 0.05808,
          "pl_mw": 0.00011,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 64.13,
          "i_from_ka": 0.09298,
          "p_from_mw": 1.89093,
          "q_from_mvar": 0.91739,
          "pl_mw": 0.00425,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 59.76,
          "i_from_ka": 0.08665,
          "p_from_mw": 1.75618,
          "q_from_mvar": 0.85533,
          "pl_mw": 0.03388,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 55.29,
          "i_from_ka": 0.08017,
          "p_from_mw": 1.59179,
          "q_from_mvar": 0.7668,
          "pl_mw": 0.0079,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.5,
          "i_from_ka": 0.00653,
          "p_from_mw": 0.13059,
          "q_from_mvar": 0.05812,
          "pl_mw": 9e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 47.1,
          "i_from_ka": 0.06829,
          "p_from_mw": 1.36758,
          "q_from_mvar": 0.66688,
          "pl_mw": 0.00631,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 42.46,
          "i_from_ka": 0.06157,
          "p_from_mw": 1.23077,
          "q_from_mvar": 0.59007,
          "pl_mw": 0.01021,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 21.28,
          "i_from_ka": 0.03086,
          "p_from_mw": 0.61156,
          "q_from_mvar": 0.292,
          "pl_mw": 0.00256,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 80.17,
          "i_from_ka": 0.09219,
          "p_from_mw": 1.39537,
          "q_from_mvar": 1.42463,
          "pl_mw": 0.00518,
          "line_status": "WARNING"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 76.68,
          "i_from_ka": 0.08819,
          "p_from_mw": 1.30319,
          "q_from_mvar": 1.38574,
          "pl_mw": 0.00663,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 73.22,
          "i_from_ka": 0.08421,
          "p_from_mw": 1.20956,
          "q_from_mvar": 1.34612,
          "pl_mw": 0.02253,
          "line_status": "WARNING"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 69.97,
          "i_from_ka": 0.08047,
          "p_from_mw": 1.10003,
          "q_from_mvar": 1.29726,
          "pl_mw": 0.01562,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 62.13,
          "i_from_ka": 0.07145,
          "p_from_mw": 0.91041,
          "q_from_mvar": 1.18215,
          "pl_mw": 0.00777,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 31.44,
          "i_from_ka": 0.03301,
          "p_from_mw": 0.61264,
          "q_from_mvar": 0.30819,
          "pl_mw": 0.00319,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 20.38,
          "i_from_ka": 0.02139,
          "p_from_mw": 0.39195,
          "q_from_mvar": 0.20354,
          "pl_mw": 0.00043,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 4.83,
          "i_from_ka": 0.00507,
          "p_from_mw": 0.08703,
          "q_from_mvar": 0.05804,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": true,
          "loading_percent": 47.95,
          "i_from_ka": 0.06713,
          "p_from_mw": 1.32281,
          "q_from_mvar": 0.64146,
          "pl_mw": 0.02704,
          "line_status": "NORMAL"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 32,
      "conforms": true,
      "violationPaths": []
    }
  },
  {
    "id": "summer_peak_l6_tie33_island_loop",
    "description": "1.45x + L06 跳闸 + 闭合 TIE-33 (孤岛内成环仍失电)",
    "params": {
      "loadMultiplier": 1.45,
      "trippedLines": [
        6
      ],
      "closedTies": [
        33
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 4.118,
      "totalLossMw": 0.2163,
      "minVmPu": 0.94079,
      "maxLoadingPercent": 80.08,
      "minCriticalVmPu": 0.0,
      "deenergizedBuses": [
        7,
        8,
        9,
        10,
        11,
        12,
        13,
        14,
        15,
        16,
        17
      ],
      "deenergizedCriticalBuses": [
        8,
        11
      ],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -4.33425,
          "q_mvar": -2.88304,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03177,
          "va_degree": 0.0208,
          "p_mw": 0.145,
          "q_mvar": 0.087,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01701,
          "va_degree": 0.1376,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.01025,
          "va_degree": 0.231,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00376,
          "va_degree": 0.3258,
          "p_mw": 0.087,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.98745,
          "va_degree": 0.3462,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98654,
          "va_degree": 0.2903,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 8,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 9,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 10,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 11,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 12,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 13,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 14,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 15,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 16,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 17,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 18,
          "vm_pu": 1.03103,
          "va_degree": 0.0061,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02601,
          "va_degree": -0.0847,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.02502,
          "va_degree": -0.111,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.02413,
          "va_degree": -0.1387,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01197,
          "va_degree": 0.0956,
          "p_mw": 0.1305,
          "q_mvar": 0.0725,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00258,
          "va_degree": -0.0252,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.99789,
          "va_degree": -0.0849,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98473,
          "va_degree": 0.3995,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.98111,
          "va_degree": 0.4754,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.96498,
          "va_degree": 0.5872,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.95338,
          "va_degree": 0.6931,
          "p_mw": 0.174,
          "q_mvar": 0.1015,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.94836,
          "va_degree": 0.8373,
          "p_mw": 0.29,
          "q_mvar": 0.87,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.94249,
          "va_degree": 0.7214,
          "p_mw": 0.2175,
          "q_mvar": 0.1015,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.94119,
          "va_degree": 0.6897,
          "p_mw": 0.3045,
          "q_mvar": 0.145,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.94079,
          "va_degree": 0.6791,
          "p_mw": 0.087,
          "q_mvar": 0.058,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 63.71,
          "i_from_ka": 0.22937,
          "p_from_mw": 4.33425,
          "q_from_mvar": 2.88304,
          "pl_mw": 0.01455,
          "line_status": "NORMAL"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 54.7,
          "i_from_ka": 0.19693,
          "p_from_mw": 3.65046,
          "q_from_mvar": 2.5545,
          "pl_mw": 0.05736,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 47.64,
          "i_from_ka": 0.12387,
          "p_from_mw": 2.09506,
          "q_from_mvar": 1.80043,
          "pl_mw": 0.01685,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 44.04,
          "i_from_ka": 0.11451,
          "p_from_mw": 1.90421,
          "q_from_mvar": 1.67585,
          "pl_mw": 0.01499,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 42.4,
          "i_from_ka": 0.11024,
          "p_from_mw": 1.80222,
          "q_from_mvar": 1.62472,
          "pl_mw": 0.02986,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 10.34,
          "i_from_ka": 0.01499,
          "p_from_mw": 0.29013,
          "q_from_mvar": 0.14542,
          "pl_mw": 0.00013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 17.5,
          "i_from_ka": 0.02538,
          "p_from_mw": 0.52424,
          "q_from_mvar": 0.23413,
          "pl_mw": 0.00032,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 13.15,
          "i_from_ka": 0.01906,
          "p_from_mw": 0.39342,
          "q_from_mvar": 0.17582,
          "pl_mw": 0.00164,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 8.77,
          "i_from_ka": 0.01271,
          "p_from_mw": 0.26128,
          "q_from_mvar": 0.11635,
          "pl_mw": 0.0002,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.39,
          "i_from_ka": 0.00636,
          "p_from_mw": 0.13059,
          "q_from_mvar": 0.05811,
          "pl_mw": 9e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 47.05,
          "i_from_ka": 0.06822,
          "p_from_mw": 1.36755,
          "q_from_mvar": 0.66685,
          "pl_mw": 0.0063,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 42.42,
          "i_from_ka": 0.06151,
          "p_from_mw": 1.23075,
          "q_from_mvar": 0.59005,
          "pl_mw": 0.01019,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 21.26,
          "i_from_ka": 0.03083,
          "p_from_mw": 0.61155,
          "q_from_mvar": 0.292,
          "pl_mw": 0.00255,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 80.08,
          "i_from_ka": 0.09209,
          "p_from_mw": 1.39523,
          "q_from_mvar": 1.42452,
          "pl_mw": 0.00516,
          "line_status": "WARNING"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 76.6,
          "i_from_ka": 0.08809,
          "p_from_mw": 1.30307,
          "q_from_mvar": 1.38564,
          "pl_mw": 0.00662,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 73.14,
          "i_from_ka": 0.08411,
          "p_from_mw": 1.20945,
          "q_from_mvar": 1.34603,
          "pl_mw": 0.02248,
          "line_status": "WARNING"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 69.89,
          "i_from_ka": 0.08038,
          "p_from_mw": 1.09997,
          "q_from_mvar": 1.29721,
          "pl_mw": 0.01559,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 62.06,
          "i_from_ka": 0.07137,
          "p_from_mw": 0.91039,
          "q_from_mvar": 1.18213,
          "pl_mw": 0.00776,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 31.41,
          "i_from_ka": 0.03298,
          "p_from_mw": 0.61263,
          "q_from_mvar": 0.30818,
          "pl_mw": 0.00318,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 20.35,
          "i_from_ka": 0.02137,
          "p_from_mw": 0.39195,
          "q_from_mvar": 0.20354,
          "pl_mw": 0.00043,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 4.83,
          "i_from_ka": 0.00507,
          "p_from_mw": 0.08703,
          "q_from_mvar": 0.05804,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 33,
      "conforms": false,
      "violationPaths": [
        "deenergizedCriticalBusCount",
        "simulatedMinCriticalBusVmPu"
      ]
    }
  },
  {
    "id": "summer_peak_l6_tie34_safe",
    "description": "1.45x + L06 跳闸 + 闭合 TIE-34 (北环备用转供)",
    "params": {
      "loadMultiplier": 1.45,
      "trippedLines": [
        6
      ],
      "closedTies": [
        34
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 5.3868,
      "totalLossMw": 0.3203,
      "minVmPu": 0.93973,
      "maxLoadingPercent": 82.43,
      "minCriticalVmPu": 0.94731,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -5.70709,
          "q_mvar": -3.57617,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03081,
          "va_degree": 0.0206,
          "p_mw": 0.145,
          "q_mvar": 0.087,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01604,
          "va_degree": 0.1376,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.00927,
          "va_degree": 0.2312,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00277,
          "va_degree": 0.3262,
          "p_mw": 0.087,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.98644,
          "va_degree": 0.3466,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98553,
          "va_degree": 0.2906,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.9555,
          "va_degree": -1.4282,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.95815,
          "va_degree": -1.4027,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.96156,
          "va_degree": -1.365,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.96224,
          "va_degree": -1.3688,
          "p_mw": 0.06525,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.96373,
          "va_degree": -1.3792,
          "p_mw": 0.087,
          "q_mvar": 0.05075,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.95517,
          "va_degree": -1.5018,
          "p_mw": 0.087,
          "q_mvar": 0.05075,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.95199,
          "va_degree": -1.608,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.95002,
          "va_degree": -1.6588,
          "p_mw": 0.087,
          "q_mvar": 0.0145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.9481,
          "va_degree": -1.6903,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.94526,
          "va_degree": -1.7949,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.9444,
          "va_degree": -1.8079,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.02807,
          "va_degree": -0.028,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.00502,
          "va_degree": -0.4021,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 0.9987,
          "va_degree": -0.5601,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 0.98817,
          "va_degree": -0.8714,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01099,
          "va_degree": 0.0956,
          "p_mw": 0.1305,
          "q_mvar": 0.0725,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00159,
          "va_degree": -0.0255,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.9969,
          "va_degree": -0.0853,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98372,
          "va_degree": 0.4,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.9801,
          "va_degree": 0.4761,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.96395,
          "va_degree": 0.5882,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.95234,
          "va_degree": 0.6943,
          "p_mw": 0.174,
          "q_mvar": 0.1015,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.94731,
          "va_degree": 0.8388,
          "p_mw": 0.29,
          "q_mvar": 0.87,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.94143,
          "va_degree": 0.7227,
          "p_mw": 0.2175,
          "q_mvar": 0.1015,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.94013,
          "va_degree": 0.6909,
          "p_mw": 0.3045,
          "q_mvar": 0.145,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.93973,
          "va_degree": 0.6803,
          "p_mw": 0.087,
          "q_mvar": 0.058,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 82.43,
          "i_from_ka": 0.29676,
          "p_from_mw": 5.70709,
          "q_from_mvar": 3.57617,
          "pl_mw": 0.02436,
          "line_status": "WARNING"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 54.76,
          "i_from_ka": 0.19714,
          "p_from_mw": 3.65089,
          "q_from_mvar": 2.55479,
          "pl_mw": 0.05748,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 47.69,
          "i_from_ka": 0.124,
          "p_from_mw": 2.09533,
          "q_from_mvar": 1.80063,
          "pl_mw": 0.01688,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 44.09,
          "i_from_ka": 0.11463,
          "p_from_mw": 1.90444,
          "q_from_mvar": 1.67603,
          "pl_mw": 0.01502,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 42.45,
          "i_from_ka": 0.11036,
          "p_from_mw": 1.80242,
          "q_from_mvar": 1.62488,
          "pl_mw": 0.02993,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 10.35,
          "i_from_ka": 0.015,
          "p_from_mw": 0.29013,
          "q_from_mvar": 0.14542,
          "pl_mw": 0.00013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 10.67,
          "i_from_ka": 0.01547,
          "p_from_mw": -0.29,
          "q_from_mvar": -0.145,
          "pl_mw": 0.00074,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 18.86,
          "i_from_ka": 0.01981,
          "p_from_mw": -0.37774,
          "q_from_mvar": -0.17453,
          "pl_mw": 0.00123,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 22.98,
          "i_from_ka": 0.02413,
          "p_from_mw": -0.46597,
          "q_from_mvar": -0.2044,
          "pl_mw": 0.00034,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 26.48,
          "i_from_ka": 0.0278,
          "p_from_mw": -0.53156,
          "q_from_mvar": -0.24802,
          "pl_mw": 0.00087,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 32.81,
          "i_from_ka": 0.03445,
          "p_from_mw": 0.66101,
          "q_from_mvar": 0.30501,
          "pl_mw": 0.00523,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 28.25,
          "i_from_ka": 0.02967,
          "p_from_mw": 0.56878,
          "q_from_mvar": 0.25015,
          "pl_mw": 0.00143,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 18.93,
          "i_from_ka": 0.01988,
          "p_from_mw": 0.39335,
          "q_from_mvar": 0.13227,
          "pl_mw": 0.0007,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 14.96,
          "i_from_ka": 0.01571,
          "p_from_mw": 0.30565,
          "q_from_mvar": 0.11715,
          "pl_mw": 0.00055,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 10.77,
          "i_from_ka": 0.01131,
          "p_from_mw": 0.2181,
          "q_from_mvar": 0.08774,
          "pl_mw": 0.00049,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 6.57,
          "i_from_ka": 0.0069,
          "p_from_mw": 0.1306,
          "q_from_mvar": 0.05808,
          "pl_mw": 0.0001,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 64.07,
          "i_from_ka": 0.09291,
          "p_from_mw": 1.88684,
          "q_from_mvar": 0.92196,
          "pl_mw": 0.00425,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 59.71,
          "i_from_ka": 0.08658,
          "p_from_mw": 1.75209,
          "q_from_mvar": 0.85991,
          "pl_mw": 0.03382,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 55.24,
          "i_from_ka": 0.0801,
          "p_from_mw": 1.58777,
          "q_from_mvar": 0.77143,
          "pl_mw": 0.00788,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 50.75,
          "i_from_ka": 0.07358,
          "p_from_mw": 1.44938,
          "q_from_mvar": 0.70422,
          "pl_mw": 0.01151,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 47.1,
          "i_from_ka": 0.06829,
          "p_from_mw": 1.36758,
          "q_from_mvar": 0.66688,
          "pl_mw": 0.00631,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 42.46,
          "i_from_ka": 0.06157,
          "p_from_mw": 1.23077,
          "q_from_mvar": 0.59007,
          "pl_mw": 0.01021,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 21.28,
          "i_from_ka": 0.03086,
          "p_from_mw": 0.61156,
          "q_from_mvar": 0.292,
          "pl_mw": 0.00256,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 80.17,
          "i_from_ka": 0.09219,
          "p_from_mw": 1.39537,
          "q_from_mvar": 1.42463,
          "pl_mw": 0.00518,
          "line_status": "WARNING"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 76.68,
          "i_from_ka": 0.08819,
          "p_from_mw": 1.30319,
          "q_from_mvar": 1.38574,
          "pl_mw": 0.00663,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 73.22,
          "i_from_ka": 0.08421,
          "p_from_mw": 1.20956,
          "q_from_mvar": 1.34612,
          "pl_mw": 0.02253,
          "line_status": "WARNING"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 69.97,
          "i_from_ka": 0.08047,
          "p_from_mw": 1.10003,
          "q_from_mvar": 1.29726,
          "pl_mw": 0.01562,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 62.13,
          "i_from_ka": 0.07145,
          "p_from_mw": 0.91041,
          "q_from_mvar": 1.18215,
          "pl_mw": 0.00777,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 31.44,
          "i_from_ka": 0.03301,
          "p_from_mw": 0.61264,
          "q_from_mvar": 0.30819,
          "pl_mw": 0.00319,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 20.38,
          "i_from_ka": 0.02139,
          "p_from_mw": 0.39195,
          "q_from_mvar": 0.20354,
          "pl_mw": 0.00043,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 4.83,
          "i_from_ka": 0.00507,
          "p_from_mw": 0.08703,
          "q_from_mvar": 0.05804,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": true,
          "loading_percent": 47.85,
          "i_from_ka": 0.067,
          "p_from_mw": -1.28044,
          "q_from_mvar": -0.60407,
          "pl_mw": 0.02693,
          "line_status": "NORMAL"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 34,
      "conforms": true,
      "violationPaths": []
    }
  },
  {
    "id": "summer_peak_l6_tie36_loop_and_island",
    "description": "1.45x + L06 跳闸 + 闭合 TIE-36 (主网成环+下游仍孤岛)",
    "params": {
      "loadMultiplier": 1.45,
      "trippedLines": [
        6
      ],
      "closedTies": [
        36
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 4.118,
      "totalLossMw": 0.1785,
      "minVmPu": 0.96768,
      "maxLoadingPercent": 71.99,
      "minCriticalVmPu": 0.0,
      "deenergizedBuses": [
        7,
        8,
        9,
        10,
        11,
        12,
        13,
        14,
        15,
        16,
        17
      ],
      "deenergizedCriticalBuses": [
        8,
        11
      ],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -4.29651,
          "q_mvar": -2.85668,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.0318,
          "va_degree": 0.0206,
          "p_mw": 0.145,
          "q_mvar": 0.087,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.0172,
          "va_degree": 0.1361,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.0125,
          "va_degree": 0.1706,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00816,
          "va_degree": 0.2032,
          "p_mw": 0.087,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.99777,
          "va_degree": 0.143,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.99687,
          "va_degree": 0.0882,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 8,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 9,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 10,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 11,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 12,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 13,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 14,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 15,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 16,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 17,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 18,
          "vm_pu": 1.03106,
          "va_degree": 0.0059,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02604,
          "va_degree": -0.0849,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.02505,
          "va_degree": -0.1112,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.02416,
          "va_degree": -0.1389,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.0094,
          "va_degree": 0.1517,
          "p_mw": 0.1305,
          "q_mvar": 0.0725,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 0.99411,
          "va_degree": 0.1298,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.9836,
          "va_degree": 0.1726,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.99619,
          "va_degree": 0.1618,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.99416,
          "va_degree": 0.1891,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.98572,
          "va_degree": 0.1931,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.97992,
          "va_degree": 0.2122,
          "p_mw": 0.174,
          "q_mvar": 0.1015,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.97504,
          "va_degree": 0.3486,
          "p_mw": 0.29,
          "q_mvar": 0.87,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.96932,
          "va_degree": 0.2391,
          "p_mw": 0.2175,
          "q_mvar": 0.1015,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.96807,
          "va_degree": 0.2091,
          "p_mw": 0.3045,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.96768,
          "va_degree": 0.199,
          "p_mw": 0.087,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 63.15,
          "i_from_ka": 0.22734,
          "p_from_mw": 4.29651,
          "q_from_mvar": 2.85668,
          "pl_mw": 0.0143,
          "line_status": "NORMAL"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 54.14,
          "i_from_ka": 0.1949,
          "p_from_mw": 3.61297,
          "q_from_mvar": 2.52827,
          "pl_mw": 0.05618,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 32.41,
          "i_from_ka": 0.08427,
          "p_from_mw": 1.55128,
          "q_from_mvar": 1.06147,
          "pl_mw": 0.0078,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 28.79,
          "i_from_ka": 0.07485,
          "p_from_mw": 1.36948,
          "q_from_mvar": 0.9415,
          "pl_mw": 0.00641,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 27.12,
          "i_from_ka": 0.0705,
          "p_from_mw": 1.27608,
          "q_from_mvar": 0.89473,
          "pl_mw": 0.01221,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 10.23,
          "i_from_ka": 0.01483,
          "p_from_mw": 0.29012,
          "q_from_mvar": 0.14541,
          "pl_mw": 0.00012,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 17.5,
          "i_from_ka": 0.02538,
          "p_from_mw": 0.52424,
          "q_from_mvar": 0.23413,
          "pl_mw": 0.00032,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 13.14,
          "i_from_ka": 0.01906,
          "p_from_mw": 0.39342,
          "q_from_mvar": 0.17582,
          "pl_mw": 0.00164,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 8.77,
          "i_from_ka": 0.01271,
          "p_from_mw": 0.26128,
          "q_from_mvar": 0.11635,
          "pl_mw": 0.0002,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.39,
          "i_from_ka": 0.00636,
          "p_from_mw": 0.13059,
          "q_from_mvar": 0.05811,
          "pl_mw": 9e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 71.99,
          "i_from_ka": 0.10438,
          "p_from_mw": 1.87501,
          "q_from_mvar": 1.38019,
          "pl_mw": 0.01475,
          "line_status": "WARNING"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 67.38,
          "i_from_ka": 0.0977,
          "p_from_mw": 1.72976,
          "q_from_mvar": 1.29761,
          "pl_mw": 0.02571,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 46.65,
          "i_from_ka": 0.06764,
          "p_from_mw": 1.09504,
          "q_from_mvar": 0.98731,
          "pl_mw": 0.0123,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 45.14,
          "i_from_ka": 0.05191,
          "p_from_mw": 0.88674,
          "q_from_mvar": 0.70978,
          "pl_mw": 0.00164,
          "line_status": "NORMAL"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 41.55,
          "i_from_ka": 0.04778,
          "p_from_mw": 0.7981,
          "q_from_mvar": 0.6727,
          "pl_mw": 0.00195,
          "line_status": "NORMAL"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 37.98,
          "i_from_ka": 0.04368,
          "p_from_mw": 0.70915,
          "q_from_mvar": 0.63546,
          "pl_mw": 0.00606,
          "line_status": "NORMAL"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 34.63,
          "i_from_ka": 0.03982,
          "p_from_mw": 0.61609,
          "q_from_mvar": 0.60111,
          "pl_mw": 0.00383,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 60.35,
          "i_from_ka": 0.06941,
          "p_from_mw": 0.90977,
          "q_from_mvar": 1.18171,
          "pl_mw": 0.00733,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 30.54,
          "i_from_ka": 0.03206,
          "p_from_mw": 0.61243,
          "q_from_mvar": 0.30798,
          "pl_mw": 0.00301,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 19.79,
          "i_from_ka": 0.02078,
          "p_from_mw": 0.39193,
          "q_from_mvar": 0.20351,
          "pl_mw": 0.0004,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 4.69,
          "i_from_ka": 0.00493,
          "p_from_mw": 0.08702,
          "q_from_mvar": 0.05804,
          "pl_mw": 2e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": true,
          "loading_percent": 27.66,
          "i_from_ka": 0.03872,
          "p_from_mw": 0.47375,
          "q_from_mvar": 0.68768,
          "pl_mw": 0.00225,
          "line_status": "NORMAL"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 36,
      "conforms": false,
      "violationPaths": [
        "deenergizedCriticalBusCount",
        "simulatedMinCriticalBusVmPu"
      ]
    }
  },
  {
    "id": "baseline_meshed_tie32",
    "description": "主线未断直接闭合 TIE-32 (闭环环网)",
    "params": {
      "loadMultiplier": 1.0,
      "trippedLines": [],
      "closedTies": [
        32
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 3.715,
      "totalLossMw": 0.1465,
      "minVmPu": 0.96845,
      "maxLoadingPercent": 55.67,
      "minCriticalVmPu": 0.97352,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -3.86151,
          "q_mvar": -2.40398,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03217,
          "va_degree": 0.0134,
          "p_mw": 0.1,
          "q_mvar": 0.06,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.02152,
          "va_degree": 0.0476,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.01648,
          "va_degree": 0.0769,
          "p_mw": 0.12,
          "q_mvar": 0.08,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.0116,
          "va_degree": 0.1051,
          "p_mw": 0.06,
          "q_mvar": 0.03,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.99976,
          "va_degree": 0.0132,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.99931,
          "va_degree": -0.0943,
          "p_mw": 0.2,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.99826,
          "va_degree": -0.1502,
          "p_mw": 0.2,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.99237,
          "va_degree": -0.2152,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.9869,
          "va_degree": -0.2706,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.98609,
          "va_degree": -0.2642,
          "p_mw": 0.045,
          "q_mvar": 0.03,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.98468,
          "va_degree": -0.2541,
          "p_mw": 0.06,
          "q_mvar": 0.035,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.97893,
          "va_degree": -0.335,
          "p_mw": 0.06,
          "q_mvar": 0.035,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.9768,
          "va_degree": -0.4046,
          "p_mw": 0.12,
          "q_mvar": 0.08,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.97548,
          "va_degree": -0.4379,
          "p_mw": 0.06,
          "q_mvar": 0.01,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.97419,
          "va_degree": -0.4584,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.97229,
          "va_degree": -0.5267,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.97172,
          "va_degree": -0.5351,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.0305,
          "va_degree": 0.0014,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.01662,
          "va_degree": -0.0628,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.01273,
          "va_degree": -0.1052,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.01211,
          "va_degree": -0.1247,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01807,
          "va_degree": 0.019,
          "p_mw": 0.09,
          "q_mvar": 0.05,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.01166,
          "va_degree": -0.0631,
          "p_mw": 0.42,
          "q_mvar": 0.2,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 1.00846,
          "va_degree": -0.1035,
          "p_mw": 0.42,
          "q_mvar": 0.2,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.99793,
          "va_degree": 0.0487,
          "p_mw": 0.06,
          "q_mvar": 0.025,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.9955,
          "va_degree": 0.0993,
          "p_mw": 0.06,
          "q_mvar": 0.025,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.98467,
          "va_degree": 0.174,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.97689,
          "va_degree": 0.244,
          "p_mw": 0.12,
          "q_mvar": 0.07,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.97352,
          "va_degree": 0.3384,
          "p_mw": 0.2,
          "q_mvar": 0.6,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.96958,
          "va_degree": 0.2628,
          "p_mw": 0.15,
          "q_mvar": 0.07,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.96872,
          "va_degree": 0.2421,
          "p_mw": 0.21,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.96845,
          "va_degree": 0.2352,
          "p_mw": 0.06,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 55.67,
          "i_from_ka": 0.20042,
          "p_from_mw": 3.86151,
          "q_from_mvar": 2.40398,
          "pl_mw": 0.01111,
          "line_status": "NORMAL"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 39.16,
          "i_from_ka": 0.14098,
          "p_from_mw": 2.75593,
          "q_from_mvar": 1.60826,
          "pl_mw": 0.0294,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 34.7,
          "i_from_ka": 0.09023,
          "p_from_mw": 1.69765,
          "q_from_mvar": 1.0966,
          "pl_mw": 0.00894,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 32.21,
          "i_from_ka": 0.08376,
          "p_from_mw": 1.56872,
          "q_from_mvar": 1.01204,
          "pl_mw": 0.00802,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 31.06,
          "i_from_ka": 0.08075,
          "p_from_mw": 1.50069,
          "q_from_mvar": 0.97796,
          "pl_mw": 0.01602,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 15.03,
          "i_from_ka": 0.0218,
          "p_from_mw": 0.47708,
          "q_from_mvar": -0.02706,
          "pl_mw": 0.00027,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": true,
          "loading_percent": 9.6,
          "i_from_ka": 0.01392,
          "p_from_mw": 0.27681,
          "q_from_mvar": -0.12794,
          "pl_mw": 0.00041,
          "line_status": "NORMAL"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 23.86,
          "i_from_ka": 0.0346,
          "p_from_mw": 0.68695,
          "q_from_mvar": 0.31881,
          "pl_mw": 0.0037,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 30.2,
          "i_from_ka": 0.03171,
          "p_from_mw": 0.62325,
          "q_from_mvar": 0.29615,
          "pl_mw": 0.00315,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 27.44,
          "i_from_ka": 0.02881,
          "p_from_mw": 0.5601,
          "q_from_mvar": 0.27392,
          "pl_mw": 0.00049,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 25.08,
          "i_from_ka": 0.02633,
          "p_from_mw": 0.51461,
          "q_from_mvar": 0.24376,
          "pl_mw": 0.00078,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 22.03,
          "i_from_ka": 0.02313,
          "p_from_mw": 0.45383,
          "q_from_mvar": 0.2085,
          "pl_mw": 0.00236,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 18.96,
          "i_from_ka": 0.01991,
          "p_from_mw": 0.39148,
          "q_from_mvar": 0.17164,
          "pl_mw": 0.00064,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 12.7,
          "i_from_ka": 0.01334,
          "p_from_mw": 0.27083,
          "q_from_mvar": 0.0908,
          "pl_mw": 0.00032,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 10.04,
          "i_from_ka": 0.01054,
          "p_from_mw": 0.21052,
          "q_from_mvar": 0.08051,
          "pl_mw": 0.00025,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 7.22,
          "i_from_ka": 0.00758,
          "p_from_mw": 0.15027,
          "q_from_mvar": 0.06033,
          "pl_mw": 0.00022,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 4.4,
          "i_from_ka": 0.00462,
          "p_from_mw": 0.09005,
          "q_from_mvar": 0.04004,
          "pl_mw": 5e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 37.59,
          "i_from_ka": 0.05451,
          "p_from_mw": 0.99446,
          "q_from_mvar": 0.73005,
          "pl_mw": 0.00146,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 34.66,
          "i_from_ka": 0.05026,
          "p_from_mw": 0.903,
          "q_from_mvar": 0.68866,
          "pl_mw": 0.0114,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 31.7,
          "i_from_ka": 0.04597,
          "p_from_mw": 0.8016,
          "q_from_mvar": 0.63839,
          "pl_mw": 0.0026,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 3.06,
          "i_from_ka": 0.00444,
          "p_from_mw": 0.09004,
          "q_from_mvar": 0.04006,
          "pl_mw": 4e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 32.15,
          "i_from_ka": 0.04661,
          "p_from_mw": 0.93888,
          "q_from_mvar": 0.45669,
          "pl_mw": 0.00294,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 28.97,
          "i_from_ka": 0.04201,
          "p_from_mw": 0.84594,
          "q_from_mvar": 0.40468,
          "pl_mw": 0.00475,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 14.51,
          "i_from_ka": 0.02104,
          "p_from_mw": 0.42119,
          "q_from_mvar": 0.20093,
          "pl_mw": 0.00119,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 53.82,
          "i_from_ka": 0.0619,
          "p_from_mw": 0.9476,
          "q_from_mvar": 0.97119,
          "pl_mw": 0.00233,
          "line_status": "NORMAL"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 51.46,
          "i_from_ka": 0.05917,
          "p_from_mw": 0.88526,
          "q_from_mvar": 0.945,
          "pl_mw": 0.00299,
          "line_status": "NORMAL"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 49.11,
          "i_from_ka": 0.05647,
          "p_from_mw": 0.82228,
          "q_from_mvar": 0.91848,
          "pl_mw": 0.01013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 46.91,
          "i_from_ka": 0.05395,
          "p_from_mw": 0.75215,
          "q_from_mvar": 0.88955,
          "pl_mw": 0.00702,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 41.64,
          "i_from_ka": 0.04789,
          "p_from_mw": 0.62512,
          "q_from_mvar": 0.81343,
          "pl_mw": 0.00349,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 21.05,
          "i_from_ka": 0.0221,
          "p_from_mw": 0.42163,
          "q_from_mvar": 0.21165,
          "pl_mw": 0.00143,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 13.64,
          "i_from_ka": 0.01432,
          "p_from_mw": 0.2702,
          "q_from_mvar": 0.14024,
          "pl_mw": 0.00019,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 3.23,
          "i_from_ka": 0.0034,
          "p_from_mw": 0.06001,
          "q_from_mvar": 0.04002,
          "pl_mw": 1e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": true,
          "loading_percent": 26.75,
          "i_from_ka": 0.03745,
          "p_from_mw": 0.61897,
          "q_from_mvar": 0.5553,
          "pl_mw": 0.00841,
          "line_status": "NORMAL"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 32,
      "conforms": true,
      "violationPaths": []
    }
  },
  {
    "id": "baseline_meshed_tie35",
    "description": "主线未断直接闭合 TIE-35 (南环闭环)",
    "params": {
      "loadMultiplier": 1.0,
      "trippedLines": [],
      "closedTies": [
        35
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 3.715,
      "totalLossMw": 0.1859,
      "minVmPu": 0.95373,
      "maxLoadingPercent": 56.21,
      "minCriticalVmPu": 0.95917,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -3.90093,
          "q_mvar": -2.42384,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03215,
          "va_degree": 0.0134,
          "p_mw": 0.1,
          "q_mvar": 0.06,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01859,
          "va_degree": 0.089,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.01141,
          "va_degree": 0.1497,
          "p_mw": 0.12,
          "q_mvar": 0.08,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00431,
          "va_degree": 0.2113,
          "p_mw": 0.06,
          "q_mvar": 0.03,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.98664,
          "va_degree": 0.1238,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98315,
          "va_degree": -0.0625,
          "p_mw": 0.2,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.97884,
          "va_degree": -0.0033,
          "p_mw": 0.2,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.97315,
          "va_degree": -0.0185,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.9679,
          "va_degree": -0.0228,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.96717,
          "va_degree": -0.0088,
          "p_mw": 0.045,
          "q_mvar": 0.03,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.96591,
          "va_degree": 0.0159,
          "p_mw": 0.06,
          "q_mvar": 0.035,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.96046,
          "va_degree": 0.0122,
          "p_mw": 0.06,
          "q_mvar": 0.035,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.95831,
          "va_degree": -0.0196,
          "p_mw": 0.12,
          "q_mvar": 0.08,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.9571,
          "va_degree": -0.0192,
          "p_mw": 0.06,
          "q_mvar": 0.01,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.95601,
          "va_degree": -0.0007,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.95411,
          "va_degree": 0.0266,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.95373,
          "va_degree": 0.0586,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.03163,
          "va_degree": 0.0033,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02818,
          "va_degree": -0.0592,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.0275,
          "va_degree": -0.0772,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.02688,
          "va_degree": -0.0962,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01514,
          "va_degree": 0.0602,
          "p_mw": 0.09,
          "q_mvar": 0.05,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.0087,
          "va_degree": -0.0224,
          "p_mw": 0.42,
          "q_mvar": 0.2,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 1.0055,
          "va_degree": -0.063,
          "p_mw": 0.42,
          "q_mvar": 0.2,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98471,
          "va_degree": 0.1517,
          "p_mw": 0.06,
          "q_mvar": 0.025,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.98213,
          "va_degree": 0.1916,
          "p_mw": 0.06,
          "q_mvar": 0.025,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.97089,
          "va_degree": 0.2084,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.9628,
          "va_degree": 0.2342,
          "p_mw": 0.12,
          "q_mvar": 0.07,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.95917,
          "va_degree": 0.3088,
          "p_mw": 0.2,
          "q_mvar": 0.6,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.95499,
          "va_degree": 0.1695,
          "p_mw": 0.15,
          "q_mvar": 0.07,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.95408,
          "va_degree": 0.1265,
          "p_mw": 0.21,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.95382,
          "va_degree": 0.0906,
          "p_mw": 0.06,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 56.21,
          "i_from_ka": 0.20236,
          "p_from_mw": 3.90093,
          "q_from_mvar": 2.42384,
          "pl_mw": 0.01133,
          "line_status": "NORMAL"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 49.98,
          "i_from_ka": 0.17992,
          "p_from_mw": 3.42855,
          "q_from_mvar": 2.19706,
          "pl_mw": 0.04788,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 49.73,
          "i_from_ka": 0.12929,
          "p_from_mw": 2.35173,
          "q_from_mvar": 1.67594,
          "pl_mw": 0.01835,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 47.23,
          "i_from_ka": 0.12279,
          "p_from_mw": 2.21338,
          "q_from_mvar": 1.58659,
          "pl_mw": 0.01724,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 46.07,
          "i_from_ka": 0.11979,
          "p_from_mw": 2.13614,
          "q_from_mvar": 1.54781,
          "pl_mw": 0.03525,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 36.93,
          "i_from_ka": 0.05354,
          "p_from_mw": 0.99595,
          "q_from_mvar": 0.59165,
          "pl_mw": 0.00161,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": true,
          "loading_percent": 29.8,
          "i_from_ka": 0.0432,
          "p_from_mw": 0.79434,
          "q_from_mvar": 0.48632,
          "pl_mw": 0.00398,
          "line_status": "NORMAL"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 22.65,
          "i_from_ka": 0.03284,
          "p_from_mw": 0.59036,
          "q_from_mvar": 0.38501,
          "pl_mw": 0.00333,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 28.55,
          "i_from_ka": 0.02998,
          "p_from_mw": 0.52703,
          "q_from_mvar": 0.36261,
          "pl_mw": 0.00281,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 25.84,
          "i_from_ka": 0.02713,
          "p_from_mw": 0.46421,
          "q_from_mvar": 0.34062,
          "pl_mw": 0.00043,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 23.41,
          "i_from_ka": 0.02458,
          "p_from_mw": 0.41878,
          "q_from_mvar": 0.31047,
          "pl_mw": 0.00068,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 20.31,
          "i_from_ka": 0.02132,
          "p_from_mw": 0.3581,
          "q_from_mvar": 0.27525,
          "pl_mw": 0.002,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 17.2,
          "i_from_ka": 0.01806,
          "p_from_mw": 0.2961,
          "q_from_mvar": 0.23867,
          "pl_mw": 0.00053,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 10.7,
          "i_from_ka": 0.01124,
          "p_from_mw": 0.17557,
          "q_from_mvar": 0.15798,
          "pl_mw": 0.00022,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 8.51,
          "i_from_ka": 0.00893,
          "p_from_mw": 0.11534,
          "q_from_mvar": 0.14778,
          "pl_mw": 0.00018,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 6.32,
          "i_from_ka": 0.00663,
          "p_from_mw": 0.05516,
          "q_from_mvar": 0.12765,
          "pl_mw": 0.00017,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 4.9,
          "i_from_ka": 0.00514,
          "p_from_mw": -0.00501,
          "q_from_mvar": 0.10742,
          "pl_mw": 6e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 12.05,
          "i_from_ka": 0.01747,
          "p_from_mw": 0.36106,
          "q_from_mvar": 0.16101,
          "pl_mw": 0.00015,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 9.04,
          "i_from_ka": 0.01311,
          "p_from_mw": 0.27091,
          "q_from_mvar": 0.12086,
          "pl_mw": 0.00078,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 6.03,
          "i_from_ka": 0.00875,
          "p_from_mw": 0.18013,
          "q_from_mvar": 0.08016,
          "pl_mw": 9e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 3.02,
          "i_from_ka": 0.00437,
          "p_from_mw": 0.09004,
          "q_from_mvar": 0.04005,
          "pl_mw": 4e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 32.24,
          "i_from_ka": 0.04675,
          "p_from_mw": 0.93894,
          "q_from_mvar": 0.45673,
          "pl_mw": 0.00296,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 29.06,
          "i_from_ka": 0.04213,
          "p_from_mw": 0.84598,
          "q_from_mvar": 0.40471,
          "pl_mw": 0.00478,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 14.55,
          "i_from_ka": 0.0211,
          "p_from_mw": 0.4212,
          "q_from_mvar": 0.20094,
          "pl_mw": 0.0012,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 55.58,
          "i_from_ka": 0.06392,
          "p_from_mw": 1.04493,
          "q_from_mvar": 0.90573,
          "pl_mw": 0.00249,
          "line_status": "NORMAL"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 53.1,
          "i_from_ka": 0.06107,
          "p_from_mw": 0.98244,
          "q_from_mvar": 0.87946,
          "pl_mw": 0.00318,
          "line_status": "NORMAL"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 50.63,
          "i_from_ka": 0.05823,
          "p_from_mw": 0.91926,
          "q_from_mvar": 0.85284,
          "pl_mw": 0.01077,
          "line_status": "NORMAL"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 48.29,
          "i_from_ka": 0.05553,
          "p_from_mw": 0.84849,
          "q_from_mvar": 0.82335,
          "pl_mw": 0.00744,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 42.76,
          "i_from_ka": 0.04917,
          "p_from_mw": 0.72105,
          "q_from_mvar": 0.74687,
          "pl_mw": 0.00368,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 24.33,
          "i_from_ka": 0.02555,
          "p_from_mw": 0.51737,
          "q_from_mvar": 0.14499,
          "pl_mw": 0.00191,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 16.95,
          "i_from_ka": 0.0178,
          "p_from_mw": 0.36546,
          "q_from_mvar": 0.07311,
          "pl_mw": 0.0003,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 7.17,
          "i_from_ka": 0.00753,
          "p_from_mw": 0.15517,
          "q_from_mvar": -0.02724,
          "pl_mw": 6e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": true,
          "loading_percent": 5.86,
          "i_from_ka": 0.00557,
          "p_from_mw": -0.09506,
          "q_from_mvar": 0.06737,
          "pl_mw": 5e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 35,
      "conforms": true,
      "violationPaths": []
    }
  },
  {
    "id": "baseline_meshed_all_ties",
    "description": "主线未断同时闭合全部 5 条联络线 (多环强网状)",
    "params": {
      "loadMultiplier": 1.0,
      "trippedLines": [],
      "closedTies": [
        32,
        33,
        34,
        35,
        36
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 3.715,
      "totalLossMw": 0.1145,
      "minVmPu": 0.98999,
      "maxLoadingPercent": 55.2,
      "minCriticalVmPu": 0.99351,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -3.82949,
          "q_mvar": -2.38164,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.0322,
          "va_degree": 0.0133,
          "p_mw": 0.1,
          "q_mvar": 0.06,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.02174,
          "va_degree": 0.0488,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.01818,
          "va_degree": 0.0532,
          "p_mw": 0.12,
          "q_mvar": 0.08,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.01486,
          "va_degree": 0.0554,
          "p_mw": 0.06,
          "q_mvar": 0.03,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 1.0071,
          "va_degree": -0.0472,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 1.00616,
          "va_degree": -0.1363,
          "p_mw": 0.2,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 1.00508,
          "va_degree": -0.1537,
          "p_mw": 0.2,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 1.00191,
          "va_degree": -0.1803,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 1.0015,
          "va_degree": -0.2024,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 1.0015,
          "va_degree": -0.2047,
          "p_mw": 0.045,
          "q_mvar": 0.03,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 1.00162,
          "va_degree": -0.2112,
          "p_mw": 0.06,
          "q_mvar": 0.035,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.99835,
          "va_degree": -0.2104,
          "p_mw": 0.06,
          "q_mvar": 0.035,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.99719,
          "va_degree": -0.2242,
          "p_mw": 0.12,
          "q_mvar": 0.08,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.99685,
          "va_degree": -0.2191,
          "p_mw": 0.06,
          "q_mvar": 0.01,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.99511,
          "va_degree": -0.1998,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.99171,
          "va_degree": -0.1971,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.99064,
          "va_degree": -0.1667,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.0305,
          "va_degree": -0.0002,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.01644,
          "va_degree": -0.0762,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.0125,
          "va_degree": -0.1228,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.00891,
          "va_degree": -0.179,
          "p_mw": 0.09,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01643,
          "va_degree": 0.0412,
          "p_mw": 0.09,
          "q_mvar": 0.05,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00609,
          "va_degree": -0.0118,
          "p_mw": 0.42,
          "q_mvar": 0.2,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.99901,
          "va_degree": -0.0218,
          "p_mw": 0.42,
          "q_mvar": 0.2,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 1.00614,
          "va_degree": -0.0373,
          "p_mw": 0.06,
          "q_mvar": 0.025,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 1.00492,
          "va_degree": -0.0228,
          "p_mw": 0.06,
          "q_mvar": 0.025,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.99995,
          "va_degree": -0.0268,
          "p_mw": 0.06,
          "q_mvar": 0.02,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.99659,
          "va_degree": -0.0193,
          "p_mw": 0.12,
          "q_mvar": 0.07,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.99351,
          "va_degree": 0.045,
          "p_mw": 0.2,
          "q_mvar": 0.6,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.99051,
          "va_degree": -0.079,
          "p_mw": 0.15,
          "q_mvar": 0.07,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.98999,
          "va_degree": -0.1153,
          "p_mw": 0.21,
          "q_mvar": 0.1,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.9902,
          "va_degree": -0.1402,
          "p_mw": 0.06,
          "q_mvar": 0.04,
          "voltage_status": "NORMAL",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 55.2,
          "i_from_ka": 0.19871,
          "p_from_mw": 3.82949,
          "q_from_mvar": 2.38164,
          "pl_mw": 0.01092,
          "line_status": "NORMAL"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 38.46,
          "i_from_ka": 0.13845,
          "p_from_mw": 2.70125,
          "q_from_mvar": 1.58861,
          "pl_mw": 0.02835,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 24.33,
          "i_from_ka": 0.06326,
          "p_from_mw": 1.24828,
          "q_from_mvar": 0.67101,
          "pl_mw": 0.00439,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 21.86,
          "i_from_ka": 0.05683,
          "p_from_mw": 1.12389,
          "q_from_mvar": 0.58877,
          "pl_mw": 0.00369,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 20.7,
          "i_from_ka": 0.05381,
          "p_from_mw": 1.06019,
          "q_from_mvar": 0.55689,
          "pl_mw": 0.00712,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 14.22,
          "i_from_ka": 0.02062,
          "p_from_mw": 0.44152,
          "q_from_mvar": 0.1113,
          "pl_mw": 0.00024,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": true,
          "loading_percent": 7.55,
          "i_from_ka": 0.01095,
          "p_from_mw": 0.24128,
          "q_from_mvar": 0.01051,
          "pl_mw": 0.00026,
          "line_status": "NORMAL"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 12.75,
          "i_from_ka": 0.01848,
          "p_from_mw": 0.3618,
          "q_from_mvar": 0.18722,
          "pl_mw": 0.00106,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 3.08,
          "i_from_ka": 0.00323,
          "p_from_mw": 0.07036,
          "q_from_mvar": -0.0097,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 1.36,
          "i_from_ka": 0.00143,
          "p_from_mw": 0.01032,
          "q_from_mvar": -0.02972,
          "pl_mw": 0.0,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 2.99,
          "i_from_ka": 0.00314,
          "p_from_mw": -0.03468,
          "q_from_mvar": -0.05972,
          "pl_mw": 1e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 12.2,
          "i_from_ka": 0.01281,
          "p_from_mw": 0.22044,
          "q_from_mvar": 0.17494,
          "pl_mw": 0.00072,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 9.22,
          "i_from_ka": 0.00968,
          "p_from_mw": 0.15971,
          "q_from_mvar": 0.13937,
          "pl_mw": 0.00015,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 3.1,
          "i_from_ka": 0.00326,
          "p_from_mw": 0.03956,
          "q_from_mvar": 0.05917,
          "pl_mw": 2e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 13.35,
          "i_from_ka": 0.01402,
          "p_from_mw": 0.20888,
          "q_from_mvar": 0.22427,
          "pl_mw": 0.00044,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 11.01,
          "i_from_ka": 0.01156,
          "p_from_mw": 0.14844,
          "q_from_mvar": 0.20395,
          "pl_mw": 0.00052,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 8.9,
          "i_from_ka": 0.00935,
          "p_from_mw": 0.08792,
          "q_from_mvar": 0.18326,
          "pl_mw": 0.00019,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 38.11,
          "i_from_ka": 0.05526,
          "p_from_mw": 1.01731,
          "q_from_mvar": 0.72747,
          "pl_mw": 0.0015,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 35.17,
          "i_from_ka": 0.05099,
          "p_from_mw": 0.92581,
          "q_from_mvar": 0.68603,
          "pl_mw": 0.01173,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 32.2,
          "i_from_ka": 0.04669,
          "p_from_mw": 0.82408,
          "q_from_mvar": 0.63546,
          "pl_mw": 0.00268,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 15.99,
          "i_from_ka": 0.02318,
          "p_from_mw": 0.40841,
          "q_from_mvar": 0.31331,
          "pl_mw": 0.00114,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 48.93,
          "i_from_ka": 0.07094,
          "p_from_mw": 1.33462,
          "q_from_mvar": 0.86315,
          "pl_mw": 0.00681,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 45.75,
          "i_from_ka": 0.06633,
          "p_from_mw": 1.23781,
          "q_from_mvar": 0.8085,
          "pl_mw": 0.01185,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 31.39,
          "i_from_ka": 0.04552,
          "p_from_mw": 0.80596,
          "q_from_mvar": 0.59914,
          "pl_mw": 0.00557,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 27.29,
          "i_from_ka": 0.03138,
          "p_from_mw": 0.55156,
          "q_from_mvar": 0.41945,
          "pl_mw": 0.0006,
          "line_status": "NORMAL"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 24.82,
          "i_from_ka": 0.02854,
          "p_from_mw": 0.49096,
          "q_from_mvar": 0.39415,
          "pl_mw": 0.00069,
          "line_status": "NORMAL"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 22.36,
          "i_from_ka": 0.02572,
          "p_from_mw": 0.43027,
          "q_from_mvar": 0.3688,
          "pl_mw": 0.0021,
          "line_status": "NORMAL"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 20.06,
          "i_from_ka": 0.02307,
          "p_from_mw": 0.36817,
          "q_from_mvar": 0.34694,
          "pl_mw": 0.00128,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 36.49,
          "i_from_ka": 0.04196,
          "p_from_mw": 0.62633,
          "q_from_mvar": 0.66966,
          "pl_mw": 0.00268,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 18.76,
          "i_from_ka": 0.0197,
          "p_from_mw": 0.42365,
          "q_from_mvar": 0.0683,
          "pl_mw": 0.00113,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 11.95,
          "i_from_ka": 0.01255,
          "p_from_mw": 0.27251,
          "q_from_mvar": -0.00282,
          "pl_mw": 0.00015,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 5.28,
          "i_from_ka": 0.00555,
          "p_from_mw": 0.06237,
          "q_from_mvar": -0.10299,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": true,
          "loading_percent": 13.73,
          "i_from_ka": 0.01922,
          "p_from_mw": 0.32299,
          "q_from_mvar": 0.27902,
          "pl_mw": 0.00222,
          "line_status": "NORMAL"
        },
        {
          "line_id": 33,
          "is_closed": true,
          "loading_percent": 9.43,
          "i_from_ka": 0.0132,
          "p_from_mw": 0.23038,
          "q_from_mvar": 0.17616,
          "pl_mw": 0.00105,
          "line_status": "NORMAL"
        },
        {
          "line_id": 34,
          "is_closed": true,
          "loading_percent": 13.49,
          "i_from_ka": 0.01888,
          "p_from_mw": -0.31512,
          "q_from_mvar": -0.26966,
          "pl_mw": 0.00214,
          "line_status": "NORMAL"
        },
        {
          "line_id": 35,
          "is_closed": true,
          "loading_percent": 6.94,
          "i_from_ka": 0.00659,
          "p_from_mw": -0.00227,
          "q_from_mvar": 0.14311,
          "pl_mw": 7e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 36,
          "is_closed": true,
          "loading_percent": 17.88,
          "i_from_ka": 0.02503,
          "p_from_mw": 0.38039,
          "q_from_mvar": 0.39478,
          "pl_mw": 0.00094,
          "line_status": "NORMAL"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 32,
      "conforms": true,
      "violationPaths": []
    }
  },
  {
    "id": "summer_peak_l6_multi_ties_32_34",
    "description": "1.45x + L06 跳闸 + 同时闭合 TIE-32 & TIE-34 (双联络合环)",
    "params": {
      "loadMultiplier": 1.45,
      "trippedLines": [
        6
      ],
      "closedTies": [
        32,
        34
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 5.3868,
      "totalLossMw": 0.2943,
      "minVmPu": 0.93976,
      "maxLoadingPercent": 81.98,
      "minCriticalVmPu": 0.94734,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -5.68107,
          "q_mvar": -3.54857,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03084,
          "va_degree": 0.0202,
          "p_mw": 0.145,
          "q_mvar": 0.087,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01606,
          "va_degree": 0.1372,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.00929,
          "va_degree": 0.2307,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.0028,
          "va_degree": 0.3258,
          "p_mw": 0.087,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.98647,
          "va_degree": 0.3462,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98555,
          "va_degree": 0.2902,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.98757,
          "va_degree": -0.8403,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.98456,
          "va_degree": -0.8914,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.98223,
          "va_degree": -0.9295,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.98196,
          "va_degree": -0.929,
          "p_mw": 0.06525,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.98164,
          "va_degree": -0.9311,
          "p_mw": 0.087,
          "q_mvar": 0.05075,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.97324,
          "va_degree": -1.0493,
          "p_mw": 0.087,
          "q_mvar": 0.05075,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.97012,
          "va_degree": -1.1515,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.96818,
          "va_degree": -1.2005,
          "p_mw": 0.087,
          "q_mvar": 0.0145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.9663,
          "va_degree": -1.2307,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.96351,
          "va_degree": -1.3314,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.96267,
          "va_degree": -1.3439,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.02814,
          "va_degree": -0.0286,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.00556,
          "va_degree": -0.4047,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 0.99938,
          "va_degree": -0.5622,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 0.99369,
          "va_degree": -0.7173,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01101,
          "va_degree": 0.0951,
          "p_mw": 0.1305,
          "q_mvar": 0.0725,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00161,
          "va_degree": -0.0259,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.99692,
          "va_degree": -0.0857,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98374,
          "va_degree": 0.3996,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.98012,
          "va_degree": 0.4757,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.96397,
          "va_degree": 0.5877,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.95236,
          "va_degree": 0.6939,
          "p_mw": 0.174,
          "q_mvar": 0.1015,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.94734,
          "va_degree": 0.8383,
          "p_mw": 0.29,
          "q_mvar": 0.87,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.94145,
          "va_degree": 0.7222,
          "p_mw": 0.2175,
          "q_mvar": 0.1015,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.94016,
          "va_degree": 0.6905,
          "p_mw": 0.3045,
          "q_mvar": 0.145,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.93976,
          "va_degree": 0.6798,
          "p_mw": 0.087,
          "q_mvar": 0.058,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 81.98,
          "i_from_ka": 0.29514,
          "p_from_mw": 5.68107,
          "q_from_mvar": 3.54857,
          "pl_mw": 0.02409,
          "line_status": "WARNING"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 54.76,
          "i_from_ka": 0.19713,
          "p_from_mw": 3.65088,
          "q_from_mvar": 2.55478,
          "pl_mw": 0.05748,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 47.69,
          "i_from_ka": 0.124,
          "p_from_mw": 2.09532,
          "q_from_mvar": 1.80063,
          "pl_mw": 0.01688,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 44.09,
          "i_from_ka": 0.11463,
          "p_from_mw": 1.90444,
          "q_from_mvar": 1.67603,
          "pl_mw": 0.01502,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 42.45,
          "i_from_ka": 0.11036,
          "p_from_mw": 1.80242,
          "q_from_mvar": 1.62488,
          "pl_mw": 0.02992,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 10.35,
          "i_from_ka": 0.015,
          "p_from_mw": 0.29013,
          "q_from_mvar": 0.14542,
          "pl_mw": 0.00013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 12.45,
          "i_from_ka": 0.01806,
          "p_from_mw": 0.36879,
          "q_from_mvar": 0.12995,
          "pl_mw": 0.00101,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 13.15,
          "i_from_ka": 0.01381,
          "p_from_mw": 0.28079,
          "q_from_mvar": 0.10022,
          "pl_mw": 0.0006,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 9.1,
          "i_from_ka": 0.00955,
          "p_from_mw": 0.19319,
          "q_from_mvar": 0.0708,
          "pl_mw": 5e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 5.78,
          "i_from_ka": 0.00607,
          "p_from_mw": 0.12789,
          "q_from_mvar": 0.02728,
          "pl_mw": 4e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 32.19,
          "i_from_ka": 0.0338,
          "p_from_mw": 0.66069,
          "q_from_mvar": 0.30472,
          "pl_mw": 0.00503,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 27.72,
          "i_from_ka": 0.02911,
          "p_from_mw": 0.56866,
          "q_from_mvar": 0.25002,
          "pl_mw": 0.00138,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 18.58,
          "i_from_ka": 0.0195,
          "p_from_mw": 0.39328,
          "q_from_mvar": 0.1322,
          "pl_mw": 0.00067,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 14.68,
          "i_from_ka": 0.01542,
          "p_from_mw": 0.30561,
          "q_from_mvar": 0.1171,
          "pl_mw": 0.00053,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 10.57,
          "i_from_ka": 0.01109,
          "p_from_mw": 0.21808,
          "q_from_mvar": 0.08771,
          "pl_mw": 0.00048,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 6.44,
          "i_from_ka": 0.00677,
          "p_from_mw": 0.1306,
          "q_from_mvar": 0.05808,
          "pl_mw": 0.0001,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 63.0,
          "i_from_ka": 0.09135,
          "p_from_mw": 1.86109,
          "q_from_mvar": 0.89451,
          "pl_mw": 0.00411,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 58.63,
          "i_from_ka": 0.08502,
          "p_from_mw": 1.72648,
          "q_from_mvar": 0.83259,
          "pl_mw": 0.03262,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 54.17,
          "i_from_ka": 0.07855,
          "p_from_mw": 1.56337,
          "q_from_mvar": 0.7452,
          "pl_mw": 0.00758,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 26.98,
          "i_from_ka": 0.03912,
          "p_from_mw": 0.75997,
          "q_from_mvar": 0.39688,
          "pl_mw": 0.00326,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 47.1,
          "i_from_ka": 0.06829,
          "p_from_mw": 1.36758,
          "q_from_mvar": 0.66688,
          "pl_mw": 0.00631,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 42.46,
          "i_from_ka": 0.06157,
          "p_from_mw": 1.23077,
          "q_from_mvar": 0.59007,
          "pl_mw": 0.01021,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 21.28,
          "i_from_ka": 0.03086,
          "p_from_mw": 0.61156,
          "q_from_mvar": 0.292,
          "pl_mw": 0.00256,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 80.16,
          "i_from_ka": 0.09219,
          "p_from_mw": 1.39536,
          "q_from_mvar": 1.42463,
          "pl_mw": 0.00518,
          "line_status": "WARNING"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 76.68,
          "i_from_ka": 0.08818,
          "p_from_mw": 1.30319,
          "q_from_mvar": 1.38574,
          "pl_mw": 0.00663,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 73.22,
          "i_from_ka": 0.0842,
          "p_from_mw": 1.20956,
          "q_from_mvar": 1.34611,
          "pl_mw": 0.02253,
          "line_status": "WARNING"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 69.97,
          "i_from_ka": 0.08047,
          "p_from_mw": 1.10003,
          "q_from_mvar": 1.29725,
          "pl_mw": 0.01562,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 62.13,
          "i_from_ka": 0.07145,
          "p_from_mw": 0.91041,
          "q_from_mvar": 1.18215,
          "pl_mw": 0.00777,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 31.44,
          "i_from_ka": 0.03301,
          "p_from_mw": 0.61264,
          "q_from_mvar": 0.30819,
          "pl_mw": 0.00319,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 20.37,
          "i_from_ka": 0.02139,
          "p_from_mw": 0.39195,
          "q_from_mvar": 0.20354,
          "pl_mw": 0.00043,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 4.83,
          "i_from_ka": 0.00507,
          "p_from_mw": 0.08703,
          "q_from_mvar": 0.05804,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": true,
          "loading_percent": 23.55,
          "i_from_ka": 0.03297,
          "p_from_mw": 0.66531,
          "q_from_mvar": 0.28147,
          "pl_mw": 0.00652,
          "line_status": "NORMAL"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": true,
          "loading_percent": 23.27,
          "i_from_ka": 0.03258,
          "p_from_mw": -0.61985,
          "q_from_mvar": -0.32821,
          "pl_mw": 0.00637,
          "line_status": "NORMAL"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 34,
      "conforms": true,
      "violationPaths": []
    }
  },
  {
    "id": "extreme_peak_l6_trip",
    "description": "极端高温 1.55x + L06 跳闸",
    "params": {
      "loadMultiplier": 1.55,
      "trippedLines": [
        6
      ],
      "closedTies": [],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 4.402,
      "totalLossMw": 0.2498,
      "minVmPu": 0.93365,
      "maxLoadingPercent": 86.19,
      "minCriticalVmPu": 0.0,
      "deenergizedBuses": [
        7,
        8,
        9,
        10,
        11,
        12,
        13,
        14,
        15,
        16,
        17
      ],
      "deenergizedCriticalBuses": [
        8,
        11
      ],
      "overloadedLines": [
        24
      ],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -4.65184,
          "q_mvar": -3.09422,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03154,
          "va_degree": 0.0223,
          "p_mw": 0.155,
          "q_mvar": 0.093,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01569,
          "va_degree": 0.1478,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.00842,
          "va_degree": 0.2482,
          "p_mw": 0.186,
          "q_mvar": 0.124,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00144,
          "va_degree": 0.3504,
          "p_mw": 0.093,
          "q_mvar": 0.0465,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.98389,
          "va_degree": 0.3721,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98291,
          "va_degree": 0.312,
          "p_mw": 0.31,
          "q_mvar": 0.155,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 8,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 9,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 10,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 11,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 12,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 13,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 14,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 15,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 16,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 17,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 18,
          "vm_pu": 1.03074,
          "va_degree": 0.0066,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02537,
          "va_degree": -0.0905,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.02431,
          "va_degree": -0.1187,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.02336,
          "va_degree": -0.1483,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01028,
          "va_degree": 0.1028,
          "p_mw": 0.1395,
          "q_mvar": 0.0775,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00021,
          "va_degree": -0.0268,
          "p_mw": 0.651,
          "q_mvar": 0.31,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.99519,
          "va_degree": -0.091,
          "p_mw": 0.651,
          "q_mvar": 0.31,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98096,
          "va_degree": 0.4296,
          "p_mw": 0.093,
          "q_mvar": 0.03875,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.97706,
          "va_degree": 0.5116,
          "p_mw": 0.093,
          "q_mvar": 0.03875,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.95969,
          "va_degree": 0.6322,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.94721,
          "va_degree": 0.7467,
          "p_mw": 0.186,
          "q_mvar": 0.1085,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.9418,
          "va_degree": 0.9029,
          "p_mw": 0.31,
          "q_mvar": 0.93,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.93547,
          "va_degree": 0.7773,
          "p_mw": 0.2325,
          "q_mvar": 0.1085,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.93408,
          "va_degree": 0.7429,
          "p_mw": 0.3255,
          "q_mvar": 0.155,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.93365,
          "va_degree": 0.7314,
          "p_mw": 0.093,
          "q_mvar": 0.062,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 68.38,
          "i_from_ka": 0.24617,
          "p_from_mw": 4.65184,
          "q_from_mvar": 3.09422,
          "pl_mw": 0.01676,
          "line_status": "NORMAL"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 58.74,
          "i_from_ka": 0.21148,
          "p_from_mw": 3.91952,
          "q_from_mvar": 2.74225,
          "pl_mw": 0.06615,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 51.23,
          "i_from_ka": 0.13319,
          "p_from_mw": 2.2505,
          "q_from_mvar": 1.93257,
          "pl_mw": 0.01948,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 47.37,
          "i_from_ka": 0.12316,
          "p_from_mw": 2.04502,
          "q_from_mvar": 1.79865,
          "pl_mw": 0.01734,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 45.61,
          "i_from_ka": 0.11859,
          "p_from_mw": 1.93467,
          "q_from_mvar": 1.74332,
          "pl_mw": 0.03456,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 11.09,
          "i_from_ka": 0.01608,
          "p_from_mw": 0.31015,
          "q_from_mvar": 0.15548,
          "pl_mw": 0.00015,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 18.72,
          "i_from_ka": 0.02714,
          "p_from_mw": 0.56056,
          "q_from_mvar": 0.25043,
          "pl_mw": 0.00036,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 14.06,
          "i_from_ka": 0.02039,
          "p_from_mw": 0.4207,
          "q_from_mvar": 0.18809,
          "pl_mw": 0.00188,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 9.38,
          "i_from_ka": 0.0136,
          "p_from_mw": 0.27933,
          "q_from_mvar": 0.1244,
          "pl_mw": 0.00023,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.69,
          "i_from_ka": 0.0068,
          "p_from_mw": 0.1396,
          "q_from_mvar": 0.06213,
          "pl_mw": 0.0001,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 50.42,
          "i_from_ka": 0.07311,
          "p_from_mw": 1.46337,
          "q_from_mvar": 0.71398,
          "pl_mw": 0.00723,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 45.46,
          "i_from_ka": 0.06592,
          "p_from_mw": 1.31664,
          "q_from_mvar": 0.63154,
          "pl_mw": 0.01171,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 22.79,
          "i_from_ka": 0.03304,
          "p_from_mw": 0.65393,
          "q_from_mvar": 0.3123,
          "pl_mw": 0.00293,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 86.19,
          "i_from_ka": 0.09912,
          "p_from_mw": 1.49697,
          "q_from_mvar": 1.52701,
          "pl_mw": 0.00598,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 82.45,
          "i_from_ka": 0.09482,
          "p_from_mw": 1.39799,
          "q_from_mvar": 1.48521,
          "pl_mw": 0.00767,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 78.74,
          "i_from_ka": 0.09055,
          "p_from_mw": 1.29732,
          "q_from_mvar": 1.44256,
          "pl_mw": 0.02605,
          "line_status": "WARNING"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 75.25,
          "i_from_ka": 0.08654,
          "p_from_mw": 1.17827,
          "q_from_mvar": 1.38859,
          "pl_mw": 0.01807,
          "line_status": "WARNING"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 66.82,
          "i_from_ka": 0.07685,
          "p_from_mw": 0.9742,
          "q_from_mvar": 1.26435,
          "pl_mw": 0.00899,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 33.83,
          "i_from_ka": 0.03552,
          "p_from_mw": 0.65521,
          "q_from_mvar": 0.32977,
          "pl_mw": 0.00369,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 21.92,
          "i_from_ka": 0.02302,
          "p_from_mw": 0.41902,
          "q_from_mvar": 0.21762,
          "pl_mw": 0.00049,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 5.2,
          "i_from_ka": 0.00546,
          "p_from_mw": 0.09303,
          "q_from_mvar": 0.06205,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": null
  },
  {
    "id": "extreme_peak_l6_tie32_overload",
    "description": "极端高温 1.55x + L06 跳闸 + 闭合 TIE-32 (仍超 85% 拦截)",
    "params": {
      "loadMultiplier": 1.55,
      "trippedLines": [
        6
      ],
      "closedTies": [
        32
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 5.7583,
      "totalLossMw": 0.3751,
      "minVmPu": 0.92655,
      "maxLoadingPercent": 88.56,
      "minCriticalVmPu": 0.94066,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [
        0,
        24
      ],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -6.1334,
          "q_mvar": -3.83865,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.0305,
          "va_degree": 0.022,
          "p_mw": 0.155,
          "q_mvar": 0.093,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01464,
          "va_degree": 0.1477,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.00736,
          "va_degree": 0.2484,
          "p_mw": 0.186,
          "q_mvar": 0.124,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00037,
          "va_degree": 0.3508,
          "p_mw": 0.093,
          "q_mvar": 0.0465,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.9828,
          "va_degree": 0.3726,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98182,
          "va_degree": 0.3123,
          "p_mw": 0.31,
          "q_mvar": 0.155,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.96959,
          "va_degree": -1.1473,
          "p_mw": 0.31,
          "q_mvar": 0.155,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.96005,
          "va_degree": -1.2544,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.95119,
          "va_degree": -1.3465,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.94988,
          "va_degree": -1.3356,
          "p_mw": 0.06975,
          "q_mvar": 0.0465,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.9476,
          "va_degree": -1.3183,
          "p_mw": 0.093,
          "q_mvar": 0.05425,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.93828,
          "va_degree": -1.4539,
          "p_mw": 0.093,
          "q_mvar": 0.05425,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.93482,
          "va_degree": -1.5715,
          "p_mw": 0.186,
          "q_mvar": 0.124,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.93266,
          "va_degree": -1.6279,
          "p_mw": 0.093,
          "q_mvar": 0.0155,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.93057,
          "va_degree": -1.6628,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.92748,
          "va_degree": -1.7789,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.92655,
          "va_degree": -1.7933,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.02755,
          "va_degree": -0.0305,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.00276,
          "va_degree": -0.4361,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 0.99596,
          "va_degree": -0.6076,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 0.99498,
          "va_degree": -0.6389,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.00922,
          "va_degree": 0.1027,
          "p_mw": 0.1395,
          "q_mvar": 0.0775,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 0.99915,
          "va_degree": -0.0272,
          "p_mw": 0.651,
          "q_mvar": 0.31,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.99412,
          "va_degree": -0.0915,
          "p_mw": 0.651,
          "q_mvar": 0.31,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.97986,
          "va_degree": 0.4302,
          "p_mw": 0.093,
          "q_mvar": 0.03875,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.97597,
          "va_degree": 0.5124,
          "p_mw": 0.093,
          "q_mvar": 0.03875,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.95857,
          "va_degree": 0.6333,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.94607,
          "va_degree": 0.748,
          "p_mw": 0.186,
          "q_mvar": 0.1085,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.94066,
          "va_degree": 0.9046,
          "p_mw": 0.31,
          "q_mvar": 0.93,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.93432,
          "va_degree": 0.7787,
          "p_mw": 0.2325,
          "q_mvar": 0.1085,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.93293,
          "va_degree": 0.7442,
          "p_mw": 0.3255,
          "q_mvar": 0.155,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.9325,
          "va_degree": 0.7326,
          "p_mw": 0.093,
          "q_mvar": 0.062,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 88.56,
          "i_from_ka": 0.31882,
          "p_from_mw": 6.1334,
          "q_from_mvar": 3.83865,
          "pl_mw": 0.02811,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 58.81,
          "i_from_ka": 0.21172,
          "p_from_mw": 3.92006,
          "q_from_mvar": 2.74261,
          "pl_mw": 0.0663,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 51.29,
          "i_from_ka": 0.13335,
          "p_from_mw": 2.25084,
          "q_from_mvar": 1.93282,
          "pl_mw": 0.01952,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 47.43,
          "i_from_ka": 0.12331,
          "p_from_mw": 2.04531,
          "q_from_mvar": 1.79888,
          "pl_mw": 0.01738,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 45.67,
          "i_from_ka": 0.11874,
          "p_from_mw": 1.93493,
          "q_from_mvar": 1.74352,
          "pl_mw": 0.03464,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 11.1,
          "i_from_ka": 0.0161,
          "p_from_mw": 0.31015,
          "q_from_mvar": 0.15548,
          "pl_mw": 0.00015,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 38.58,
          "i_from_ka": 0.05595,
          "p_from_mw": 1.07759,
          "q_from_mvar": 0.50361,
          "pl_mw": 0.00967,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 48.88,
          "i_from_ka": 0.05132,
          "p_from_mw": 0.97492,
          "q_from_mvar": 0.46566,
          "pl_mw": 0.00825,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 44.44,
          "i_from_ka": 0.04666,
          "p_from_mw": 0.87367,
          "q_from_mvar": 0.42881,
          "pl_mw": 0.00128,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 40.64,
          "i_from_ka": 0.04267,
          "p_from_mw": 0.80264,
          "q_from_mvar": 0.38188,
          "pl_mw": 0.00205,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 35.73,
          "i_from_ka": 0.03751,
          "p_from_mw": 0.70759,
          "q_from_mvar": 0.32696,
          "pl_mw": 0.0062,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 30.77,
          "i_from_ka": 0.03231,
          "p_from_mw": 0.60839,
          "q_from_mvar": 0.26783,
          "pl_mw": 0.0017,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 20.62,
          "i_from_ka": 0.02165,
          "p_from_mw": 0.4207,
          "q_from_mvar": 0.1416,
          "pl_mw": 0.00083,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 16.3,
          "i_from_ka": 0.01712,
          "p_from_mw": 0.32687,
          "q_from_mvar": 0.12536,
          "pl_mw": 0.00066,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 11.73,
          "i_from_ka": 0.01232,
          "p_from_mw": 0.23321,
          "q_from_mvar": 0.09388,
          "pl_mw": 0.00059,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 7.16,
          "i_from_ka": 0.00751,
          "p_from_mw": 0.13962,
          "q_from_mvar": 0.0621,
          "pl_mw": 0.00012,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 68.92,
          "i_from_ka": 0.09993,
          "p_from_mw": 2.03023,
          "q_from_mvar": 0.98871,
          "pl_mw": 0.00491,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 64.25,
          "i_from_ka": 0.09316,
          "p_from_mw": 1.88581,
          "q_from_mvar": 0.92202,
          "pl_mw": 0.03917,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 59.46,
          "i_from_ka": 0.08622,
          "p_from_mw": 1.70715,
          "q_from_mvar": 0.82473,
          "pl_mw": 0.00913,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.83,
          "i_from_ka": 0.007,
          "p_from_mw": 0.1396,
          "q_from_mvar": 0.06214,
          "pl_mw": 0.0001,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 50.47,
          "i_from_ka": 0.07319,
          "p_from_mw": 1.46342,
          "q_from_mvar": 0.71402,
          "pl_mw": 0.00725,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 45.51,
          "i_from_ka": 0.06599,
          "p_from_mw": 1.31667,
          "q_from_mvar": 0.63156,
          "pl_mw": 0.01173,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 22.81,
          "i_from_ka": 0.03308,
          "p_from_mw": 0.65394,
          "q_from_mvar": 0.3123,
          "pl_mw": 0.00294,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 86.29,
          "i_from_ka": 0.09924,
          "p_from_mw": 1.49714,
          "q_from_mvar": 1.52714,
          "pl_mw": 0.006,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 82.55,
          "i_from_ka": 0.09494,
          "p_from_mw": 1.39815,
          "q_from_mvar": 1.48534,
          "pl_mw": 0.00768,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 78.84,
          "i_from_ka": 0.09066,
          "p_from_mw": 1.29746,
          "q_from_mvar": 1.44267,
          "pl_mw": 0.02612,
          "line_status": "WARNING"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 75.34,
          "i_from_ka": 0.08664,
          "p_from_mw": 1.17835,
          "q_from_mvar": 1.38865,
          "pl_mw": 0.01811,
          "line_status": "WARNING"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 66.91,
          "i_from_ka": 0.07694,
          "p_from_mw": 0.97424,
          "q_from_mvar": 1.26437,
          "pl_mw": 0.00901,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 33.87,
          "i_from_ka": 0.03556,
          "p_from_mw": 0.65522,
          "q_from_mvar": 0.32978,
          "pl_mw": 0.0037,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 21.95,
          "i_from_ka": 0.02305,
          "p_from_mw": 0.41903,
          "q_from_mvar": 0.21762,
          "pl_mw": 0.00049,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 5.21,
          "i_from_ka": 0.00547,
          "p_from_mw": 0.09303,
          "q_from_mvar": 0.06205,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": true,
          "loading_percent": 51.6,
          "i_from_ka": 0.07224,
          "p_from_mw": 1.41891,
          "q_from_mvar": 0.68992,
          "pl_mw": 0.03131,
          "line_status": "NORMAL"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 32,
      "conforms": false,
      "violationPaths": [
        "simulatedMaxLoadingPercent"
      ]
    }
  },
  {
    "id": "extreme_peak_l6_tie32_shed_v2g",
    "description": "1.55x + L06 跳闸 + TIE-32 + 切负荷 B24/B31 + V2G B08/B14",
    "params": {
      "loadMultiplier": 1.55,
      "trippedLines": [
        6
      ],
      "closedTies": [
        32
      ],
      "shedLoads": {
        "24": 0.35,
        "31": 0.22
      },
      "v2gDispatch": {
        "8": 0.4,
        "14": 0.3
      }
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 5.1883,
      "totalLossMw": 0.2275,
      "minVmPu": 0.94833,
      "maxLoadingPercent": 75.65,
      "minCriticalVmPu": 0.95358,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -4.71576,
          "q_mvar": -3.31144,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03144,
          "va_degree": 0.028,
          "p_mw": 0.155,
          "q_mvar": 0.093,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01795,
          "va_degree": 0.1546,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.01141,
          "va_degree": 0.2545,
          "p_mw": 0.186,
          "q_mvar": 0.124,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00519,
          "va_degree": 0.3559,
          "p_mw": 0.093,
          "q_mvar": 0.0465,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.9895,
          "va_degree": 0.403,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98853,
          "va_degree": 0.3435,
          "p_mw": 0.31,
          "q_mvar": 0.155,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.99443,
          "va_degree": -0.3281,
          "p_mw": 0.31,
          "q_mvar": 0.155,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.9905,
          "va_degree": -0.2937,
          "p_mw": -0.307,
          "q_mvar": -0.049,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.9843,
          "va_degree": -0.3218,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.98344,
          "va_degree": -0.309,
          "p_mw": 0.06975,
          "q_mvar": 0.0465,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.98202,
          "va_degree": -0.2879,
          "p_mw": 0.093,
          "q_mvar": 0.05425,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.97635,
          "va_degree": -0.3177,
          "p_mw": 0.093,
          "q_mvar": 0.05425,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.97436,
          "va_degree": -0.358,
          "p_mw": 0.186,
          "q_mvar": 0.124,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.97363,
          "va_degree": -0.3637,
          "p_mw": -0.207,
          "q_mvar": -0.0445,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.97163,
          "va_degree": -0.3957,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.96867,
          "va_degree": -0.5022,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.96778,
          "va_degree": -0.5154,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.02946,
          "va_degree": 0.005,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.01342,
          "va_degree": -0.1429,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.00912,
          "va_degree": -0.2115,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.00815,
          "va_degree": -0.242,
          "p_mw": 0.1395,
          "q_mvar": 0.062,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01388,
          "va_degree": 0.1212,
          "p_mw": 0.1395,
          "q_mvar": 0.0775,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00658,
          "va_degree": 0.0273,
          "p_mw": 0.651,
          "q_mvar": 0.31,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 1.00428,
          "va_degree": -0.0019,
          "p_mw": 0.301,
          "q_mvar": 0.14333,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98698,
          "va_degree": 0.4599,
          "p_mw": 0.093,
          "q_mvar": 0.03875,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.98364,
          "va_degree": 0.5411,
          "p_mw": 0.093,
          "q_mvar": 0.03875,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.96867,
          "va_degree": 0.6954,
          "p_mw": 0.093,
          "q_mvar": 0.031,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.958,
          "va_degree": 0.8347,
          "p_mw": 0.186,
          "q_mvar": 0.1085,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.95358,
          "va_degree": 0.9885,
          "p_mw": 0.31,
          "q_mvar": 0.93,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.94942,
          "va_degree": 0.9095,
          "p_mw": 0.2325,
          "q_mvar": 0.1085,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.94875,
          "va_degree": 0.8948,
          "p_mw": 0.1055,
          "q_mvar": 0.05024,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.94833,
          "va_degree": 0.8836,
          "p_mw": 0.093,
          "q_mvar": 0.062,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 70.53,
          "i_from_ka": 0.2539,
          "p_from_mw": 4.71576,
          "q_from_mvar": 3.31144,
          "pl_mw": 0.01783,
          "line_status": "WARNING"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 50.2,
          "i_from_ka": 0.18074,
          "p_from_mw": 3.28785,
          "q_from_mvar": 2.42894,
          "pl_mw": 0.04831,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 46.37,
          "i_from_ka": 0.12057,
          "p_from_mw": 1.99767,
          "q_from_mvar": 1.80336,
          "pl_mw": 0.01596,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 42.54,
          "i_from_ka": 0.11061,
          "p_from_mw": 1.79571,
          "q_from_mvar": 1.67124,
          "pl_mw": 0.01399,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 40.81,
          "i_from_ka": 0.10609,
          "p_from_mw": 1.68872,
          "q_from_mvar": 1.61761,
          "pl_mw": 0.02766,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 11.03,
          "i_from_ka": 0.01599,
          "p_from_mw": 0.31014,
          "q_from_mvar": 0.15547,
          "pl_mw": 0.00014,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 15.79,
          "i_from_ka": 0.02289,
          "p_from_mw": 0.35723,
          "q_from_mvar": 0.3486,
          "pl_mw": 0.00162,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 33.86,
          "i_from_ka": 0.03555,
          "p_from_mw": 0.66261,
          "q_from_mvar": 0.39644,
          "pl_mw": 0.00396,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 29.65,
          "i_from_ka": 0.03113,
          "p_from_mw": 0.56565,
          "q_from_mvar": 0.36263,
          "pl_mw": 0.00057,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 25.95,
          "i_from_ka": 0.02724,
          "p_from_mw": 0.49533,
          "q_from_mvar": 0.31594,
          "pl_mw": 0.00083,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 21.19,
          "i_from_ka": 0.02225,
          "p_from_mw": 0.4015,
          "q_from_mvar": 0.26142,
          "pl_mw": 0.00218,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 16.41,
          "i_from_ka": 0.01723,
          "p_from_mw": 0.30632,
          "q_from_mvar": 0.20545,
          "pl_mw": 0.00048,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 6.44,
          "i_from_ka": 0.00677,
          "p_from_mw": 0.11983,
          "q_from_mvar": 0.08082,
          "pl_mw": 8e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 15.61,
          "i_from_ka": 0.01639,
          "p_from_mw": 0.32675,
          "q_from_mvar": 0.12525,
          "pl_mw": 0.0006,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 11.23,
          "i_from_ka": 0.0118,
          "p_from_mw": 0.23315,
          "q_from_mvar": 0.09381,
          "pl_mw": 0.00054,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 6.85,
          "i_from_ka": 0.00719,
          "p_from_mw": 0.13961,
          "q_from_mvar": 0.06209,
          "pl_mw": 0.00011,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 45.07,
          "i_from_ka": 0.06535,
          "p_from_mw": 1.25508,
          "q_from_mvar": 0.78041,
          "pl_mw": 0.0021,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 40.45,
          "i_from_ka": 0.05865,
          "p_from_mw": 1.11348,
          "q_from_mvar": 0.71641,
          "pl_mw": 0.01552,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 35.77,
          "i_from_ka": 0.05187,
          "p_from_mw": 0.95845,
          "q_from_mvar": 0.64042,
          "pl_mw": 0.00331,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.76,
          "i_from_ka": 0.00691,
          "p_from_mw": 0.1396,
          "q_from_mvar": 0.06213,
          "pl_mw": 0.0001,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 37.91,
          "i_from_ka": 0.05497,
          "p_from_mw": 1.10236,
          "q_from_mvar": 0.53897,
          "pl_mw": 0.00409,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 32.97,
          "i_from_ka": 0.04781,
          "p_from_mw": 0.95877,
          "q_from_mvar": 0.45868,
          "pl_mw": 0.00616,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 10.44,
          "i_from_ka": 0.01514,
          "p_from_mw": 0.30162,
          "q_from_mvar": 0.14382,
          "pl_mw": 0.00062,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 75.65,
          "i_from_ka": 0.08699,
          "p_from_mw": 1.25792,
          "q_from_mvar": 1.40726,
          "pl_mw": 0.00461,
          "line_status": "WARNING"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 72.02,
          "i_from_ka": 0.08282,
          "p_from_mw": 1.16031,
          "q_from_mvar": 1.36617,
          "pl_mw": 0.00585,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 68.43,
          "i_from_ka": 0.07869,
          "p_from_mw": 1.06146,
          "q_from_mvar": 1.32444,
          "pl_mw": 0.01967,
          "line_status": "NORMAL"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 65.1,
          "i_from_ka": 0.07486,
          "p_from_mw": 0.94879,
          "q_from_mvar": 1.27609,
          "pl_mw": 0.01352,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 57.02,
          "i_from_ka": 0.06557,
          "p_from_mw": 0.74927,
          "q_from_mvar": 1.15581,
          "pl_mw": 0.00655,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 22.16,
          "i_from_ka": 0.02327,
          "p_from_mw": 0.43272,
          "q_from_mvar": 0.22248,
          "pl_mw": 0.00158,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 10.44,
          "i_from_ka": 0.01096,
          "p_from_mw": 0.19864,
          "q_from_mvar": 0.11241,
          "pl_mw": 0.00011,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 5.12,
          "i_from_ka": 0.00538,
          "p_from_mw": 0.09303,
          "q_from_mvar": 0.06205,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": true,
          "loading_percent": 27.38,
          "i_from_ka": 0.03834,
          "p_from_mw": 0.67605,
          "q_from_mvar": 0.51242,
          "pl_mw": 0.00882,
          "line_status": "NORMAL"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 32,
      "conforms": true,
      "violationPaths": []
    }
  },
  {
    "id": "south_heavy_overload_162x",
    "description": "南区支线高峰过载 1.62x (无断线)",
    "params": {
      "loadMultiplier": 1.62,
      "trippedLines": [],
      "closedTies": [],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 6.0183,
      "totalLossMw": 0.5417,
      "minVmPu": 0.89232,
      "maxLoadingPercent": 94.6,
      "minCriticalVmPu": 0.90698,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [
        0,
        24,
        25,
        26
      ],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -6.55997,
          "q_mvar": -4.08767,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.0302,
          "va_degree": 0.023,
          "p_mw": 0.162,
          "q_mvar": 0.0972,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.0073,
          "va_degree": 0.1535,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 0.99504,
          "va_degree": 0.2593,
          "p_mw": 0.1944,
          "q_mvar": 0.1296,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 0.9829,
          "va_degree": 0.3679,
          "p_mw": 0.0972,
          "q_mvar": 0.0486,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.95267,
          "va_degree": 0.2168,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.94695,
          "va_degree": -0.1589,
          "p_mw": 0.324,
          "q_mvar": 0.162,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.93899,
          "va_degree": -0.0986,
          "p_mw": 0.324,
          "q_mvar": 0.162,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.92865,
          "va_degree": -0.218,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.91906,
          "va_degree": -0.3209,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.91764,
          "va_degree": -0.3087,
          "p_mw": 0.0729,
          "q_mvar": 0.0486,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.91516,
          "va_degree": -0.2891,
          "p_mw": 0.0972,
          "q_mvar": 0.0567,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.90505,
          "va_degree": -0.4412,
          "p_mw": 0.0972,
          "q_mvar": 0.0567,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.9013,
          "va_degree": -0.5734,
          "p_mw": 0.1944,
          "q_mvar": 0.1296,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.89896,
          "va_degree": -0.6369,
          "p_mw": 0.0972,
          "q_mvar": 0.0162,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.89669,
          "va_degree": -0.6761,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.89333,
          "va_degree": -0.8068,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.89232,
          "va_degree": -0.8231,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.02937,
          "va_degree": 0.0065,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02374,
          "va_degree": -0.0953,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.02263,
          "va_degree": -0.1248,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.02163,
          "va_degree": -0.1559,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.00159,
          "va_degree": 0.1057,
          "p_mw": 0.1458,
          "q_mvar": 0.081,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 0.99097,
          "va_degree": -0.0322,
          "p_mw": 0.6804,
          "q_mvar": 0.324,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.98567,
          "va_degree": -0.1006,
          "p_mw": 0.6804,
          "q_mvar": 0.324,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.94949,
          "va_degree": 0.2811,
          "p_mw": 0.0972,
          "q_mvar": 0.0405,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.94527,
          "va_degree": 0.3729,
          "p_mw": 0.0972,
          "q_mvar": 0.0405,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.92641,
          "va_degree": 0.5077,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.91285,
          "va_degree": 0.6362,
          "p_mw": 0.1944,
          "q_mvar": 0.1134,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.90698,
          "va_degree": 0.8122,
          "p_mw": 0.324,
          "q_mvar": 0.972,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.90011,
          "va_degree": 0.6705,
          "p_mw": 0.243,
          "q_mvar": 0.1134,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.89859,
          "va_degree": 0.6317,
          "p_mw": 0.3402,
          "q_mvar": 0.162,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.89812,
          "va_degree": 0.6186,
          "p_mw": 0.0972,
          "q_mvar": 0.0648,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 94.6,
          "i_from_ka": 0.34057,
          "p_from_mw": 6.55997,
          "q_from_mvar": 4.08767,
          "pl_mw": 0.03208,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 84.47,
          "i_from_ka": 0.30409,
          "p_from_mw": 5.77988,
          "q_from_mvar": 3.71225,
          "pl_mw": 0.13676,
          "line_status": "WARNING"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 84.85,
          "i_from_ka": 0.22061,
          "p_from_mw": 3.96636,
          "q_from_mvar": 2.83044,
          "pl_mw": 0.05344,
          "line_status": "WARNING"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 80.73,
          "i_from_ka": 0.20991,
          "p_from_mw": 3.71853,
          "q_from_mvar": 2.67363,
          "pl_mw": 0.05037,
          "line_status": "WARNING"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 78.82,
          "i_from_ka": 0.20493,
          "p_from_mw": 3.57095,
          "q_from_mvar": 2.59937,
          "pl_mw": 0.10319,
          "line_status": "WARNING"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 65.97,
          "i_from_ka": 0.09565,
          "p_from_mw": 1.79652,
          "q_from_mvar": 0.87465,
          "pl_mw": 0.00514,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": true,
          "loading_percent": 53.94,
          "i_from_ka": 0.07821,
          "p_from_mw": 1.46738,
          "q_from_mvar": 0.69567,
          "pl_mw": 0.01305,
          "line_status": "NORMAL"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 41.81,
          "i_from_ka": 0.06062,
          "p_from_mw": 1.13033,
          "q_from_mvar": 0.52935,
          "pl_mw": 0.01135,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 52.97,
          "i_from_ka": 0.05562,
          "p_from_mw": 1.02178,
          "q_from_mvar": 0.4888,
          "pl_mw": 0.00969,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 48.17,
          "i_from_ka": 0.05058,
          "p_from_mw": 0.91489,
          "q_from_mvar": 0.44953,
          "pl_mw": 0.00151,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 44.06,
          "i_from_ka": 0.04627,
          "p_from_mw": 0.84048,
          "q_from_mvar": 0.40043,
          "pl_mw": 0.0024,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 38.75,
          "i_from_ka": 0.04068,
          "p_from_mw": 0.74087,
          "q_from_mvar": 0.34293,
          "pl_mw": 0.00729,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 33.37,
          "i_from_ka": 0.03504,
          "p_from_mw": 0.63638,
          "q_from_mvar": 0.2805,
          "pl_mw": 0.002,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 22.37,
          "i_from_ka": 0.02349,
          "p_from_mw": 0.43999,
          "q_from_mvar": 0.14827,
          "pl_mw": 0.00098,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 17.69,
          "i_from_ka": 0.01857,
          "p_from_mw": 0.34181,
          "q_from_mvar": 0.1312,
          "pl_mw": 0.00077,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 12.73,
          "i_from_ka": 0.01337,
          "p_from_mw": 0.24384,
          "q_from_mvar": 0.09824,
          "pl_mw": 0.00069,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 7.77,
          "i_from_ka": 0.00815,
          "p_from_mw": 0.14595,
          "q_from_mvar": 0.06491,
          "pl_mw": 0.00015,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 19.6,
          "i_from_ka": 0.02841,
          "p_from_mw": 0.58601,
          "q_from_mvar": 0.26187,
          "pl_mw": 0.0004,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 14.72,
          "i_from_ka": 0.02134,
          "p_from_mw": 0.43981,
          "q_from_mvar": 0.19669,
          "pl_mw": 0.00206,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 9.82,
          "i_from_ka": 0.01424,
          "p_from_mw": 0.29196,
          "q_from_mvar": 0.13003,
          "pl_mw": 0.00025,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.91,
          "i_from_ka": 0.00712,
          "p_from_mw": 0.14591,
          "q_from_mvar": 0.06494,
          "pl_mw": 0.00011,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 53.19,
          "i_from_ka": 0.07713,
          "p_from_mw": 1.53095,
          "q_from_mvar": 0.74735,
          "pl_mw": 0.00805,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 47.96,
          "i_from_ka": 0.06955,
          "p_from_mw": 1.3771,
          "q_from_mvar": 0.66085,
          "pl_mw": 0.01303,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 24.05,
          "i_from_ka": 0.03487,
          "p_from_mw": 0.68367,
          "q_from_mvar": 0.32656,
          "pl_mw": 0.00327,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 93.52,
          "i_from_ka": 0.10755,
          "p_from_mw": 1.57404,
          "q_from_mvar": 1.60324,
          "pl_mw": 0.00704,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 89.49,
          "i_from_ka": 0.10292,
          "p_from_mw": 1.4698,
          "q_from_mvar": 1.55915,
          "pl_mw": 0.00903,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 85.48,
          "i_from_ka": 0.0983,
          "p_from_mw": 1.36357,
          "q_from_mvar": 1.51406,
          "pl_mw": 0.0307,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 81.7,
          "i_from_ka": 0.09395,
          "p_from_mw": 1.23567,
          "q_from_mvar": 1.45459,
          "pl_mw": 0.0213,
          "line_status": "WARNING"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 72.56,
          "i_from_ka": 0.08344,
          "p_from_mw": 1.01997,
          "q_from_mvar": 1.32264,
          "pl_mw": 0.0106,
          "line_status": "WARNING"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 36.75,
          "i_from_ka": 0.03859,
          "p_from_mw": 0.68537,
          "q_from_mvar": 0.34524,
          "pl_mw": 0.00435,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 23.82,
          "i_from_ka": 0.02501,
          "p_from_mw": 0.43802,
          "q_from_mvar": 0.22753,
          "pl_mw": 0.00058,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 5.65,
          "i_from_ka": 0.00593,
          "p_from_mw": 0.09724,
          "q_from_mvar": 0.06486,
          "pl_mw": 4e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": null
  },
  {
    "id": "south_heavy_overload_shed_b24",
    "description": "1.62x + 有序切除 B24 冷链 0.35 MW",
    "params": {
      "loadMultiplier": 1.62,
      "trippedLines": [],
      "closedTies": [],
      "shedLoads": {
        "24": 0.35
      },
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 5.6683,
      "totalLossMw": 0.5088,
      "minVmPu": 0.89425,
      "maxLoadingPercent": 93.33,
      "minCriticalVmPu": 0.90888,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [
        0,
        24,
        25,
        26
      ],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -6.17705,
          "q_mvar": -3.90097,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03046,
          "va_degree": 0.0232,
          "p_mw": 0.162,
          "q_mvar": 0.0972,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.00898,
          "va_degree": 0.1549,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 0.99675,
          "va_degree": 0.2603,
          "p_mw": 0.1944,
          "q_mvar": 0.1296,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 0.98463,
          "va_degree": 0.3685,
          "p_mw": 0.0972,
          "q_mvar": 0.0486,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.95447,
          "va_degree": 0.2179,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.94875,
          "va_degree": -0.1562,
          "p_mw": 0.324,
          "q_mvar": 0.162,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.94082,
          "va_degree": -0.0962,
          "p_mw": 0.324,
          "q_mvar": 0.162,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.9305,
          "va_degree": -0.2151,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.92093,
          "va_degree": -0.3177,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.91951,
          "va_degree": -0.3055,
          "p_mw": 0.0729,
          "q_mvar": 0.0486,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.91704,
          "va_degree": -0.286,
          "p_mw": 0.0972,
          "q_mvar": 0.0567,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.90695,
          "va_degree": -0.4375,
          "p_mw": 0.0972,
          "q_mvar": 0.0567,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.9032,
          "va_degree": -0.5691,
          "p_mw": 0.1944,
          "q_mvar": 0.1296,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.90087,
          "va_degree": -0.6323,
          "p_mw": 0.0972,
          "q_mvar": 0.0162,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.89861,
          "va_degree": -0.6713,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.89525,
          "va_degree": -0.8016,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.89425,
          "va_degree": -0.8177,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.02963,
          "va_degree": 0.0068,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02401,
          "va_degree": -0.095,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.0229,
          "va_degree": -0.1245,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.0219,
          "va_degree": -0.1555,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.00463,
          "va_degree": 0.1188,
          "p_mw": 0.1458,
          "q_mvar": 0.081,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 0.9968,
          "va_degree": 0.0172,
          "p_mw": 0.6804,
          "q_mvar": 0.324,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.99425,
          "va_degree": -0.0155,
          "p_mw": 0.3304,
          "q_mvar": 0.15733,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.9513,
          "va_degree": 0.282,
          "p_mw": 0.0972,
          "q_mvar": 0.0405,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.94708,
          "va_degree": 0.3734,
          "p_mw": 0.0972,
          "q_mvar": 0.0405,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.92826,
          "va_degree": 0.5077,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.91474,
          "va_degree": 0.6357,
          "p_mw": 0.1944,
          "q_mvar": 0.1134,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.90888,
          "va_degree": 0.811,
          "p_mw": 0.324,
          "q_mvar": 0.972,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.90201,
          "va_degree": 0.6699,
          "p_mw": 0.243,
          "q_mvar": 0.1134,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.9005,
          "va_degree": 0.6312,
          "p_mw": 0.3402,
          "q_mvar": 0.162,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.90004,
          "va_degree": 0.6182,
          "p_mw": 0.0972,
          "q_mvar": 0.0648,
          "voltage_status": "UNDERVOLTAGE",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 89.42,
          "i_from_ka": 0.32191,
          "p_from_mw": 6.17705,
          "q_from_mvar": 3.90097,
          "pl_mw": 0.02866,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 79.3,
          "i_from_ka": 0.28546,
          "p_from_mw": 5.40038,
          "q_from_mvar": 3.52729,
          "pl_mw": 0.12052,
          "line_status": "WARNING"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 84.68,
          "i_from_ka": 0.22016,
          "p_from_mw": 3.96494,
          "q_from_mvar": 2.82939,
          "pl_mw": 0.05322,
          "line_status": "WARNING"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 80.57,
          "i_from_ka": 0.20948,
          "p_from_mw": 3.71732,
          "q_from_mvar": 2.67269,
          "pl_mw": 0.05017,
          "line_status": "WARNING"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 78.66,
          "i_from_ka": 0.20451,
          "p_from_mw": 3.56995,
          "q_from_mvar": 2.59853,
          "pl_mw": 0.10276,
          "line_status": "WARNING"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 65.83,
          "i_from_ka": 0.09546,
          "p_from_mw": 1.79629,
          "q_from_mvar": 0.87445,
          "pl_mw": 0.00512,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": true,
          "loading_percent": 53.83,
          "i_from_ka": 0.07805,
          "p_from_mw": 1.46718,
          "q_from_mvar": 0.69554,
          "pl_mw": 0.013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 41.72,
          "i_from_ka": 0.06049,
          "p_from_mw": 1.13018,
          "q_from_mvar": 0.52924,
          "pl_mw": 0.01131,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 52.86,
          "i_from_ka": 0.05551,
          "p_from_mw": 1.02167,
          "q_from_mvar": 0.48872,
          "pl_mw": 0.00965,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 48.07,
          "i_from_ka": 0.05047,
          "p_from_mw": 0.91482,
          "q_from_mvar": 0.44948,
          "pl_mw": 0.0015,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 43.97,
          "i_from_ka": 0.04617,
          "p_from_mw": 0.84042,
          "q_from_mvar": 0.40038,
          "pl_mw": 0.00239,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 38.66,
          "i_from_ka": 0.0406,
          "p_from_mw": 0.74082,
          "q_from_mvar": 0.34289,
          "pl_mw": 0.00726,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 33.3,
          "i_from_ka": 0.03497,
          "p_from_mw": 0.63636,
          "q_from_mvar": 0.28048,
          "pl_mw": 0.00199,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 22.33,
          "i_from_ka": 0.02344,
          "p_from_mw": 0.43998,
          "q_from_mvar": 0.14826,
          "pl_mw": 0.00097,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 17.65,
          "i_from_ka": 0.01853,
          "p_from_mw": 0.3418,
          "q_from_mvar": 0.13119,
          "pl_mw": 0.00077,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 12.71,
          "i_from_ka": 0.01334,
          "p_from_mw": 0.24383,
          "q_from_mvar": 0.09823,
          "pl_mw": 0.00069,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 7.75,
          "i_from_ka": 0.00814,
          "p_from_mw": 0.14595,
          "q_from_mvar": 0.06491,
          "pl_mw": 0.00015,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 19.59,
          "i_from_ka": 0.02841,
          "p_from_mw": 0.58601,
          "q_from_mvar": 0.26186,
          "pl_mw": 0.0004,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 14.72,
          "i_from_ka": 0.02134,
          "p_from_mw": 0.43981,
          "q_from_mvar": 0.19668,
          "pl_mw": 0.00205,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 9.82,
          "i_from_ka": 0.01423,
          "p_from_mw": 0.29196,
          "q_from_mvar": 0.13003,
          "pl_mw": 0.00025,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.91,
          "i_from_ka": 0.00712,
          "p_from_mw": 0.14591,
          "q_from_mvar": 0.06494,
          "pl_mw": 0.00011,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 40.57,
          "i_from_ka": 0.05882,
          "p_from_mw": 1.16912,
          "q_from_mvar": 0.57172,
          "pl_mw": 0.00468,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 35.35,
          "i_from_ka": 0.05126,
          "p_from_mw": 1.01864,
          "q_from_mvar": 0.48752,
          "pl_mw": 0.00708,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 11.58,
          "i_from_ka": 0.01679,
          "p_from_mw": 0.33116,
          "q_from_mvar": 0.15793,
          "pl_mw": 0.00076,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 93.33,
          "i_from_ka": 0.10733,
          "p_from_mw": 1.57369,
          "q_from_mvar": 1.60297,
          "pl_mw": 0.00702,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 89.3,
          "i_from_ka": 0.1027,
          "p_from_mw": 1.46948,
          "q_from_mvar": 1.5589,
          "pl_mw": 0.00899,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 85.3,
          "i_from_ka": 0.0981,
          "p_from_mw": 1.36329,
          "q_from_mvar": 1.51382,
          "pl_mw": 0.03057,
          "line_status": "OVERLOAD"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 81.53,
          "i_from_ka": 0.09376,
          "p_from_mw": 1.23551,
          "q_from_mvar": 1.45447,
          "pl_mw": 0.02121,
          "line_status": "WARNING"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 72.41,
          "i_from_ka": 0.08327,
          "p_from_mw": 1.01991,
          "q_from_mvar": 1.32259,
          "pl_mw": 0.01056,
          "line_status": "WARNING"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 36.67,
          "i_from_ka": 0.0385,
          "p_from_mw": 0.68535,
          "q_from_mvar": 0.34522,
          "pl_mw": 0.00433,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 23.77,
          "i_from_ka": 0.02495,
          "p_from_mw": 0.43802,
          "q_from_mvar": 0.22753,
          "pl_mw": 0.00058,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 5.64,
          "i_from_ka": 0.00592,
          "p_from_mw": 0.09724,
          "q_from_mvar": 0.06486,
          "pl_mw": 4e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": null
  },
  {
    "id": "south_heavy_overload_shed_v2g",
    "description": "1.62x + 切负荷 B24/B30/B31 + V2G B08/B14",
    "params": {
      "loadMultiplier": 1.62,
      "trippedLines": [],
      "closedTies": [],
      "shedLoads": {
        "24": 0.35,
        "30": 0.14,
        "31": 0.22
      },
      "v2gDispatch": {
        "8": 0.4,
        "14": 0.3
      }
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 5.3083,
      "totalLossMw": 0.2899,
      "minVmPu": 0.93568,
      "maxLoadingPercent": 74.68,
      "minCriticalVmPu": 0.94005,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -4.89827,
          "q_mvar": -3.44052,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.0313,
          "va_degree": 0.0291,
          "p_mw": 0.162,
          "q_mvar": 0.0972,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01432,
          "va_degree": 0.1922,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.00541,
          "va_degree": 0.3206,
          "p_mw": 0.1944,
          "q_mvar": 0.1296,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 0.99675,
          "va_degree": 0.4525,
          "p_mw": 0.0972,
          "q_mvar": 0.0486,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.9748,
          "va_degree": 0.49,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.97074,
          "va_degree": 0.2919,
          "p_mw": 0.324,
          "q_mvar": 0.162,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.96658,
          "va_degree": 0.3711,
          "p_mw": 0.324,
          "q_mvar": 0.162,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.96209,
          "va_degree": 0.4027,
          "p_mw": -0.3028,
          "q_mvar": -0.0476,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.9553,
          "va_degree": 0.3689,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.95436,
          "va_degree": 0.3829,
          "p_mw": 0.0729,
          "q_mvar": 0.0486,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.95278,
          "va_degree": 0.4061,
          "p_mw": 0.0972,
          "q_mvar": 0.0567,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.94652,
          "va_degree": 0.3684,
          "p_mw": 0.0972,
          "q_mvar": 0.0567,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.94431,
          "va_degree": 0.3203,
          "p_mw": 0.1944,
          "q_mvar": 0.1296,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.94346,
          "va_degree": 0.3117,
          "p_mw": -0.2028,
          "q_mvar": -0.0438,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.9413,
          "va_degree": 0.2761,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.9381,
          "va_degree": 0.1575,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.93714,
          "va_degree": 0.1428,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.03047,
          "va_degree": 0.0127,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02486,
          "va_degree": -0.0889,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.02375,
          "va_degree": -0.1184,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.02275,
          "va_degree": -0.1493,
          "p_mw": 0.1458,
          "q_mvar": 0.0648,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.00999,
          "va_degree": 0.1564,
          "p_mw": 0.1458,
          "q_mvar": 0.081,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00221,
          "va_degree": 0.0559,
          "p_mw": 0.6804,
          "q_mvar": 0.324,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.99967,
          "va_degree": 0.0236,
          "p_mw": 0.3304,
          "q_mvar": 0.15733,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.97233,
          "va_degree": 0.5517,
          "p_mw": 0.0972,
          "q_mvar": 0.0405,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.9691,
          "va_degree": 0.6396,
          "p_mw": 0.0972,
          "q_mvar": 0.0405,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.95452,
          "va_degree": 0.828,
          "p_mw": 0.0972,
          "q_mvar": 0.0324,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.94419,
          "va_degree": 0.9947,
          "p_mw": 0.1944,
          "q_mvar": 0.1134,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.94005,
          "va_degree": 1.1612,
          "p_mw": 0.324,
          "q_mvar": 0.972,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.93688,
          "va_degree": 1.1032,
          "p_mw": 0.103,
          "q_mvar": 0.04807,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.93613,
          "va_degree": 1.0866,
          "p_mw": 0.1202,
          "q_mvar": 0.05724,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.93568,
          "va_degree": 1.0746,
          "p_mw": 0.0972,
          "q_mvar": 0.0648,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 73.26,
          "i_from_ka": 0.26375,
          "p_from_mw": 4.89827,
          "q_from_mvar": 3.44052,
          "pl_mw": 0.01924,
          "line_status": "WARNING"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 63.23,
          "i_from_ka": 0.22764,
          "p_from_mw": 4.13102,
          "q_from_mvar": 3.07165,
          "pl_mw": 0.07664,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 62.94,
          "i_from_ka": 0.16364,
          "p_from_mw": 2.7396,
          "q_from_mvar": 2.3962,
          "pl_mw": 0.0294,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 58.9,
          "i_from_ka": 0.15314,
          "p_from_mw": 2.51579,
          "q_from_mvar": 2.25162,
          "pl_mw": 0.02681,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 57.06,
          "i_from_ka": 0.14836,
          "p_from_mw": 2.39178,
          "q_from_mvar": 2.18937,
          "pl_mw": 0.05408,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 41.08,
          "i_from_ka": 0.05956,
          "p_from_mw": 1.06077,
          "q_from_mvar": 0.70395,
          "pl_mw": 0.00199,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": true,
          "loading_percent": 29.45,
          "i_from_ka": 0.04271,
          "p_from_mw": 0.73478,
          "q_from_mvar": 0.53536,
          "pl_mw": 0.00389,
          "line_status": "NORMAL"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 17.94,
          "i_from_ka": 0.02601,
          "p_from_mw": 0.40689,
          "q_from_mvar": 0.37208,
          "pl_mw": 0.00209,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 37.1,
          "i_from_ka": 0.03896,
          "p_from_mw": 0.7076,
          "q_from_mvar": 0.41817,
          "pl_mw": 0.00475,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 32.57,
          "i_from_ka": 0.03419,
          "p_from_mw": 0.60564,
          "q_from_mvar": 0.3824,
          "pl_mw": 0.00069,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 28.58,
          "i_from_ka": 0.03001,
          "p_from_mw": 0.53205,
          "q_from_mvar": 0.33358,
          "pl_mw": 0.00101,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 23.45,
          "i_from_ka": 0.02463,
          "p_from_mw": 0.43384,
          "q_from_mvar": 0.27654,
          "pl_mw": 0.00267,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 18.29,
          "i_from_ka": 0.01921,
          "p_from_mw": 0.33397,
          "q_from_mvar": 0.21774,
          "pl_mw": 0.0006,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 7.55,
          "i_from_ka": 0.00793,
          "p_from_mw": 0.13897,
          "q_from_mvar": 0.08735,
          "pl_mw": 0.00011,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 16.85,
          "i_from_ka": 0.01769,
          "p_from_mw": 0.34166,
          "q_from_mvar": 0.13105,
          "pl_mw": 0.0007,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 12.12,
          "i_from_ka": 0.01273,
          "p_from_mw": 0.24376,
          "q_from_mvar": 0.09814,
          "pl_mw": 0.00063,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 7.39,
          "i_from_ka": 0.00776,
          "p_from_mw": 0.14593,
          "q_from_mvar": 0.0649,
          "pl_mw": 0.00013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 19.57,
          "i_from_ka": 0.02838,
          "p_from_mw": 0.586,
          "q_from_mvar": 0.26186,
          "pl_mw": 0.0004,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 14.7,
          "i_from_ka": 0.02132,
          "p_from_mw": 0.43981,
          "q_from_mvar": 0.19668,
          "pl_mw": 0.00205,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 9.81,
          "i_from_ka": 0.01422,
          "p_from_mw": 0.29196,
          "q_from_mvar": 0.13003,
          "pl_mw": 0.00025,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.91,
          "i_from_ka": 0.00711,
          "p_from_mw": 0.14591,
          "q_from_mvar": 0.06494,
          "pl_mw": 0.00011,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 40.35,
          "i_from_ka": 0.05851,
          "p_from_mw": 1.16899,
          "q_from_mvar": 0.57162,
          "pl_mw": 0.00463,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 35.16,
          "i_from_ka": 0.05099,
          "p_from_mw": 1.01855,
          "q_from_mvar": 0.48745,
          "pl_mw": 0.007,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 11.51,
          "i_from_ka": 0.01669,
          "p_from_mw": 0.33115,
          "q_from_mvar": 0.15792,
          "pl_mw": 0.00075,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 74.68,
          "i_from_ka": 0.08588,
          "p_from_mw": 1.17973,
          "q_from_mvar": 1.40634,
          "pl_mw": 0.00449,
          "line_status": "WARNING"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 70.89,
          "i_from_ka": 0.08153,
          "p_from_mw": 1.07804,
          "q_from_mvar": 1.36355,
          "pl_mw": 0.00567,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 67.16,
          "i_from_ka": 0.07724,
          "p_from_mw": 0.97517,
          "q_from_mvar": 1.32017,
          "pl_mw": 0.01895,
          "line_status": "NORMAL"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 63.74,
          "i_from_ka": 0.0733,
          "p_from_mw": 0.85902,
          "q_from_mvar": 1.27106,
          "pl_mw": 0.01296,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 55.38,
          "i_from_ka": 0.06369,
          "p_from_mw": 0.65166,
          "q_from_mvar": 1.14636,
          "pl_mw": 0.00618,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 16.83,
          "i_from_ka": 0.01767,
          "p_from_mw": 0.32148,
          "q_from_mvar": 0.17122,
          "pl_mw": 0.00091,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 11.57,
          "i_from_ka": 0.01215,
          "p_from_mw": 0.21757,
          "q_from_mvar": 0.12225,
          "pl_mw": 0.00014,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 5.42,
          "i_from_ka": 0.00569,
          "p_from_mw": 0.09723,
          "q_from_mvar": 0.06485,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": null
  },
  {
    "id": "summer_peak_l6_tie32_v2g_hosp",
    "description": "1.45x + L06 跳闸 + TIE-32 + 医院 V2G 0.35 MW",
    "params": {
      "loadMultiplier": 1.45,
      "trippedLines": [
        6
      ],
      "closedTies": [
        32
      ],
      "shedLoads": {},
      "v2gDispatch": {
        "8": 0.35
      }
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 5.3868,
      "totalLossMw": 0.2881,
      "minVmPu": 0.94,
      "maxLoadingPercent": 80.14,
      "minCriticalVmPu": 0.94758,
      "deenergizedBuses": [],
      "deenergizedCriticalBuses": [],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -5.32485,
          "q_mvar": -3.46878,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03106,
          "va_degree": 0.0233,
          "p_mw": 0.145,
          "q_mvar": 0.087,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01629,
          "va_degree": 0.1402,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.00952,
          "va_degree": 0.2338,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00302,
          "va_degree": 0.3288,
          "p_mw": 0.087,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.9867,
          "va_degree": 0.3492,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98578,
          "va_degree": 0.2932,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.98621,
          "va_degree": -0.6576,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 0.98011,
          "va_degree": -0.6849,
          "p_mw": -0.263,
          "q_mvar": -0.041,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 0.97202,
          "va_degree": -0.7675,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 0.97083,
          "va_degree": -0.7578,
          "p_mw": 0.06525,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.96874,
          "va_degree": -0.7424,
          "p_mw": 0.087,
          "q_mvar": 0.05075,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 12,
          "vm_pu": 0.96023,
          "va_degree": -0.8637,
          "p_mw": 0.087,
          "q_mvar": 0.05075,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 13,
          "vm_pu": 0.95707,
          "va_degree": -0.9687,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 14,
          "vm_pu": 0.9551,
          "va_degree": -1.0191,
          "p_mw": 0.087,
          "q_mvar": 0.0145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 15,
          "vm_pu": 0.95319,
          "va_degree": -1.0502,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 16,
          "vm_pu": 0.95036,
          "va_degree": -1.1537,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 17,
          "vm_pu": 0.94952,
          "va_degree": -1.1665,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 18,
          "vm_pu": 1.02879,
          "va_degree": -0.0111,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.01006,
          "va_degree": -0.2609,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.00496,
          "va_degree": -0.3691,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.00405,
          "va_degree": -0.3978,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01124,
          "va_degree": 0.0982,
          "p_mw": 0.1305,
          "q_mvar": 0.0725,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00184,
          "va_degree": -0.0227,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.99715,
          "va_degree": -0.0825,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98397,
          "va_degree": 0.4025,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.98036,
          "va_degree": 0.4786,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.96421,
          "va_degree": 0.5906,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.9526,
          "va_degree": 0.6967,
          "p_mw": 0.174,
          "q_mvar": 0.1015,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.94758,
          "va_degree": 0.8411,
          "p_mw": 0.29,
          "q_mvar": 0.87,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.9417,
          "va_degree": 0.725,
          "p_mw": 0.2175,
          "q_mvar": 0.1015,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.9404,
          "va_degree": 0.6933,
          "p_mw": 0.3045,
          "q_mvar": 0.145,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.94,
          "va_degree": 0.6826,
          "p_mw": 0.087,
          "q_mvar": 0.058,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 77.78,
          "i_from_ka": 0.28002,
          "p_from_mw": 5.32485,
          "q_from_mvar": 3.46878,
          "pl_mw": 0.02169,
          "line_status": "WARNING"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 54.75,
          "i_from_ka": 0.19709,
          "p_from_mw": 3.65078,
          "q_from_mvar": 2.55471,
          "pl_mw": 0.05745,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 47.68,
          "i_from_ka": 0.12397,
          "p_from_mw": 2.09526,
          "q_from_mvar": 1.80058,
          "pl_mw": 0.01687,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 44.08,
          "i_from_ka": 0.1146,
          "p_from_mw": 1.90438,
          "q_from_mvar": 1.67599,
          "pl_mw": 0.01502,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 42.44,
          "i_from_ka": 0.11033,
          "p_from_mw": 1.80237,
          "q_from_mvar": 1.62484,
          "pl_mw": 0.02991,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 10.34,
          "i_from_ka": 0.015,
          "p_from_mw": 0.29013,
          "q_from_mvar": 0.14542,
          "pl_mw": 0.00013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 24.29,
          "i_from_ka": 0.03522,
          "p_from_mw": 0.65067,
          "q_from_mvar": 0.39574,
          "pl_mw": 0.00383,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 44.67,
          "i_from_ka": 0.0469,
          "p_from_mw": 0.90984,
          "q_from_mvar": 0.43398,
          "pl_mw": 0.00689,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 40.61,
          "i_from_ka": 0.04264,
          "p_from_mw": 0.81595,
          "q_from_mvar": 0.4001,
          "pl_mw": 0.00107,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 37.13,
          "i_from_ka": 0.03899,
          "p_from_mw": 0.74963,
          "q_from_mvar": 0.35625,
          "pl_mw": 0.00171,
          "line_status": "NORMAL"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 32.63,
          "i_from_ka": 0.03427,
          "p_from_mw": 0.66092,
          "q_from_mvar": 0.30493,
          "pl_mw": 0.00517,
          "line_status": "NORMAL"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 28.1,
          "i_from_ka": 0.02951,
          "p_from_mw": 0.56875,
          "q_from_mvar": 0.25011,
          "pl_mw": 0.00141,
          "line_status": "NORMAL"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 18.83,
          "i_from_ka": 0.01977,
          "p_from_mw": 0.39333,
          "q_from_mvar": 0.13225,
          "pl_mw": 0.00069,
          "line_status": "NORMAL"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 14.88,
          "i_from_ka": 0.01563,
          "p_from_mw": 0.30564,
          "q_from_mvar": 0.11713,
          "pl_mw": 0.00055,
          "line_status": "NORMAL"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 10.71,
          "i_from_ka": 0.01125,
          "p_from_mw": 0.21809,
          "q_from_mvar": 0.08773,
          "pl_mw": 0.00049,
          "line_status": "NORMAL"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 6.53,
          "i_from_ka": 0.00686,
          "p_from_mw": 0.1306,
          "q_from_mvar": 0.05808,
          "pl_mw": 0.0001,
          "line_status": "NORMAL"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 52.29,
          "i_from_ka": 0.07581,
          "p_from_mw": 1.50738,
          "q_from_mvar": 0.81601,
          "pl_mw": 0.00283,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 47.93,
          "i_from_ka": 0.0695,
          "p_from_mw": 1.37405,
          "q_from_mvar": 0.75531,
          "pl_mw": 0.0218,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 43.5,
          "i_from_ka": 0.06308,
          "p_from_mw": 1.22175,
          "q_from_mvar": 0.67767,
          "pl_mw": 0.00489,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.47,
          "i_from_ka": 0.00649,
          "p_from_mw": 0.13059,
          "q_from_mvar": 0.05812,
          "pl_mw": 9e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 47.09,
          "i_from_ka": 0.06828,
          "p_from_mw": 1.36758,
          "q_from_mvar": 0.66687,
          "pl_mw": 0.00631,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 42.45,
          "i_from_ka": 0.06155,
          "p_from_mw": 1.23077,
          "q_from_mvar": 0.59006,
          "pl_mw": 0.01021,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 21.28,
          "i_from_ka": 0.03085,
          "p_from_mw": 0.61156,
          "q_from_mvar": 0.292,
          "pl_mw": 0.00256,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 80.14,
          "i_from_ka": 0.09217,
          "p_from_mw": 1.39533,
          "q_from_mvar": 1.4246,
          "pl_mw": 0.00517,
          "line_status": "WARNING"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 76.66,
          "i_from_ka": 0.08816,
          "p_from_mw": 1.30316,
          "q_from_mvar": 1.38572,
          "pl_mw": 0.00663,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 73.2,
          "i_from_ka": 0.08418,
          "p_from_mw": 1.20953,
          "q_from_mvar": 1.34609,
          "pl_mw": 0.02251,
          "line_status": "WARNING"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 69.95,
          "i_from_ka": 0.08045,
          "p_from_mw": 1.10002,
          "q_from_mvar": 1.29724,
          "pl_mw": 0.01561,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 62.11,
          "i_from_ka": 0.07143,
          "p_from_mw": 0.91041,
          "q_from_mvar": 1.18214,
          "pl_mw": 0.00777,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 31.43,
          "i_from_ka": 0.033,
          "p_from_mw": 0.61264,
          "q_from_mvar": 0.30818,
          "pl_mw": 0.00318,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 20.37,
          "i_from_ka": 0.02139,
          "p_from_mw": 0.39195,
          "q_from_mvar": 0.20354,
          "pl_mw": 0.00043,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 4.83,
          "i_from_ka": 0.00507,
          "p_from_mw": 0.08703,
          "q_from_mvar": 0.05804,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": true,
          "loading_percent": 35.84,
          "i_from_ka": 0.05017,
          "p_from_mw": 0.95577,
          "q_from_mvar": 0.55584,
          "pl_mw": 0.0151,
          "line_status": "NORMAL"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 32,
      "conforms": true,
      "violationPaths": []
    }
  },
  {
    "id": "summer_peak_l6_v2g_on_island",
    "description": "1.45x + L06 跳闸 + 孤岛节点 B08 挂载 V2G (仍失电)",
    "params": {
      "loadMultiplier": 1.45,
      "trippedLines": [
        6
      ],
      "closedTies": [],
      "shedLoads": {},
      "v2gDispatch": {
        "8": 0.35
      }
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 4.118,
      "totalLossMw": 0.2163,
      "minVmPu": 0.94079,
      "maxLoadingPercent": 80.08,
      "minCriticalVmPu": 0.0,
      "deenergizedBuses": [
        7,
        8,
        9,
        10,
        11,
        12,
        13,
        14,
        15,
        16,
        17
      ],
      "deenergizedCriticalBuses": [
        8,
        11
      ],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -4.33425,
          "q_mvar": -2.88304,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03177,
          "va_degree": 0.0208,
          "p_mw": 0.145,
          "q_mvar": 0.087,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01701,
          "va_degree": 0.1376,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.01025,
          "va_degree": 0.231,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00376,
          "va_degree": 0.3258,
          "p_mw": 0.087,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.98745,
          "va_degree": 0.3462,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98654,
          "va_degree": 0.2903,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 8,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 9,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 10,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 11,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 12,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 13,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 14,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 15,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 16,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 17,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 18,
          "vm_pu": 1.03103,
          "va_degree": 0.0061,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02601,
          "va_degree": -0.0847,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.02502,
          "va_degree": -0.111,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.02413,
          "va_degree": -0.1387,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01197,
          "va_degree": 0.0956,
          "p_mw": 0.1305,
          "q_mvar": 0.0725,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00258,
          "va_degree": -0.0252,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.99789,
          "va_degree": -0.0849,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98473,
          "va_degree": 0.3995,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.98111,
          "va_degree": 0.4754,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.96498,
          "va_degree": 0.5872,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.95338,
          "va_degree": 0.6931,
          "p_mw": 0.174,
          "q_mvar": 0.1015,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.94836,
          "va_degree": 0.8373,
          "p_mw": 0.29,
          "q_mvar": 0.87,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.94249,
          "va_degree": 0.7214,
          "p_mw": 0.2175,
          "q_mvar": 0.1015,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.94119,
          "va_degree": 0.6897,
          "p_mw": 0.3045,
          "q_mvar": 0.145,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.94079,
          "va_degree": 0.6791,
          "p_mw": 0.087,
          "q_mvar": 0.058,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 63.71,
          "i_from_ka": 0.22937,
          "p_from_mw": 4.33425,
          "q_from_mvar": 2.88304,
          "pl_mw": 0.01455,
          "line_status": "NORMAL"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 54.7,
          "i_from_ka": 0.19693,
          "p_from_mw": 3.65046,
          "q_from_mvar": 2.5545,
          "pl_mw": 0.05736,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 47.64,
          "i_from_ka": 0.12387,
          "p_from_mw": 2.09506,
          "q_from_mvar": 1.80043,
          "pl_mw": 0.01685,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 44.04,
          "i_from_ka": 0.11451,
          "p_from_mw": 1.90421,
          "q_from_mvar": 1.67585,
          "pl_mw": 0.01499,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 42.4,
          "i_from_ka": 0.11024,
          "p_from_mw": 1.80222,
          "q_from_mvar": 1.62472,
          "pl_mw": 0.02986,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 10.34,
          "i_from_ka": 0.01499,
          "p_from_mw": 0.29013,
          "q_from_mvar": 0.14542,
          "pl_mw": 0.00013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 17.5,
          "i_from_ka": 0.02538,
          "p_from_mw": 0.52424,
          "q_from_mvar": 0.23413,
          "pl_mw": 0.00032,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 13.15,
          "i_from_ka": 0.01906,
          "p_from_mw": 0.39342,
          "q_from_mvar": 0.17582,
          "pl_mw": 0.00164,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 8.77,
          "i_from_ka": 0.01271,
          "p_from_mw": 0.26128,
          "q_from_mvar": 0.11635,
          "pl_mw": 0.0002,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.39,
          "i_from_ka": 0.00636,
          "p_from_mw": 0.13059,
          "q_from_mvar": 0.05811,
          "pl_mw": 9e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 47.05,
          "i_from_ka": 0.06822,
          "p_from_mw": 1.36755,
          "q_from_mvar": 0.66685,
          "pl_mw": 0.0063,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 42.42,
          "i_from_ka": 0.06151,
          "p_from_mw": 1.23075,
          "q_from_mvar": 0.59005,
          "pl_mw": 0.01019,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 21.26,
          "i_from_ka": 0.03083,
          "p_from_mw": 0.61155,
          "q_from_mvar": 0.292,
          "pl_mw": 0.00255,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 80.08,
          "i_from_ka": 0.09209,
          "p_from_mw": 1.39523,
          "q_from_mvar": 1.42452,
          "pl_mw": 0.00516,
          "line_status": "WARNING"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 76.6,
          "i_from_ka": 0.08809,
          "p_from_mw": 1.30307,
          "q_from_mvar": 1.38564,
          "pl_mw": 0.00662,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 73.14,
          "i_from_ka": 0.08411,
          "p_from_mw": 1.20945,
          "q_from_mvar": 1.34603,
          "pl_mw": 0.02248,
          "line_status": "WARNING"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 69.89,
          "i_from_ka": 0.08038,
          "p_from_mw": 1.09997,
          "q_from_mvar": 1.29721,
          "pl_mw": 0.01559,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 62.06,
          "i_from_ka": 0.07137,
          "p_from_mw": 0.91039,
          "q_from_mvar": 1.18213,
          "pl_mw": 0.00776,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 31.41,
          "i_from_ka": 0.03298,
          "p_from_mw": 0.61263,
          "q_from_mvar": 0.30818,
          "pl_mw": 0.00318,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 20.35,
          "i_from_ka": 0.02137,
          "p_from_mw": 0.39195,
          "q_from_mvar": 0.20354,
          "pl_mw": 0.00043,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 4.83,
          "i_from_ka": 0.00507,
          "p_from_mw": 0.08703,
          "q_from_mvar": 0.05804,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": null
  },
  {
    "id": "multi_fault_l6_l24_two_islands",
    "description": "双故障 L06 + L24 同时跳闸 (双孤岛 19 母线失电)",
    "params": {
      "loadMultiplier": 1.2,
      "trippedLines": [
        6,
        24
      ],
      "closedTies": [],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 2.304,
      "totalLossMw": 0.0311,
      "minVmPu": 1.01113,
      "maxLoadingPercent": 38.46,
      "minCriticalVmPu": 0.0,
      "deenergizedBuses": [
        7,
        8,
        9,
        10,
        11,
        12,
        13,
        14,
        15,
        16,
        17,
        25,
        26,
        27,
        28,
        29,
        30,
        31,
        32
      ],
      "deenergizedCriticalBuses": [
        8,
        11,
        29
      ],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -2.33506,
          "q_mvar": -1.14803,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03338,
          "va_degree": -0.0013,
          "p_mw": 0.12,
          "q_mvar": 0.072,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.02675,
          "va_degree": -0.0054,
          "p_mw": 0.108,
          "q_mvar": 0.048,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.02526,
          "va_degree": -0.0045,
          "p_mw": 0.144,
          "q_mvar": 0.096,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.02415,
          "va_degree": -0.0065,
          "p_mw": 0.072,
          "q_mvar": 0.036,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 1.02197,
          "va_degree": -0.0415,
          "p_mw": 0.072,
          "q_mvar": 0.024,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 1.02124,
          "va_degree": -0.0846,
          "p_mw": 0.24,
          "q_mvar": 0.12,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 8,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 9,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 10,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 11,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 12,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 13,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 14,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 15,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 16,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 17,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 18,
          "vm_pu": 1.03276,
          "va_degree": -0.0134,
          "p_mw": 0.108,
          "q_mvar": 0.048,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.02862,
          "va_degree": -0.0883,
          "p_mw": 0.108,
          "q_mvar": 0.048,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.0278,
          "va_degree": -0.1099,
          "p_mw": 0.108,
          "q_mvar": 0.048,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.02707,
          "va_degree": -0.1327,
          "p_mw": 0.108,
          "q_mvar": 0.048,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.02263,
          "va_degree": -0.0395,
          "p_mw": 0.108,
          "q_mvar": 0.06,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.01495,
          "va_degree": -0.1372,
          "p_mw": 0.504,
          "q_mvar": 0.24,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 1.01113,
          "va_degree": -0.1854,
          "p_mw": 0.504,
          "q_mvar": 0.24,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 26,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 27,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 28,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 29,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 30,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 31,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 32,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 31.85,
          "i_from_ka": 0.11465,
          "p_from_mw": 2.33506,
          "q_from_mvar": 1.14803,
          "pl_mw": 0.00364,
          "line_status": "NORMAL"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 24.32,
          "i_from_ka": 0.08756,
          "p_from_mw": 1.7779,
          "q_from_mvar": 0.88073,
          "pl_mw": 0.01134,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 10.22,
          "i_from_ka": 0.02656,
          "p_from_mw": 0.52984,
          "q_from_mvar": 0.27737,
          "pl_mw": 0.00077,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 7.28,
          "i_from_ka": 0.01893,
          "p_from_mw": 0.38507,
          "q_from_mvar": 0.18097,
          "pl_mw": 0.00041,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 5.9,
          "i_from_ka": 0.01534,
          "p_from_mw": 0.31266,
          "q_from_mvar": 0.14477,
          "pl_mw": 0.00058,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 8.26,
          "i_from_ka": 0.01198,
          "p_from_mw": 0.24008,
          "q_from_mvar": 0.12027,
          "pl_mw": 8e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 14.45,
          "i_from_ka": 0.02095,
          "p_from_mw": 0.43353,
          "q_from_mvar": 0.19345,
          "pl_mw": 0.00022,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 10.85,
          "i_from_ka": 0.01573,
          "p_from_mw": 0.32531,
          "q_from_mvar": 0.14524,
          "pl_mw": 0.00112,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 7.24,
          "i_from_ka": 0.01049,
          "p_from_mw": 0.21619,
          "q_from_mvar": 0.09624,
          "pl_mw": 0.00014,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 3.62,
          "i_from_ka": 0.00525,
          "p_from_mw": 0.10806,
          "q_from_mvar": 0.04808,
          "pl_mw": 6e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 38.46,
          "i_from_ka": 0.05576,
          "p_from_mw": 1.12872,
          "q_from_mvar": 0.54958,
          "pl_mw": 0.00421,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 34.66,
          "i_from_ka": 0.05026,
          "p_from_mw": 1.01651,
          "q_from_mvar": 0.48671,
          "pl_mw": 0.00681,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 17.36,
          "i_from_ka": 0.02518,
          "p_from_mw": 0.5057,
          "q_from_mvar": 0.24133,
          "pl_mw": 0.0017,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": null
  },
  {
    "id": "multi_fault_l6_l10_tie32_partial",
    "description": "双故障 L06 + L10 + 闭合 TIE-32 (局部复电 B07-B10, B11-B17 仍失电)",
    "params": {
      "loadMultiplier": 1.45,
      "trippedLines": [
        6,
        10
      ],
      "closedTies": [
        32
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 4.6472,
      "totalLossMw": 0.2354,
      "minVmPu": 0.94037,
      "maxLoadingPercent": 80.11,
      "minCriticalVmPu": 0.0,
      "deenergizedBuses": [
        11,
        12,
        13,
        14,
        15,
        16,
        17
      ],
      "deenergizedCriticalBuses": [
        11
      ],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": -4.88262,
          "q_mvar": -3.14615,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 1.03139,
          "va_degree": 0.0203,
          "p_mw": 0.145,
          "q_mvar": 0.087,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 2,
          "vm_pu": 1.01663,
          "va_degree": 0.1371,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 3,
          "vm_pu": 1.00986,
          "va_degree": 0.2306,
          "p_mw": 0.174,
          "q_mvar": 0.116,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 4,
          "vm_pu": 1.00337,
          "va_degree": 0.3255,
          "p_mw": 0.087,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 5,
          "vm_pu": 0.98705,
          "va_degree": 0.3459,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 6,
          "vm_pu": 0.98614,
          "va_degree": 0.29,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 7,
          "vm_pu": 1.00502,
          "va_degree": -0.4961,
          "p_mw": 0.29,
          "q_mvar": 0.145,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 8,
          "vm_pu": 1.00302,
          "va_degree": -0.5219,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 9,
          "vm_pu": 1.00169,
          "va_degree": -0.535,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 10,
          "vm_pu": 1.00159,
          "va_degree": -0.5335,
          "p_mw": 0.06525,
          "q_mvar": 0.0435,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 11,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 12,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 13,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 14,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 15,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 16,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 17,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 18,
          "vm_pu": 1.02987,
          "va_degree": -0.0087,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 19,
          "vm_pu": 1.01775,
          "va_degree": -0.2181,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 20,
          "vm_pu": 1.01467,
          "va_degree": -0.2978,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 21,
          "vm_pu": 1.01377,
          "va_degree": -0.326,
          "p_mw": 0.1305,
          "q_mvar": 0.058,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 22,
          "vm_pu": 1.01158,
          "va_degree": 0.0952,
          "p_mw": 0.1305,
          "q_mvar": 0.0725,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 23,
          "vm_pu": 1.00219,
          "va_degree": -0.0257,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 24,
          "vm_pu": 0.9975,
          "va_degree": -0.0855,
          "p_mw": 0.609,
          "q_mvar": 0.29,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 25,
          "vm_pu": 0.98433,
          "va_degree": 0.3993,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 26,
          "vm_pu": 0.98071,
          "va_degree": 0.4753,
          "p_mw": 0.087,
          "q_mvar": 0.03625,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 27,
          "vm_pu": 0.96457,
          "va_degree": 0.5872,
          "p_mw": 0.087,
          "q_mvar": 0.029,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 28,
          "vm_pu": 0.95297,
          "va_degree": 0.6932,
          "p_mw": 0.174,
          "q_mvar": 0.1015,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 29,
          "vm_pu": 0.94795,
          "va_degree": 0.8375,
          "p_mw": 0.29,
          "q_mvar": 0.87,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 30,
          "vm_pu": 0.94207,
          "va_degree": 0.7215,
          "p_mw": 0.2175,
          "q_mvar": 0.1015,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 31,
          "vm_pu": 0.94077,
          "va_degree": 0.6898,
          "p_mw": 0.3045,
          "q_mvar": 0.145,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        },
        {
          "bus_id": 32,
          "vm_pu": 0.94037,
          "va_degree": 0.6791,
          "p_mw": 0.087,
          "q_mvar": 0.058,
          "voltage_status": "LOW_WARNING",
          "is_energized": true
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": true,
          "loading_percent": 71.09,
          "i_from_ka": 0.25593,
          "p_from_mw": 4.88262,
          "q_from_mvar": 3.14615,
          "pl_mw": 0.01812,
          "line_status": "WARNING"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 54.73,
          "i_from_ka": 0.19701,
          "p_from_mw": 3.65063,
          "q_from_mvar": 2.55461,
          "pl_mw": 0.05741,
          "line_status": "NORMAL"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 47.66,
          "i_from_ka": 0.12392,
          "p_from_mw": 2.09516,
          "q_from_mvar": 1.80051,
          "pl_mw": 0.01686,
          "line_status": "NORMAL"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 44.06,
          "i_from_ka": 0.11456,
          "p_from_mw": 1.9043,
          "q_from_mvar": 1.67592,
          "pl_mw": 0.015,
          "line_status": "NORMAL"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 42.42,
          "i_from_ka": 0.11029,
          "p_from_mw": 1.8023,
          "q_from_mvar": 1.62478,
          "pl_mw": 0.02989,
          "line_status": "NORMAL"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 10.34,
          "i_from_ka": 0.01499,
          "p_from_mw": 0.29013,
          "q_from_mvar": 0.14542,
          "pl_mw": 0.00013,
          "line_status": "NORMAL"
        },
        {
          "line_id": 6,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 8.16,
          "i_from_ka": 0.01183,
          "p_from_mw": 0.23987,
          "q_from_mvar": 0.10194,
          "pl_mw": 0.00043,
          "line_status": "NORMAL"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 7.31,
          "i_from_ka": 0.00768,
          "p_from_mw": 0.15244,
          "q_from_mvar": 0.07263,
          "pl_mw": 0.00018,
          "line_status": "NORMAL"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 3.4,
          "i_from_ka": 0.00357,
          "p_from_mw": 0.06526,
          "q_from_mvar": 0.0435,
          "pl_mw": 1e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 10,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 35.92,
          "i_from_ka": 0.05209,
          "p_from_mw": 1.06887,
          "q_from_mvar": 0.4953,
          "pl_mw": 0.00133,
          "line_status": "NORMAL"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 31.56,
          "i_from_ka": 0.04577,
          "p_from_mw": 0.93704,
          "q_from_mvar": 0.43602,
          "pl_mw": 0.00945,
          "line_status": "NORMAL"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 27.15,
          "i_from_ka": 0.03937,
          "p_from_mw": 0.79709,
          "q_from_mvar": 0.36951,
          "pl_mw": 0.0019,
          "line_status": "NORMAL"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 4.43,
          "i_from_ka": 0.00642,
          "p_from_mw": 0.13059,
          "q_from_mvar": 0.05812,
          "pl_mw": 9e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 47.07,
          "i_from_ka": 0.06825,
          "p_from_mw": 1.36756,
          "q_from_mvar": 0.66686,
          "pl_mw": 0.00631,
          "line_status": "NORMAL"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 42.44,
          "i_from_ka": 0.06153,
          "p_from_mw": 1.23076,
          "q_from_mvar": 0.59005,
          "pl_mw": 0.0102,
          "line_status": "NORMAL"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 21.27,
          "i_from_ka": 0.03084,
          "p_from_mw": 0.61156,
          "q_from_mvar": 0.292,
          "pl_mw": 0.00256,
          "line_status": "NORMAL"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 80.11,
          "i_from_ka": 0.09213,
          "p_from_mw": 1.39528,
          "q_from_mvar": 1.42457,
          "pl_mw": 0.00517,
          "line_status": "WARNING"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 76.63,
          "i_from_ka": 0.08813,
          "p_from_mw": 1.30312,
          "q_from_mvar": 1.38568,
          "pl_mw": 0.00662,
          "line_status": "WARNING"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 73.17,
          "i_from_ka": 0.08415,
          "p_from_mw": 1.20949,
          "q_from_mvar": 1.34606,
          "pl_mw": 0.0225,
          "line_status": "WARNING"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 69.93,
          "i_from_ka": 0.08041,
          "p_from_mw": 1.1,
          "q_from_mvar": 1.29723,
          "pl_mw": 0.0156,
          "line_status": "NORMAL"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 62.09,
          "i_from_ka": 0.0714,
          "p_from_mw": 0.9104,
          "q_from_mvar": 1.18214,
          "pl_mw": 0.00776,
          "line_status": "NORMAL"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 31.42,
          "i_from_ka": 0.03299,
          "p_from_mw": 0.61263,
          "q_from_mvar": 0.30818,
          "pl_mw": 0.00318,
          "line_status": "NORMAL"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 20.36,
          "i_from_ka": 0.02138,
          "p_from_mw": 0.39195,
          "q_from_mvar": 0.20354,
          "pl_mw": 0.00043,
          "line_status": "NORMAL"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 4.83,
          "i_from_ka": 0.00507,
          "p_from_mw": 0.08703,
          "q_from_mvar": 0.05804,
          "pl_mw": 3e-05,
          "line_status": "NORMAL"
        },
        {
          "line_id": 32,
          "is_closed": true,
          "loading_percent": 18.95,
          "i_from_ka": 0.02653,
          "p_from_mw": 0.5341,
          "q_from_mvar": 0.25117,
          "pl_mw": 0.00422,
          "line_status": "NORMAL"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": {
      "lineId": 32,
      "conforms": false,
      "violationPaths": [
        "deenergizedCriticalBusCount",
        "simulatedMinCriticalBusVmPu"
      ]
    }
  },
  {
    "id": "total_blackout_l0_trip",
    "description": "首端 L00 跳闸全网失电 (32 母线孤岛)",
    "params": {
      "loadMultiplier": 1.0,
      "trippedLines": [
        0
      ],
      "closedTies": [],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": true,
      "totalLoadMw": 0.0,
      "totalLossMw": 0.0,
      "minVmPu": 1.035,
      "maxLoadingPercent": 0.0,
      "minCriticalVmPu": 0.0,
      "deenergizedBuses": [
        1,
        2,
        3,
        4,
        5,
        6,
        7,
        8,
        9,
        10,
        11,
        12,
        13,
        14,
        15,
        16,
        17,
        18,
        19,
        20,
        21,
        22,
        23,
        24,
        25,
        26,
        27,
        28,
        29,
        30,
        31,
        32
      ],
      "deenergizedCriticalBuses": [
        8,
        11,
        20,
        23,
        29
      ],
      "overloadedLines": [],
      "buses": [
        {
          "bus_id": 0,
          "vm_pu": 1.035,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "NORMAL",
          "is_energized": true
        },
        {
          "bus_id": 1,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 2,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 3,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 4,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 5,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 6,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 7,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 8,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 9,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 10,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 11,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 12,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 13,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 14,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 15,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 16,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 17,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 18,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 19,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 20,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 21,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 22,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 23,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 24,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 25,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 26,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 27,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 28,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 29,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 30,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 31,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        },
        {
          "bus_id": 32,
          "vm_pu": 0.0,
          "va_degree": 0.0,
          "p_mw": 0.0,
          "q_mvar": 0.0,
          "voltage_status": "DEENERGIZED",
          "is_energized": false
        }
      ],
      "lines": [
        {
          "line_id": 0,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "FAULT_TRIP"
        },
        {
          "line_id": 1,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 2,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 3,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 4,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 5,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 6,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 7,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 8,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 9,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 10,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 11,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 12,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 13,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 14,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 15,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 16,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 17,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 18,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 19,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 20,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 21,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 22,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 23,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 24,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 25,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 26,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 27,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 28,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 29,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 30,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 31,
          "is_closed": true,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 32,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 33,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 34,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 35,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        },
        {
          "line_id": 36,
          "is_closed": false,
          "loading_percent": 0.0,
          "i_from_ka": 0.0,
          "p_from_mw": 0.0,
          "q_from_mvar": 0.0,
          "pl_mw": 0.0,
          "line_status": "OPEN"
        }
      ]
    },
    "expectedTieShacl": null
  },
  {
    "id": "voltage_collapse_l6_tie35_25x",
    "description": "极限崩溃 2.5x + L06 跳闸 + TIE-35 (交流潮流不收敛)",
    "params": {
      "loadMultiplier": 2.5,
      "trippedLines": [
        6
      ],
      "closedTies": [
        35
      ],
      "shedLoads": {},
      "v2gDispatch": {}
    },
    "expected": {
      "converged": false,
      "totalLoadMw": 0.0,
      "totalLossMw": 0.0,
      "minVmPu": 0.0,
      "maxLoadingPercent": 999.0,
      "minCriticalVmPu": 0.0,
      "deenergizedBuses": [
        1,
        2,
        3,
        4,
        5,
        6,
        7,
        8,
        9,
        10,
        11,
        12,
        13,
        14,
        15,
        16,
        17,
        18,
        19,
        20,
        21,
        22,
        23,
        24,
        25,
        26,
        27,
        28,
        29,
        30,
        31,
        32
      ],
      "deenergizedCriticalBuses": [
        8,
        11,
        20,
        23,
        29
      ],
      "overloadedLines": [],
      "buses": [],
      "lines": []
    },
    "expectedTieShacl": {
      "lineId": 35,
      "conforms": false,
      "violationPaths": [
        "deenergizedCriticalBusCount",
        "powerFlowConverged",
        "simulatedMaxLoadingPercent",
        "simulatedMinCriticalBusVmPu"
      ]
    }
  }
];
