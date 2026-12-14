import rdfDataModel from '@rdfjs/data-model';
import rdfDataset from '@rdfjs/dataset';
import type { DataFactory, DatasetCore, Quad, Term } from '@rdfjs/types';
import { Parser as N3Parser } from 'n3';
// @ts-expect-error shacl-engine ships pure ESM without bundled TypeScript declarations
import { Validator as RawShaclValidator } from 'shacl-engine';

const SHACL_NS = 'http://www.w3.org/ns/shacl#';
const SHACL_VIOLATION_IRI = `${SHACL_NS}Violation`;
const SHACL_WARNING_IRI = `${SHACL_NS}Warning`;
const SHACL_INFO_IRI = `${SHACL_NS}Info`;

export type ShaclSeverity = 'Violation' | 'Warning' | 'Info';

export interface ShaclViolationItem {
  severity: ShaclSeverity;
  focusNode: string;
  path: string;
  message: string;
  sourceConstraintComponent: string;
  sourceShape: string;
}

export interface ShaclReport {
  conforms: boolean;
  blocked: boolean;
  violationCount: number;
  warningCount: number;
  infoCount: number;
  results: ShaclViolationItem[];
  durationMs: number;
}

export interface ShaclValidationInput {
  shapesTurtle: string;
  dataTurtle: string;
  /**
   * When `false` (default), only `sh:Violation` sets `blocked = true`
   * (allowing `sh:Warning` and `sh:Info` to pass).
   * When `true`, both `sh:Violation` and `sh:Warning` set `blocked = true`.
   */
  failOnWarning?: boolean;
}

export interface ShaclSelfTestInput {
  shapesTurtle: string;
  positiveTurtle: string;
  negativeTurtle: string;
  failOnWarning?: boolean;
}

export interface ShaclSelfTestResult {
  passed: boolean;
  positivePassed: boolean;
  negativeCaught: boolean;
  positiveReport: ShaclReport;
  negativeReport: ShaclReport;
  durationMs: number;
}

interface RawPathStep {
  quantifier?: 'one' | 'oneOrMore' | 'zeroOrMore' | 'zeroOrOne';
  start?: 'subject' | 'object';
  predicates?: Term[];
}

interface RawPointer {
  term?: Term;
  terms?: Term[];
}

interface RawShaclShape {
  ptr?: RawPointer;
}

interface RawShaclResult {
  severity?: Term;
  focusNode?: RawPointer;
  path?: RawPathStep[] | null;
  message?: Term[];
  constraintComponent?: Term;
  shape?: RawShaclShape;
}

interface RawShaclReport {
  conforms: boolean;
  results: RawShaclResult[];
}

interface ShaclValidatorFactory extends DataFactory {
  dataset(quads?: Iterable<Quad>): DatasetCore;
}

interface RawShaclValidatorInstance {
  validate(data: { dataset: DatasetCore }): Promise<RawShaclReport>;
}

type RawShaclValidatorConstructor = new (
  shapesDataset: DatasetCore,
  options: { factory: ShaclValidatorFactory },
) => RawShaclValidatorInstance;

const ShaclValidator =
  RawShaclValidator as unknown as RawShaclValidatorConstructor;

const boundRdfFactory: ShaclValidatorFactory = {
  namedNode: rdfDataModel.namedNode.bind(rdfDataModel),
  blankNode: rdfDataModel.blankNode.bind(rdfDataModel),
  literal: rdfDataModel.literal.bind(rdfDataModel),
  variable: rdfDataModel.variable.bind(rdfDataModel),
  defaultGraph: rdfDataModel.defaultGraph.bind(rdfDataModel),
  quad: rdfDataModel.quad.bind(rdfDataModel),
  fromTerm: rdfDataModel.fromTerm.bind(rdfDataModel),
  fromQuad: rdfDataModel.fromQuad.bind(rdfDataModel),
  dataset: (quads?: Iterable<Quad>) =>
    rdfDataset.dataset(quads ? Array.from(quads) : undefined),
};

function nowMs(): number {
  if (
    typeof globalThis.performance !== 'undefined' &&
    typeof globalThis.performance.now === 'function'
  ) {
    return globalThis.performance.now();
  }
  return Date.now();
}

function parseTurtleToDataset(turtle: string, label: string): DatasetCore {
  const parser = new N3Parser({
    format: 'text/turtle',
    factory: boundRdfFactory,
  });
  try {
    const quads = parser.parse(turtle);
    return boundRdfFactory.dataset(quads);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to parse ${label} Turtle: ${detail}`);
  }
}

function mapSeverity(term?: Term): ShaclSeverity | null {
  const iri = term?.value;
  if (!iri || iri === SHACL_VIOLATION_IRI) {
    return 'Violation';
  }
  if (iri === SHACL_WARNING_IRI) {
    return 'Warning';
  }
  if (iri === SHACL_INFO_IRI) {
    return 'Info';
  }
  return null;
}

function formatTerm(term?: Term): string {
  if (!term) {
    return '';
  }
  if (term.termType === 'BlankNode') {
    return `_:${term.value}`;
  }
  return term.value;
}

function formatPathStep(step: RawPathStep): string {
  const predicates = step.predicates ?? [];
  if (predicates.length === 0) {
    return '';
  }

  let expr =
    predicates.length > 1
      ? `(${predicates.map((predicate) => formatTerm(predicate)).join(' | ')})`
      : formatTerm(predicates[0]);

  if (step.start === 'object') {
    expr = `^${expr}`;
  }

  if (step.quantifier === 'oneOrMore') {
    return `${expr}+`;
  }
  if (step.quantifier === 'zeroOrMore') {
    return `${expr}*`;
  }
  if (step.quantifier === 'zeroOrOne') {
    return `${expr}?`;
  }
  return expr;
}

function formatPath(steps?: RawPathStep[] | null): string {
  if (!steps || steps.length === 0) {
    return '';
  }
  return steps
    .map((step) => formatPathStep(step))
    .filter((segment) => segment.length > 0)
    .join(' / ');
}

function extractMessage(
  result: RawShaclResult,
  sourceConstraintComponent: string,
  path: string,
): string {
  const literals = (result.message ?? [])
    .map((item) => item.value.trim())
    .filter((value) => value.length > 0);
  if (literals.length > 0) {
    return literals.join('; ');
  }
  const constraintLabel = sourceConstraintComponent.includes('#')
    ? sourceConstraintComponent.slice(sourceConstraintComponent.indexOf('#') + 1)
    : sourceConstraintComponent || 'SHACL constraint';
  return path
    ? `${constraintLabel} failed on path ${path}`
    : `${constraintLabel} failed`;
}

/**
 * Parses SHACL shapes Turtle and RDF data Turtle into RDF/JS datasets and
 * executes W3C SHACL validation via `shacl-engine`.
 */
export async function validateShaclTurtle(
  input: ShaclValidationInput,
): Promise<ShaclReport> {
  const startedAt = nowMs();
  const failOnWarning = input.failOnWarning ?? false;

  const shapesDataset = parseTurtleToDataset(input.shapesTurtle, 'SHACL shapes');
  const dataDataset = parseTurtleToDataset(input.dataTurtle, 'RDF data');

  const validator = new ShaclValidator(shapesDataset, {
    factory: boundRdfFactory,
  });
  const rawReport = await validator.validate({ dataset: dataDataset });

  const results: ShaclViolationItem[] = [];
  let violationCount = 0;
  let warningCount = 0;
  let infoCount = 0;

  for (const rawResult of rawReport.results) {
    const severity = mapSeverity(rawResult.severity);
    if (!severity) {
      continue;
    }

    if (severity === 'Violation') {
      violationCount += 1;
    } else if (severity === 'Warning') {
      warningCount += 1;
    } else {
      infoCount += 1;
    }

    const focusTerm = rawResult.focusNode?.term ?? rawResult.focusNode?.terms?.[0];
    const shapeTerm = rawResult.shape?.ptr?.term ?? rawResult.shape?.ptr?.terms?.[0];
    const path = formatPath(rawResult.path);
    const sourceConstraintComponent = rawResult.constraintComponent?.value ?? '';
    const message = extractMessage(rawResult, sourceConstraintComponent, path);

    results.push({
      severity,
      focusNode: formatTerm(focusTerm),
      path,
      message,
      sourceConstraintComponent,
      sourceShape: formatTerm(shapeTerm),
    });
  }

  const blocked = failOnWarning
    ? violationCount > 0 || warningCount > 0
    : violationCount > 0;
  const durationMs = Math.max(0, Math.round((nowMs() - startedAt) * 100) / 100);

  return {
    conforms: rawReport.conforms,
    blocked,
    violationCount,
    warningCount,
    infoCount,
    results,
    durationMs,
  };
}

/**
 * Runs dual positive/negative SHACL self-tests (used during dynamic ontology
 * v1.1 validation before atomic hot-switch): passes only if the positive case
 * is not blocked AND the negative case IS blocked.
 */
export async function runShaclSelfTest(
  input: ShaclSelfTestInput,
): Promise<ShaclSelfTestResult> {
  const startedAt = nowMs();

  const positiveReport = await validateShaclTurtle({
    shapesTurtle: input.shapesTurtle,
    dataTurtle: input.positiveTurtle,
    failOnWarning: input.failOnWarning,
  });

  const negativeReport = await validateShaclTurtle({
    shapesTurtle: input.shapesTurtle,
    dataTurtle: input.negativeTurtle,
    failOnWarning: input.failOnWarning,
  });

  const positivePassed = !positiveReport.blocked;
  const negativeCaught = negativeReport.blocked;
  const durationMs = Math.max(0, Math.round((nowMs() - startedAt) * 100) / 100);

  return {
    passed: positivePassed && negativeCaught,
    positivePassed,
    negativeCaught,
    positiveReport,
    negativeReport,
    durationMs,
  };
}
