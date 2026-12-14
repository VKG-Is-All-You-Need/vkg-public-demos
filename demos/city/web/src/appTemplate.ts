import type { Lang } from './i18n';
import { escapeHtml } from 'vkg-3d-layers';
import { renderIcon, renderWeatherIcon } from './city/icons';
import { HERO_WIKI_SHORTCUTS } from './engine/cityWiki';
import { CITY_PLAYBOOKS } from './engine/playbooks';
import { CITY_SEMANTIC_BUNDLES } from './engine/semanticBundles';
import { dayMarkers } from './lib/city/calendar';
import { CITY_MAPPING, CITY_ONTOLOGY, cityQueries, queryGroups } from './lib/city/queries';
import { ALL_SOURCES, SOURCES } from './lib/city/sources';
import { DAY_END, DAY_START, DAYS, dayOf, formatTime, hours, timeOfDay } from './lib/city/time';
import { DAY_WEATHER, observationAt } from './lib/city/weather';
import { term } from './lib/geo/names';
import { highlight } from './lib/highlight';

const percent = (seconds: number) => ((seconds - DAY_START) / (DAY_END - DAY_START)) * 100;

export function renderCityPage(lang: Lang): string {
  const queries = cityQueries();
  const first = queries[0];
  const initial = first.run({ t: first.suggest, sources: new Set(ALL_SOURCES), detail: true });
  const initialDay = dayOf(first.suggest);
  const observation = observationAt(first.suggest);
  const heroArtUrl = new URL(`${import.meta.env.BASE_URL}art/hero-city.webp`, document.baseURI).href;
  const v10Bundle = CITY_SEMANTIC_BUNDLES['v1.0'];

  const variants = queries.flatMap((query, i) => [
    { query, index: i, variant: 'aggregate' as const, text: query.text },
    ...(query.detailText ? [{ query, index: i, variant: 'detail' as const, text: query.detailText }] : []),
  ]);

  const pageText = {
    zh: {
      backPortal: '← 全部演示',
      langSwitch: '中文 · EN',
      langTitle: '切换到英文 / Switch to English',
      langNext: 'en',
      themeDark: '深色主题',
      themeLight: '浅色主题',
      notices: '开源协议与 3D 模型声明',
      assetsCreditPrefix: '三维模型资产：',
      assetsCreditLicense: '（CC0-1.0 公共领域许可）',
      title: 'VKG × 城市数据融合',
      label: 'Browser-Native PGlite WASM · Dynamic Ontology × LLM Wiki',
      description:
        '点击任意 3D 建筑、车辆、路口或泵站，即可打开它融合了八源数据的实时“实体维基（Entity Wiki）”与时间趋势图；拖动一周时间轴、运行本体分析函数、批准或触发 SHACL 安全护栏拦截高危越权，并可一键在线演进本体（v1.0 → v1.1 接入内涝水位传感器）。底层在浏览器内运行真实多 Schema PostgreSQL（PGlite WASM）。',
      scene: '交互场景',
      footnote:
        '街区、车辆、传感器、天气与人物均由固定随机种子在浏览器本地生成，PGlite 内存数据库随页面刷新重置；8 个业务 Schema 与操作审计在浏览器内真实执行 SQL、W3C SHACL 护栏与 SHA-256 PROV-O 哈希链。',
      evidenceSummary: '底层技术证据（点击展开：PGlite 参数化 SQL、OWL 本体、R2RML 映射、SHACL 护栏与 PROV-O 审计链）',
      rewriteTitle: '实时查询执行与语义映射',
      rewriteDescription:
        '展示当前查询在 PGlite WASM 中实际执行的参数化 SQL（browser-pglite-parameterized-sql），以及对应的声明式 SPARQL 与联邦映射参考。',
      detail: '明细',
      aggregate: '聚合',
      sqlLabel: '联邦 SQL（参考改写）',
      sourcesTitle: '八个独立数据源 + 动态操作层',
      sourcesDescription:
        '每个数据源对应 PostgreSQL 中一个独立 Schema（gis, traffic, mobility, iot, weather, commerce, hr, community），外加 ops（实时动作状态与索引时序）与 audit（PROV-O 链），v1.1 在线演进动态新增 hydro_ext。',
      refresh: '更新：',
      mappingTitle: '动态本体、R2RML 映射与 W3C SHACL 护栏',
      mappingDescription:
        '当前加载的声明式语义包文件（可直接用于校验事务候选状态），随 v1.0 ↔ v1.1 在线演进实时切换。',
      mappingLabel: 'R2RML / Ontop 映射',
      ontologyLabel: 'OWL 本体（Turtle）',
      shaclLabel: 'W3C SHACL 安全护栏（shapes.ttl）',
      schemaLabel: 'PGlite 运行时 Schema 内省（information_schema）',
      liveSqlLabel: '当前查询实际执行的 PGlite 参数化 SQL',
      pointsTitle: '30 秒理解 Dynamic Ontology × LLM Wiki',
      points: [
        [
          'sparkles',
          '1. 活的实体维基 (Entity Wiki)',
          '点击 3D 对象即生成实时维基档案：自动汇总 YAML 本体身份、PGlite 实时指标与时序微折线图、双向 [[WikiLinks]] 跳转以及不可篡改的操作笔记。',
        ],
        [
          'rotate',
          '2. 有护栏的动态动作 (Kinetic + SHACL)',
          '不仅能查询，还能执行“优化信号灯 / 启泵排涝 / 急救绿波”。所有写入先在真实事务中预演并过 W3C SHACL 护栏；企图封闭医院唯一急救通道将被瞬间回滚并留下拒绝审计。',
        ],
        [
          'layers',
          '3. 单事务在线演进 (v1.0 → v1.1)',
          '无需停机重建数据库：单事务创建 hydro_ext 内涝监测表、运行 SHACL 正反双例自检并热切换本体，3D 场景、Wiki 与智能体工具栏实时长出新能力。',
        ],
      ] as const,
      readingTitle: '延伸阅读与标准',
      reading: [
        ['Ontop VKG', '开源虚拟知识图谱（OBDA）系统文档', 'https://ontop-vkg.org/'],
        ['W3C SHACL', 'RDF 图形约束与安全护栏规范', 'https://www.w3.org/TR/shacl/'],
        ['W3C PROV-O', '溯源与审计链本体', 'https://www.w3.org/TR/prov-o/'],
        ['W3C SOSA/SSN', '传感器、观测与执行器本体', 'https://www.w3.org/TR/vocab-ssn/'],
      ] as const,
    },
    en: {
      backPortal: '← All Demos',
      langSwitch: 'EN · 中文',
      langTitle: '切换到中文 / Switch to Chinese',
      langNext: 'zh',
      themeDark: 'Theme: Dark',
      themeLight: 'Theme: Light',
      notices: 'Licenses & 3D Asset Credits',
      assetsCreditPrefix: '3D Model Assets: ',
      assetsCreditLicense: ' (CC0-1.0 Public Domain)',
      title: 'VKG × Urban data fusion',
      label: 'Browser-Native PGlite WASM · Dynamic Ontology × LLM Wiki',
      description:
        'Click any 3D building, road, intersection, ambulance, or pump to open its live Entity Wiki dossier with YAML ontology metadata, real PGlite time-series sparklines, and bidirectional [[WikiLinks]]. Scrub the 7-day timeline, run Agent playbooks or guardrailed actions, and evolve the ontology live (v1.0 → v1.1 flood sensors).',
      scene: 'Interactive scene',
      footnote:
        'Fictional district simulated deterministically in-browser over an in-memory PGlite WASM multi-schema PostgreSQL database (session resets on reload). Actions run real transactions, W3C SHACL validation, and SHA-256 PROV-O hash chaining.',
      evidenceSummary: 'Technical Evidence (click to expand: PGlite Parameterized SQL, OWL Ontology, R2RML Mappings, SHACL Shapes & PROV-O Chain)',
      rewriteTitle: 'Live Query Provenance & Semantic Rewrites',
      rewriteDescription:
        'Shows the actual parameterized SQL executed in PGlite (browser-pglite-parameterized-sql) alongside illustrative SPARQL and federated SQL references.',
      detail: 'Detail',
      aggregate: 'Aggregate',
      sqlLabel: 'Federated SQL (reference)',
      sourcesTitle: 'Eight Data Sources + Operational Layer',
      sourcesDescription:
        'Each urban source maps to an isolated PostgreSQL schema (gis, traffic, mobility, iot, weather, commerce, hr, community), joined by ops (live kinetic state & indexed time-series) and audit (PROV-O chain). v1.1 online evolution adds hydro_ext.',
      refresh: 'Updated: ',
      mappingTitle: 'Dynamic Ontology, R2RML Mappings & W3C SHACL Guardrails',
      mappingDescription:
        'Active semantic bundle artifacts evaluated inside transactions; hot-switches cleanly during v1.0 ↔ v1.1 evolution.',
      mappingLabel: 'R2RML / Ontop Mappings',
      ontologyLabel: 'OWL Ontology (Turtle)',
      shaclLabel: 'W3C SHACL Guardrails (shapes.ttl)',
      schemaLabel: 'Live PGlite Schema Introspection (information_schema)',
      liveSqlLabel: 'Actual Parameterized PGlite SQL for Active Query',
      pointsTitle: 'Dynamic Ontology × LLM Wiki in 30 Seconds',
      points: [
        [
          'sparkles',
          '1. Live Entity Wiki Dossiers',
          'Click any 3D object to open its live Wiki page: YAML frontmatter, PGlite sparklines, bidirectional [[WikiLinks]] that fly the 3D camera, and compounding operational notes.',
        ],
        [
          'rotate',
          '2. Guardrailed Kinetic Actions',
          'Go beyond read-only dashboards: run Functions and propose safe Actions. Every write runs a real transaction dry-run + W3C SHACL check; blocking the hospital lifeline triggers automatic rollback & rejection audit.',
        ],
        [
          'layers',
          '3. Single-Transaction v1.0 → v1.1 Evolution',
          'Onboard hydro_ext urban flood sensors inside one atomic transaction with SHACL positive/negative self-tests—immediately unlocking new 3D beacons, Wiki templates, and Agent tools.',
        ],
      ] as const,
      readingTitle: 'Further Reading & Standards',
      reading: [
        ['Ontop VKG', 'Virtual Knowledge Graph (OBDA) system documentation', 'https://ontop-vkg.org/'],
        ['W3C SHACL', 'Shapes Constraint Language specification', 'https://www.w3.org/TR/shacl/'],
        ['W3C PROV-O', 'Provenance ontology for auditable actions', 'https://www.w3.org/TR/prov-o/'],
        ['W3C SOSA/SSN', 'Sensor, Observation, Sample, and Actuator ontology', 'https://www.w3.org/TR/vocab-ssn/'],
      ] as const,
    },
  }[lang];

  const ui = {
    zh: {
      days: '日期',
      humidity: '湿度',
      dbBoot: '正在启动 PGlite WASM…',
      queries: '示例查询',
      groups: '查询分组',
      people: '人物数据',
      peopleView: '人物数据的展示方式',
      aggregate: '聚合',
      detail: '明细（虚构）',
      results: '结果',
      sources: '数据源与实体导览',
      connected: `${SOURCES.length} / ${SOURCES.length} 已接入`,
      need: '需要',
      presetsLabel: '快捷组合',
      presets: ['全部接入', '只接 GIS', '交通 + 气象', '人与出行'],
      sourcesHint: '关闭数据源观察查询降级；安全护栏始终直接读取事务内真实数据库状态。',
      time: '模拟时间',
      play: '播放',
      speed: '播放速度',
      view: '视图',
      city: '城市',
      layers: '分层',
      night: '夜景显示',
      nightOn: '夜景显示：已开启',
      reset: '复位视角',
      fullscreen: '全屏',
      hintTitle: '分层视图',
      hint: '查询结果按来源分层展示：底层是八个独立的数据源，经映射汇入虚拟知识图谱，顶层是本体。',
      hintGo: '查看分层视图',
      hintLater: '稍后再看',
      about: '介绍',
      ontologyLink: '本体与映射',
      tour: '导览',
      tourPrev: '上一步',
      tourNext: '下一步',
      tourSkip: '跳过导览',
      tabQueries: '查询洞察',
      tabAgent: '智能体与动作',
      tabEvolution: '演进与审计',
      wikiSearchPh: '搜索实体打开 Wiki（医院 / 路段 / 泵站…）',
      wikiShortcuts: '核心业务链实体 Wiki',
      playbooksHead: '零配置内置智能体剧本（Unified Tool Registry）',
      byokHead: '自备模型对话 (BYOK · OpenAI 兼容)',
      byokConfigBtn: '配置接口 / Key',
      byokPromptPh: '输入自然语言调度指令，例如：检查医院周边拥堵并给出安全建议…',
      byokSend: '发送指令',
      evolutionTitle: '在线本体演进 (v1.0 ↔ v1.1)',
      evolutionDesc: '单事务创建 hydro_ext 内涝传感表、运行 SHACL 正反自检并热切换本体，3D 场景与工具栏实时扩展。',
      evolveBtn: '一键演进至 v1.1（接入内涝监测）',
      switchV10Btn: '切换回 v1.0（保留历史数据与审计）',
      auditTitle: 'PROV-O 不可篡改审计链 (SHA-256)',
      byokModalTitle: '配置 BYOK OpenAI 兼容模型',
      byokModalNotice: '安全提示：API Key 仅保存在当前页面内存中，绝不写入 localStorage 或上传至演示站服务器；默认仅允许 HTTPS 端点（本地测试服务器除外），并严格禁止直接提交写操作（必须经由界面人工批准）。浏览器直连需目标 API 开启 CORS，建议使用短期/限额 Key。',
      byokBaseUrl: 'Base URL (HTTPS OpenAI 兼容端点)',
      byokModel: '模型名称 (Model)',
      byokKey: 'API Key（仅内存保存，刷新即清）',
      byokTest: '测试连接',
      byokSave: '保存配置',
      byokClose: '关闭',
    },
    en: {
      days: 'Day',
      humidity: 'humidity',
      dbBoot: 'Booting PGlite WASM…',
      queries: 'Example queries',
      groups: 'Query groups',
      people: 'People data',
      peopleView: 'How people data is shown',
      aggregate: 'Aggregate',
      detail: 'Detail (fictional)',
      results: 'Results',
      sources: 'Data Sources & Entity Wiki',
      connected: `${SOURCES.length} / ${SOURCES.length} connected`,
      need: 'Needed',
      presetsLabel: 'Presets',
      presets: ['All sources', 'GIS only', 'Traffic + weather', 'People and mobility'],
      sourcesHint: 'Toggle sources to test query degradation; safety guardrails always read live database transactions.',
      time: 'Simulated time',
      play: 'Play',
      speed: 'Playback speed',
      view: 'View',
      city: 'City',
      layers: 'Layers',
      night: 'Night view',
      nightOn: 'Night view: on',
      reset: 'Reset view',
      fullscreen: 'Full screen',
      hintTitle: 'Layered view',
      hint: 'The layered view arranges query results by source from raw PostgreSQL schemas up to the active ontology.',
      hintGo: 'Open the layered view',
      hintLater: 'Later',
      about: 'About',
      ontologyLink: 'Ontology and mappings',
      tour: 'Tour',
      tourPrev: 'Back',
      tourNext: 'Next',
      tourSkip: 'Skip tour',
      tabQueries: 'Queries',
      tabAgent: 'Agent',
      tabEvolution: 'Evolution',
      wikiSearchPh: 'Search entity Wiki (hospital, road, pump…)',
      wikiShortcuts: 'Operational Chain Entity Wikis',
      playbooksHead: 'Zero-Key Built-in Playbooks (Unified Tool Registry)',
      byokHead: 'BYOK OpenAI-Compatible Agent',
      byokConfigBtn: 'API Settings (BYOK)',
      byokPromptPh: 'Ask the ontology agent (e.g. Check City Hospital congestion and propose a safe fix)…',
      byokSend: 'Send',
      evolutionTitle: 'Online Ontology Evolution (v1.0 ↔ v1.1)',
      evolutionDesc: 'Atomically creates hydro_ext flood sensor tables, passes SHACL self-tests, and hot-switches capabilities live.',
      evolveBtn: 'Evolve Online to v1.1 (Flood Sensors)',
      switchV10Btn: 'Switch Back to v1.0 (Preserve History)',
      auditTitle: 'PROV-O Tamper-Evident Audit Chain (SHA-256)',
      byokModalTitle: 'Configure BYOK OpenAI-Compatible Endpoint',
      byokModalNotice: 'Security: Your API Key is stored in page memory only (never written to localStorage/sessionStorage). HTTPS is enforced (except explicit local test servers), redirects are refused, and all write actions still require human Approve in the UI. Endpoints must allow browser CORS; use scoped short-lived keys.',
      byokBaseUrl: 'Base URL (HTTPS OpenAI-compatible)',
      byokModel: 'Model ID',
      byokKey: 'API Key (memory only)',
      byokTest: 'Test Connection',
      byokSave: 'Save Settings',
      byokClose: 'Close',
    },
  }[lang];

  const presets = ['all', 'gis', 'mobility', 'people'].map((id, i) => ({
    id,
    label: ui.presets[i],
  }));

  const daysHtml = DAYS.map((day) => {
    const weather = DAY_WEATHER[day.index];
    return `
      <button
        type="button"
        class="day day-${weather.kind}"
        data-city-day="${day.index}"
        aria-pressed="${day.index === initialDay ? 'true' : 'false'}"
        title="${escapeHtml(`${term(day.label)} · ${term(weather.summary)} · ${weather.low}–${weather.high}°C`)}"
      >
        <span class="day-label">${escapeHtml(term(day.label))}</span>
        ${renderWeatherIcon(weather.kind)}
        <span class="day-temp">
          ${weather.high}°<i>${weather.low}°</i>
        </span>
      </button>`;
  }).join('');

  const groupTabsHtml = queryGroups()
    .map(
      (group, i) => `
      <button
        type="button"
        role="tab"
        aria-selected="${i === 0 ? 'true' : 'false'}"
        data-group-tab="${group.id}"
      >${escapeHtml(group.label)}</button>`,
    )
    .join('');

  const queriesHtml = queries
    .map(
      (query, i) => `
      <button
        type="button"
        data-city-query="${query.id}"
        data-group="${query.group}"
        aria-pressed="${i === 0 ? 'true' : 'false'}"
        ${query.group !== first.group ? 'hidden' : ''}
      >
        <span class="q-index">${String(i + 1).padStart(2, '0')}</span>
        <span class="q-body">
          <span class="q-title">${escapeHtml(query.title)}</span>
          <span class="q-feature">${escapeHtml(query.sources.map((id) => SOURCES.find((s) => s.id === id)!.name).join(' + '))}</span>
        </span>
      </button>`,
    )
    .join('');

  const playbooksHtml = CITY_PLAYBOOKS.map(
    (pb) => `
      <button
        type="button"
        class="playbook-card${pb.isNegativeGuardrailDemo ? ' is-danger' : ''}"
        data-playbook-btn="${pb.id}"
      >
        <span class="playbook-badge">${escapeHtml(lang === 'en' ? pb.badgeEn : pb.badgeZh)}</span>
        <strong class="playbook-title">${escapeHtml(lang === 'en' ? pb.titleEn : pb.titleZh)}</strong>
        <span class="playbook-desc">${escapeHtml(lang === 'en' ? pb.summaryEn : pb.summaryZh)}</span>
      </button>`,
  ).join('');

  const wikiShortcutsHtml = HERO_WIKI_SHORTCUTS.map(
    (item) => `
      <button
        type="button"
        class="wiki-chip"
        data-wiki-jump="${escapeHtml(item.entityKey)}"
        data-min-version="${item.minVersion}"
        ${item.minVersion === 'v1.1' ? 'hidden' : ''}
      >${escapeHtml(lang === 'en' ? item.labelEn : item.labelZh)}</button>`,
  ).join('');

  const sourcesHtml = SOURCES.map(
    (source) => `
      <li>
        <label class="source" style="--source:${source.color}">
          <input type="checkbox" checked data-source="${source.id}" />
          <span class="source-dot" aria-hidden="true"></span>
          <span class="source-body">
            <span class="source-name">${escapeHtml(source.name)}</span>
            <span class="source-system">${escapeHtml(source.system)}</span>
          </span>
          <span class="source-need" data-source-need="${source.id}" hidden>${escapeHtml(ui.need)}</span>
          <span class="source-switch" aria-hidden="true"><span></span></span>
        </label>
        <button
          type="button"
          class="source-info"
          data-info-source="${source.id}"
          aria-label="${escapeHtml(`${ui.about} ${source.name}`)}"
          title="${escapeHtml(ui.about)}"
        >i</button>
      </li>`,
  ).join('');

  const markersHtml = dayMarkers(initialDay)
    .map(
      (m) => `
      <span
        class="marker marker-${m.kind}"
        style="left:${percent(m.from)}%;width:${percent(m.to) - percent(m.from)}%"
        title="${escapeHtml(`${term(m.label)} ${formatTime(m.from)}–${formatTime(m.to)}`)}"
      ><i>${escapeHtml(term(m.label))}</i></span>`,
    )
    .join('');

  const rewritesHtml = variants
    .map(
      ({ query, index, variant, text }) => `
      <article
        class="rewrite"
        data-city-panel="${query.id}"
        data-variant="${variant}"
        ${index !== 0 || variant !== 'aggregate' ? 'hidden' : ''}
      >
        <header class="rewrite-head">
          <span class="rewrite-index">${String(index + 1).padStart(2, '0')}</span>
          <div>
            <h3>
              ${escapeHtml(query.title)}
              ${query.personal ? `<span class="variant">${escapeHtml(variant === 'detail' ? pageText.detail : pageText.aggregate)}</span>` : ''}
            </h3>
            <p>${escapeHtml(query.description)}</p>
          </div>
        </header>
        <div class="rewrite-grid">
          <div class="codebox">
            <p class="codebox-label">SPARQL</p>
            <pre><code>${highlight(text.sparql)}</code></pre>
          </div>
          <span class="rewrite-arrow" aria-hidden="true">${renderIcon('arrow-right', 18)}</span>
          <div class="codebox">
            <p class="codebox-label">${escapeHtml(pageText.sqlLabel)}</p>
            <pre><code>${highlight(text.sql)}</code></pre>
          </div>
        </div>
      </article>`,
    )
    .join('');

  const sourceCardsHtml = SOURCES.map(
    (source) => `
      <li class="source-card spotlight" style="--source:${source.color}">
        <p class="source-system">${escapeHtml(source.system)}</p>
        <h3>${escapeHtml(source.name)}</h3>
        <p class="source-desc">${escapeHtml(source.description)}</p>
        <p class="source-tables">${source.tables.map((table) => `<code>${escapeHtml(`${source.catalog}.${table}`)}</code>`).join('')}</p>
        <p class="source-refresh">${escapeHtml(pageText.refresh)}${escapeHtml(source.refresh)}</p>
      </li>`,
  ).join('');

  const pointsHtml = pageText.points
    .map(
      ([icon, title, text]) => `
      <li class="point spotlight">
        <span class="point-icon">${renderIcon(icon, 20)}</span>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(text)}</p>
      </li>`,
    )
    .join('');

  const readingHtml = pageText.reading
    .map(
      ([title, meta, href]) => `
      <li>
        <a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">
          <span class="reading-title">${escapeHtml(title)}</span>
          <span class="reading-meta">${escapeHtml(meta)}</span>
          ${renderIcon('arrow-up-right', 16)}
        </a>
      </li>`,
    )
    .join('');

  return `
    <header class="city-topbar">
      <div class="container city-topbar-inner">
        <div class="topbar-brand">
          <a class="topbar-back" href="../">${escapeHtml(pageText.backPortal)}</a>
          <span class="topbar-title">${escapeHtml(pageText.title)}</span>
        </div>
        <div class="topbar-actions">
          <span class="topbar-pill is-ver" data-topbar-version>v1.0 · PGlite</span>
          <button type="button" class="topbar-pill" data-lang-toggle="${pageText.langNext}" title="${escapeHtml(pageText.langTitle)}" aria-label="${escapeHtml(pageText.langTitle)}">${escapeHtml(pageText.langSwitch)}</button>
          <button type="button" class="topbar-pill" data-theme-toggle>${escapeHtml(pageText.themeDark)}</button>
        </div>
      </div>
    </header>

    <main id="main">
      <section class="page-header">
        <div class="backdrop dot-grid" aria-hidden="true"></div>
        <div class="container">
          <span class="art line-art" style="--src:url(${heroArtUrl})" aria-hidden="true"></span>
          <p class="label">${escapeHtml(pageText.label)}</p>
          <h1>${escapeHtml(pageText.title)}</h1>
          <p class="description">${escapeHtml(pageText.description)}</p>
        </div>
      </section>

      <section class="wide" aria-label="${escapeHtml(pageText.scene)}">
        <div class="city xp" data-city>
          <div class="stage city-stage" data-city-stage>
            <div class="viewport" data-city-viewport>
              <div class="pins" data-city-pins aria-hidden="true"></div>
              <p class="status" data-city-status role="status"></p>
              <div class="top">
                <div class="days" role="group" aria-label="${escapeHtml(ui.days)}">${daysHtml}</div>
                <div class="hud" aria-live="polite">
                  <span class="hud-clock" data-city-clock>${escapeHtml(formatTime(first.suggest))}</span>
                  <span class="hud-weather" data-city-weather>${escapeHtml(term(observation.condition))} · ${Math.round(observation.temperature)}°C · ${escapeHtml(ui.humidity)} ${observation.humidity}%</span>
                  <span class="hud-db" data-city-db-status>${escapeHtml(ui.dbBoot)}</span>
                </div>
              </div>
              <div class="detail-card" data-city-card hidden aria-live="polite"></div>
            </div>

            <aside class="panel panel-queries" aria-label="${escapeHtml(ui.queries)}">
              <div class="workbench-tabs" role="tablist">
                <button type="button" role="tab" aria-selected="true" data-workbench-tab="queries">${escapeHtml(ui.tabQueries)}</button>
                <button type="button" role="tab" aria-selected="false" data-workbench-tab="agent">${escapeHtml(ui.tabAgent)}</button>
                <button type="button" role="tab" aria-selected="false" data-workbench-tab="evolution">${escapeHtml(ui.tabEvolution)}</button>
              </div>

              <div class="workbench-pane" data-workbench-panel="queries">
                <div class="group-tabs" role="tablist" aria-label="${escapeHtml(ui.groups)}">${groupTabsHtml}</div>
                <div class="queries" data-queries-list>${queriesHtml}</div>
                <div class="privacy">
                  <span>${escapeHtml(ui.people)}</span>
                  <div class="segmented" role="group" aria-label="${escapeHtml(ui.peopleView)}">
                    <button type="button" data-city-detail="false" aria-pressed="false">${escapeHtml(ui.aggregate)}</button>
                    <button type="button" data-city-detail="true" aria-pressed="true">${escapeHtml(ui.detail)}</button>
                  </div>
                </div>
                <div class="results" data-city-result>
                  <p class="results-head">${escapeHtml(ui.results)} <span>${escapeHtml(initial.summary)}</span></p>
                  <ul class="notes" role="list">${initial.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>
                  <ul role="list">
                    ${initial.rows.map((row) => `<li><span class="result${row.hit ? '' : ' is-miss'}"><span class="result-name">${escapeHtml(row.title)}</span><span class="result-detail">${escapeHtml(row.detail)}</span></span></li>`).join('')}
                  </ul>
                </div>
              </div>

              <div class="workbench-pane" data-workbench-panel="agent" hidden>
                <p class="panel-label">${escapeHtml(ui.playbooksHead)}</p>
                <div class="playbooks-grid">${playbooksHtml}</div>

                <div class="proposal-box" data-proposal-card hidden></div>
                <div class="agent-trace" data-agent-trace hidden></div>

                <div class="byok-box">
                  <div class="byok-head">
                    <span class="panel-label">${escapeHtml(ui.byokHead)}</span>
                    <button type="button" class="byok-config-btn" data-byok-config-btn>${escapeHtml(ui.byokConfigBtn)}</button>
                  </div>
                  <div class="byok-input-row">
                    <input type="text" class="byok-input" data-byok-prompt placeholder="${escapeHtml(ui.byokPromptPh)}" />
                    <button type="button" class="byok-send-btn" data-byok-send>${escapeHtml(ui.byokSend)}</button>
                  </div>
                  <div class="byok-output" data-byok-output hidden></div>
                </div>

                <div class="direct-tools" data-direct-tools></div>
              </div>

              <div class="workbench-pane" data-workbench-panel="evolution" hidden>
                <div class="evo-box">
                  <div class="evo-head">
                    <p class="panel-label">${escapeHtml(ui.evolutionTitle)}</p>
                    <span class="wiki-ver-pill" data-active-version-badge>v1.0</span>
                  </div>
                  <p class="evo-desc">${escapeHtml(ui.evolutionDesc)}</p>
                  <div class="evo-actions">
                    <button type="button" class="evo-btn-primary" data-evolve-v11>${escapeHtml(ui.evolveBtn)}</button>
                    <button type="button" class="evo-btn-secondary" data-switch-v10 hidden>${escapeHtml(ui.switchV10Btn)}</button>
                  </div>
                  <div class="evo-steps" data-evolution-steps></div>
                </div>

                <div class="audit-box">
                  <div class="evo-head">
                    <p class="panel-label">${escapeHtml(ui.auditTitle)}</p>
                    <span class="audit-chain-badge" data-audit-chain-badge>HASH CHAIN</span>
                  </div>
                  <div class="audit-list" data-audit-list></div>
                </div>
              </div>
            </aside>

            <aside class="panel panel-sources" aria-label="${escapeHtml(ui.sources)}">
              <div class="wiki-finder">
                <input type="search" class="wiki-search-input" data-wiki-search placeholder="${escapeHtml(ui.wikiSearchPh)}" />
                <div class="wiki-search-results" data-wiki-search-results hidden></div>
                <p class="panel-label">${escapeHtml(ui.wikiShortcuts)}</p>
                <div class="wiki-chips-row">${wikiShortcutsHtml}</div>
              </div>

              <div class="sources-head">
                <p class="panel-label">${escapeHtml(ui.sources)}</p>
                <span class="sources-count" data-city-source-count>${escapeHtml(ui.connected)}</span>
              </div>
              <ul class="sources" role="list">${sourcesHtml}</ul>
              <div class="presets" role="group" aria-label="${escapeHtml(ui.presetsLabel)}">
                ${presets.map((p) => `<button type="button" data-city-preset="${p.id}">${escapeHtml(p.label)}</button>`).join('')}
              </div>
              <p class="sources-hint">${escapeHtml(ui.sourcesHint)}</p>
              <button type="button" class="ontology-link" data-info-layer="ontology">${escapeHtml(ui.ontologyLink)} →</button>
            </aside>

            <section class="tour" data-tour hidden aria-live="polite">
              <div class="tour-progress" aria-hidden="true"><span data-tour-bar></span></div>
              <p class="tour-step" data-tour-step></p>
              <h3 class="tour-title" data-tour-title></h3>
              <p class="tour-text" data-tour-text></p>
              <div class="tour-actions">
                <button type="button" class="tour-skip" data-tour-skip>${escapeHtml(ui.tourSkip)}</button>
                <button type="button" class="tour-prev" data-tour-prev>${escapeHtml(ui.tourPrev)}</button>
                <button type="button" class="tour-next" data-tour-next>${escapeHtml(ui.tourNext)}</button>
              </div>
            </section>

            <div class="timeline" role="group" aria-label="${escapeHtml(ui.time)}">
              <button type="button" class="play" data-city-play aria-pressed="false" aria-label="${escapeHtml(ui.play)}">
                <svg class="when-paused" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l12-7z" fill="currentColor"></path></svg>
                <svg class="when-playing" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"></path></svg>
              </button>
              <div class="speeds" role="group" aria-label="${escapeHtml(ui.speed)}">
                ${[1, 10, 60, 300].map((s) => `<button type="button" data-city-speed="${s}" aria-pressed="${s === 10 ? 'true' : 'false'}">×${s}</button>`).join('')}
              </div>
              <div class="track">
                <div class="markers" aria-hidden="true" data-city-markers>${markersHtml}</div>
                <input type="range" min="${DAY_START}" max="${DAY_END - 60}" step="60" value="${timeOfDay(first.suggest)}" aria-label="${escapeHtml(ui.time)}" data-city-time />
                <div class="ticks" aria-hidden="true">
                  ${[6, 9, 12, 15, 18, 21, 24].map((h) => `<span style="left:${percent(hours(h))}%">${h}:00</span>`).join('')}
                </div>
              </div>
              <div class="timeline-tools">
                <button type="button" class="tour-button" data-city-tour>
                  ${renderIcon('sparkles', 15)}
                  <span>${escapeHtml(ui.tour)}</span>
                </button>
                <div class="view-switch" role="group" aria-label="${escapeHtml(ui.view)}">
                  <button type="button" data-city-view="city" aria-pressed="true">
                    ${renderIcon('map', 15)}
                    <span>${escapeHtml(ui.city)}</span>
                  </button>
                  <button type="button" data-city-view="layers" aria-pressed="false">
                    ${renderIcon('layers', 15)}
                    <span>${escapeHtml(ui.layers)}</span>
                  </button>
                </div>
                <button type="button" class="lang-switch" data-lang-toggle="${pageText.langNext}" title="${escapeHtml(pageText.langTitle)}" aria-label="${escapeHtml(pageText.langTitle)}">
                  ${escapeHtml(pageText.langSwitch)}
                </button>
                <button type="button" data-city-night aria-pressed="true" aria-label="${escapeHtml(ui.night)}" title="${escapeHtml(ui.nightOn)}">
                  ${renderIcon('moon', 16)}
                </button>
                <button type="button" data-city-reset aria-label="${escapeHtml(ui.reset)}">
                  ${renderIcon('home', 16)}
                </button>
                <button type="button" data-city-fullscreen aria-pressed="false" aria-label="${escapeHtml(ui.fullscreen)}">
                  ${renderIcon('maximize', 16, 'when-normal')}
                  ${renderIcon('minimize', 16, 'when-full')}
                </button>
                <div class="view-hint" data-city-hint role="note" hidden>
                  <p class="view-hint-title">${escapeHtml(ui.hintTitle)}</p>
                  <p>${escapeHtml(ui.hint)}</p>
                  <div class="view-hint-actions">
                    <button type="button" class="view-hint-go" data-city-hint-go>${escapeHtml(ui.hintGo)}</button>
                    <button type="button" class="view-hint-later" data-city-hint-close>${escapeHtml(ui.hintLater)}</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <p class="footnote">${escapeHtml(pageText.footnote)}</p>
      </section>

      <section class="section" aria-labelledby="points-title">
        <div class="container">
          <header class="section-heading">
            <div><h2 id="points-title">${escapeHtml(pageText.pointsTitle)}</h2></div>
          </header>
          <ul class="points" role="list">${pointsHtml}</ul>
        </div>
      </section>

      <section class="section section-rule">
        <div class="container">
          <details class="tech-evidence" data-tech-evidence>
            <summary class="tech-evidence-summary">${escapeHtml(pageText.evidenceSummary)}</summary>
            <div class="tech-evidence-body">
              <header class="section-heading">
                <div>
                  <h2 id="rewrite-title">${escapeHtml(pageText.rewriteTitle)}</h2>
                  <p>${escapeHtml(pageText.rewriteDescription)}</p>
                </div>
              </header>
              <div class="codebox" style="margin-bottom:20px">
                <p class="codebox-label">${escapeHtml(pageText.liveSqlLabel)}</p>
                <pre><code data-evidence-live-sql>-- Waiting for PGlite WASM query execution…</code></pre>
              </div>
              ${rewritesHtml}

              <header class="section-heading" style="margin-top:36px">
                <div>
                  <h2 id="mapping-title">${escapeHtml(pageText.mappingTitle)}</h2>
                  <p>${escapeHtml(pageText.mappingDescription)}</p>
                </div>
              </header>
              <div class="mapping-grid">
                <div class="codebox">
                  <p class="codebox-label">${escapeHtml(pageText.mappingLabel)}</p>
                  <pre><code data-evidence-mapping>${highlight(v10Bundle.mappingTurtle)}</code></pre>
                </div>
                <div class="codebox">
                  <p class="codebox-label">${escapeHtml(pageText.ontologyLabel)}</p>
                  <pre><code data-evidence-ontology>${highlight(v10Bundle.ontologyTurtle)}</code></pre>
                </div>
              </div>
              <div class="mapping-grid" style="margin-top:16px">
                <div class="codebox">
                  <p class="codebox-label">${escapeHtml(pageText.shaclLabel)}</p>
                  <pre><code data-evidence-shacl>${highlight(v10Bundle.shaclTurtle)}</code></pre>
                </div>
                <div class="codebox">
                  <p class="codebox-label">${escapeHtml(pageText.schemaLabel)}</p>
                  <pre><code data-evidence-schema>-- Introspecting PostgreSQL information_schema…</code></pre>
                </div>
              </div>
            </div>
          </details>
        </div>
      </section>

      <section class="section section-rule" aria-labelledby="sources-title">
        <div class="container">
          <header class="section-heading">
            <div>
              <h2 id="sources-title">${escapeHtml(pageText.sourcesTitle)}</h2>
              <p>${escapeHtml(pageText.sourcesDescription)}</p>
            </div>
          </header>
          <ul class="source-cards" role="list">${sourceCardsHtml}</ul>
        </div>
      </section>

      <section class="section section-rule" aria-labelledby="reading-title">
        <div class="container">
          <header class="section-heading">
            <div><h2 id="reading-title">${escapeHtml(pageText.readingTitle)}</h2></div>
          </header>
          <ul class="reading" role="list">${readingHtml}</ul>
        </div>
      </section>
    </main>

    <dialog class="byok-dialog" data-byok-dialog>
      <form method="dialog" class="byok-dialog-form">
        <h3>${escapeHtml(ui.byokModalTitle)}</h3>
        <p class="byok-dialog-notice">${escapeHtml(ui.byokModalNotice)}</p>
        <label>
          <span>${escapeHtml(ui.byokBaseUrl)}</span>
          <input type="url" data-byok-baseurl required placeholder="https://api.openai.com/v1" />
        </label>
        <label>
          <span>${escapeHtml(ui.byokModel)}</span>
          <input type="text" data-byok-model required placeholder="gpt-4o-mini" />
        </label>
        <label>
          <span>${escapeHtml(ui.byokKey)}</span>
          <input type="password" data-byok-apikey autocomplete="off" placeholder="sk-..." />
        </label>
        <p class="byok-dialog-status" data-byok-status></p>
        <div class="byok-dialog-actions">
          <button type="button" data-byok-test>${escapeHtml(ui.byokTest)}</button>
          <button type="button" class="is-primary" data-byok-save>${escapeHtml(ui.byokSave)}</button>
          <button type="button" data-byok-close>${escapeHtml(ui.byokClose)}</button>
        </div>
      </form>
    </dialog>

    <footer class="city-footer">
      <div class="container city-footer-inner">
        <span>${escapeHtml(pageText.assetsCreditPrefix)}<a href="https://kenney.nl" target="_blank" rel="noopener noreferrer">Kenney</a>${escapeHtml(pageText.assetsCreditLicense)}</span>
        <span>
          <a href="../LICENSE">Apache-2.0</a> ·
          <a href="../THIRD_PARTY_NOTICES.md">${escapeHtml(pageText.notices)}</a>
        </span>
      </div>
    </footer>
  `;
}
