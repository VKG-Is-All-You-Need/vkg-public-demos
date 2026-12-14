import type { Lang } from './i18n';
import { escapeHtml } from 'vkg-3d-layers';
import { renderIcon, renderWeatherIcon } from './city/icons';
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
      label: '交互示例',
      description:
        '城市基础数据、交通时序、出行服务、物联网平台、气象观测、商户系统、企业门禁与社区应用是八个独立的数据源。VKG 用一个本体统一描述它们，查询时直接访问各个数据源。示例覆盖一周七天，每天的天气不同，居民开车、坐公交、打车与购物都留下记录：切换日期、拖动时间轴查看动态数据，开关数据源比较融合与分离的结果。',
      scene: '交互场景',
      footnote:
        '示例中的街区、车辆、客流、传感器读数、天气与人物均为虚构，由固定随机种子生成；8 个数据源均在浏览器内仿真运行，查询结果由前端 TypeScript 引擎实时计算，下方联邦 SQL 为示意改写。',
      rewriteTitle: '查询如何改写',
      rewriteDescription:
        '左侧为面向本体的 SPARQL 查询，右侧为改写后经联邦查询引擎（如 Trino）分发到各数据源的 SQL。表名前缀即数据源的 catalog。代码省略了前缀声明。',
      detail: '明细',
      aggregate: '聚合',
      sqlLabel: '联邦 SQL（简化）',
      sourcesTitle: '八个数据源',
      sourcesDescription:
        '每个数据源由不同的系统维护，结构与更新频率各不相同。联邦查询引擎为每个数据源提供一个 catalog，Ontop 通过它访问全部数据。',
      refresh: '更新：',
      mappingTitle: '映射与本体',
      mappingDescription:
        '融合的关键在映射：社区应用与企业系统中的居民记录使用同一个 IRI 模板 :person/{id}，在图谱中自动汇合为同一个实体；客流计数器与商户系统通过 building_id 汇合到同一家店；停车许可把车牌对应到员工，车牌又出现在交通时序中；温湿度读数与气象站观测都归入 sosa:Observation，可以在同一条查询中比较。',
      mappingLabel: 'Ontop 映射（节选）',
      ontologyLabel: '本体（Turtle，节选）',
      pointsTitle: '要点',
      points: [
        [
          'rotate',
          '查询时访问最新数据',
          'VKG 不做物化，每次查询都直接访问各数据源。信号相位与车辆位置每 5 秒更新，查询结果随之变化，不需要同步或重建图谱。',
        ],
        [
          'layers',
          '统一的 IRI 实现融合',
          '不同系统中的记录只要映射到同一个 IRI，就是图谱中的同一个实体。单个数据源回答不了的问题，在融合后的图谱上可以直接查询。',
        ],
        [
          'database',
          '映射决定可见范围',
          '映射可以只暴露门禁的小时汇总，而不暴露逐人记录。人物相关查询默认展示聚合结果，数据本身仍留在源系统中。',
        ],
      ] as const,
      readingTitle: '延伸阅读',
      reading: [
        ['Ontop VKG', '开源虚拟知识图谱（OBDA）系统文档', 'https://ontop-vkg.org/'],
        ['W3C SOSA/SSN', '传感器与观测本体', 'https://www.w3.org/TR/vocab-ssn/'],
        ['W3C OWL-Time', '时间本体', 'https://www.w3.org/TR/owl-time/'],
        ['OGC GeoSPARQL 1.1', '空间查询标准', 'https://docs.ogc.org/is/22-047r1/22-047r1.html'],
        [
          'VKG × 城市原型页',
          'VKG-Is-All-You-Need 原始交互示例页',
          'https://vkg-is-all-you-need.github.io/examples/city/',
        ],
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
      label: 'Example',
      description:
        'Base city data, a traffic time series, a mobility service, an IoT platform, weather observations, a merchant system, companies and access control, and a community app are eight independent data sources. A VKG describes them with a single ontology and accesses each source directly at query time. The example covers seven days with different weather each day, and residents leave records as they drive, take the bus, order rides and shop: switch days and drag the timeline to view dynamic data, and switch sources on and off to compare fused and separate results.',
      scene: 'Interactive scene',
      footnote:
        'The district, vehicles, footfall, sensor readings, weather and people are fictional and generated from a fixed random seed; all 8 sources are simulated in-browser by the TypeScript engine and the SQL blocks below are illustrative rewrites.',
      rewriteTitle: 'How queries are rewritten',
      rewriteDescription:
        'On the left is the SPARQL query over the ontology; on the right is the SQL that a federated query engine (such as Trino) dispatches to the sources after rewriting. The table prefix is the catalog of each source. Prefix declarations are omitted.',
      detail: 'Detail',
      aggregate: 'Aggregate',
      sqlLabel: 'Federated SQL (simplified)',
      sourcesTitle: 'Eight data sources',
      sourcesDescription:
        'Each source is maintained by a different system, with its own structure and update frequency. The federated query engine exposes each source as a catalog, through which Ontop accesses all the data.',
      refresh: 'Updated: ',
      mappingTitle: 'Mappings and ontology',
      mappingDescription:
        'Fusion happens in the mappings: resident records in the community app and the company system use the same IRI template :person/{id} and merge into one entity in the graph; footfall counters and the merchant system meet at the same shop through building_id; parking permits link plates to employees, and the plates appear in the traffic time series; temperature and humidity readings and weather station observations are both sosa:Observation and can be compared in one query.',
      mappingLabel: 'Ontop mappings (excerpt)',
      ontologyLabel: 'Ontology (Turtle, excerpt)',
      pointsTitle: 'Key points',
      points: [
        [
          'rotate',
          'Queries see the latest data',
          'A VKG materializes nothing; every query accesses the sources directly. Signal phases and vehicle positions update every 5 seconds and query results follow, with no synchronization or graph rebuild.',
        ],
        [
          'layers',
          'Shared IRIs enable fusion',
          'Records from different systems that map to the same IRI are the same entity in the graph. Questions no single source can answer can be queried directly on the fused graph.',
        ],
        [
          'database',
          'Mappings decide what is visible',
          'A mapping can expose hourly access-control totals without exposing individual records. Queries about people show aggregates by default, and the data itself stays in the source systems.',
        ],
      ] as const,
      readingTitle: 'Further reading',
      reading: [
        ['Ontop VKG', 'Virtual Knowledge Graph (OBDA) system documentation', 'https://ontop-vkg.org/'],
        ['W3C SOSA/SSN', 'Sensor and observation ontology', 'https://www.w3.org/TR/vocab-ssn/'],
        ['W3C OWL-Time', 'Time ontology', 'https://www.w3.org/TR/owl-time/'],
        [
          'OGC GeoSPARQL 1.1',
          'Spatial query standard',
          'https://docs.ogc.org/is/22-047r1/22-047r1.html',
        ],
        [
          'VKG × Urban Fusion Source',
          'Original VKG-Is-All-You-Need interactive example',
          'https://vkg-is-all-you-need.github.io/en/examples/city/',
        ],
      ] as const,
    },
  }[lang];

  const ui = {
    zh: {
      days: '日期',
      humidity: '湿度',
      queries: '示例查询',
      groups: '查询分组',
      people: '人物数据',
      peopleView: '人物数据的展示方式',
      aggregate: '聚合',
      detail: '明细（虚构）',
      results: '结果',
      sources: '数据源',
      connected: `${SOURCES.length} / ${SOURCES.length} 已接入`,
      need: '需要',
      presetsLabel: '快捷组合',
      presets: ['全部接入', '只接 GIS', '交通 + 气象', '人与出行'],
      sourcesHint: '关闭某个数据源，看看哪些结果会消失或退化。标记“需要”的是当前查询依赖的数据源。',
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
      hint: '查询结果按来源分层展示：底层是八个独立的数据源，经映射汇入虚拟知识图谱，顶层是本体。由多个数据源描述的同一实体在图谱层合并为一个节点。',
      hintGo: '查看分层视图',
      hintLater: '稍后再看',
      about: '介绍',
      ontologyLink: '本体与映射',
      tour: '导览',
      tourPrev: '上一步',
      tourNext: '下一步',
      tourSkip: '跳过导览',
    },
    en: {
      days: 'Day',
      humidity: 'humidity',
      queries: 'Example queries',
      groups: 'Query groups',
      people: 'People data',
      peopleView: 'How people data is shown',
      aggregate: 'Aggregate',
      detail: 'Detail (fictional)',
      results: 'Results',
      sources: 'Data sources',
      connected: `${SOURCES.length} / ${SOURCES.length} connected`,
      need: 'Needed',
      presetsLabel: 'Presets',
      presets: ['All sources', 'GIS only', 'Traffic + weather', 'People and mobility'],
      sourcesHint:
        'Switch off a source to see which results disappear or degrade. Sources marked "Needed" are used by the current query.',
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
      hint: 'The layered view arranges query results by source: the eight independent data sources at the bottom feed into the virtual knowledge graph through mappings, with the ontology on top. An entity described by several sources becomes a single node in the graph layer.',
      hintGo: 'Open the layered view',
      hintLater: 'Later',
      about: 'About',
      ontologyLink: 'Ontology and mappings',
      tour: 'Tour',
      tourPrev: 'Back',
      tourNext: 'Next',
      tourSkip: 'Skip tour',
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
                </div>
              </div>
              <div class="detail-card" data-city-card hidden aria-live="polite"></div>
            </div>

            <aside class="panel panel-queries" aria-label="${escapeHtml(ui.queries)}">
              <div class="group-tabs" role="tablist" aria-label="${escapeHtml(ui.groups)}">${groupTabsHtml}</div>
              <div class="queries">${queriesHtml}</div>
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
            </aside>

            <aside class="panel panel-sources" aria-label="${escapeHtml(ui.sources)}">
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

      <section class="section" aria-labelledby="rewrite-title">
        <div class="container">
          <header class="section-heading">
            <div>
              <h2 id="rewrite-title">${escapeHtml(pageText.rewriteTitle)}</h2>
              <p>${escapeHtml(pageText.rewriteDescription)}</p>
            </div>
          </header>
          ${rewritesHtml}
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

      <section class="section section-rule" aria-labelledby="mapping-title">
        <div class="container">
          <header class="section-heading">
            <div>
              <h2 id="mapping-title">${escapeHtml(pageText.mappingTitle)}</h2>
              <p>${escapeHtml(pageText.mappingDescription)}</p>
            </div>
          </header>
          <div class="mapping-grid">
            <div class="codebox">
              <p class="codebox-label">${escapeHtml(pageText.mappingLabel)}</p>
              <pre><code>${highlight(CITY_MAPPING)}</code></pre>
            </div>
            <div class="codebox">
              <p class="codebox-label">${escapeHtml(pageText.ontologyLabel)}</p>
              <pre><code>${highlight(CITY_ONTOLOGY)}</code></pre>
            </div>
          </div>
        </div>
      </section>

      <section class="section section-rule" aria-labelledby="points-title">
        <div class="container">
          <header class="section-heading">
            <div><h2 id="points-title">${escapeHtml(pageText.pointsTitle)}</h2></div>
          </header>
          <ul class="points" role="list">${pointsHtml}</ul>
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
