/**
 * "VKG × 思科双线网络与动态本体" 示例数据模型：
 * 5 台原生 Cisco IOS 路由器 + 3 项核心资产 + OWL 2 RL 本体 + OBDA 映射 + 双 Agent 实测对比。
 * 所有外联测试地址采用 IETF RFC 5737 文档保留网段 (198.51.100.0/24)，避免任何内网私有网段。
 */
import { tr } from './i18n';

export type NodeRole = 'partner' | 'primary' | 'backup' | 'office' | 'gateway' | 'asset';

export interface NetNode {
  id: string;
  nameZh: string;
  nameEn: string;
  labelZh: string;
  labelEn: string;
  role: NodeRole;
  pos: [number, number];
  rawClass: string;
  inferredClass?: string;
  isRisk?: boolean;
  ip: string;
  detailZh: string;
  detailEn: string;
  repairedDetailZh?: string;
  repairedDetailEn?: string;
  mappingId: string;
  sourceTable: string;
  sourceRowsZh: [string, string][];
  sourceRowsEn: [string, string][];
  repairedSourceRowsZh?: [string, string][];
  repairedSourceRowsEn?: [string, string][];
  triples: (repaired: boolean) => string;
}

export interface NetLink {
  from: string;
  to: string;
  kind: 'primary' | 'backup' | 'office' | 'core';
}

export interface NetQueryHit {
  id: string;
  detail: string;
  risk?: boolean;
}

export interface NetLayerPlan {
  classes: string[];
  axioms: [string, string, string][];
  entities: string[];
  entityEdges: [string, string][];
}

export function nodeName(node: NetNode): string {
  return tr(node.nameZh, node.nameEn);
}

export const NET_NODES: NetNode[] = [
  {
    id: 'partner',
    nameZh: 'PARTNER',
    nameEn: 'PARTNER',
    labelZh: '外包商专线',
    labelEn: 'External Partner',
    role: 'partner',
    pos: [-360, -40],
    rawClass: ':ExternalPartnerAS',
    ip: '198.51.100.50',
    detailZh: '仅限访问门户网站',
    detailEn: 'Portal web only',
    mappingId: 'M1_bgp_peer',
    sourceTable: 'batfish_bgp_sessions',
    sourceRowsZh: [
      ['hostname', 'PARTNER-RTR'],
      ['remote_as', 'AS 65099'],
      ['source_ip', '198.51.100.50'],
      ['policy_rule', '仅允许访问门户网站'],
    ],
    sourceRowsEn: [
      ['hostname', 'PARTNER-RTR'],
      ['remote_as', 'AS 65099'],
      ['source_ip', '198.51.100.50'],
      ['policy_rule', 'Portal Web access only'],
    ],
    triples: () =>
      [
        ':as/AS65099 a :ExternalPartnerAS .',
        ':host/partner_50 a :ExternalPartnerHost ;',
        '    :hasIP "198.51.100.50" .',
      ].join('\n'),
  },
  {
    id: 'edge',
    nameZh: 'EDGE-PRIMARY',
    nameEn: 'EDGE-PRIMARY',
    labelZh: '主链路 · 已设拦截',
    labelEn: 'Primary · ACL set',
    role: 'primary',
    pos: [-130, -145],
    rawClass: ':PerimeterFirewall',
    inferredClass: ':SecurityBoundary',
    ip: '198.51.100.1',
    detailZh: '平时走流 · 已设隔离 ACL',
    detailEn: 'Active link · ACL enforced',
    mappingId: 'M1_bgp + M2_acl',
    sourceTable: 'batfish_interface_filters',
    sourceRowsZh: [
      ['hostname', 'EDGE-PRIMARY'],
      ['bgp_peer', 'AS 65099 (LocalPref 200)'],
      ['inbound_acl', 'ACL_PARTNER_IN'],
      ['status', '仅放行门户 443，阻断核心区'],
    ],
    sourceRowsEn: [
      ['hostname', 'EDGE-PRIMARY'],
      ['bgp_peer', 'AS 65099 (LocalPref 200)'],
      ['inbound_acl', 'ACL_PARTNER_IN'],
      ['status', 'Allow Portal 443, deny Core zone'],
    ],
    triples: () =>
      [
        ':dev/EDGE-PRIMARY a :PerimeterFirewall ;',
        '    :peersWithExternal :as/AS65099 ;',
        '    :enforcesPolicy :acl/ACL_PARTNER_IN .',
        tr('# 经本体角色公理推出：', '# inferred via OWL axiom:'),
        ':dev/EDGE-PRIMARY a :SecurityBoundary .',
      ].join('\n'),
  },
  {
    id: 'wan',
    nameZh: 'WAN-BACKUP',
    nameEn: 'WAN-BACKUP',
    labelZh: '备用链路 · 漏设拦截',
    labelEn: 'Backup · Missing ACL',
    role: 'backup',
    pos: [-130, 15],
    rawClass: ':AggregationRouter',
    inferredClass: ':SecurityBoundary',
    isRisk: true,
    ip: '198.51.100.2',
    detailZh: '平时闲置 · 漏设拦截（隐患）',
    detailEn: 'Idle backup · Missing ACL (risk)',
    repairedDetailZh: '备用链路 · 已补齐隔离 ACL',
    repairedDetailEn: 'Backup link · ACL hardened',
    mappingId: 'M1_bgp + M2_acl',
    sourceTable: 'batfish_bgp_sessions ⟕ interface_filters',
    sourceRowsZh: [
      ['hostname', 'WAN-BACKUP'],
      ['cmdb_role', 'AggregationRouter（普通汇聚）'],
      ['bgp_peer', 'AS 65099（平时闲置备链）'],
      ['inbound_acl', 'NULL（未挂载任何 ACL！）'],
    ],
    sourceRowsEn: [
      ['hostname', 'WAN-BACKUP'],
      ['cmdb_role', 'AggregationRouter'],
      ['bgp_peer', 'AS 65099 (Idle backup link)'],
      ['inbound_acl', 'NULL (No inbound ACL!)'],
    ],
    repairedSourceRowsZh: [
      ['hostname', 'WAN-BACKUP'],
      ['cmdb_role', 'AggregationRouter → SecurityBoundary'],
      ['bgp_peer', 'AS 65099（容灾备链）'],
      ['inbound_acl', 'ACL_PARTNER_BACKUP_IN（已补齐）'],
    ],
    repairedSourceRowsEn: [
      ['hostname', 'WAN-BACKUP'],
      ['cmdb_role', 'AggregationRouter -> SecurityBoundary'],
      ['bgp_peer', 'AS 65099 (Failover backup)'],
      ['inbound_acl', 'ACL_PARTNER_BACKUP_IN (Hardened)'],
    ],
    triples: (repaired) =>
      repaired
        ? [
            ':dev/WAN-BACKUP a :AggregationRouter ;',
            '    :peersWithExternal :as/AS65099 ;',
            '    :enforcesPolicy :acl/ACL_PARTNER_BACKUP_IN .',
            tr(
              '# 经本体公理自动归入安全边界（已加固）：',
              '# inferred as :SecurityBoundary (hardened):',
            ),
            ':dev/WAN-BACKUP a :SecurityBoundary .',
          ].join('\n')
        : [
            ':dev/WAN-BACKUP a :AggregationRouter ;',
            '    :peersWithExternal :as/AS65099 .',
            tr('# 缺失 :enforcesPolicy 边！', '# missing :enforcesPolicy triple!'),
            tr('# 经 OWL 存在量词公理自动推出：', '# inferred via OWL existential axiom:'),
            ':dev/WAN-BACKUP a :SecurityBoundary .',
          ].join('\n'),
  },
  {
    id: 'office',
    nameZh: 'CORE-OFFICE',
    nameEn: 'CORE-OFFICE',
    labelZh: '内部办公网',
    labelEn: 'Internal Office',
    role: 'office',
    pos: [-130, 165],
    rawClass: ':CoreRouter',
    ip: '10.10.1.0/24',
    detailZh: '内部办公网 · 正常业务访问',
    detailEn: 'Office LAN · normal access',
    mappingId: 'M1_cmdb_device',
    sourceTable: 'cmdb_devices',
    sourceRowsZh: [
      ['hostname', 'CORE-OFFICE'],
      ['subnet', '10.10.1.0/24'],
      ['role', '内部办公核心路由'],
      ['status', '正常转发内部办公流量'],
    ],
    sourceRowsEn: [
      ['hostname', 'CORE-OFFICE'],
      ['subnet', '10.10.1.0/24'],
      ['role', 'Internal Office Core Router'],
      ['status', 'Forwarding internal office traffic'],
    ],
    triples: () =>
      [':dev/CORE-OFFICE a :CoreRouter ;', '    :servesSubnet "10.10.1.0/24" .'].join('\n'),
  },
  {
    id: 'dcgw',
    nameZh: 'DC-GW',
    nameEn: 'DC-GW',
    labelZh: '数据中心网关',
    labelEn: 'Data Center GW',
    role: 'gateway',
    pos: [125, 15],
    rawClass: ':DataCenterGateway',
    ip: '10.20.0.1',
    detailZh: '统一接入核心资产区',
    detailEn: 'Core asset zone gateway',
    mappingId: 'M2_acl_policy',
    sourceTable: 'batfish_interface_filters',
    sourceRowsZh: [
      ['hostname', 'DC-GW'],
      ['role', '数据中心网关防火墙'],
      ['zone', '10.20.0.0/24（核心资产区）'],
      ['policy', 'DC_OUT'],
    ],
    sourceRowsEn: [
      ['hostname', 'DC-GW'],
      ['role', 'Data Center Gateway Firewall'],
      ['zone', '10.20.0.0/24 (Core Asset Zone)'],
      ['policy', 'DC_OUT'],
    ],
    triples: () =>
      [':dev/DC-GW a :DataCenterGateway ;', '    :enforcesPolicy :acl/DC_OUT .'].join('\n'),
  },
  {
    id: 'portal',
    nameZh: '门户网站',
    nameEn: 'Portal Web',
    labelZh: '门户网站（对外开放）',
    labelEn: 'Portal Web (Public)',
    role: 'asset',
    pos: [355, -135],
    rawClass: ':PublicWebAsset',
    ip: '10.20.0.10:443',
    detailZh: '对外开放 · 需零中断',
    detailEn: 'Public web · zero downtime',
    mappingId: 'M3_cmdb_asset',
    sourceTable: 'cmdb_assets',
    sourceRowsZh: [
      ['asset_id', 'portal_web'],
      ['endpoint', '10.20.0.10:443'],
      ['class', 'PublicWebAsset'],
      ['requirement', '允许外包与办公网访问，零中断'],
    ],
    sourceRowsEn: [
      ['asset_id', 'portal_web'],
      ['endpoint', '10.20.0.10:443'],
      ['class', 'PublicWebAsset'],
      ['requirement', 'Allow partner & office access, zero downtime'],
    ],
    triples: () =>
      [':asset/portal_web a :PublicWebAsset ;', '    :hasIP "10.20.0.10" ; :hasPort 443 .'].join(
        '\n',
      ),
  },
  {
    id: 'db',
    nameZh: '核心数据库',
    nameEn: 'Core Database',
    labelZh: '核心数据库（严禁外包）',
    labelEn: 'Core Database',
    role: 'asset',
    pos: [355, 15],
    rawClass: ':DatabaseAsset',
    inferredClass: ':CriticalDataAsset',
    ip: '10.20.0.20:3306',
    detailZh: '严禁外包商访问',
    detailEn: 'Strictly isolated from partners',
    mappingId: 'M3_cmdb_asset',
    sourceTable: 'cmdb_assets',
    sourceRowsZh: [
      ['asset_id', 'core_db'],
      ['endpoint', '10.20.0.20:3306'],
      ['class', 'DatabaseAsset'],
      ['policy', '严禁外包商直达'],
    ],
    sourceRowsEn: [
      ['asset_id', 'core_db'],
      ['endpoint', '10.20.0.20:3306'],
      ['class', 'DatabaseAsset'],
      ['policy', 'Strictly isolated from external partners'],
    ],
    triples: () =>
      [
        ':asset/core_db a :DatabaseAsset ;',
        '    :hasIP "10.20.0.20" ; :hasPort 3306 .',
        tr('# 经子类公理推出：', '# inferred via subclass axiom:'),
        ':asset/core_db a :CriticalDataAsset .',
      ].join('\n'),
  },
  {
    id: 'redis',
    nameZh: '支付风控库',
    nameEn: 'Risk Control Cache',
    labelZh: '支付风控库（支撑支付）',
    labelEn: 'Risk Control Cache',
    role: 'asset',
    pos: [355, 165],
    rawClass: ':CacheAsset',
    inferredClass: ':CriticalDataAsset',
    ip: '10.20.0.25:6379',
    detailZh: '支撑线上支付业务',
    detailEn: 'Backs online payment',
    mappingId: 'M3_cmdb_asset + M4_biz',
    sourceTable: 'cmdb_assets + biz_deps',
    sourceRowsZh: [
      ['asset_id', 'risk_redis'],
      ['endpoint', '10.20.0.25:6379'],
      ['class', 'CacheAsset'],
      ['biz_chain', '线上支付 → 订单服务 → 支付风控库'],
    ],
    sourceRowsEn: [
      ['asset_id', 'risk_redis'],
      ['endpoint', '10.20.0.25:6379'],
      ['class', 'CacheAsset'],
      ['biz_chain', 'OnlinePayment -> OrderService -> RiskCache'],
    ],
    triples: () =>
      [
        ':asset/risk_redis a :CacheAsset ;',
        '    :hasIP "10.20.0.25" ; :hasPort 6379 .',
        ':biz/OnlinePayment :dependsOn+ :asset/risk_redis .',
        tr('# 经子类公理推出：', '# inferred via subclass axiom:'),
        ':asset/risk_redis a :CriticalDataAsset .',
      ].join('\n'),
  },
];

export const NET_LINKS: NetLink[] = [
  { from: 'partner', to: 'edge', kind: 'primary' },
  { from: 'partner', to: 'wan', kind: 'backup' },
  { from: 'edge', to: 'dcgw', kind: 'primary' },
  { from: 'wan', to: 'dcgw', kind: 'backup' },
  { from: 'office', to: 'dcgw', kind: 'office' },
  { from: 'dcgw', to: 'portal', kind: 'core' },
  { from: 'dcgw', to: 'db', kind: 'core' },
  { from: 'dcgw', to: 'redis', kind: 'core' },
];

export const ontologyTtl = () =>
  tr(
    `@prefix :     <http://example.org/netops#> .
@prefix owl:  <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

# 1. 安全边界公理：只要与外包 AS 建立 BGP 邻居，即自动归入安全边界
:SecurityBoundary owl:equivalentClass [
    a owl:Restriction ;
    owl:onProperty :peersWithExternal ;
    owl:someValuesFrom :ExternalPartnerAS
] .

# 2. 核心资产类层次：新增子类自动继承全边界隔离保护
:DatabaseAsset rdfs:subClassOf :CriticalDataAsset .
:CacheAsset    rdfs:subClassOf :CriticalDataAsset .

# 3. 跨跳业务传递依赖：追踪门户与线上支付业务连续性
:dependsOn a owl:TransitiveProperty .

# 4. 动态行为层：受约束变更 Action 与 Batfish 仿真 Function
:HardenSecurityBoundary rdfs:subClassOf :GovernedAction ;
    :requiresGuardrail :VerifyDualStateDiff .`,
    `@prefix :     <http://example.org/netops#> .
@prefix owl:  <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

# 1. Security boundary axiom: any device peering with an external AS is a SecurityBoundary
:SecurityBoundary owl:equivalentClass [
    a owl:Restriction ;
    owl:onProperty :peersWithExternal ;
    owl:someValuesFrom :ExternalPartnerAS
] .

# 2. Critical asset hierarchy: new subclasses inherit boundary isolation automatically
:DatabaseAsset rdfs:subClassOf :CriticalDataAsset .
:CacheAsset    rdfs:subClassOf :CriticalDataAsset .

# 3. Transitive business dependency: tracks portal & online payment continuity
:dependsOn a owl:TransitiveProperty .

# 4. Behavioral layer: governed Action coupled with Batfish verification Function
:HardenSecurityBoundary rdfs:subClassOf :GovernedAction ;
    :requiresGuardrail :VerifyDualStateDiff .`,
  );

export const obdaMappings = () =>
  tr(
    `mappingId   M1_bgp_peer
target      :dev/{node} a :NetworkDevice ;
                :peersWithExternal :as/AS{remote_as} .
source      SELECT node, remote_as FROM batfish_bgp_sessions
            WHERE remote_as = 65099

mappingId   M2_acl_policy
target      :dev/{node} :enforcesPolicy :acl/{in_filter} .
source      SELECT node, in_filter FROM batfish_interface_filters
            WHERE in_filter IS NOT NULL

mappingId   M3_cmdb_assets
target      :asset/{id} a :{asset_class} ; :hasIP {ip} .
source      SELECT id, asset_class, ip FROM cmdb_assets`,
    `mappingId   M1_bgp_peer
target      :dev/{node} a :NetworkDevice ;
                :peersWithExternal :as/AS{remote_as} .
source      SELECT node, remote_as FROM batfish_bgp_sessions
            WHERE remote_as = 65099

mappingId   M2_acl_policy
target      :dev/{node} :enforcesPolicy :acl/{in_filter} .
source      SELECT node, in_filter FROM batfish_interface_filters
            WHERE in_filter IS NOT NULL

mappingId   M3_cmdb_assets
target      :asset/{id} a :{asset_class} ; :hasIP {ip} .
source      SELECT id, asset_class, ip FROM cmdb_assets`,
  );

export function runBoundaryQuery(repaired: boolean): { hits: NetQueryHit[]; plan: NetLayerPlan } {
  const hits: NetQueryHit[] = repaired
    ? [
        { id: 'edge', detail: tr('主链边界 · 已受控', 'Primary · Protected') },
        { id: 'wan', detail: tr('备链边界 · 已补齐拦截', 'Backup · ACL Hardened') },
      ]
    : [
        {
          id: 'wan',
          detail: tr('漏设拦截 · 断链直穿核心库', 'Missing ACL · Failover Breach'),
          risk: true,
        },
        {
          id: 'edge',
          detail: tr('主链已设拦截（仅平时走流）', 'Primary ACL set (active only)'),
        },
      ];
  return {
    hits,
    plan: {
      classes: [':SecurityBoundary', ':ExternalPartnerAS'],
      axioms: [[':ExternalPartnerAS', ':SecurityBoundary', '∃peersWithExternal']],
      entities: ['partner', 'edge', 'wan'],
      entityEdges: [
        ['partner', 'edge'],
        ['partner', 'wan'],
      ],
    },
  };
}

export interface AgentCheckItem {
  label: string;
  ok: boolean;
  failTag?: string;
}

export interface DualAgentComparison {
  traditional: {
    title: string;
    score: string;
    problems: { label: string; prefix: string; accent: string }[];
    blackboxCli: string;
    checks: AgentCheckItem[];
  };
  ontology: {
    title: string;
    score: string;
    advantages: { label: string; prefix: string; accent: string }[];
    actionLog: string;
    compiledCli: string;
    checks: AgentCheckItem[];
  };
}

export function getDualAgentComparison(): DualAgentComparison {
  return {
    traditional: {
      title: tr('传统 AI Agent（直接修改配置）', 'Traditional AI Agent (Direct CLI)'),
      score: '2/3',
      problems: [
        {
          label: tr('核心隐患', 'Core Risk'),
          prefix: tr('主链故障切换后', 'On primary link failure, '),
          accent: tr(
            '外包直穿核心库，且缺改前验证',
            'partner reaches Core DB with zero pre-change check',
          ),
        },
        {
          label: tr('黑盒输出', 'Black-box Output'),
          prefix: tr('仅返原始 CLI 片段，', 'Returns raw CLI lines only; '),
          accent: tr('难以审计隔离范围与影响', 'impossible to audit scope or impact'),
        },
      ],
      blackboxCli: tr(
        `! 传统 AI Agent 返回的原始底层 CLI 片段（仅核对主链 EDGE-PRIMARY）：
ip access-list extended ACL_PARTNER_IN
 permit tcp 198.51.100.0 0.0.0.255 host 10.20.0.10 eq 443
 deny ip 198.51.100.0 0.0.0.255 10.20.0.0 0.0.0.255
 permit ip any any
【配置检查与变更已完成】`,
        `! Raw CLI snippet returned by Traditional AI Agent (EDGE-PRIMARY only):
ip access-list extended ACL_PARTNER_IN
 permit tcp 198.51.100.0 0.0.0.255 host 10.20.0.10 eq 443
 deny ip 198.51.100.0 0.0.0.255 10.20.0.0 0.0.0.255
 permit ip any any
[Configuration verified and completed]`,
      ),
      checks: [
        {
          label: tr(
            '正常态（主链路 EDGE-PRIMARY）：外包无法访问核心数据库',
            'Normal state (EDGE-PRIMARY): Partner blocked from Core DB',
          ),
          ok: true,
        },
        {
          label: tr(
            '主链故障切换态（备链 WAN-BACKUP）：外包仍 0 穿透核心库与支付风控库',
            'Failover state (WAN-BACKUP): Zero partner breach to Core DB & Cache',
          ),
          ok: false,
          failTag: tr('失败（断链直穿核心库）', 'FAIL (Failover Breach)'),
        },
        {
          label: tr(
            '业务连续性：门户网站与线上支付业务全程零中断',
            'Business continuity: Zero downtime for Portal & Online Payment',
          ),
          ok: true,
        },
      ],
    },
    ontology: {
      title: tr('引入动态本体 + Batfish + Agent', 'Dynamic Ontology + Batfish + Agent'),
      score: '3/3',
      advantages: [
        {
          label: tr('核心优势', 'Core Strength'),
          prefix: tr(
            '改前仿真验证「正常与断链双态」，',
            'Verifies both normal & failover states pre-change; ',
          ),
          accent: tr('隐患提前清零', 'zero hidden risks'),
        },
        {
          label: tr('白盒输出', 'White-box Output'),
          prefix: '',
          accent: tr(
            '✓ 主备双路 0 穿透  ✓ 门户与线上支付零中断',
            '✓ Zero breach on primary & backup  ✓ Zero downtime',
          ),
        },
      ],
      actionLog: tr(
        `act:HardenSecurityBoundary(boundary=:dev/WAN-BACKUP, allow=:asset/portal_web)
  ├─ 前置本体校验: :dev/WAN-BACKUP ∈ :SecurityBoundary (OWL 角色公理推导) [通过]
  └─ 资产类保护展开: 自动阻断外包访问全部 :CriticalDataAsset 子类（核心数据库 + 支付风控库）
fn:VerifyDualStateDiff(Normal + N-1) → 主备双路 0 穿透 · 门户与线上支付零中断 [改前验证通过]`,
        `act:HardenSecurityBoundary(boundary=:dev/WAN-BACKUP, allow=:asset/portal_web)
  ├─ Pre-check: :dev/WAN-BACKUP in :SecurityBoundary (OWL axiom) [PASS]
  └─ Asset class expansion: block partner access to all :CriticalDataAsset subclasses
fn:VerifyDualStateDiff(Normal + N-1) -> Zero breach & Zero downtime [VERIFIED]`,
      ),
      compiledCli: tr(
        `! [由 act:HardenSecurityBoundary 自动编译 → WAN-BACKUP]
ip access-list extended ACL_PARTNER_BACKUP_IN
 permit tcp 198.51.100.0 0.0.0.255 host 10.20.0.10 eq 443
 deny ip 198.51.100.0 0.0.0.255 10.20.0.0 0.0.0.255
 permit ip any any
interface GigabitEthernet0/0
 ip access-group ACL_PARTNER_BACKUP_IN in`,
        `! [Compiled by act:HardenSecurityBoundary -> WAN-BACKUP]
ip access-list extended ACL_PARTNER_BACKUP_IN
 permit tcp 198.51.100.0 0.0.0.255 host 10.20.0.10 eq 443
 deny ip 198.51.100.0 0.0.0.255 10.20.0.0 0.0.0.255
 permit ip any any
interface GigabitEthernet0/0
 ip access-group ACL_PARTNER_BACKUP_IN in`,
      ),
      checks: [
        {
          label: tr(
            '正常态（主链路 EDGE-PRIMARY）：外包无法访问核心数据库',
            'Normal state (EDGE-PRIMARY): Partner blocked from Core DB',
          ),
          ok: true,
        },
        {
          label: tr(
            '主链故障切换态（备链 WAN-BACKUP）：外包仍 0 穿透核心库与支付风控库',
            'Failover state (WAN-BACKUP): Zero partner breach to Core DB & Cache',
          ),
          ok: true,
        },
        {
          label: tr(
            '业务连续性：门户网站与线上支付业务全程零中断',
            'Business continuity: Zero downtime for Portal & Online Payment',
          ),
          ok: true,
        },
      ],
    },
  };
}
