// Auto-generated baseline SPARQL/SQL results captured from live PostgreSQL 127.0.0.1:19103 + Ontop 5.5.0 CLI
// DO NOT hand-edit.

export interface OntopPostgresGoldenEntry {
  readonly rowCount: number;
  readonly columns: readonly string[];
  readonly sparqlRows: readonly Record<string, unknown>[];
}

export const ONTOP_POSTGRES_GOLDEN: Record<'v1.0' | 'v1.1', Record<string, OntopPostgresGoldenEntry>> = {
  "v1.0": {
    "critical_line_impact": {
      "rowCount": 5,
      "columns": [
        "lineName",
        "lineStatus",
        "loading",
        "toBusName",
        "customer",
        "loadTier",
        "vmPu",
        "energized"
      ],
      "sparqlRows": [
        {
          "lineName": "L28 (B28-B29)",
          "lineStatus": "NORMAL",
          "loading": 42.23,
          "toBusName": "B29 金融中心母线",
          "customer": "滨江金融清算中心",
          "loadTier": 1,
          "vmPu": 0.96001,
          "energized": true
        },
        {
          "lineName": "L22 (B22-B23)",
          "lineStatus": "NORMAL",
          "loading": 29.06,
          "toBusName": "B23 芯片工业园母线",
          "customer": "精密芯片制造园",
          "loadTier": 1,
          "vmPu": 1.0087,
          "energized": true
        },
        {
          "lineName": "L10 (B10-B11)",
          "lineStatus": "NORMAL",
          "loading": 25.61,
          "toBusName": "B11 轨交牵引母线",
          "customer": "轨道交通2号线牵引站",
          "loadTier": 1,
          "vmPu": 0.96474,
          "energized": true
        },
        {
          "lineName": "L07 (B07-B08)",
          "lineStatus": "NORMAL",
          "loading": 24.36,
          "toBusName": "B08 医院专线母线",
          "customer": "市第一人民医院（三甲）",
          "loadTier": 1,
          "vmPu": 0.97259,
          "energized": true
        },
        {
          "lineName": "L19 (B19-B20)",
          "lineStatus": "NORMAL",
          "loading": 6.03,
          "toBusName": "B20 智算中心母线",
          "customer": "区域智算数据中心",
          "loadTier": 1,
          "vmPu": 1.0275,
          "energized": true
        }
      ]
    },
    "tie_transfer_erp_check": {
      "rowCount": 24,
      "columns": [
        "tieName",
        "fromBusName",
        "toBusName",
        "crewName",
        "qualification",
        "etaMin",
        "partName",
        "stockQty"
      ],
      "sparqlRows": [
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        }
      ]
    },
    "voltage_risk_ranking": {
      "rowCount": 15,
      "columns": [
        "busName",
        "feederZone",
        "customer",
        "loadTier",
        "vmPu",
        "voltageStatus",
        "activeMw",
        "curtailableMw"
      ],
      "sparqlRows": [
        {
          "busName": "B17 主干末端母线",
          "feederZone": "主干馈线",
          "customer": "东区物流分拨站",
          "loadTier": 3,
          "vmPu": 0.9515,
          "voltageStatus": "NORMAL",
          "activeMw": 0.09,
          "curtailableMw": 0.05
        },
        {
          "busName": "B16 东郊箱变B",
          "feederZone": "主干馈线",
          "customer": "东郊生态公园配套",
          "loadTier": 3,
          "vmPu": 0.95209,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.03
        },
        {
          "busName": "B15 东郊箱变A",
          "feederZone": "主干馈线",
          "customer": "东郊人才公寓",
          "loadTier": 3,
          "vmPu": 0.95403,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.03
        },
        {
          "busName": "B32 南区末端母线",
          "feederZone": "南区支线",
          "customer": "南区仓储园区",
          "loadTier": 3,
          "vmPu": 0.95486,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.04
        },
        {
          "busName": "B31 新能源制造基地",
          "feederZone": "南区支线",
          "customer": "新能源装备制造厂",
          "loadTier": 3,
          "vmPu": 0.95514,
          "voltageStatus": "NORMAL",
          "activeMw": 0.21,
          "curtailableMw": 0.22
        },
        {
          "busName": "B14 软件园节点",
          "feederZone": "主干馈线",
          "customer": "高新软件产业园",
          "loadTier": 2,
          "vmPu": 0.95535,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.03
        },
        {
          "busName": "B30 商业综合体",
          "feederZone": "南区支线",
          "customer": "南区万象商业综合体",
          "loadTier": 3,
          "vmPu": 0.95601,
          "voltageStatus": "NORMAL",
          "activeMw": 0.15,
          "curtailableMw": 0.14
        },
        {
          "busName": "B13 智造孵化器",
          "feederZone": "主干馈线",
          "customer": "智能硬件孵化基地",
          "loadTier": 2,
          "vmPu": 0.9567,
          "voltageStatus": "NORMAL",
          "activeMw": 0.12,
          "curtailableMw": 0.05
        },
        {
          "busName": "B12 东城配电节点",
          "feederZone": "主干馈线",
          "customer": "东城新苑",
          "loadTier": 3,
          "vmPu": 0.95888,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.03
        },
        {
          "busName": "B29 金融中心母线",
          "feederZone": "南区支线",
          "customer": "滨江金融清算中心",
          "loadTier": 1,
          "vmPu": 0.96001,
          "voltageStatus": "NORMAL",
          "activeMw": 0.2,
          "curtailableMw": 0.0
        },
        {
          "busName": "B28 滨江联络节点",
          "feederZone": "南区支线",
          "customer": "滨江商业广场",
          "loadTier": 3,
          "vmPu": 0.96342,
          "voltageStatus": "NORMAL",
          "activeMw": 0.12,
          "curtailableMw": 0.08
        },
        {
          "busName": "B11 轨交牵引母线",
          "feederZone": "主干馈线",
          "customer": "轨道交通2号线牵引站",
          "loadTier": 1,
          "vmPu": 0.96474,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.0
        },
        {
          "busName": "B10 东湖环网节点",
          "feederZone": "主干馈线",
          "customer": "东湖文创园",
          "loadTier": 3,
          "vmPu": 0.96618,
          "voltageStatus": "NORMAL",
          "activeMw": 0.045,
          "curtailableMw": 0.02
        },
        {
          "busName": "B09 杏林住宅节点",
          "feederZone": "主干馈线",
          "customer": "杏林花园社区",
          "loadTier": 3,
          "vmPu": 0.96701,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.02
        },
        {
          "busName": "B27 南区环网柜",
          "feederZone": "南区支线",
          "customer": "南区文体中心",
          "loadTier": 3,
          "vmPu": 0.97132,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.03
        }
      ]
    },
    "workorder_and_grid_status": {
      "rowCount": 1,
      "columns": [
        "orderId",
        "priority",
        "orderStatus",
        "lineName",
        "lineStatus",
        "loading",
        "crewName",
        "partName",
        "partQty"
      ],
      "sparqlRows": [
        {
          "orderId": "WO-BASE-001",
          "priority": "P3",
          "orderStatus": "COMPLETED",
          "lineName": "L24 (B05-B25)",
          "lineStatus": "NORMAL",
          "loading": 54.58,
          "crewName": "南区配电特勤三班",
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "partQty": 0
        }
      ]
    },
    "v2g_charging_hubs_v11": {
      "rowCount": 0,
      "columns": [
        "hubId",
        "hubName",
        "socPct",
        "maxDischargeMw",
        "currentDischargeMw",
        "hubStatus",
        "busName",
        "customer",
        "vmPu"
      ],
      "sparqlRows": []
    }
  },
  "v1.1": {
    "critical_line_impact": {
      "rowCount": 5,
      "columns": [
        "lineName",
        "lineStatus",
        "loading",
        "toBusName",
        "customer",
        "loadTier",
        "vmPu",
        "energized"
      ],
      "sparqlRows": [
        {
          "lineName": "L28 (B28-B29)",
          "lineStatus": "NORMAL",
          "loading": 42.23,
          "toBusName": "B29 金融中心母线",
          "customer": "滨江金融清算中心",
          "loadTier": 1,
          "vmPu": 0.96001,
          "energized": true
        },
        {
          "lineName": "L22 (B22-B23)",
          "lineStatus": "NORMAL",
          "loading": 29.06,
          "toBusName": "B23 芯片工业园母线",
          "customer": "精密芯片制造园",
          "loadTier": 1,
          "vmPu": 1.0087,
          "energized": true
        },
        {
          "lineName": "L10 (B10-B11)",
          "lineStatus": "NORMAL",
          "loading": 25.61,
          "toBusName": "B11 轨交牵引母线",
          "customer": "轨道交通2号线牵引站",
          "loadTier": 1,
          "vmPu": 0.96474,
          "energized": true
        },
        {
          "lineName": "L07 (B07-B08)",
          "lineStatus": "NORMAL",
          "loading": 24.36,
          "toBusName": "B08 医院专线母线",
          "customer": "市第一人民医院（三甲）",
          "loadTier": 1,
          "vmPu": 0.97259,
          "energized": true
        },
        {
          "lineName": "L19 (B19-B20)",
          "lineStatus": "NORMAL",
          "loading": 6.03,
          "toBusName": "B20 智算中心母线",
          "customer": "区域智算数据中心",
          "loadTier": 1,
          "vmPu": 1.0275,
          "energized": true
        }
      ]
    },
    "tie_transfer_erp_check": {
      "rowCount": 24,
      "columns": [
        "tieName",
        "fromBusName",
        "toBusName",
        "crewName",
        "qualification",
        "etaMin",
        "partName",
        "stockQty"
      ],
      "sparqlRows": [
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-32 北环主力联络 (B20-B07)",
          "fromBusName": "B20 智算中心母线",
          "toBusName": "B07 医院前级母线",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-33 主干中段联络 (B08-B14)",
          "fromBusName": "B08 医院专线母线",
          "toBusName": "B14 软件园节点",
          "crewName": "南区配电特勤三班",
          "qualification": "配网自动化开关检修乙级",
          "etaMin": 20,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "城东带电抢修一班",
          "qualification": "10kV带电作业甲级",
          "etaMin": 12,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "stockQty": 14
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "12kV真空断路器本体",
          "stockQty": 6
        },
        {
          "tieName": "TIE-34 东区备用联络 (B11-B21)",
          "fromBusName": "B11 轨交牵引母线",
          "toBusName": "B21 北环联络母线",
          "crewName": "高新电缆应急二班",
          "qualification": "高压电缆故障定位甲级",
          "etaMin": 18,
          "partName": "智能联络开关电动操动机构",
          "stockQty": 4
        }
      ]
    },
    "voltage_risk_ranking": {
      "rowCount": 15,
      "columns": [
        "busName",
        "feederZone",
        "customer",
        "loadTier",
        "vmPu",
        "voltageStatus",
        "activeMw",
        "curtailableMw"
      ],
      "sparqlRows": [
        {
          "busName": "B17 主干末端母线",
          "feederZone": "主干馈线",
          "customer": "东区物流分拨站",
          "loadTier": 3,
          "vmPu": 0.9515,
          "voltageStatus": "NORMAL",
          "activeMw": 0.09,
          "curtailableMw": 0.05
        },
        {
          "busName": "B16 东郊箱变B",
          "feederZone": "主干馈线",
          "customer": "东郊生态公园配套",
          "loadTier": 3,
          "vmPu": 0.95209,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.03
        },
        {
          "busName": "B15 东郊箱变A",
          "feederZone": "主干馈线",
          "customer": "东郊人才公寓",
          "loadTier": 3,
          "vmPu": 0.95403,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.03
        },
        {
          "busName": "B32 南区末端母线",
          "feederZone": "南区支线",
          "customer": "南区仓储园区",
          "loadTier": 3,
          "vmPu": 0.95486,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.04
        },
        {
          "busName": "B31 新能源制造基地",
          "feederZone": "南区支线",
          "customer": "新能源装备制造厂",
          "loadTier": 3,
          "vmPu": 0.95514,
          "voltageStatus": "NORMAL",
          "activeMw": 0.21,
          "curtailableMw": 0.22
        },
        {
          "busName": "B14 软件园节点",
          "feederZone": "主干馈线",
          "customer": "高新软件产业园",
          "loadTier": 2,
          "vmPu": 0.95535,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.03
        },
        {
          "busName": "B30 商业综合体",
          "feederZone": "南区支线",
          "customer": "南区万象商业综合体",
          "loadTier": 3,
          "vmPu": 0.95601,
          "voltageStatus": "NORMAL",
          "activeMw": 0.15,
          "curtailableMw": 0.14
        },
        {
          "busName": "B13 智造孵化器",
          "feederZone": "主干馈线",
          "customer": "智能硬件孵化基地",
          "loadTier": 2,
          "vmPu": 0.9567,
          "voltageStatus": "NORMAL",
          "activeMw": 0.12,
          "curtailableMw": 0.05
        },
        {
          "busName": "B12 东城配电节点",
          "feederZone": "主干馈线",
          "customer": "东城新苑",
          "loadTier": 3,
          "vmPu": 0.95888,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.03
        },
        {
          "busName": "B29 金融中心母线",
          "feederZone": "南区支线",
          "customer": "滨江金融清算中心",
          "loadTier": 1,
          "vmPu": 0.96001,
          "voltageStatus": "NORMAL",
          "activeMw": 0.2,
          "curtailableMw": 0.0
        },
        {
          "busName": "B28 滨江联络节点",
          "feederZone": "南区支线",
          "customer": "滨江商业广场",
          "loadTier": 3,
          "vmPu": 0.96342,
          "voltageStatus": "NORMAL",
          "activeMw": 0.12,
          "curtailableMw": 0.08
        },
        {
          "busName": "B11 轨交牵引母线",
          "feederZone": "主干馈线",
          "customer": "轨道交通2号线牵引站",
          "loadTier": 1,
          "vmPu": 0.96474,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.0
        },
        {
          "busName": "B10 东湖环网节点",
          "feederZone": "主干馈线",
          "customer": "东湖文创园",
          "loadTier": 3,
          "vmPu": 0.96618,
          "voltageStatus": "NORMAL",
          "activeMw": 0.045,
          "curtailableMw": 0.02
        },
        {
          "busName": "B09 杏林住宅节点",
          "feederZone": "主干馈线",
          "customer": "杏林花园社区",
          "loadTier": 3,
          "vmPu": 0.96701,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.02
        },
        {
          "busName": "B27 南区环网柜",
          "feederZone": "南区支线",
          "customer": "南区文体中心",
          "loadTier": 3,
          "vmPu": 0.97132,
          "voltageStatus": "NORMAL",
          "activeMw": 0.06,
          "curtailableMw": 0.03
        }
      ]
    },
    "workorder_and_grid_status": {
      "rowCount": 1,
      "columns": [
        "orderId",
        "priority",
        "orderStatus",
        "lineName",
        "lineStatus",
        "loading",
        "crewName",
        "partName",
        "partQty"
      ],
      "sparqlRows": [
        {
          "orderId": "WO-BASE-001",
          "priority": "P3",
          "orderStatus": "COMPLETED",
          "lineName": "L24 (B05-B25)",
          "lineStatus": "NORMAL",
          "loading": 54.58,
          "crewName": "南区配电特勤三班",
          "partName": "10kV 240mm²冷缩电缆中间接头",
          "partQty": 0
        }
      ]
    },
    "v2g_charging_hubs_v11": {
      "rowCount": 3,
      "columns": [
        "hubId",
        "hubName",
        "socPct",
        "maxDischargeMw",
        "currentDischargeMw",
        "hubStatus",
        "busName",
        "customer",
        "vmPu"
      ],
      "sparqlRows": [
        {
          "hubId": "HUB-HOSP-01",
          "hubName": "市第一医院光储充 V2G 站",
          "socPct": 78.0,
          "maxDischargeMw": 0.4,
          "currentDischargeMw": 0.0,
          "hubStatus": "ONLINE",
          "busName": "B08 医院专线母线",
          "customer": "市第一人民医院（三甲）",
          "vmPu": 0.97259
        },
        {
          "hubId": "HUB-SOFT-02",
          "hubName": "高新软件园超充 V2G 站",
          "socPct": 64.0,
          "maxDischargeMw": 0.3,
          "currentDischargeMw": 0.0,
          "hubStatus": "ONLINE",
          "busName": "B14 软件园节点",
          "customer": "高新软件产业园",
          "vmPu": 0.95535
        },
        {
          "hubId": "HUB-SOUTH-03",
          "hubName": "南区万象低电量 V2G 站",
          "socPct": 14.0,
          "maxDischargeMw": 0.25,
          "currentDischargeMw": 0.0,
          "hubStatus": "ONLINE",
          "busName": "B30 商业综合体",
          "customer": "南区万象商业综合体",
          "vmPu": 0.95601
        }
      ]
    }
  }
};
