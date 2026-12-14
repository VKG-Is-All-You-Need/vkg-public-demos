/**
 * Browser/PGlite relational DDL & seed helpers mirroring `demos/grid/db/init.sql`,
 * `demos/grid/backend/sim.py`, and `demos/grid/backend/evolution.py`.
 *
 * Uses the exact same multi-schema layout (`pms`, `scada`, `erp`, `audit`, and
 * evolution-time `der`) so verbatim Ontop 5.5.0 rewritten SQL executes directly
 * in PGlite with zero SQL modification.
 */

import type { PGlite, Transaction } from '@electric-sql/pglite';
import {
  BASE_VN_KV,
  CASE33_BUSES,
  CASE33_LINES,
  type PowerFlowResult,
  runAcPowerFlow,
} from './gridPowerFlow';

export type SqlExecutor = Pick<PGlite | Transaction, 'query' | 'exec'>;

/**
 * Baseline multi-schema DDL derived directly from `demos/grid/db/init.sql`
 * (excluding multi-user PostgreSQL `CREATE ROLE`/`GRANT`/`ALTER ROLE` statements
 * not applicable to single-user embedded PGlite).
 */
export const GRID_BASE_DDL_SQL = `
CREATE SCHEMA IF NOT EXISTS pms;
CREATE SCHEMA IF NOT EXISTS scada;
CREATE SCHEMA IF NOT EXISTS erp;
CREATE SCHEMA IF NOT EXISTS audit;

CREATE TABLE IF NOT EXISTS pms.substations (
    substation_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    nominal_kv DOUBLE PRECISION NOT NULL,
    rated_mva DOUBLE PRECISION NOT NULL,
    region TEXT NOT NULL,
    x_pos DOUBLE PRECISION NOT NULL,
    z_pos DOUBLE PRECISION NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS pms.buses (
    bus_id INTEGER PRIMARY KEY,
    cim_mrid TEXT NOT NULL UNIQUE,
    substation_id TEXT NOT NULL REFERENCES pms.substations(substation_id),
    name TEXT NOT NULL,
    feeder_zone TEXT NOT NULL,
    nominal_kv DOUBLE PRECISION NOT NULL,
    load_tier INTEGER NOT NULL CHECK (load_tier IN (0, 1, 2, 3)),
    customer_name TEXT NOT NULL,
    customer_type TEXT NOT NULL,
    base_p_mw DOUBLE PRECISION NOT NULL,
    base_q_mvar DOUBLE PRECISION NOT NULL,
    curtailable_mw DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    x_pos DOUBLE PRECISION NOT NULL,
    z_pos DOUBLE PRECISION NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS pms.lines (
    line_id INTEGER PRIMARY KEY,
    cim_mrid TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    from_bus_id INTEGER NOT NULL REFERENCES pms.buses(bus_id),
    to_bus_id INTEGER NOT NULL REFERENCES pms.buses(bus_id),
    length_km DOUBLE PRECISION NOT NULL,
    r_ohm_per_km DOUBLE PRECISION NOT NULL,
    x_ohm_per_km DOUBLE PRECISION NOT NULL,
    max_i_ka DOUBLE PRECISION NOT NULL,
    is_tie_switch BOOLEAN NOT NULL DEFAULT FALSE,
    normal_closed BOOLEAN NOT NULL DEFAULT TRUE,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS scada.bus_telemetry (
    bus_id INTEGER PRIMARY KEY REFERENCES pms.buses(bus_id),
    vm_pu DOUBLE PRECISION NOT NULL,
    va_degree DOUBLE PRECISION NOT NULL,
    p_mw DOUBLE PRECISION NOT NULL,
    q_mvar DOUBLE PRECISION NOT NULL,
    voltage_status TEXT NOT NULL,
    is_energized BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS scada.line_telemetry (
    line_id INTEGER PRIMARY KEY REFERENCES pms.lines(line_id),
    is_closed BOOLEAN NOT NULL,
    loading_percent DOUBLE PRECISION NOT NULL,
    i_from_ka DOUBLE PRECISION NOT NULL,
    p_from_mw DOUBLE PRECISION NOT NULL,
    q_from_mvar DOUBLE PRECISION NOT NULL,
    pl_mw DOUBLE PRECISION NOT NULL,
    line_status TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS scada.grid_events (
    event_id SERIAL PRIMARY KEY,
    event_code TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
    target_type TEXT NOT NULL CHECK (target_type IN ('BUS', 'LINE', 'SYSTEM', 'V2G')),
    target_id TEXT NOT NULL,
    description TEXT NOT NULL,
    metric_value DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scada.sim_state (
    state_id INTEGER PRIMARY KEY CHECK (state_id = 1),
    scenario_name TEXT NOT NULL,
    load_multiplier DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    tripped_lines_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    closed_ties_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    shed_loads_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    v2g_dispatch_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    total_load_mw DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    total_loss_mw DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    min_vm_pu DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    max_loading_percent DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    converged BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS erp.crews (
    crew_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    qualification TEXT NOT NULL,
    station_zone TEXT NOT NULL,
    on_duty BOOLEAN NOT NULL DEFAULT TRUE,
    available BOOLEAN NOT NULL DEFAULT TRUE,
    eta_minutes INTEGER NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS erp.spare_parts (
    part_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    part_type TEXT NOT NULL,
    warehouse TEXT NOT NULL,
    stock_qty INTEGER NOT NULL CHECK (stock_qty >= 0),
    unit_cost_cny DOUBLE PRECISION NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS erp.work_orders (
    order_id TEXT PRIMARY KEY,
    target_line_id INTEGER REFERENCES pms.lines(line_id),
    target_bus_id INTEGER REFERENCES pms.buses(bus_id),
    crew_id TEXT NOT NULL REFERENCES erp.crews(crew_id),
    part_id TEXT REFERENCES erp.spare_parts(part_id),
    part_qty INTEGER NOT NULL DEFAULT 0 CHECK (part_qty >= 0),
    priority TEXT NOT NULL CHECK (priority IN ('P1', 'P2', 'P3')),
    status TEXT NOT NULL CHECK (status IN ('OPEN', 'DISPATCHED', 'COMPLETED', 'CANCELLED')),
    summary TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS audit.prov_operations (
    seq_id BIGSERIAL UNIQUE NOT NULL,
    op_id TEXT PRIMARY KEY,
    activity_uri TEXT NOT NULL,
    agent_uri TEXT NOT NULL,
    entity_uri TEXT NOT NULL,
    action_type TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('COMMITTED', 'REJECTED_SHACL', 'ROLLED_BACK', 'EVOLVED', 'RESET')),
    semantic_version TEXT NOT NULL,
    parent_op_id TEXT REFERENCES audit.prov_operations(op_id),
    rolled_back BOOLEAN NOT NULL DEFAULT FALSE,
    payload_json JSONB NOT NULL,
    before_state_json JSONB NOT NULL,
    after_state_json JSONB NOT NULL,
    shacl_report_json JSONB NOT NULL,
    prov_entry_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    prev_hash TEXT NOT NULL,
    op_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit.semantic_version_state (
    version_id TEXT PRIMARY KEY,
    is_active BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'CANDIDATE', 'VALIDATED', 'ROLLED_BACK')),
    bundle_path TEXT NOT NULL,
    diff_summary TEXT,
    validation_json JSONB,
    activated_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO audit.semantic_version_state (
    version_id, is_active, status, bundle_path, diff_summary, activated_at
) VALUES (
    'v1.0', TRUE, 'ACTIVE', 'semantic/v1.0', 'Baseline IEC CIM distribution grid VKG (pms/scada/erp/audit)', NOW()
) ON CONFLICT (version_id) DO NOTHING;
`;

/**
 * Dynamic evolution v1.1 DER DDL derived directly from `demos/grid/backend/evolution.py`.
 */
export const GRID_V2G_DDL_SQL = `
CREATE SCHEMA IF NOT EXISTS der;

CREATE TABLE IF NOT EXISTS der.v2g_charging_hubs (
    hub_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    connected_bus_id INTEGER NOT NULL REFERENCES pms.buses(bus_id),
    rated_capacity_mwh DOUBLE PRECISION NOT NULL,
    max_discharge_mw DOUBLE PRECISION NOT NULL,
    current_discharge_mw DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    soc_percent DOUBLE PRECISION NOT NULL,
    charger_count INTEGER NOT NULL,
    hub_status TEXT NOT NULL CHECK (hub_status IN ('ONLINE', 'STANDBY', 'MAINTENANCE')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    row_version INTEGER NOT NULL DEFAULT 1
);
`;

export const INITIAL_ERP_CREWS = [
  ['CREW-A1', '城东带电抢修一班', '10kV带电作业甲级', '主干馈线', true, true, 12],
  ['CREW-B2', '高新电缆应急二班', '高压电缆故障定位甲级', '高新支线', true, true, 18],
  ['CREW-C3', '南区配电特勤三班', '配网自动化开关检修乙级', '南区支线', true, true, 20],
  ['CREW-D4', '夜班轮休待命四班', '10kV配电检修乙级', '东区支线', false, false, 45],
] as const;

export const INITIAL_ERP_SPARE_PARTS = [
  ['PART-CB10', '12kV真空断路器本体', 'breaker', '城东中心库', 6, 38500.0],
  ['PART-CJ240', '10kV 240mm²冷缩电缆中间接头', 'cable_joint', '城东中心库', 14, 2400.0],
  ['PART-TIE-ACT', '智能联络开关电动操动机构', 'tie_switch_actuator', '高新前置库', 4, 15200.0],
  ['PART-BUSH-00', '特种进口充气柜套管（缺货）', 'transformer_bushing', '南区备品库', 0, 52000.0],
] as const;

export const INITIAL_V2G_HUBS = [
  ['HUB-HOSP-01', '市第一医院光储充 V2G 站', 8, 2.4, 0.4, 0.0, 78.0, 24, 'ONLINE'],
  ['HUB-SOFT-02', '高新软件园超充 V2G 站', 14, 1.8, 0.3, 0.0, 64.0, 18, 'ONLINE'],
  ['HUB-SOUTH-03', '南区万象低电量 V2G 站', 30, 1.5, 0.25, 0.0, 14.0, 16, 'ONLINE'],
] as const;

export interface PersistSimOptions {
  scenarioName: string;
  loadMultiplier: number;
  trippedLines: readonly number[];
  closedTies: readonly number[];
  shedLoads: Readonly<Record<number, number>>;
  v2gDispatch: Readonly<Record<number, number>>;
  replaceEvents?: boolean;
}

/**
 * Persist browser AC power flow results into an active PGlite transaction/executor.
 */
export async function persistSimResultToTx(
  tx: SqlExecutor,
  sim: PowerFlowResult,
  opts: PersistSimOptions,
): Promise<void> {
  for (const b of sim.buses) {
    await tx.query(
      `
      INSERT INTO scada.bus_telemetry
          (bus_id, vm_pu, va_degree, p_mw, q_mvar, voltage_status, is_energized, updated_at, row_version)
      VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), 1)
      ON CONFLICT (bus_id) DO UPDATE SET
          vm_pu = EXCLUDED.vm_pu,
          va_degree = EXCLUDED.va_degree,
          p_mw = EXCLUDED.p_mw,
          q_mvar = EXCLUDED.q_mvar,
          voltage_status = EXCLUDED.voltage_status,
          is_energized = EXCLUDED.is_energized,
          updated_at = NOW(),
          row_version = scada.bus_telemetry.row_version + 1
      `,
      [b.bus_id, b.vm_pu, b.va_degree, b.p_mw, b.q_mvar, b.voltage_status, b.is_energized],
    );
  }

  for (const l of sim.lines) {
    await tx.query(
      `
      INSERT INTO scada.line_telemetry
          (line_id, is_closed, loading_percent, i_from_ka, p_from_mw, q_from_mvar, pl_mw, line_status, updated_at, row_version)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), 1)
      ON CONFLICT (line_id) DO UPDATE SET
          is_closed = EXCLUDED.is_closed,
          loading_percent = EXCLUDED.loading_percent,
          i_from_ka = EXCLUDED.i_from_ka,
          p_from_mw = EXCLUDED.p_from_mw,
          q_from_mvar = EXCLUDED.q_from_mvar,
          pl_mw = EXCLUDED.pl_mw,
          line_status = EXCLUDED.line_status,
          updated_at = NOW(),
          row_version = scada.line_telemetry.row_version + 1
      `,
      [
        l.line_id,
        l.is_closed,
        l.loading_percent,
        l.i_from_ka,
        l.p_from_mw,
        l.q_from_mvar,
        l.pl_mw,
        l.line_status,
      ],
    );
  }

  if (opts.replaceEvents !== false) {
    await tx.query('DELETE FROM scada.grid_events');
  }
  for (const ev of sim.events) {
    await tx.query(
      `
      INSERT INTO scada.grid_events
          (event_code, severity, target_type, target_id, description, metric_value)
      VALUES ($1, $2, $3, $4, $5, $6)
      `,
      [ev.event_code, ev.severity, ev.target_type, ev.target_id, ev.description, ev.metric_value],
    );
  }

  await tx.query(
    `
    INSERT INTO scada.sim_state
        (state_id, scenario_name, load_multiplier, tripped_lines_json, closed_ties_json,
         shed_loads_json, v2g_dispatch_json, total_load_mw, total_loss_mw,
         min_vm_pu, max_loading_percent, converged, updated_at, row_version)
    VALUES (1, $1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11, NOW(), 1)
    ON CONFLICT (state_id) DO UPDATE SET
        scenario_name = EXCLUDED.scenario_name,
        load_multiplier = EXCLUDED.load_multiplier,
        tripped_lines_json = EXCLUDED.tripped_lines_json,
        closed_ties_json = EXCLUDED.closed_ties_json,
        shed_loads_json = EXCLUDED.shed_loads_json,
        v2g_dispatch_json = EXCLUDED.v2g_dispatch_json,
        total_load_mw = EXCLUDED.total_load_mw,
        total_loss_mw = EXCLUDED.total_loss_mw,
        min_vm_pu = EXCLUDED.min_vm_pu,
        max_loading_percent = EXCLUDED.max_loading_percent,
        converged = EXCLUDED.converged,
        updated_at = NOW(),
        row_version = scada.sim_state.row_version + 1
    `,
    [
      opts.scenarioName,
      opts.loadMultiplier,
      JSON.stringify([...opts.trippedLines].sort((a, b) => a - b)),
      JSON.stringify([...opts.closedTies].sort((a, b) => a - b)),
      JSON.stringify(opts.shedLoads),
      JSON.stringify(opts.v2gDispatch),
      sim.total_load_mw,
      sim.total_loss_mw,
      sim.min_vm_pu,
      sim.max_loading_percent,
      sim.converged,
    ],
  );
}

/**
 * Persist browser AC power flow results into PGlite `scada` schema tables.
 */
export async function persistSimResultToPglite(
  db: PGlite,
  sim: PowerFlowResult,
  opts: PersistSimOptions,
): Promise<void> {
  await db.transaction(async (tx) => {
    await persistSimResultToTx(tx, sim, opts);
  });
}

/**
 * Seed/reset PMS, ERP, and baseline 1.00x SCADA tables within an active transaction/executor
 * (never touches `audit.prov_operations`).
 */
export async function seedGridBaselineToTx(tx: SqlExecutor): Promise<PowerFlowResult> {
  await tx.query(
    `
    INSERT INTO pms.substations
        (substation_id, name, nominal_kv, rated_mva, region, x_pos, z_pos, row_version)
    VALUES ('SUB-01', '城东110/12.66kV智能变电站', $1, 25.0, '城东核心示范区', -340, 0, 1)
    ON CONFLICT (substation_id) DO UPDATE SET
        name = EXCLUDED.name,
        nominal_kv = EXCLUDED.nominal_kv,
        rated_mva = EXCLUDED.rated_mva,
        region = EXCLUDED.region,
        x_pos = EXCLUDED.x_pos,
        z_pos = EXCLUDED.z_pos
    `,
    [BASE_VN_KV],
  );

  for (const b of CASE33_BUSES) {
    await tx.query(
      `
      INSERT INTO pms.buses
          (bus_id, cim_mrid, substation_id, name, feeder_zone, nominal_kv, load_tier,
           customer_name, customer_type, base_p_mw, base_q_mvar, curtailable_mw,
           x_pos, z_pos, row_version)
      VALUES ($1, $2, 'SUB-01', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 1)
      ON CONFLICT (bus_id) DO UPDATE SET
          name = EXCLUDED.name,
          feeder_zone = EXCLUDED.feeder_zone,
          load_tier = EXCLUDED.load_tier,
          customer_name = EXCLUDED.customer_name,
          customer_type = EXCLUDED.customer_type,
          base_p_mw = EXCLUDED.base_p_mw,
          base_q_mvar = EXCLUDED.base_q_mvar,
          curtailable_mw = EXCLUDED.curtailable_mw,
          x_pos = EXCLUDED.x_pos,
          z_pos = EXCLUDED.z_pos
      `,
      [
        b.busId,
        b.cimMrid,
        b.name,
        b.zone,
        BASE_VN_KV,
        b.tier,
        b.customer,
        b.type,
        b.basePMw,
        b.baseQMvar,
        b.curtailMw,
        b.x,
        b.z,
      ],
    );
  }

  for (const l of CASE33_LINES) {
    await tx.query(
      `
      INSERT INTO pms.lines
          (line_id, cim_mrid, name, from_bus_id, to_bus_id, length_km,
           r_ohm_per_km, x_ohm_per_km, max_i_ka, is_tie_switch, normal_closed, row_version)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1)
      ON CONFLICT (line_id) DO UPDATE SET
          name = EXCLUDED.name,
          from_bus_id = EXCLUDED.from_bus_id,
          to_bus_id = EXCLUDED.to_bus_id,
          length_km = EXCLUDED.length_km,
          r_ohm_per_km = EXCLUDED.r_ohm_per_km,
          x_ohm_per_km = EXCLUDED.x_ohm_per_km,
          max_i_ka = EXCLUDED.max_i_ka,
          is_tie_switch = EXCLUDED.is_tie_switch,
          normal_closed = EXCLUDED.normal_closed
      `,
      [
        l.lineId,
        l.cimMrid,
        l.name,
        l.fromBus,
        l.toBus,
        l.lengthKm,
        l.rOhmPerKm,
        l.xOhmPerKm,
        l.maxIKa,
        l.isTieSwitch,
        l.normalClosed,
      ],
    );
  }

  for (const c of INITIAL_ERP_CREWS) {
    await tx.query(
      `
      INSERT INTO erp.crews
          (crew_id, name, qualification, station_zone, on_duty, available, eta_minutes, row_version)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 1)
      ON CONFLICT (crew_id) DO UPDATE SET
          name = EXCLUDED.name,
          qualification = EXCLUDED.qualification,
          station_zone = EXCLUDED.station_zone,
          on_duty = EXCLUDED.on_duty,
          available = EXCLUDED.available,
          eta_minutes = EXCLUDED.eta_minutes
      `,
      [...c],
    );
  }

  for (const p of INITIAL_ERP_SPARE_PARTS) {
    await tx.query(
      `
      INSERT INTO erp.spare_parts
          (part_id, name, part_type, warehouse, stock_qty, unit_cost_cny, row_version)
      VALUES ($1, $2, $3, $4, $5, $6, 1)
      ON CONFLICT (part_id) DO UPDATE SET
          name = EXCLUDED.name,
          part_type = EXCLUDED.part_type,
          warehouse = EXCLUDED.warehouse,
          stock_qty = EXCLUDED.stock_qty,
          unit_cost_cny = EXCLUDED.unit_cost_cny
      `,
      [...p],
    );
  }

  await tx.query('DELETE FROM erp.work_orders');
  await tx.query(`
    INSERT INTO erp.work_orders
        (order_id, target_line_id, target_bus_id, crew_id, part_id, part_qty,
         priority, status, summary, row_version)
    VALUES
        ('WO-BASE-001', 24, 29, 'CREW-C3', 'PART-CJ240', 0, 'P3', 'COMPLETED',
         '迎峰度夏前南区支线 L24 红外测温巡检已完成', 1)
  `);

  const baselineSim = runAcPowerFlow({ loadMultiplier: 1.0 });
  await persistSimResultToTx(tx, baselineSim, {
    scenarioName: '正常稳态运行 (1.00x 基准负荷)',
    loadMultiplier: 1.0,
    trippedLines: [],
    closedTies: [],
    shedLoads: {},
    v2gDispatch: {},
    replaceEvents: true,
  });

  return baselineSim;
}

/**
 * Initialize PGlite with `pms`, `scada`, `erp`, `audit` tables and exact 1.00x IEEE 33-bus baseline seed.
 */
export async function initAndSeedGridPglite(db: PGlite): Promise<PowerFlowResult> {
  await db.exec(GRID_BASE_DDL_SQL);
  return db.transaction(async (tx) => seedGridBaselineToTx(tx));
}

/**
 * Inject `der.v2g_charging_hubs` schema & seed the 3 V2G hubs within an active transaction/executor.
 */
export async function injectV2gHubsToTx(tx: SqlExecutor): Promise<void> {
  await tx.query('CREATE SCHEMA IF NOT EXISTS der');
  await tx.query(`
    CREATE TABLE IF NOT EXISTS der.v2g_charging_hubs (
        hub_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        connected_bus_id INTEGER NOT NULL REFERENCES pms.buses(bus_id),
        rated_capacity_mwh DOUBLE PRECISION NOT NULL,
        max_discharge_mw DOUBLE PRECISION NOT NULL,
        current_discharge_mw DOUBLE PRECISION NOT NULL DEFAULT 0.0,
        soc_percent DOUBLE PRECISION NOT NULL,
        charger_count INTEGER NOT NULL,
        hub_status TEXT NOT NULL CHECK (hub_status IN ('ONLINE', 'STANDBY', 'MAINTENANCE')),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        row_version INTEGER NOT NULL DEFAULT 1
    )
  `);
  for (const h of INITIAL_V2G_HUBS) {
    await tx.query(
      `
      INSERT INTO der.v2g_charging_hubs (
          hub_id, name, connected_bus_id, rated_capacity_mwh,
          max_discharge_mw, current_discharge_mw, soc_percent,
          charger_count, hub_status, row_version
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1)
      ON CONFLICT (hub_id) DO UPDATE SET
          name = EXCLUDED.name,
          connected_bus_id = EXCLUDED.connected_bus_id,
          rated_capacity_mwh = EXCLUDED.rated_capacity_mwh,
          max_discharge_mw = EXCLUDED.max_discharge_mw,
          current_discharge_mw = EXCLUDED.current_discharge_mw,
          soc_percent = EXCLUDED.soc_percent,
          charger_count = EXCLUDED.charger_count,
          hub_status = EXCLUDED.hub_status,
          updated_at = NOW(),
          row_version = der.v2g_charging_hubs.row_version + 1
      `,
      [...h],
    );
  }
}

/**
 * Inject `der.v2g_charging_hubs` schema & seed the 3 V2G hubs (matching `evolution.py`).
 */
export async function injectV2gHubsIntoPglite(db: PGlite): Promise<void> {
  await db.exec(GRID_V2G_DDL_SQL);
  await db.transaction(async (tx) => {
    await injectV2gHubsToTx(tx);
  });
}
