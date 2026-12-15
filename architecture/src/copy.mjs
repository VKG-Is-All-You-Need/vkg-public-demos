export const DIAGRAM_WIDTH = 1600;
export const DIAGRAM_HEIGHT = 900;

export const ART_SLOTS = [
  { id: 'ontology', maxWidth: 600, bg: '#F3FAF2' },
  { id: 'hitl', maxWidth: 520, bg: '#FFFFFF' },
];

export const FORBIDDEN_ARCH_PATTERNS = [
  /双路/,
  /Dual-Path/i,
  /五环/,
  /护栏/,
  /Guardrail/i,
  /智慧城市/,
  /参数化\s*SQL/i,
  /[①②③④⑤]/,
];

export const ARCH_COPY = {
  zh: {
    lang: 'zh-CN',
    title: '基于虚拟知识图谱的动态本体系统',
    stdStack: ['W3C OWL 2 QL', 'R2RML', 'Ontop', 'W3C SHACL', 'W3C PROV-O'],
    zones: {
      vkg: { title: '数据源与虚拟访问', sub: 'OBDA / VKG' },
      dyn: { title: '动态本体层', sub: 'Dynamic Ontology' },
      app: { title: '智能体、交互与溯源', sub: 'Agent & Execution' },
    },
    cards: {
      access: {
        title: '虚拟访问（Ontop VKG）',
        chips: ['OWL 2 QL', 'R2RML 映射'],
        formula: 'SPARQL → SQL 查询改写',
      },
      sources: {
        title: '多源异构数据库',
        items: [
          { label: '关系数据', tag: 'Relational' },
          { label: '时序数据', tag: 'Time Series' },
          { label: '空间数据 (PostGIS)', tag: 'Spatial' },
        ],
        engine: 'PostgreSQL / PGlite',
      },
      objects: {
        title: '语义视图：对象 · 关系 · 时序',
        items: [
          { label: '对象类型', tag: 'Objects' },
          { label: '语义关系', tag: 'Links' },
          { label: '时间序列', tag: 'Time Series' },
        ],
      },
      functions: {
        title: '计算函数',
        badge: 'Functions',
        chipRows: [['查询聚合', '状态推演'], ['外部仿真求解']],
      },
      guard: {
        titleLines: ['受控动作与校验'],
        badge: 'Actions',
        key: 'W3C SHACL 约束校验',
        blockBtn: '✕ 违规回滚',
        passBtn: '✓ 校验通过',
      },
      evolve: {
        title: '本体与模式演化',
        v10: 'v1.0',
        v11: 'v1.1',
        chips: ['新增表与 R2RML 映射', '扩展本体类与约束', 'SHACL 自检'],
      },
      agent: {
        title: '智能体与应用',
        badge: 'AI Agent',
        chips: ['SPARQL 查询', '函数调用', '动作提案'],
      },
      execute: {
        title: '人机协同与确认',
        bullets: ['▸ 三维与图谱视图', '▸ Agent 提案与人工确认', '▸ ACID 事务提交'],
      },
      audit: {
        title: '执行记录与溯源',
        chips: ['W3C PROV-O', 'SHACL 验证报告', '事务日志'],
      },
    },
    edges: {
      sqlDown: 'SQL 下推',
      sqlUp: '查询结果',
      virtual: ['SPARQL', '⇄ 视图'],
      read: '读取对象',
      actObj: '作用于对象',
      eval: '推演结果',
      evoUp: '扩展类与约束',
      evoLeft: ['新增表与', 'R2RML 映射'],
      tool: ['请求', '⇄ 视图'],
      pass: '校验通过',
      feedback: 'ACID 事务提交写回数据源与 PROV-O 记录',
    },
  },
  en: {
    lang: 'en',
    title: 'Dynamic Ontology System over Virtual Knowledge Graphs',
    stdStack: ['W3C OWL 2 QL', 'R2RML', 'Ontop', 'W3C SHACL', 'W3C PROV-O'],
    zones: {
      vkg: { title: 'Data Sources & Virtual Access', sub: 'OBDA / VKG' },
      dyn: { title: 'Dynamic Ontology Layer', sub: 'Dynamic Ontology' },
      app: { title: 'AI Agent, Interaction & Provenance', sub: 'Agent & Execution' },
    },
    cards: {
      access: {
        title: 'Virtual Access (Ontop VKG)',
        chips: ['OWL 2 QL', 'R2RML Mappings'],
        formula: 'SPARQL → SQL Query Rewriting',
      },
      sources: {
        title: 'Heterogeneous Databases',
        items: [
          { label: 'Relational Data', tag: 'Relational' },
          { label: 'Time-Series Data', tag: 'Time Series' },
          { label: 'Spatial Data (PostGIS)', tag: 'Spatial' },
        ],
        engine: 'PostgreSQL / PGlite',
      },
      objects: {
        title: 'Semantic View: Objects · Links · Time Series',
        items: [
          { label: 'Object Types', tag: 'Objects' },
          { label: 'Semantic Links', tag: 'Links' },
          { label: 'Time Series', tag: 'Metrics' },
        ],
      },
      functions: {
        title: 'Functions',
        badge: 'Compute',
        chipRows: [['Query Aggregation'], ['State Projection'], ['External Simulators']],
      },
      guard: {
        titleLines: ['Controlled Actions', '& Validation'],
        badge: 'Actions',
        key: 'W3C SHACL Validation',
        blockBtn: '✕ Rollback',
        passBtn: '✓ Validated',
      },
      evolve: {
        title: 'Ontology & Schema Evolution',
        v10: 'v1.0',
        v11: 'v1.1',
        chips: ['Add Tables & R2RML', 'Extend Classes & Shapes', 'SHACL Self-Check'],
      },
      agent: {
        title: 'Agent & Applications',
        badge: 'AI Agent',
        chips: ['SPARQL Query', 'Function Call', 'Action Proposal'],
      },
      execute: {
        title: 'Human-Agent Confirmation',
        bullets: ['▸ 3D & Graph Views', '▸ Agent Proposal & Review', '▸ ACID Commit'],
      },
      audit: {
        title: 'Execution Records & Provenance',
        chips: ['W3C PROV-O', 'SHACL Report', 'Transaction Log'],
      },
    },
    edges: {
      sqlDown: 'SQL Pushdown',
      sqlUp: 'Query Results',
      virtual: ['SPARQL', '⇄ View'],
      read: 'Read Objects',
      actObj: 'Act on Objects',
      eval: 'Projection',
      evoUp: 'Extend Classes & Shapes',
      evoLeft: ['Add Tables &', 'R2RML'],
      tool: ['Request', '⇄ View'],
      pass: 'Validated',
      feedback: 'ACID Transaction Commit to Data Sources & PROV-O Log',
    },
  },
};
