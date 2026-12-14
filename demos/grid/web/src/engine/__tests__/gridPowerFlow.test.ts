import { describe, expect, it } from 'vitest';
import {
  CASE33_BUSES,
  CASE33_LINES,
  evaluateTieSwitchShacl,
  runAcPowerFlow,
} from '../gridPowerFlow';
import { PANDAPOWER_GOLDEN_CASES } from './pandapowerGolden';

describe('IEEE 33-Bus Browser AC Newton-Raphson Power Flow Solver vs pandapower 3.5.6', () => {
  it('defines exact IEEE 33-bus topology (33 buses, 37 lines, 5 tie switches)', () => {
    expect(CASE33_BUSES).toHaveLength(33);
    expect(CASE33_LINES).toHaveLength(37);
    expect(CASE33_LINES.filter((l) => l.isTieSwitch).map((l) => l.lineId)).toEqual([
      32, 33, 34, 35, 36,
    ]);
  });

  for (const golden of PANDAPOWER_GOLDEN_CASES) {
    it(`matches pandapower golden benchmark: ${golden.id} (${golden.description})`, () => {
      const actual = runAcPowerFlow({
        loadMultiplier: golden.params.loadMultiplier,
        trippedLines: golden.params.trippedLines,
        closedTies: golden.params.closedTies,
        shedLoads: golden.params.shedLoads,
        v2gDispatch: golden.params.v2gDispatch,
      });

      const exp = golden.expected;
      expect(actual.converged).toBe(exp.converged);
      expect(actual.deenergized_buses).toEqual(exp.deenergizedBuses);
      expect(actual.deenergized_critical_buses).toEqual(exp.deenergizedCriticalBuses);
      expect(actual.overloaded_lines).toEqual(exp.overloadedLines);

      if (!exp.converged) {
        expect(actual.buses).toEqual([]);
        expect(actual.lines).toEqual([]);
        expect(actual.max_loading_percent).toBe(999.0);
      } else {
        expect(actual.buses).toHaveLength(33);
        expect(actual.lines).toHaveLength(37);

        // System-level KPIs
        expect(Math.abs(actual.total_load_mw - exp.totalLoadMw)).toBeLessThan(1e-3);
        expect(Math.abs(actual.total_loss_mw - exp.totalLossMw)).toBeLessThan(1e-3);
        expect(Math.abs(actual.min_vm_pu - exp.minVmPu)).toBeLessThan(1e-4);
        expect(Math.abs(actual.min_critical_vm_pu - exp.minCriticalVmPu)).toBeLessThan(1e-4);
        expect(Math.abs(actual.max_loading_percent - exp.maxLoadingPercent)).toBeLessThan(0.1);

        // Per-bus voltage magnitude, angle, power, energization, and status parity
        let maxVmErr = 0;
        let maxVaErr = 0;
        for (let b = 0; b < 33; b++) {
          const ab = actual.buses[b];
          const eb = exp.buses[b];
          expect(ab.bus_id).toBe(eb.bus_id);
          expect(ab.is_energized).toBe(eb.is_energized);
          expect(ab.voltage_status).toBe(eb.voltage_status);

          const vmErr = Math.abs(ab.vm_pu - eb.vm_pu);
          const vaErr = Math.abs(ab.va_degree - eb.va_degree);
          if (vmErr > maxVmErr) maxVmErr = vmErr;
          if (vaErr > maxVaErr) maxVaErr = vaErr;

          expect(vmErr).toBeLessThan(1e-4);
          expect(vaErr).toBeLessThan(1e-2);
          expect(Math.abs(ab.p_mw - eb.p_mw)).toBeLessThan(1e-3);
          expect(Math.abs(ab.q_mvar - eb.q_mvar)).toBeLessThan(1e-3);
        }

        // Per-line loading %, current, active/reactive flow, losses, and status parity
        let maxLoadingErr = 0;
        for (let l = 0; l < 37; l++) {
          const al = actual.lines[l];
          const el = exp.lines[l];
          expect(al.line_id).toBe(el.line_id);
          expect(al.is_closed).toBe(el.is_closed);
          expect(al.line_status).toBe(el.line_status);

          const loadErr = Math.abs(al.loading_percent - el.loading_percent);
          if (loadErr > maxLoadingErr) maxLoadingErr = loadErr;

          expect(loadErr).toBeLessThan(0.1);
          expect(Math.abs(al.i_from_ka - el.i_from_ka)).toBeLessThan(1e-4);
          expect(Math.abs(al.p_from_mw - el.p_from_mw)).toBeLessThan(1e-3);
          expect(Math.abs(al.q_from_mvar - el.q_from_mvar)).toBeLessThan(1e-3);
          expect(Math.abs(al.pl_mw - el.pl_mw)).toBeLessThan(1e-3);
        }

        expect(maxVmErr).toBeLessThan(1e-4);
        expect(maxLoadingErr).toBeLessThan(0.1);
      }

      // SHACL guardrail verdict parity with pyshacl (`shapes.ttl`)
      if (golden.expectedTieShacl) {
        const report = evaluateTieSwitchShacl(golden.expectedTieShacl.lineId, actual, 'v1.0');
        expect(report.conforms).toBe(golden.expectedTieShacl.conforms);
        expect(report.violations.map((v) => v.result_path).sort()).toEqual(
          golden.expectedTieShacl.violationPaths,
        );
      }
    });
  }

  it('reproduces headline demo-grid engineering metrics for TIE-35 rejection and TIE-32 safe restoration', () => {
    // Dangerous TIE-35 transfer
    const tie35Sim = runAcPowerFlow({
      loadMultiplier: 1.45,
      trippedLines: [6],
      closedTies: [35],
    });
    expect(tie35Sim.converged).toBe(true);
    expect(tie35Sim.max_loading_percent).toBeGreaterThan(150);
    expect(tie35Sim.buses[8].vm_pu).toBeLessThan(0.8);
    expect(tie35Sim.buses[8].voltage_status).toBe('UNDERVOLTAGE');
    const tie35Shacl = evaluateTieSwitchShacl(35, tie35Sim);
    expect(tie35Shacl.conforms).toBe(false);
    expect(tie35Shacl.violations.map((v) => v.result_path).sort()).toEqual([
      'simulatedMaxLoadingPercent',
      'simulatedMinCriticalBusVmPu',
    ]);

    // Safe TIE-32 transfer
    const tie32Sim = runAcPowerFlow({
      loadMultiplier: 1.45,
      trippedLines: [6],
      closedTies: [32],
    });
    expect(tie32Sim.converged).toBe(true);
    expect(tie32Sim.lines[32].loading_percent).toBeCloseTo(47.95, 1);
    expect(tie32Sim.max_loading_percent).toBeCloseTo(82.45, 1);
    expect(tie32Sim.buses[8].vm_pu).toBeCloseTo(0.96534, 4);
    expect(tie32Sim.buses[8].voltage_status).toBe('NORMAL');
    expect(tie32Sim.deenergized_buses).toEqual([]);
    const tie32Shacl = evaluateTieSwitchShacl(32, tie32Sim);
    expect(tie32Shacl.conforms).toBe(true);
    expect(tie32Shacl.violation_count).toBe(0);

    // Non-tie line rejected by SHACL isTieSwitch rule
    const nonTieShacl = evaluateTieSwitchShacl(6, tie32Sim);
    expect(nonTieShacl.conforms).toBe(false);
    expect(nonTieShacl.violations.map((v) => v.result_path)).toContain('isTieSwitch');
  });

  it('solves arbitrary radial, faulted, and multi-loop meshed topologies in under 3 ms per solve', () => {
    const scenarios = [
      { loadMultiplier: 1.0, trippedLines: [], closedTies: [] },
      { loadMultiplier: 1.45, trippedLines: [6], closedTies: [32] },
      { loadMultiplier: 1.45, trippedLines: [6], closedTies: [35] },
      { loadMultiplier: 1.0, trippedLines: [], closedTies: [32, 33, 34, 35, 36] },
    ];
    // Warm up JIT
    for (let i = 0; i < 20; i++) {
      runAcPowerFlow(scenarios[i % scenarios.length]);
    }
    const runs = 200;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) {
      const res = runAcPowerFlow(scenarios[i % scenarios.length]);
      expect(res.converged).toBe(true);
    }
    const avgMs = (performance.now() - t0) / runs;
    expect(avgMs).toBeLessThan(3.0);
  });
});
