import { handoff, proofEntry } from './rcaView';
import { citationReferences, element, entityButton, renderChatMarkdown } from './chatMarkdown';
import { resolveWikiCitations, type WikiCitation } from '../engine/cityWiki';
import { currentLang, tr } from '../i18n/runtime';
import { formatByokError } from '../i18n/domain';
import { formatTime } from '../lib/city/time';
import { prompts, runBuiltin } from '../engine/builtinAssistant';
import {
  runByokAgentTurn,
  loadByokConfig,
  saveByokConfig,
  testByokConnection,
  validateByokBaseUrl,
} from '../engine/byokClient';
import { getToolDescriptor, type ToolContext, type ToolInvocationResult } from '../engine/toolRegistry';
import type { ActionProposal } from '../engine/cityActions';
import type { PlaybookStepLog } from '../engine/playbooks';

interface Turn {
  question: string;
  starter?: number;
  endpoint?: string;
  model?: string;
  reply?: string;
  citations: Map<string, WikiCitation>;
  error?: string;
  results: ToolInvocationResult[];
  steps: PlaybookStepLog[];
}

interface ConsoleHost {
  context(): ToolContext;
  lock(work: () => Promise<void>): Promise<void>;
  open(): void;
  close(): void;
  startTurn(): void;
  clear(): Promise<void>;
  present(p: ActionProposal, steps: PlaybookStepLog[], slot: HTMLElement): Promise<void>;
  focus(key: string): void;
  time(t: number): void;
}

const paths = [
  'M3 18V6m6 12V9m6 9V3m6 15v-5',
  'M5 20c0-4 3-6 7-6s7 2 7 6M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  'M4 7h13v6a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6V7Zm13 1h2a3 3 0 0 1 0 6h-2M8 4V2m5 2V2',
  'M5 18C1 8 10 5 21 3c-1 11-4 19-16 15Zm-2 3 12-12',
  'M4 7h16M4 17h16M9 4v6m6 4v6',
];
const sparkPath = 'M10 3c0 6-2 8-8 9 6 1 8 3 8 9 1-6 3-8 9-9-6-1-8-3-9-9ZM19 2v6m-3-3h6';
const svgAttrs = {
  width: '18',
  height: '18',
  viewBox: '0 0 24 24',
  stroke: 'currentColor',
  'stroke-width': '1.8',
  fill: 'none',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  'aria-hidden': 'true',
};
function icon(d: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries(svgAttrs)) svg.setAttribute(key, value);
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

function suggestions() {
  return prompts.map(([zh, en], i) => {
    const button = element('button');
    button.type = 'button';
    button.dataset.promptChip = String(i);
    button.append(icon(paths[i] ?? paths[0]), element('span', tr(zh, en)));
    return button;
  });
}

function resultList(result: ToolInvocationResult) {
  const rows = result.rows!;
  const traffic = result.toolId === 'get_traffic_overview';
  const timeline = result.toolId === 'trace_person_day';
  const list = element('ol', undefined, 'cp-list' + (timeline ? ' cp-day' : traffic ? ' cp-traffic' : ''));
  list.dataset.chatList = '';
  rows.forEach((r, i) => {
    const li = element('li');
    if (r.time !== undefined) {
      const jump = element('button', formatTime(r.time));
      jump.type = 'button';
      jump.dataset.chatTime = String(r.time);
      li.append(jump);
    } else if (traffic) li.append(element('b', String(i + 1)));
    const label = tr(r.zh, r.en);
    if (r.key) {
      const button = element('button', label + ' ↗');
      button.type = 'button';
      button.dataset.chatEntity = r.key;
      li.append(button);
    } else li.append(element('span', label));
    if (traffic) {
      const bar = element('i');
      bar.style.setProperty(
        '--bar',
        Math.round((Number(r.value) / Math.max(1, Number(rows[0]?.value))) * 100) + '%',
      );
      li.append(bar);
    }
    const metric = result.rca?.nodes[i]?.metricLabel[currentLang()] ?? r.value;
    if (metric !== undefined) li.append(element('strong', metric + (traffic ? tr(' 辆', ' cars') : '')));
    list.append(li);
  });
  return list;
}

function dataTable(rows: Record<string, unknown>[]) {
  const wrap = element('div', undefined, 'cp-table');
  const table = element('table');
  const keys = Object.keys(rows[0]);
  const header = table.createTHead().insertRow();
  header.append(...keys.map((k) => element('th', k)));
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    tr.append(...keys.map((k) => element('td', String(row[k] ?? '—').slice(0, 100))));
  }
  wrap.append(table);
  return wrap;
}

function evidence(turn: Turn) {
  const proof = element('details', undefined, 'cp-proof');
  proof.dataset.chatEvidence = '';
  proof.append(
    element('summary', tr('工具与 SQL', 'Tools and SQL') + ' · ' + turn.steps.length),
  );
  turn.steps.forEach((s, i) => {
    const r = turn.results.find((r) => r.toolId === s.toolId && r.summaryEn === s.summaryEn);
    const section = element('section');
    section.append(
      element('b', i + 1 + ' · ' + s.toolId),
      element('p', tr(s.summaryZh, s.summaryEn)),
      element('pre', JSON.stringify(s.args ?? {})),
    );
    if (r?.rca) section.append(...r.rca.evidence.map(proofEntry));
    if (r?.sql) section.append(element('pre', r.sql));
    if (r && ['query_city_sql', 'describe_city_ontology_and_schema', 'run_vkg_query'].includes(r.toolId)) {
      section.append(element('pre', JSON.stringify(r.data, null, 2)));
    }
    proof.append(section);
  });
  return proof;
}

function report(turn: Turn) {
  const question =
    turn.starter === undefined ? turn.question : tr(prompts[turn.starter][0], prompts[turn.starter][1]);
  const ask = element('p', question, 'cp-ask');
  const article = element('article', undefined, 'cp-answer');
  article.dataset.byokOutput = '';
  const author = element('div', undefined, 'cp-author');
  author.append(icon(sparkPath), turn.model ?? tr('内置 VKG 助手', 'Built-in VKG assistant'));
  article.append(author);
  const result = turn.results.at(-1);
  if (turn.error) article.append(element('p', formatByokError(turn.error, currentLang()), 'cp-copy is-error'));
  else if (turn.reply) article.append(renderChatMarkdown(turn.reply, turn.citations, currentLang()));
  else if (result?.rca)
    article.append(renderChatMarkdown(tr(result.summaryZh,result.summaryEn),turn.citations,currentLang()));
  else if (result)
    article.append(
      element(
        'p',
        result.proposal
          ? tr(result.proposal.conforms ? 'SHACL 校验通过' : 'SHACL 拦截', result.proposal.conforms ? 'SHACL passed' : 'SHACL blocked')
          : tr(result.summaryZh, result.summaryEn),
        'cp-copy',
      ),
    );

  const visible = [...turn.results].reverse().find((r) => r.rows?.length);
  const used = new Set(visible?.rows?.map((r) => r.key));
  const cited = new Set([...turn.citations.values()].map((c) => c.key));
  const chips = new Map(turn.results.flatMap((r) => r.chips ?? []).map((c) => [c.key, c]));
  const buttons = element('div', undefined, 'cp-chips');
  for (const c of chips.values()) {
    if (
      !cited.has(c.key) &&
      (!used.has(c.key) || (visible?.toolId === 'trace_person_day' && /^(person|company):/.test(c.key)))
    ) {
      buttons.append(entityButton(c, currentLang()));
    }
  }
  if (buttons.childElementCount) article.append(buttons);
  if (visible) article.append(resultList(visible));
  const sql = turn.results.find((r) => r.toolId === 'query_city_sql');
  const rows = (sql?.data.rows as Record<string, unknown>[] | undefined)?.slice(0, 6);
  if (rows?.length) article.append(dataTable(rows));
  if (turn.steps.length) article.append(evidence(turn));
  const diagnosis = [...turn.results].reverse().find(r => r.rca)?.rca;
  if (diagnosis && !turn.error && !result?.proposal) {
    const story = diagnosis.story[currentLang()];
    if (turn.reply && !turn.reply.includes(story)) {
      const context = element('section', undefined, 'rca-story');
      context.append(element('strong', tr('背景与来龙去脉', 'Incident story')), element('p', story));
      article.append(context);
    }
    article.append(handoff(diagnosis));
  }
  const slot = element('div');
  slot.dataset.decision = '';
  article.append(slot);
  return [ask, article];
}

export function setupCopilot(root: HTMLElement, host: ConsoleHost, signal: AbortSignal) {
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const panel = get('[data-copilot]');
  const stage = get('[data-city-stage]');
  const thread = get('[data-chat-thread]');
  const output = get('[data-chat-output]');
  const editor = get<HTMLTextAreaElement>('[data-byok-prompt]');
  const settings = get<HTMLDetailsElement>('[data-byok-dialog]');
  const base = get<HTMLInputElement>('[data-byok-baseurl]');
  const model = get<HTMLInputElement>('[data-byok-model]');
  const key = get<HTMLInputElement>('[data-byok-apikey]');
  const status = get('[data-byok-status]');
  const send = get<HTMLButtonElement>('[data-byok-send]');
  const stop = get('[data-chat-stop]');
  const starters = get('[data-chat-starters]');
  const progress = get('[data-chat-progress]');
  const turns: Turn[] = [];
  const cfg = loadByokConfig();
  base.value = cfg.baseUrl;
  model.value = cfg.model;
  let connection: 'testing' | 'saved' | 'connected' | null = null;
  let failure = '';
  let running: AbortController | undefined;
  let testing: AbortController | undefined;
  let task = '';
  let generation = 0;
  let historyStart = 0;
  const config = () => ({ baseUrl: base.value.trim(), model: model.value.trim() });
  const badge = () => {
    const own = !!key.value.trim();
    get('[data-chat-model]').textContent = own
      ? (connection === 'connected' ? tr('已连接 · ', 'Connected · ') : '') + model.value
      : tr('内置 VKG', 'Built-in VKG');
    get('[data-chat-model]').classList.toggle('is-error', !!failure);
    status.classList.toggle('is-error', !!failure);
    status.textContent = failure
      ? formatByokError(failure, currentLang())
      : connection === 'testing'
        ? tr('正在连接…', 'Connecting…')
        : connection === 'connected'
          ? tr('连接成功 · ', 'Connected · ') + model.value
          : connection === 'saved'
            ? tr('已记住地址和模型，密钥仅留在本页。', 'URL and model saved. Key stays in memory.')
            : '';
    get<HTMLButtonElement>('[data-byok-test]').disabled = !!testing;
  };
  const inputChanged = () => {
    testing?.abort();
    testing = undefined;
    failure = '';
    connection = null;
    historyStart = turns.length;
    badge();
  };
  for (const el of [base, model, key])
    el.addEventListener(
      'input',
      () => {
        if (el === base) key.value = '';
        inputChanged();
      },
      { signal },
    );
  const busy = () => {
    send.hidden = !!running;
    stop.hidden = !running;
    progress.hidden = !running;
    const desc = getToolDescriptor(task);
    progress.textContent = desc
      ? tr('正在' + desc.labelZh, desc.labelEn) + '…'
      : key.value.trim()
        ? tr('正在等待模型回应…', 'Waiting for the model…')
        : tr('正在读取城市实况…', 'Reading city data…');
    panel.querySelectorAll<HTMLButtonElement>('[data-prompt-chip]').forEach((b) => (b.disabled = !!running));
  };
  const refresh = () => {
    const selected = output.querySelector('[data-proposal-card]');
    const index = selected
      ? Array.from(output.querySelectorAll('[data-decision]')).indexOf(selected.parentElement!)
      : -1;
    const opened = [...output.querySelectorAll<HTMLDetailsElement>('[data-chat-evidence]')].map((d) => d.open);
    const y = thread.scrollTop;
    output.replaceChildren(...turns.flatMap(report));
    output
      .querySelectorAll<HTMLDetailsElement>('[data-chat-evidence]')
      .forEach((d, i) => (d.open = !!opened[i]));
    if (selected && index >= 0) output.querySelectorAll('[data-decision]')[index]?.append(selected);
    get('[data-chat-intro]').hidden = !!turns.length || !!running;
    starters.replaceChildren(...suggestions());
    starters.hidden = !!turns.length || !!running;
    get('[data-chat-examples]').hidden = !turns.length;
    thread.scrollTop = y;
    badge();
    busy();
  };
  const open = (show: boolean) => {
    panel.hidden = !show;
    stage.classList.toggle('copilot-on', show);
    document
      .querySelectorAll('header [data-copilot-launch]')
      .forEach((b) => b.setAttribute('aria-expanded', String(show)));
    if (show) {
      host.open();
      (window.innerWidth > 1080 ? stage : panel).scrollIntoView({ block: 'center', behavior: 'instant' });
      editor.focus({ preventScroll: true });
    } else {
      settings.open = false;
      running?.abort();
      if (testing) inputChanged();
      host.close();
    }
  };
  const clear = async () => {
    generation++;
    running?.abort();
    turns.length = historyStart = 0;
    editor.value = '';
    await host.clear();
    refresh();
  };
  const submit = async (starter?: number) => {
    const question = starter === undefined ? editor.value.trim() : tr(prompts[starter][0], prompts[starter][1]);
    if (!question || running || send.disabled) return;
    await host.lock(async () => {
      const token = generation;
      const control = new AbortController();
      running = control;
      task = '';
      const ctx = host.context();
      const external = !!key.value.trim();
      const turn: Turn = {
        question,
        starter,
        citations: new Map(),
        results: [],
        steps: [],
        ...(external ? { model: model.value, endpoint: base.value } : {}),
      };
      const previous = turns.at(-1)?.results.at(-1)?.chips?.[0]?.key;
      const history = turns
        .slice(historyStart)
        .filter((t) => t.reply && t.endpoint === base.value && t.model === model.value)
        .flatMap((t) => [
          { role: 'user' as const, content: t.question },
          { role: 'assistant' as const, content: t.reply! },
        ]);
      turns.push(turn);
      settings.open = false;
      editor.value = '';
      refresh();
      thread.scrollTop = thread.scrollHeight;
      host.startTurn();
      ctx.signal = control.signal;
      ctx.progress = (id) => {
        task = id;
        busy();
      };
      ctx.onResult = (result, args) => {
        turn.results.push(result);
        turn.steps.push({
          stepIndex: turn.steps.length + 1,
          toolId: result.toolId,
          kind: result.kind,
          args,
          summaryZh: result.summaryZh,
          summaryEn: result.summaryEn,
          impactedEntities: result.impactedEntities,
        });
      };
      let proposal: ActionProposal | undefined;
      try {
        if (external) {
          const res = await runByokAgentTurn({
            prompt: question,
            apiKey: key.value.trim(),
            config: config(),
            history,
            ctx,
            lang: currentLang(),
          });
          turn.steps = res.steps;
          proposal = res.proposal ?? undefined;
          if (res.ok && res.replyText) {
            turn.citations = await resolveWikiCitations(
              ctx.pg,
              ctx.activeVersion,
              ctx.detail,
              citationReferences(res.replyText),
            );
            turn.reply = res.replyText;
          }
          if (!res.ok) turn.error = res.errorMessage;
          else if (turn.endpoint === base.value && turn.model === model.value) connection = 'connected';
        } else {
          // Yield a paint for local SQL work, even when data is already cached.
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const result = await runBuiltin(question, ctx, previous);
          if ('rca' in result && result.rca)
            turn.citations = await resolveWikiCitations(ctx.pg,ctx.activeVersion,ctx.detail,result.impactedEntities);
          proposal = result.proposal ?? undefined;
        }
        if (control.signal.aborted) throw Error('Cancelled');
      } catch (e) {
        turn.error = control.signal.aborted ? 'Cancelled' : e instanceof Error ? e.message : 'Failed';
        if (proposal) await ctx.actionEngine.cancelProposal(proposal.proposalId);
        proposal = undefined;
      } finally {
        running = undefined;
        busy();
      }
      if (generation !== token || signal.aborted) return;
      refresh();
      thread.scrollTop = thread.scrollHeight;
      if (proposal)
        await host.present(
          proposal,
          turn.steps,
          output.querySelectorAll<HTMLElement>('[data-decision]')[turns.length - 1],
        );
      // Align the author line inside this scrollport, without moving the map
      // or the page. For short answers the browser clamps to the end.
      const latest = output.lastElementChild;
      if (latest && !panel.hidden) {
        const inset = parseFloat(getComputedStyle(thread).paddingTop);
        thread.scrollTop += latest.getBoundingClientRect().top - thread.getBoundingClientRect().top - inset;
      }
      if (turn.error && external && turn.error !== 'Cancelled') {
        failure = turn.error;
        connection = null;
        badge();
      }
    });
  };

  const test = async () => {
    const control = new AbortController();
    testing = control;
    connection = 'testing';
    failure = '';
    badge();
    const result = await testByokConnection({ ...config(), apiKey: key.value, signal: control.signal });
    if (control.signal.aborted) return;
    testing = undefined;
    connection = result.ok ? 'connected' : null;
    failure = result.ok ? '' : result.message;
    badge();
  };
  const shortcut = get('[data-copilot-launch]');
  settings.addEventListener('toggle', () => {
    shortcut.setAttribute('aria-expanded', String(settings.open));
  }, { signal });
  for (const b of document.querySelectorAll('[data-copilot-launch]'))
    b.addEventListener('click', () => {
      const configure = b === shortcut;
      if (configure && settings.open) {
        settings.open = false;
        return;
      }
      open(panel.hidden || configure);
      if (configure) {
        settings.open = true;
        base.focus({ preventScroll: true });
      }
    }, { signal });
  panel.addEventListener(
    'click',
    (e) => {
      const b = (e.target as Element).closest('button');
      if (!b) return;
      const d = b.dataset;
      if ('chatClose' in d) open(false);
      else if ('chatClear' in d) void clear();
      else if ('chatStop' in d) running?.abort();
      else if ('chatExamples' in d) {
        starters.hidden = !starters.hidden;
        thread.scrollTop = thread.scrollHeight;
      } else if ('promptChip' in d) void submit(Number(d.promptChip));
      else if ('byokSend' in d) void submit();
      else if ('byokTest' in d) void test();
      else if ('byokClose' in d) settings.open = false;
      else if ('chatBuiltin' in d) {
        key.value = '';
        inputChanged();
        settings.open = false;
      } else if ('byokSave' in d) {
        try {
          validateByokBaseUrl(base.value);
          if (!model.value.trim()) throw Error('Missing credentials');
          saveByokConfig(config());
          connection = connection === 'connected' ? connection : 'saved';
          failure = '';
        } catch (error) {
          failure = String(error);
        }
        badge();
      } else if (d.preset) {
        const preset = presets[d.preset];
        base.value = preset[0];
        base.placeholder = d.preset === 'gateway' ? 'http://<LAN IP>:<port>/v1' : preset[0];
        model.value = preset[1];
        key.value = '';
        inputChanged();
        (base.value ? key : base).focus();
      } else if (d.chatEntity) host.focus(d.chatEntity);
      else if (d.chatTime) host.time(Number(d.chatTime));
    },
    { signal },
  );
  editor.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void submit();
      }
    },
    { signal },
  );
  signal.addEventListener(
    'abort',
    () => {
      running?.abort();
      testing?.abort();
      key.value = '';
    },
    { once: true },
  );
  refresh();
  return { refresh, clear, open, visible: () => !panel.hidden };
}

const presets: Record<string, [string, string]> = {
  openai: ['https://api.openai.com/v1', 'gpt-4o-mini'],
  deepseek: ['https://api.deepseek.com/v1', 'deepseek-chat'],
  ollama: ['http://localhost:11434/v1', 'llama3.2'],
  gateway: ['', ''],
};
