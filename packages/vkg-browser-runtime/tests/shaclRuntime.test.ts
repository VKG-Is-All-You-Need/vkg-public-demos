import { describe, expect, it } from 'vitest';
import { runShaclSelfTest, validateShaclTurtle } from '../src/shaclRuntime';

const GRID_SHAPES_TTL = `
@prefix sh:   <http://www.w3.org/ns/shacl#> .
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
@prefix grid: <http://vkg.demo/grid#> .

grid:TieSwitchActionShape a sh:NodeShape ;
  sh:targetClass grid:TieSwitchEvaluation ;
  sh:property [
    sh:path grid:simulatedMaxLoadingPercent ;
    sh:maxInclusive 85.0 ;
    sh:severity sh:Violation ;
    sh:message "安全护栏拦截：线路最大负载率超过 85.0% 上限。"@zh ;
  ] ;
  sh:property [
    sh:path grid:simulatedMinCriticalBusVmPu ;
    sh:minInclusive 0.93 ;
    sh:severity sh:Violation ;
    sh:message "安全护栏拦截：一级关键母线电压低于 0.93 p.u. 下限。"@zh ;
  ] ;
  sh:property [
    sh:path grid:isTieSwitch ;
    sh:hasValue true ;
    sh:severity sh:Violation ;
    sh:message "目标支路并非可遥控联络开关。"@zh ;
  ] .
`;

const SEVERITY_SHAPES_TTL = `
@prefix sh:   <http://www.w3.org/ns/shacl#> .
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
@prefix fact: <https://vkg-demo.industrial/factory#> .

fact:MaintenanceTelemetryShape a sh:NodeShape ;
  sh:targetClass fact:MaintenanceCandidate ;
  sh:property [
    sh:path fact:spindleTempC ;
    sh:maxInclusive 75.0 ;
    sh:severity sh:Warning ;
    sh:message "主轴温升偏高（>75°C），建议排期检查润滑油路。"@zh ;
  ] ;
  sh:property [
    sh:path fact:bearingHours ;
    sh:maxInclusive 5000 ;
    sh:severity sh:Info ;
    sh:message "轴承累计运行时长超过 5000h，记录预防性关注。"@zh ;
  ] ;
  sh:property [
    sh:path fact:technicianCertified ;
    sh:hasValue true ;
    sh:severity sh:Violation ;
    sh:message "维修技师缺少五轴 CNC 认证资质，禁止派单。"@zh ;
  ] .
`;

const V2G_V11_SHAPES_TTL = `
@prefix sh:   <http://www.w3.org/ns/shacl#> .
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
@prefix grid: <http://vkg.demo/grid#> .

grid:V2GDischargeActionShape a sh:NodeShape ;
  sh:targetClass grid:V2GDischargeEvaluation ;
  sh:property [
    sh:path grid:hubSocPercent ;
    sh:minInclusive 20.0 ;
    sh:severity sh:Violation ;
    sh:message "v1.1 安全护栏拦截：V2G 电池 SOC 低于 20.0% 保护下限。"@zh ;
  ] ;
  sh:property [
    sh:path grid:hubStatus ;
    sh:in ( "ONLINE" "DISCHARGING" ) ;
    sh:severity sh:Violation ;
    sh:message "v1.1 安全护栏拦截：V2G 站点未处于在线可调度状态。"@zh ;
  ] .
`;

describe('validateShaclTurtle', () => {
  it('passes conforming RDF data with zero violations', async () => {
    const dataTurtle = `
      @prefix grid: <http://vkg.demo/grid#> .
      @prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .

      grid:eval_ok a grid:TieSwitchEvaluation ;
        grid:isTieSwitch true ;
        grid:simulatedMaxLoadingPercent "72.4"^^xsd:double ;
        grid:simulatedMinCriticalBusVmPu "0.97"^^xsd:double .
    `;

    const report = await validateShaclTurtle({
      shapesTurtle: GRID_SHAPES_TTL,
      dataTurtle,
    });

    expect(report.conforms).toBe(true);
    expect(report.blocked).toBe(false);
    expect(report.violationCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.infoCount).toBe(0);
    expect(report.results).toEqual([]);
    expect(report.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('catches SHACL Violations and faithfully preserves focusNode, path, message, and constraint', async () => {
    const dataTurtle = `
      @prefix grid: <http://vkg.demo/grid#> .
      @prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .

      grid:eval_overload a grid:TieSwitchEvaluation ;
        grid:isTieSwitch true ;
        grid:simulatedMaxLoadingPercent "94.5"^^xsd:double ;
        grid:simulatedMinCriticalBusVmPu "0.89"^^xsd:double .
    `;

    const report = await validateShaclTurtle({
      shapesTurtle: GRID_SHAPES_TTL,
      dataTurtle,
    });

    expect(report.conforms).toBe(false);
    expect(report.blocked).toBe(true);
    expect(report.violationCount).toBe(2);
    expect(report.warningCount).toBe(0);
    expect(report.infoCount).toBe(0);
    expect(report.results).toHaveLength(2);

    const loadingIssue = report.results.find(
      (r) => r.path === 'http://vkg.demo/grid#simulatedMaxLoadingPercent',
    );
    expect(loadingIssue).toBeDefined();
    expect(loadingIssue).toMatchObject({
      severity: 'Violation',
      focusNode: 'http://vkg.demo/grid#eval_overload',
      path: 'http://vkg.demo/grid#simulatedMaxLoadingPercent',
      message: '安全护栏拦截：线路最大负载率超过 85.0% 上限。',
      sourceConstraintComponent:
        'http://www.w3.org/ns/shacl#MaxInclusiveConstraintComponent',
    });
    expect(loadingIssue!.sourceShape.length).toBeGreaterThan(0);

    const voltageIssue = report.results.find(
      (r) => r.path === 'http://vkg.demo/grid#simulatedMinCriticalBusVmPu',
    );
    expect(voltageIssue).toBeDefined();
    expect(voltageIssue!.sourceConstraintComponent).toBe(
      'http://www.w3.org/ns/shacl#MinInclusiveConstraintComponent',
    );
  });

  it('enforces failOnWarning policy difference (false allows Warning, true blocks Warning)', async () => {
    const warningAndInfoData = `
      @prefix fact: <https://vkg-demo.industrial/factory#> .
      @prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .

      fact:cand_warn a fact:MaintenanceCandidate ;
        fact:technicianCertified true ;
        fact:spindleTempC "81.5"^^xsd:double ;
        fact:bearingHours 5600 .
    `;

    // Default (failOnWarning = false, demo-factory mode): Warning + Info do NOT block.
    const lenientReport = await validateShaclTurtle({
      shapesTurtle: SEVERITY_SHAPES_TTL,
      dataTurtle: warningAndInfoData,
    });

    expect(lenientReport.conforms).toBe(false);
    expect(lenientReport.blocked).toBe(false);
    expect(lenientReport.violationCount).toBe(0);
    expect(lenientReport.warningCount).toBe(1);
    expect(lenientReport.infoCount).toBe(1);
    expect(lenientReport.results.map((r) => r.severity).sort()).toEqual([
      'Info',
      'Warning',
    ]);

    // Strict (failOnWarning = true, demo-grid mode): Warning DOES block.
    const strictReport = await validateShaclTurtle({
      shapesTurtle: SEVERITY_SHAPES_TTL,
      dataTurtle: warningAndInfoData,
      failOnWarning: true,
    });

    expect(strictReport.conforms).toBe(false);
    expect(strictReport.blocked).toBe(true);
    expect(strictReport.violationCount).toBe(0);
    expect(strictReport.warningCount).toBe(1);
    expect(strictReport.infoCount).toBe(1);

    // Info-only never blocks even when failOnWarning = true.
    const infoOnlyData = `
      @prefix fact: <https://vkg-demo.industrial/factory#> .
      @prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .

      fact:cand_info a fact:MaintenanceCandidate ;
        fact:technicianCertified true ;
        fact:spindleTempC "62.0"^^xsd:double ;
        fact:bearingHours 6200 .
    `;

    const infoOnlyReport = await validateShaclTurtle({
      shapesTurtle: SEVERITY_SHAPES_TTL,
      dataTurtle: infoOnlyData,
      failOnWarning: true,
    });

    expect(infoOnlyReport.conforms).toBe(false);
    expect(infoOnlyReport.blocked).toBe(false);
    expect(infoOnlyReport.infoCount).toBe(1);
    expect(infoOnlyReport.warningCount).toBe(0);
    expect(infoOnlyReport.violationCount).toBe(0);
  });

  it('supports named PropertyShape IRIs, sh:datatype, sh:minCount, sh:maxExclusive, and sh:in', async () => {
    const waterShapes = `
      @prefix sh:     <http://www.w3.org/ns/shacl#> .
      @prefix xsd:    <http://www.w3.org/2001/XMLSchema#> .
      @prefix water:  <https://vkg.city/water#> .

      water:CriticalFacilityPressureShape a sh:NodeShape ;
        sh:targetClass water:CriticalFacility ;
        sh:property water:CriticalFacilityMinPressureProp ;
        sh:property water:StormwaterMaxLevelProp .

      water:CriticalFacilityMinPressureProp a sh:PropertyShape ;
        sh:path water:simulatedPressureM ;
        sh:datatype xsd:double ;
        sh:minInclusive 15.0 ;
        sh:minCount 1 ;
        sh:message "SHACL 保压护栏违例：关键保障设施水压低于 15.0 mH2O。"@zh .

      water:StormwaterMaxLevelProp a sh:PropertyShape ;
        sh:path water:waterLevelCm ;
        sh:datatype xsd:double ;
        sh:maxExclusive 120.0 ;
        sh:message "SHACL 内涝联防违例：液位达到或超过 120.0 cm。"@zh .
    `;

    const violatingWaterData = `
      @prefix xsd:   <http://www.w3.org/2001/XMLSchema#> .
      @prefix water: <https://vkg.city/water#> .

      water:hospital_1 a water:CriticalFacility ;
        water:simulatedPressureM "12.4"^^xsd:double ;
        water:waterLevelCm "120.0"^^xsd:double .
    `;

    const report = await validateShaclTurtle({
      shapesTurtle: waterShapes,
      dataTurtle: violatingWaterData,
    });

    expect(report.conforms).toBe(false);
    expect(report.blocked).toBe(true);
    expect(report.violationCount).toBe(2);
    expect(report.results.map((r) => r.sourceShape).sort()).toEqual([
      'https://vkg.city/water#CriticalFacilityMinPressureProp',
      'https://vkg.city/water#StormwaterMaxLevelProp',
    ]);
  });

  it('throws a descriptive error on malformed Turtle input', async () => {
    await expect(
      validateShaclTurtle({
        shapesTurtle: '@prefix sh: <broken',
        dataTurtle: '',
      }),
    ).rejects.toThrow('Failed to parse SHACL shapes Turtle');
  });
});

describe('runShaclSelfTest', () => {
  it('passes when positive example is allowed and negative example is blocked', async () => {
    const positiveTurtle = `
      @prefix grid: <http://vkg.demo/grid#> .
      @prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .

      grid:v2g_ok a grid:V2GDischargeEvaluation ;
        grid:hubSocPercent "78.0"^^xsd:double ;
        grid:hubStatus "ONLINE" .
    `;
    const negativeTurtle = `
      @prefix grid: <http://vkg.demo/grid#> .
      @prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .

      grid:v2g_bad a grid:V2GDischargeEvaluation ;
        grid:hubSocPercent "12.5"^^xsd:double ;
        grid:hubStatus "OFFLINE" .
    `;

    const result = await runShaclSelfTest({
      shapesTurtle: V2G_V11_SHAPES_TTL,
      positiveTurtle,
      negativeTurtle,
    });

    expect(result.passed).toBe(true);
    expect(result.positivePassed).toBe(true);
    expect(result.negativeCaught).toBe(true);
    expect(result.positiveReport.conforms).toBe(true);
    expect(result.negativeReport.blocked).toBe(true);
    expect(result.negativeReport.violationCount).toBe(2);
  });

  it('fails if the negative example is not caught by the shape', async () => {
    const validTurtle = `
      @prefix grid: <http://vkg.demo/grid#> .
      @prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .

      grid:v2g_ok a grid:V2GDischargeEvaluation ;
        grid:hubSocPercent "65.0"^^xsd:double ;
        grid:hubStatus "ONLINE" .
    `;

    const result = await runShaclSelfTest({
      shapesTurtle: V2G_V11_SHAPES_TTL,
      positiveTurtle: validTurtle,
      negativeTurtle: validTurtle,
    });

    expect(result.passed).toBe(false);
    expect(result.positivePassed).toBe(true);
    expect(result.negativeCaught).toBe(false);
  });
});
