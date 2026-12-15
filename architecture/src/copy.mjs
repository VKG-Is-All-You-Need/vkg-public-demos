export const DIAGRAM_WIDTH = 1600;
export const DIAGRAM_HEIGHT = 1320;

export const ART_SLOTS = [
  { id: 'grid', maxWidth: 600, bg: '#F1F4F9' },
  { id: 'netops', maxWidth: 600, bg: '#F0F3F8' },
  { id: 'water', maxWidth: 600, bg: '#F8F4E8' },
  { id: 'factory', maxWidth: 600, bg: '#F2F5FA' },
  { id: 'city', maxWidth: 600, bg: '#F1F8F1' },
  { id: 'ontology', maxWidth: 520, bg: '#F3FAF2' },
  { id: 'hitl', maxWidth: 520, bg: '#FFFFFF' },
];

export const ARCH_COPY = {
  zh: {
    lang: 'zh-CN',
    title: '基于虚拟知识图谱的动态本体系统',
    titleSize: 45,
    titleLetterSpacing: -0.9,
    subtitle: '通过虚拟语义访问组织异构数据，在统一对象之上叠加时序、计算、约束、受控动作与在线演化',
    subtitleSize: 19.5,
    headerTag: '统一架构 · 五大领域演示',
    flywheelRings: [
      { num: '1', label: '感知 Sense', tone: 'blue' },
      { num: '2', label: '推理 Reason', tone: 'green' },
      { num: '3', label: '护栏 Guard', tone: 'red' },
      { num: '4', label: '执行 Act', tone: 'green' },
      { num: '5', label: '演化 Evolve', tone: 'amber' },
    ],
    flywheelScope: '工业四场景运行飞轮 · 城市沿同一闭环扩展',
    zones: {
      vkg: { title: '多源数据与 VKG 层', pill: '① 感知' },
      dyn: { title: '动态本体核心层', pill: '② 推理 · ③ 护栏 · ⑤ 演化' },
      app: { title: '受控执行与交互层', pill: '④ 执行' },
    },
    cards: {
      sources: {
        title: '多源异构数据（原地留存）',
        bodyLines: [
          '无需预先物化为三元组，直接运行在多',
          'Schema 关系与空间库之上：',
        ],
        chips: [
          { label: '业务与资产台账', sub: '多 Schema', icon: 'table' },
          { label: '时序与遥测流', sub: '动态观测', icon: 'wave' },
          { label: '空间与管网拓扑', sub: 'PostGIS', icon: 'pin' },
        ],
      },
      access: {
        title: '双路虚拟语义访问',
        paths: [
          {
            name: 'Ontop 预编译（工业 4 场景）',
            desc: 'OWL / R2RML 映射 · 查询改写',
            city: false,
          },
          {
            name: '参数化 SQL（智慧城市）',
            desc: 'PGlite 直查多源表与时序窗',
            city: true,
          },
        ],
      },
      objects: {
        title: '业务对象、关系与时序（Objects · Links · Time）',
        badge: '已认证语义 v1.0',
        bodyLines: [
          '将多源数据统一为领域对象、跨系统语义关系',
          '与时间序列状态，为计算函数、受控动作与三',
          '维交互提供一致世界模型。',
        ],
        artAlt: '动态本体语义图与时序曲线插画',
      },
      functions: {
        title: '计算函数',
        badge: '② 推理',
        bodyLines: [
          '绑定在对象上的确定性求解：AC 潮',
          '流、EPANET 水力、级联影响与绕行',
          '测算。',
        ],
      },
      guard: {
        title: '动作提案与护栏',
        badge: '③ 护栏',
        bodyLines: [
          [
            { text: '先在候选态执行 ' },
            { text: 'SHACL 约束校验', bold: true },
            { text: '，' },
          ],
          [{ text: '再决定是否放行：' }],
        ],
        rejectLabel: '拒绝并记录',
        passLabel: '合规放行',
      },
      evolve: {
        title: '在线本体演化（v1.0 → v1.1）',
        badge: '⑤ 演化',
        bodyLines: [
          '在线扩展新对象类、映射、函数与约束规则，经',
          '护栏自检后热切换版本，历史数据与审计连续保',
          '留。',
        ],
        v10Label: 'v1.0 核心',
        v11Title: 'v1.1 热扩展',
        v11Sub: '新类 · 规则 · 能力',
      },
      agent: {
        title: '统一工具注册表与交互',
        bodyLines: [
          '面向人机操作与受控 Agent 暴露查询、测',
          '算与提案能力，禁止绕过本体直改底座。',
        ],
        tags: ['City 扩展：受控 Agent', 'LLM Wiki 活百科'],
      },
      execute: {
        title: '三维孪生与人工审批',
        bodyLines: [
          '三维孪生直观呈现影响范围，经人工确认',
          '后原子写回底座并同步刷新视图。',
        ],
        artAlt: '人机与 Agent 协同审批三维孪生插画',
      },
      audit: {
        title: '执行记录与白盒溯源',
        bodyLines: [
          '完整留存查询依据、校验结论与 PROV-O',
          '溯源记录（涵盖放行与被拦截提案）。',
        ],
      },
    },
    edges: {
      virtual: '虚拟访问',
      read: '读取对象',
      actObj: '作用于对象',
      eval: '提案',
      tool: '工具调用',
      pass: '合规放行',
      evo: '扩展语义与规则',
      feedback: '闭环写回：更新底座状态与审计，触发下一轮感知',
    },
    demosSection: {
      title: '五大领域演示统一落地（共性抽象 + 领域实现分支）',
      legend: [
        { label: '数据与虚拟语义层', tone: 'blue' },
        { label: '已认证本体与执行', tone: 'green' },
        { label: '在线演化 (v1.0→v1.1)', tone: 'amber' },
        { label: '护栏校验与拒绝', tone: 'red' },
      ],
      cards: [
        {
          id: 'grid',
          name: '智能配电网',
          badge: 'Ontop',
          line1: { key: '标准：', val: 'IEC CIM · IEEE 33-Bus' },
          line2: { key: '求解：', val: 'AC 潮流 · SHACL 护栏' },
          evo: 'v1.1 演化：V2G 光储充',
          city: false,
        },
        {
          id: 'netops',
          name: '智算网络',
          badge: 'Ontop',
          line1: { key: '标准：', val: 'NORIA-O · OTel' },
          line2: { key: '求解：', val: '告警根因 · 变更护栏' },
          evo: 'v1.1 演化：RDMA 切片',
          city: false,
        },
        {
          id: 'water',
          name: '城市供水',
          badge: 'Ontop',
          line1: { key: '标准：', val: 'GeoSPARQL · SAREF4WATR' },
          line2: { key: '求解：', val: 'PostGIS · EPANET' },
          evo: 'v1.1 演化：内涝点',
          city: false,
        },
        {
          id: 'factory',
          name: '智能工厂',
          badge: 'Ontop',
          line1: { key: '标准：', val: 'AAS v3 · SOSA · Brick' },
          line2: { key: '求解：', val: '设备健康 · 排产护栏' },
          evo: 'v1.1 演化：能源碳表',
          city: false,
        },
        {
          id: 'city',
          name: '智慧城市',
          badge: '参数化 SQL',
          line1: { key: '标准：', val: 'OWL-Time · GeoSPARQL · SOSA' },
          line2: { key: '扩展：', val: 'LLM Wiki · 受控 Agent' },
          evo: 'v1.1 演化：内涝水位计',
          city: true,
        },
      ],
    },
  },
  en: {
    lang: 'en',
    title: 'Dynamic Ontology System Based on Virtual Knowledge Graphs',
    titleSize: 34,
    titleLetterSpacing: -0.5,
    subtitle: 'Organizing heterogeneous data via virtual semantic access, layering time-series, solvers, guardrails & live evolution',
    subtitleSize: 16,
    headerTag: 'Unified Architecture · 5 Domain Demos',
    flywheelRings: [
      { num: '1', label: 'Sense', tone: 'blue' },
      { num: '2', label: 'Reason', tone: 'green' },
      { num: '3', label: 'Guard', tone: 'red' },
      { num: '4', label: 'Act', tone: 'green' },
      { num: '5', label: 'Evolve', tone: 'amber' },
    ],
    flywheelScope: '4 Industrial Scenarios Flywheel · Smart City Extends the Same Closed Loop',
    zones: {
      vkg: { title: 'Multi-Source & VKG', pill: '1 Sense' },
      dyn: { title: 'Dynamic Ontology Core', pill: '2 Reason · 3 Guard · 5 Evolve' },
      app: { title: 'Governed Execution & UI', pill: '4 Act' },
    },
    cards: {
      sources: {
        title: 'Heterogeneous Data (In-Place)',
        bodyLines: [
          'No upfront RDF triple materialization;',
          'runs over multi-schema & spatial DBs:',
        ],
        chips: [
          { label: 'Assets & Ledgers', sub: 'Multi-Schema', icon: 'table' },
          { label: 'Time-Series', sub: 'Live Telemetry', icon: 'wave' },
          { label: 'Spatial & Pipe Grid', sub: 'PostGIS', icon: 'pin' },
        ],
      },
      access: {
        title: 'Dual Virtual Semantic Access',
        paths: [
          {
            name: 'Precompiled Ontop (4 Industrial)',
            desc: 'OWL / R2RML mappings · SQL rewrite',
            city: false,
          },
          {
            name: 'Parameterized SQL (Smart City)',
            desc: 'Direct PGlite multi-table & time queries',
            city: true,
          },
        ],
      },
      objects: {
        title: 'Domain Objects, Links & Time-Series',
        badge: 'Certified v1.0',
        bodyLines: [
          'Unifies multi-source tables into domain',
          'objects, cross-system semantic links &',
          'time-series for solvers, actions & 3D twins.',
        ],
        artAlt: 'Dynamic ontology semantic graph and time-series illustration',
      },
      functions: {
        title: 'Compute Functions',
        badge: '2 Reason',
        bodyLines: [
          'Deterministic solvers bound to',
          'objects: AC power flow, EPANET',
          'hydraulics, cascade & detour.',
        ],
      },
      guard: {
        title: 'Actions & Guardrails',
        badge: '3 Guard',
        bodyLines: [
          [
            { text: 'Validate candidate state with ' },
            { text: 'SHACL', bold: true },
          ],
          [
            { text: 'constraints', bold: true },
            { text: ' before execution:' },
          ],
        ],
        rejectLabel: 'Reject & Log',
        passLabel: 'Pass Gate',
      },
      evolve: {
        title: 'Online Ontology Evolution (v1.0 → v1.1)',
        badge: '5 Evolve',
        bodyLines: [
          'Hot-extend new object classes, mappings, solvers',
          '& rules—self-checked by guardrails with full',
          'history & audit continuity.',
        ],
        v10Label: 'v1.0 Core',
        v11Title: 'v1.1 Hot-Add',
        v11Sub: 'Classes · Rules · Tools',
      },
      agent: {
        title: 'Unified Tool Registry & UX',
        bodyLines: [
          'Exposes query, solve & propose tools to',
          'UI & governed agents; no core bypass.',
        ],
        tags: ['City: Governed Agent', 'LLM Wiki'],
      },
      execute: {
        title: '3D Twin & Human Approval',
        bodyLines: [
          '3D twin previews impact radius; human',
          'sign-off commits atomically & syncs views.',
        ],
        artAlt: 'Human-in-the-loop agent and 3D digital twin approval illustration',
      },
      audit: {
        title: 'Audit Trail & Provenance',
        bodyLines: [
          'Logs query evidence, SHACL verdicts &',
          'PROV-O lineage (passed & blocked).',
        ],
      },
    },
    edges: {
      virtual: 'Virtual Access',
      read: 'Read Objects',
      actObj: 'Act on Objects',
      eval: 'Propose',
      tool: 'Tool Call',
      pass: 'Approved',
      evo: 'Extend Semantics & Rules',
      feedback: 'Closed-Loop Writeback: Commit State & Audit, Triggering Next Sense Cycle',
    },
    demosSection: {
      title: '5 Domain Demos on One Architecture (Shared Core + Domain Branches)',
      legend: [
        { label: 'Data & VKG', tone: 'blue' },
        { label: 'Certified Core & Act', tone: 'green' },
        { label: 'Evolution (v1.0→v1.1)', tone: 'amber' },
        { label: 'Guardrail Gate', tone: 'red' },
      ],
      cards: [
        {
          id: 'grid',
          name: 'Smart Grid',
          badge: 'Ontop',
          line1: { key: 'Std: ', val: 'IEC CIM · IEEE 33-Bus' },
          line2: { key: 'Solve: ', val: 'AC Flow · SHACL Gate' },
          evo: 'v1.1: V2G Solar-Storage',
          city: false,
        },
        {
          id: 'netops',
          name: 'AI Fabric NetOps',
          badge: 'Ontop',
          line1: { key: 'Std: ', val: 'NORIA-O · OTel' },
          line2: { key: 'Solve: ', val: 'RCA · Change Guard' },
          evo: 'v1.1: RDMA GPU Slice',
          city: false,
        },
        {
          id: 'water',
          name: 'Urban Water',
          badge: 'Ontop',
          line1: { key: 'Std: ', val: 'GeoSPARQL · SAREF4WATR' },
          line2: { key: 'Solve: ', val: 'PostGIS · EPANET' },
          evo: 'v1.1: Flood Drain',
          city: false,
        },
        {
          id: 'factory',
          name: 'Smart Factory',
          badge: 'Ontop',
          line1: { key: 'Std: ', val: 'AAS v3 · SOSA · Brick' },
          line2: { key: 'Solve: ', val: 'RUL · Dispatch Gate' },
          evo: 'v1.1: Carbon Meter',
          city: false,
        },
        {
          id: 'city',
          name: 'Smart City',
          badge: 'Param SQL',
          line1: { key: 'Std: ', val: 'OWL-Time · GeoSPARQL · SOSA' },
          line2: { key: 'Ext: ', val: 'LLM Wiki · Governed Agent' },
          evo: 'v1.1: Flood Gauge',
          city: true,
        },
      ],
    },
  },
};
