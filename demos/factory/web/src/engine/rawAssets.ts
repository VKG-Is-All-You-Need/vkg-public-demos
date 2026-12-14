/**
 * Raw repository asset imports for the zero-backend browser runtime.
 *
 * Every SQL DDL, IEC 63278 AAS v3 JSON, OWL ontology, R2RML mapping, SHACL
 * shapes graph, and v1.1 evolution patch template is imported directly from the
 * canonical source files under `demos/factory/` via Vite `?raw`.
 */

import rawInitSql from '../../../db/init.sql?raw';

import rawAasAgv01 from '../../../db/aas_samples/AGV-01.aas.json?raw';
import rawAasCnc02 from '../../../db/aas_samples/CNC-02.aas.json?raw';
import rawAasFurn01 from '../../../db/aas_samples/FURN-01.aas.json?raw';
import rawAasPress01 from '../../../db/aas_samples/PRESS-01.aas.json?raw';
import rawAasTurb01 from '../../../db/aas_samples/TURB-01.aas.json?raw';
import rawAasWeld01 from '../../../db/aas_samples/WELD-01.aas.json?raw';

import rawV10Ontology from '../../../semantic/v1.0/ontology.ttl?raw';
import rawV10Mapping from '../../../semantic/v1.0/mapping.ttl?raw';
import rawV10Shapes from '../../../semantic/v1.0/shapes.ttl?raw';

import rawV11Ontology from '../../../semantic/v1.1/ontology.ttl?raw';
import rawV11Mapping from '../../../semantic/v1.1/mapping.ttl?raw';
import rawV11Shapes from '../../../semantic/v1.1/shapes.ttl?raw';

import rawV11OntologyPatchTmpl from '../../../semantic/templates/v1.1_ontology_patch.ttl.tmpl?raw';
import rawV11MappingPatchTmpl from '../../../semantic/templates/v1.1_mapping_patch.ttl.tmpl?raw';
import rawV11ShapesPatchTmpl from '../../../semantic/templates/v1.1_shapes_patch.ttl.tmpl?raw';

export const RAW_INIT_SQL = rawInitSql;

export const RAW_AAS_JSON_SAMPLES: ReadonlyArray<{
  assetId: string;
  fileName: string;
  jsonText: string;
}> = [
  { assetId: 'AGV-01', fileName: 'AGV-01.aasx', jsonText: rawAasAgv01 },
  { assetId: 'CNC-02', fileName: 'CNC-02.aasx', jsonText: rawAasCnc02 },
  { assetId: 'FURN-01', fileName: 'FURN-01.aasx', jsonText: rawAasFurn01 },
  { assetId: 'PRESS-01', fileName: 'PRESS-01.aasx', jsonText: rawAasPress01 },
  { assetId: 'TURB-01', fileName: 'TURB-01.aasx', jsonText: rawAasTurb01 },
  { assetId: 'WELD-01', fileName: 'WELD-01.aasx', jsonText: rawAasWeld01 },
];

export const RAW_SEMANTIC_FILES = {
  v10: {
    ontology: rawV10Ontology,
    mapping: rawV10Mapping,
    shapes: rawV10Shapes,
  },
  v11: {
    ontology: rawV11Ontology,
    mapping: rawV11Mapping,
    shapes: rawV11Shapes,
  },
  templates: {
    ontologyPatch: rawV11OntologyPatchTmpl,
    mappingPatch: rawV11MappingPatchTmpl,
    shapesPatch: rawV11ShapesPatchTmpl,
  },
} as const;

/**
 * Minimal browser-PGlite adaptation of canonical `demos/factory/db/init.sql`.
 *
 * Source: `demos/factory/db/init.sql` (all 6 schemas, 11 tables, CHECK/FK
 * constraints, and indexes are preserved verbatim).
 *
 * Minimal adaptation for single-user in-memory PGlite (`template1`):
 *  1. Removes the multi-role `DO $$ CREATE ROLE ontop_ro / app_rw ... $$;` block.
 *  2. Removes `AUTHORIZATION app_rw` from `CREATE SCHEMA IF NOT EXISTS aas_ext`.
 *  3. Removes Section 9 (`GRANT ...` / `ALTER DEFAULT PRIVILEGES ...` referencing
 *     database name `factory_vkg` and host roles `ontop_ro` / `app_rw`).
 */
export function adaptInitSqlForPglite(sourceSql: string = RAW_INIT_SQL): string {
  const withoutRoles = sourceSql.replace(
    /-- 1\. Roles[\s\S]*?\$\$;/m,
    '-- [PGlite adaptation] Host multi-role creation block omitted (single-user in-browser PostgreSQL)',
  );

  const withoutSchemaAuth = withoutRoles.replace(
    /CREATE SCHEMA IF NOT EXISTS aas_ext AUTHORIZATION app_rw;/,
    'CREATE SCHEMA IF NOT EXISTS aas_ext;',
  );

  const permIndex = withoutSchemaAuth.indexOf('-- 9. Permissions');
  const coreDdl = permIndex >= 0 ? withoutSchemaAuth.slice(0, permIndex) : withoutSchemaAuth;

  return `${coreDdl.trim()}\n`;
}
