import type { EntityWikiDossier } from '../engine/cityWiki';
import { formatTime } from '../lib/city/time';
import { element as el } from './chatMarkdown';
import { renderDiagram } from './builderGraph';
import { diffNames, evolutionGraph, type Preview } from './evolutionGraph';
import { evolutionSnapshot } from './evolutionSnapshot';
import { currentLang, tr } from '../i18n/runtime';
import type { CityEngine } from '../engine/cityEngine';
import type { CityEvolutionResult } from '../engine/cityEvolution';
import {
  packs,
  HYDRO,
  ER,
  TIDAL,
  RED,
  baselinePolicy,
  alertSql,
  effectiveBundle,
  stepOf,
  storyOrder,
  type PackId,
} from '../engine/cityEvolutionPacks';
import { capacityViewSql, hotspotSql } from '../engine/evolutionData';
import { CITY_V11_HYDRO_EXT_DDL_SQL } from '../engine/citySchema';
import type { CityQueryId } from '../engine/semanticBundles';

type Commands = {
  engine: () => CityEngine | null | undefined;
  change: (ids: PackId[]) => Promise<CityEvolutionResult | undefined>;
  navigate: (mode: boolean) => void;
  inspect: (query: CityQueryId, key?: string) => void;
  sandbox: () => void;
};
function button(text: string, action: () => void, cls = '') {
  const b = el('button', text, cls);
  b.type = 'button';
  b.onclick = action;
  return b;
}
// Lines the pack adds to the composed ontology, mapping and shapes, plus the
// SQL it runs. Generated from the same strings the engine executes.
export function bundleDelta(id: PackId, active: readonly PackId[]) {
  const prior = active.filter((x) => x !== id);
  const before = effectiveBundle(prior),
    after = effectiveBundle([...prior, id]);
  // Compare whole Turtle statements (a subject line plus its indented continuation).
  const statements = (text: string) => {
    const out: string[] = [];
    for (const line of text.split('\n')) {
      if (!line.trim() || line.startsWith('@prefix') || line.trim().startsWith('#') || line.includes('"@zh'))
        continue;
      if (/^\s/.test(line) && out.length) out[out.length - 1] += '\n' + line;
      else out.push(line);
    }
    return out;
  };
  // The v1.1 files restate the whole model; keep only the flood terms the gauge adds.
  const relevant = (text: string) =>
    id !== HYDRO ||
    /Flood|WaterDepth|monitorsRoad|linkedPump|sensorStatus|madeBySensor/.test(text.split('\n')[0]);
  const added = (a: string, b: string) => {
    const seen = new Set(statements(a).map((x) => x.replace(/\s+/g, ' ')));
    return statements(b)
      .filter(
        (x) =>
          !seen.has(x.replace(/\s+/g, ' ')) && relevant(x) && !x.startsWith('<https://vkg.city/ontology/'),
      )
      .join('\n');
  };
  const sql = {
    [TIDAL]: hotspotSql,
    [ER]: capacityViewSql,
    [HYDRO]: CITY_V11_HYDRO_EXT_DDL_SQL,
    [RED]: alertSql,
  }[id];
  return [
    ['OWL', added(before.ontologyTurtle, after.ontologyTurtle)],
    ['R2RML', added(before.mappingTurtle, after.mappingTurtle)],
    ['SHACL', added(before.shaclTurtle, after.shaclTurtle)],
    ['SQL', sql.trim()],
  ].filter(([, text]) => text) as [string, string][];
}

function mappingTable(id: PackId, lang: 'zh' | 'en', active: readonly PackId[]) {
  const section = el('section', undefined, 'ev-map');
  const live = active.includes(id);
  const title = el('header');
  title.append(
    el(
      'strong',
      live
        ? tr('已生效的 R2RML 虚拟映射与对齐规则', 'Active R2RML mappings and alignment rules')
        : tr('待挂载的 R2RML 虚拟映射方案', 'Proposed R2RML mappings'),
    ),
  );
  if (live) title.append(el('span', tr('已生效', 'Active'), 'diff-added'));
  section.append(title);
  const head = el('div', undefined, 'ev-map-row ev-map-head');
  head.append(
    el('span', tr('底层源表 / 接口字段', 'Source Table / Feed Field')),
    el('span', tr('R2RML 虚拟映射与对齐逻辑', 'R2RML Virtual Mapping & Alignment')),
    el('span', tr('目标本体定义', 'Target Ontology Term')),
  );
  section.append(head);
  for (const row of packs[id].mapping) {
    const line = el('div', undefined, 'ev-map-row');
    const source = el('code', row.source);
    source.title = row.source;
    line.append(source, el('span', row[lang]), el('code', row.term));
    section.append(line);
  }
  const details = el('details', undefined, 'ev-source');
  details.append(
    el(
      'summary',
      tr(
        '查看增量 OWL / R2RML / SQL / SHACL 规范定义',
        'View incremental OWL, R2RML, SQL & SHACL definitions',
      ),
    ),
  );
  details.addEventListener('toggle', () => {
    if (!details.open || details.querySelector('pre')) return;
    for (const [label, text] of bundleDelta(id, active)) {
      details.append(el('small', label), el('pre', text));
    }
  });
  section.append(details);
  return section;
}
export function mountEvolution(root: HTMLElement, commands: Commands) {
  const modes = el('div', undefined, 'evolution-modes');
  const view = el('section', undefined, 'evolution-view');
  const tools = el('div', undefined, 'evolution-tools');
  const onboard = root.querySelector<HTMLButtonElement>('[data-evolve-v11]')!;
  const offboard = root.querySelector<HTMLButtonElement>('[data-switch-v10]')!;
  root.prepend(modes);
  root.append(view);
  root.querySelector('.evo-actions')!.after(tools);
  root.querySelector('.evo-desc')!.remove();
  let preview: Preview;
  let selected: PackId = TIDAL,
    busy = false,
    error = false;
  let receipt: CityEvolutionResult | undefined;
  const ids = () => commands.engine()?.getActivePacks() ?? [];
  function selectPack(id: PackId) {
    selected = id;
    preview = undefined;
    error = false;
    render();
  }
  async function toggleApplyPack(id?: PackId) {
    if (busy || !commands.engine()) return;
    busy = true;
    error = false;
    preview = undefined;
    if (id) selected = id;
    const active = ids();
    const next = !id ? [] : active.includes(id) ? active.filter((x) => x !== id) : [...active, id];
    render();
    try {
      const result = await commands.change(next);
      error = !result || result.rolledBack;
      if (result) receipt = result;
    } catch {
      error = true;
    } finally {
      busy = false;
      render();
    }
  }
  function verifyLiveEffect() {
    if (!ids().includes(selected)) return;
    if (selected === RED) {
      commands.inspect('queues', 'node:7');
    } else {
      commands.inspect(
        packs[selected].addedQueries[0],
        selected === HYDRO ? 'flood_sensor:FS-01' : selected === ER ? 'building:10' : undefined,
      );
    }
  }
  function menu(compact: boolean) {
    const list = el('div', undefined, 'evolution-list');
    const active = ids();
    for (const id of storyOrder) {
      const p = packs[id],
        copy = p[currentLang()];
      const on = active.includes(id);
      const item = button(
        '',
        () => {
          selectPack(id);
          if (compact) commands.navigate(true);
        },
        'pack-item',
      );
      item.dataset.pack = p.code;
      item.setAttribute('aria-pressed', String(selected === id));
      const text = el('span');
      text.append(el('strong', copy.title), el('small', copy.subtitle));
      item.append(el('b', String(stepOf(id))), text);
      const row = el('div', undefined, 'pack-row');
      row.append(item);
      if (compact) {
        const buttons = id === HYDRO ? [onboard, offboard] : [button('', () => void toggleApplyPack(id))];
        for (const b of buttons) {
          b.removeAttribute('data-i18n');
          b.className = 'pack-toggle';
          b.textContent = '';
          b.setAttribute('role', 'switch');
          b.setAttribute('aria-checked', String(on));
          b.setAttribute('aria-label', copy.title);
          b.title = on ? tr('停用', 'Disable') : tr('启用', 'Enable');
          b.dataset.togglePack = p.code;
          b.disabled = busy || !commands.engine();
          row.append(b);
        }
      } else if (on) item.append(el('i', tr('已启用', 'Enabled')));
      list.append(row);
    }
    return list;
  }
  function render(result?: CityEvolutionResult) {
    if (result) {
      receipt = result;
      preview = undefined;
    }
    const db = commands.engine();
    const active = ids();
    const live = active.includes(selected);
    if (live ? preview === 'draft' : preview === 'unload') preview = undefined;
    const unload = preview === 'unload';
    const lang = currentLang();
    const p = packs[selected],
      copy = p[lang];
    const build = button(tr('五步搭建', 'Build in 5 steps'), () => commands.navigate(false));
    const evolve = button(tr('动态演进', 'Live evolution'), () => commands.navigate(true));
    build.dataset.mode = 'build';
    evolve.dataset.mode = 'evolution';
    const enabled = root.dataset.mode === 'evolution';
    build.setAttribute('aria-pressed', String(!enabled));
    evolve.setAttribute('aria-pressed', String(enabled));
    modes.replaceChildren(build, evolve);
    tools.replaceChildren(
      menu(true),
      button(tr('查看变更图 ↗', 'View changes ↗'), () => commands.navigate(true), 'ev-link'),
    );
    if (receipt?.auditId)
      tools.append(
        el(
          'small',
          `PROV-O · ${tr('修订', 'Revision')} ${receipt.revision} · ${receipt.auditRecord?.entryHash.slice(0, 10)}`,
        ),
      );
    if (!enabled) {
      view.replaceChildren();
      return;
    }
    const sidebar = el('aside');
    const heading = el('header');
    heading.append(
      el('h2', tr('运行期本体演进', 'Runtime Ontology Evolution')),
      el('small', tr(`已启用 ${active.length} / 4`, `${active.length} of 4 active`)),
    );
    sidebar.append(heading, menu(false));
    if (active.length) {
      const reset = button(
        tr('重置为基线版本 (v1.0)', 'Reset to v1.0 baseline'),
        () => void toggleApplyPack(),
        'ev-reset',
      );
      reset.disabled = busy;
      sidebar.append(reset);
    }
    const body = el('div', undefined, 'ev-body');
    const intro = el('article');
    const actions = el('div', undefined, 'ev-actions');
    const apply = button(
      busy
        ? tr('处理中…', 'Working…')
        : live
          ? tr('停用并回退', 'Unload & revert')
          : tr('加载演进模块', 'Load module'),
      () => void toggleApplyPack(selected),
      live ? 'ev-unload' : 'ev-primary',
    );
    apply.dataset.applyPack = p.code;
    apply.disabled = busy || !db;
    const verify = button(
      tr('在三维运行态中查看', 'Inspect in 3D runtime'),
      () => void verifyLiveEffect(),
      live ? 'ev-primary' : '',
    );
    verify.dataset.verifyPack = p.code;
    verify.disabled = busy || !db || !live;
    const title = el('header');
    const names = el('div');
    names.append(el('small', copy.eyebrow), el('h1', copy.headline));
    actions.append(apply, verify);
    title.append(names, actions);
    const spec = el('div', undefined, 'ev-spec');
    const governance = selected === RED;
    const sections = [
      [
        governance
          ? tr('业务场景与规则演进诉求', 'Operational Context & Policy Requirements')
          : tr('业务场景与既有模型局限', 'Operational Context & Baseline Limitation'),
        copy.businessBackground,
      ],
      [
        governance
          ? tr('本体建模与统一治理设计', 'Ontology Modeling & Policy Governance')
          : tr('本体建模与虚拟映射设计', 'Ontology Modeling & Virtual Mapping Design'),
        copy.whatChanged,
      ],
    ];
    for (const [caption, content] of sections) {
      const column = el('section');
      column.append(el('h3', caption), el('p', content));
      spec.append(column);
    }
    intro.append(title, spec);
    if (error)
      intro.append(
        el(
          'p',
          tr(
            '更新未完成，请检查当前操作或安全规则。',
            'Check the current operation and safety limits before retrying.',
          ),
          'ev-error',
        ),
      );
    const strip = el('div', undefined, 'ev-strip');
    strip.append(
      el(
        'strong',
        live ? tr('已生效增量', 'Applied changes') : tr('待加载方案规格', 'Proposed changes'),
        live ? (governance ? 'diff-modified' : 'diff-added') : 'diff-baseline',
      ),
    );
    const metrics: [string, number][] = [
      [tr('既有表结构变更', 'Existing tables changed'), 0],
      [tr('数据源', 'Sources'), p.addedSources.length],
      [tr('本体类', 'Classes'), p.addedClasses.length],
      [tr('跨源关系', 'Cross-source links'), p.addedEdges.length],
      [tr('规则调整', 'Rule updates'), p.modifiedRules.length],
      [tr('查询与能力', 'Queries & tools'), p.addedQueries.length + p.addedCapabilities.length],
    ];
    metrics.forEach(([label, n], i) => {
      const item = el('div');
      const sign = !n || i === 4 ? '' : '+';
      item.append(el('b', sign + n + (i === 0 ? tr(' 张', '') : '')), el('span', label));
      if (n && live) item.className = i === 4 ? 'diff-modified' : 'diff-added';
      strip.append(item);
    });
    const diagram = el('section', undefined, 'ev-diagram');
    const graph = evolutionGraph(selected, active, preview);
    diagram.dataset.state = preview ?? (live ? 'active' : 'baseline');
    const bar = el('header');
    const badge = unload
      ? tr('回退差异', 'Unload delta')
      : live
        ? tr('当前生效本体', 'Active ontology')
        : preview
          ? tr('待加载草案（未生效）', 'Proposed changes (inactive)')
          : tr('当前基线本体（未加载此模块）', 'Baseline ontology (module inactive)');
    bar.append(el('strong', badge));
    const legend = el('div', undefined, 'ev-legend');
    for (const [tone, name] of Object.entries(diffNames(selected, preview))) {
      if (graph.nodes.some((node) => node.tone === tone)) legend.append(el('span', name, 'diff-' + tone));
    }
    const toggle = button(
      live
        ? unload
          ? tr('返回生效本体', 'Back to active ontology')
          : tr('预览回退差异', 'Preview unload delta')
        : preview
          ? tr('返回现行基线', 'Back to baseline')
          : tr('预览待加载草案', 'Preview proposed changes'),
      () => {
        preview = preview ? undefined : live ? 'unload' : 'draft';
        render();
      },
      'ev-link',
    );
    toggle.disabled = busy;
    bar.append(legend, toggle);
    diagram.append(bar);
    if (!live && !preview && selected !== RED) {
      const caption = {
        [TIDAL]: tr(
          '各业务库对象相互独立，尚未建立按通行走廊与 30 分钟时窗聚合的多元关系类。',
          'The source systems have no shared class for aggregating corridor activity in 30-minute windows.',
        ),
        [ER]: tr(
          '仅建模医院静态空间建筑与救护车驻点关联，尚未接入院内分时床位状态。',
          'The model links ambulances to the hospital building. It has no time-stamped bed counts.',
        ),
        [HYDRO]: tr(
          '道路仅维护气象降雨估算水深，尚未挂载物理水位计与逐次遥测观测类。',
          'Road depths come from rainfall estimates. The model has no gauges or individual readings.',
        ),
      };
      diagram.append(
        el('small', tr('现行基线状态（未加载）：', 'Baseline · ') + caption[selected], 'ev-caption'),
      );
    }
    if ((live || preview) && (selected === HYDRO || selected === TIDAL)) diagram.classList.add('ev-stacked');
    const svg = renderDiagram(graph, -1, '', undefined, 'diff');
    svg.setAttribute('aria-label', badge);
    const compact = el('div', undefined, 'ev-compact');
    const card = (key: string) => {
      const n = graph.nodes.find((n) => n.key === key)!;
      const box = el('span', n.label, 'diff-' + n.tone);
      if (n.tag) box.prepend(el('small', n.tag));
      box.append(el('small', n.subtitle));
      return box;
    };
    for (const node of graph.nodes) {
      if (!graph.links.some((l) => node.key === l.src || node.key === l.dst)) compact.append(card(node.key));
    }
    for (const link of graph.links) {
      const row = el('div');
      row.append(card(link.src), el('small', link.label + ' →', 'diff-' + link.diff), card(link.dst));
      compact.append(row);
    }
    diagram.append(svg, compact);
    const bottom = el('footer');
    const revision = db?.getStateRevision();
    bottom.append(
      el('strong', copy.impactMetrics),
      el(
        'small',
        revision
          ? `${tr('修订', 'Revision')} ${revision} · ${
              active.length
                ? tr('已启用 ', 'Enabled ') +
                  storyOrder
                    .filter((x) => active.includes(x))
                    .map(stepOf)
                    .join(' + ')
                : 'v1.0'
            }`
          : tr('城市数据载入中…', 'Loading city data…'),
      ),
    );
    body.append(intro, strip);
    if (db?.isReady() && !busy && (live || governance)) {
      const output = el('div', tr('正在读取运行态…', 'Reading runtime data…'), 'ev-output');
      output.setAttribute('role', 'status');
      body.append(output);
      const id = selected;
      // Each render owns its output node. A late read cannot replace a newer
      // module, language, preview or revision.
      void evolutionSnapshot(db, id)
        .then((snapshot) => {
          if (!output.isConnected) return;
          if (!snapshot) throw new Error('No observation');
          output.replaceChildren();
          if (live) {
            const version = id === HYDRO ? ' · ' + db.getActiveVersion() : '';
            const banner = el('div', undefined, 'ev-snapshot');
            banner.append(
              el(
                'strong',
                tr(
                  `模块已生效（PROV-O 修订 #${revision}${version}）`,
                  `Module active (PROV-O revision #${revision}${version})`,
                ),
              ),
              el('span', snapshot.text),
            );
            output.append(banner);
          }
          if (snapshot.proof) {
            const { before, current, greenMin } = snapshot.proof;
            const test = el('div', undefined, 'ev-proof');
            const trial = (pass: boolean) =>
              pass
                ? tr('18 秒配时试算校验通过', '18 s trial passed')
                : tr('18 秒被 SHACL 拦截', 'SHACL blocked the 18 s trial');
            const prior = baselinePolicy.greenMin;
            if (before !== undefined)
              test.append(
                el(
                  'div',
                  tr(`修订前（${prior} 秒下限）：`, `Before (${prior} s minimum) · `) + trial(before),
                  'diff-baseline',
                ),
              );
            test.append(
              el(
                'div',
                (live
                  ? tr(`当前已生效（${greenMin} 秒下限）：`, `Active (${greenMin} s minimum) · `)
                  : tr(`现行基线（下限 ${greenMin} 秒）：`, `Baseline (${greenMin} s minimum) · `)) +
                  trial(current),
                live ? 'diff-modified' : 'diff-baseline',
              ),
            );
            if (!live) test.append(el('small', tr('20 秒下限待加载', '20 s minimum pending')));
            test.append(button(tr('验证 18 秒配时', 'Validate 18 s green'), () => render(), 'ev-link'));
            test.append(button(tr('打开事务沙箱 ↗', 'Open sandbox ↗'), commands.sandbox, 'ev-link'));
            output.append(test);
          }
        })
        .catch(() => {
          output.textContent = tr('运行态数据暂不可用。', 'Runtime data is unavailable.');
        });
    }
    body.append(diagram, mappingTable(selected, lang, active));
    body.append(bottom);
    view.replaceChildren(sidebar, body);
  }
  return { render, selectPack };
}

export function renderCapacity(card: HTMLElement, wiki: EntityWikiDossier) {
  const prev = card.querySelector<HTMLElement>('.er-capacity');
  const fact = wiki.facts.find((f) => f.capacity);
  const snapshot = fact?.capacity;
  if (!snapshot || !fact) {
    prev?.remove();
    return;
  }
  const stamp = [
    snapshot.observed_at,
    snapshot.available,
    snapshot.beds,
    snapshot.eta_minutes,
    currentLang(),
  ].join('|');
  if (prev?.dataset.stamp === stamp) return;
  prev?.remove();
  const section = el('section', undefined, 'er-capacity');
  section.dataset.stamp = stamp;
  section.append(
    el('strong', tr(fact.labelZh, fact.labelEn)),
    el('small', tr('本地模拟 REST 接口', 'Simulated REST feed') + ' · ' + formatTime(snapshot.observed_at)),
    el(
      'b',
      tr(
        `余床 ${snapshot.available} / ${snapshot.beds} 张`,
        `${snapshot.available} of ${snapshot.beds} beds free`,
      ),
    ),
    el('b', tr(`到院 ${snapshot.eta_minutes} 分钟`, `ETA ${snapshot.eta_minutes} min`)),
  );
  card.querySelector('.wiki-body')?.prepend(section);
}
