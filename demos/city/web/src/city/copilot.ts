import { handoff, proofEntry } from './rcaView';
import { citationReferences, element, entityButton, renderChatMarkdown } from './chatMarkdown';
import { resolveWikiCitations } from '../engine/cityWiki';
import { currentLang, tr } from '../i18n/runtime';
import { tCity } from '../i18n/dict';
import { formatByokError } from '../i18n/domain';
import { formatTime } from '../lib/city/time';
import { prompts } from '../engine/builtinAssistant';
import { testByokConnection } from '../engine/byokClient';
import { answerData, CopilotSession, type Turn } from './copilotSession';
import { getToolDescriptor, type ToolContext, type ToolInvocationResult } from '../engine/toolRegistry';
import type { ActionProposal } from '../engine/cityActions';
import type { PlaybookStepLog } from '../engine/playbooks';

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
  'M9 4h6v5h5v6h-5v5H9v-5H4V9h5Z',
  'M12 2C10 6 5 11 5 15a7 7 0 0 0 14 0c0-4-5-9-7-13ZM9 15a3 3 0 0 0 3 3',
  'M3 17l6-6 4 4 8-9m-7 0h7v7',
  'M4 6a8 3 0 1 0 16 0a8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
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
    if (zh.startsWith('SELECT')) button.className = 'cp-sql-example';
    button.append(icon(paths[i] ?? paths[0]), element('span', tr(zh, en)));
    return button;
  });
}

function resultList(result: ToolInvocationResult, rows = result.rows!) {
  const catalog = result.toolId === 'search_entities' || result.toolId === 'locate_on_map';
  const traffic = result.toolId === 'get_traffic_overview';
  const timeline = result.toolId === 'trace_person_day';
  const list = element('ol', undefined, 'cp-list' + (timeline ? ' cp-day' : traffic ? ' cp-traffic' : ''));
  if (catalog) list.classList.add('cp-catalog');
  list.dataset.chatList = '';
  rows.forEach((r, i) => {
    const li = element('li');
    if (r.color) {
      const swatch = element('i', undefined, 'cp-swatch');
      swatch.style.backgroundColor = r.color;
      li.append(swatch);
    }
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
    if (r.group) {
      li.className = 'cp-group';
      li.append(entityButton(r.group, currentLang()));
    }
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
    tr.append(
      ...keys.map((k) => {
        const v = row[k];
        const isTime =
          /^(?:sim_time|start_time|end_time|request_time|pickup_time|arrive_time|tap_time|purchase_time)$/i.test(
            k,
          );
        const display =
          isTime && typeof v === 'number' && v >= 0 && v <= 604800
            ? k === 'end_time' && v > 0 && v % 86400 === 0
              ? '24:00'
              : formatTime(v)
            : String(v ?? '—');
        return element('td', display.slice(0, 100));
      }),
    );
  }
  wrap.append(table);
  return wrap;
}

function evidence(turn: Turn) {
  const proof = element('details', undefined, 'cp-proof');
  proof.dataset.chatEvidence = '';
  proof.append(element('summary', tr('工具与 SQL', 'Tools and SQL') + ' · ' + turn.steps.length));
  const results = [...turn.results];
  turn.steps.forEach((s, i) => {
    const r = results.find((r) => r.toolId === s.toolId && r.summaryEn === s.summaryEn);
    if (r) results.splice(results.indexOf(r), 1);
    const section = element('section');
    section.append(
      element('b', i + 1 + ' · ' + s.toolId),
      element('p', tr(s.summaryZh, s.summaryEn)),
      element('pre', JSON.stringify(s.args ?? {})),
    );
    if (r?.rca) section.append(...r.rca.evidence.map(proofEntry));
    if (r?.sql) section.append(element('pre', r.sql));
    if (r) {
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
  if (turn.error)
    article.append(element('p', formatByokError(turn.error, currentLang()), 'cp-copy is-error'));
  else if (turn.reply) article.append(renderChatMarkdown(turn.reply, turn.citations, currentLang()));
  else if (result && (result.rca || turn.citations.size))
    article.append(renderChatMarkdown(tr(result.summaryZh, result.summaryEn), turn.citations, currentLang()));
  else if (result)
    article.append(
      element(
        'p',
        result.proposal
          ? tr(
              result.proposal.conforms ? 'SHACL 校验通过' : 'SHACL 拦截',
              result.proposal.conforms ? 'SHACL passed' : 'SHACL blocked',
            )
          : tr(result.summaryZh, result.summaryEn),
        'cp-copy',
      ),
    );

  const { visible, rows } = answerData(turn);
  const used = new Set(visible?.rows?.flatMap((r) => [r.key, r.group?.key]));
  const cited = new Set([...turn.citations.values()].map((c) => c.key));
  const chips = new Map(turn.results.flatMap((r) => r.chips ?? []).map((c) => [c.key, c]));
  const buttons = element('div', undefined, 'cp-chips');
  for (const c of chips.values()) {
    if (turn.error || buttons.childElementCount >= 8 || (turn.endpoint && cited.size && !visible)) continue;
    if (
      !cited.has(c.key) &&
      (!used.has(c.key) || (visible?.toolId === 'trace_person_day' && /^(person|company):/.test(c.key)))
    ) {
      buttons.append(entityButton(c, currentLang()));
    }
  }
  if (buttons.childElementCount) article.append(buttons);
  if (visible) {
    const items = visible.rows!;
    const count = visible.toolId === 'trace_company_people_days' ? 6 : 5;
    if (turn.endpoint && items.length > count) {
      const more = element('details', undefined, 'cp-more');
      more.append(
        element('summary', tr('展开全部', 'Show all') + ' (' + items.length + ')'),
        resultList(visible),
      );
      article.append(resultList(visible, items.slice(0, count)), more);
    } else article.append(resultList(visible));
  }
  if (rows?.length) article.append(dataTable(rows));
  if (turn.steps.length) article.append(evidence(turn));
  const diagnosis = [...turn.results].reverse().find((r) => r.rca)?.rca;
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
  const session = new CopilotSession();
  const { turns } = session;
  const examples = get<HTMLButtonElement>('[data-chat-examples]');
  const tray = get('[data-chat-tray]');
  const modes = panel.querySelectorAll<HTMLButtonElement>('[data-chat-mode]');
  const confirmation = get('[data-byok-confirmation]');
  const modelStatus = get('[data-chat-model]');
  let connection: 'testing' | 'saved' | 'connected' | null = null;
  let failure = '';
  let running: AbortController | undefined;
  let testing: AbortController | undefined;
  let task = '';
  let generation = 0;
  let dirty = false;

  const fillConfig = () => {
    base.value = session.config.baseUrl;
    model.value = session.config.model;
    key.value = session.keyFor(base.value);
    dirty = false;
  };
  fillConfig();
  const badge = () => {
    const external = session.mode === 'external';
    const lang = currentLang();
    const name = session.config.model;
    modelStatus.textContent = external
      ? (failure
          ? tr('请求异常 · ', 'Request failed · ')
          : connection === 'connected'
            ? tr('已连接 · ', 'Connected · ')
            : '') + name
      : session.configured
        ? tCity(lang, 'chat.saved', { model: name })
        : tCity(lang, 'chat.builtin');
    modelStatus.title = modelStatus.textContent;
    modelStatus.classList.toggle('is-error', external && !!failure);
    for (const button of modes)
      button.setAttribute('aria-pressed', String(button.dataset.chatMode === session.mode));
    status.classList.toggle('is-error', !!failure);
    status.textContent = failure
      ? formatByokError(failure, lang)
      : connection === 'testing'
        ? tr('正在连接…', 'Connecting…')
        : connection === 'connected'
          ? tr('连接成功 · ', 'Connected · ') + name
          : connection === 'saved'
            ? tr('已记住地址和模型，密钥仅留在本页。', 'URL and model saved. Key stays in memory.')
            : '';
    get<HTMLButtonElement>('[data-byok-test]').disabled = !!testing;
  };
  const stopTest = () => {
    testing?.abort();
    testing = undefined;
    if (connection === 'testing') connection = null;
  };
  const inputChanged = () => {
    dirty = true;
    stopTest();
    confirmation.hidden = true;
    failure = '';
    connection = null;
    badge();
  };
  for (const el of [base, model, key])
    el.addEventListener(
      'input',
      () => {
        // An unfinished gateway draft must never inherit another endpoint's key.
        if (el === base) key.value = session.keyFor(base.value);
        inputChanged();
      },
      { signal },
    );

  const applyConfig = (persist = false) => {
    try {
      session.configure({ baseUrl: base.value, model: model.value }, key.value, persist);
      if (persist && connection !== 'connected') connection = 'saved';
      failure = '';
      fillConfig();
      badge();
      return true;
    } catch (error) {
      failure = String(error);
      badge();
      return false;
    }
  };
  const closeSettings = () => {
    stopTest();
    // A complete form works without saving. Keep the previous usable pair
    // when the user closes an unfinished edit.
    if (dirty && key.value.trim()) applyConfig();
    if (dirty && session.configured) fillConfig();
    confirmation.hidden = true;
    settings.open = false;
    badge();
  };
  const showExamples = (show: boolean) => {
    session.examplesOpen = show;
    tray.hidden = !show;
    examples.setAttribute('aria-expanded', String(show));
    if (show) tray.scrollTop = 0;
  };
  const busy = () => {
    send.hidden = !!running;
    stop.hidden = !running;
    progress.hidden = !running;
    const desc = getToolDescriptor(task);
    progress.textContent = desc
      ? tr('正在' + desc.labelZh, desc.labelEn) + '…'
      : turns.at(-1)?.endpoint
        ? tr('正在等待模型回应…', 'Waiting for the model…')
        : tr('正在读取城市实况…', 'Reading city data…');
    panel.querySelectorAll<HTMLButtonElement>('[data-prompt-chip]').forEach((b) => (b.disabled = !!running));
  };
  const refresh = () => {
    const selected = output.querySelector('[data-proposal-card]');
    const index = selected
      ? Array.from(output.querySelectorAll('[data-decision]')).indexOf(selected.parentElement!)
      : -1;
    const opened = [...output.querySelectorAll<HTMLDetailsElement>('[data-chat-evidence]')].map(
      (d) => d.open,
    );
    const y = thread.scrollTop;
    output.replaceChildren(...turns.flatMap(report));
    output
      .querySelectorAll<HTMLDetailsElement>('[data-chat-evidence]')
      .forEach((d, i) => (d.open = !!opened[i]));
    if (selected && index >= 0) output.querySelectorAll('[data-decision]')[index]?.append(selected);
    thread.hidden = !turns.length;
    get('[data-chat-intro]').hidden = !!turns.length;
    starters.replaceChildren(...suggestions());
    showExamples(session.examplesOpen);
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
      closeSettings();
      running?.abort();
      host.close();
    }
  };
  const clear = async (discardDraft = false) => {
    if (discardDraft) editor.value = '';
    generation++;
    running?.abort();
    session.clearChat();
    await host.clear();
    refresh();
  };
  const submit = async (starter?: number) => {
    if ((starter === undefined && !editor.value.trim()) || running || send.disabled) return;
    if (settings.open && dirty && !applyConfig()) return;
    await host.lock(async () => {
      const token = generation;
      const control = new AbortController();
      running = control;
      task = '';
      const ctx = host.context();
      const { turn, run } = session.start(editor.value, starter, currentLang());
      closeSettings();
      if (starter === undefined) editor.value = '';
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
        if (!turn.endpoint) await new Promise((resolve) => requestAnimationFrame(resolve));
        control.signal.throwIfAborted();
        const res = await run(ctx);
        if ('ok' in res) {
          turn.steps = res.steps;
          proposal = res.proposal ?? undefined;
          if (res.ok && res.replyText) {
            turn.citations = await resolveWikiCitations(
              ctx.pg,
              ctx.activeVersion,
              ctx.detail,
              citationReferences(res.replyText),
              res.replyText,
            );
            turn.reply = res.replyText;
          }
          if (!res.ok) turn.error = res.errorMessage;
        } else {
          if ('rca' in res && res.rca)
            turn.citations = await resolveWikiCitations(
              ctx.pg,
              ctx.activeVersion,
              ctx.detail,
              res.impactedEntities,
            );
          if (
            'chips' in res &&
            [
              'get_building_occupancy',
              'locate_person',
              'trace_company_people_days',
              'trace_person_day',
              'locate_on_map',
            ].includes(res.toolId)
          ) {
            for (const chip of res.chips ?? []) {
              if (res.summaryZh.includes(chip.zh) || res.summaryEn.includes(chip.en))
                turn.citations.set(chip.key.toLowerCase(), chip);
            }
          }
          proposal = res.proposal ?? undefined;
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
      const outcome = session.statusFor(turn);
      if (outcome && !dirty) ({ failure, connection } = outcome);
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
    });
  };

  const test = async () => {
    const control = new AbortController();
    testing = control;
    connection = 'testing';
    failure = '';
    badge();
    const result = await testByokConnection({
      baseUrl: base.value,
      model: model.value,
      apiKey: key.value,
      signal: control.signal,
    });
    if (control.signal.aborted) return;
    testing = undefined;
    if (result.ok) {
      applyConfig();
      session.select('external');
    }
    connection = result.ok ? 'connected' : null;
    failure = result.ok ? '' : result.message;
    badge();
  };
  const shortcut = get('[data-copilot-launch]');
  settings.addEventListener(
    'toggle',
    () => {
      shortcut.setAttribute('aria-expanded', String(settings.open));
      if (!settings.open) closeSettings();
    },
    { signal },
  );
  for (const b of document.querySelectorAll('[data-copilot-launch]'))
    b.addEventListener(
      'click',
      () => {
        const configure = b === shortcut;
        if (configure && settings.open) {
          closeSettings();
          return;
        }
        open(panel.hidden || panel.classList.contains('is-minimized') || configure);
        if (configure) {
          settings.open = true;
          base.focus({ preventScroll: true });
        }
      },
      { signal },
    );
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
        closeSettings();
        showExamples(!session.examplesOpen);
      } else if ('promptChip' in d) void submit(Number(d.promptChip));
      else if ('byokSend' in d) void submit();
      else if ('byokTest' in d) void test();
      else if ('byokClose' in d) closeSettings();
      else if ('chatBuiltin' in d || d.chatMode) {
        closeSettings();
        if (!session.select(d.chatMode === 'external' ? 'external' : 'builtin')) {
          settings.open = true;
          key.focus({ preventScroll: true });
        }
        badge();
      } else if ('byokSave' in d) {
        stopTest();
        applyConfig(true);
      } else if ('byokForget' in d) {
        confirmation.hidden = false;
        confirmation.scrollIntoView({ block: 'nearest' });
        get('[data-byok-cancel]').focus({ preventScroll: true });
      } else if ('byokCancel' in d) confirmation.hidden = true;
      else if ('byokConfirm' in d && !confirmation.hidden) {
        stopTest();
        if (turns.at(-1)?.endpoint) running?.abort();
        session.forget();
        connection = null;
        failure = '';
        confirmation.hidden = true;
        fillConfig();
        badge();
      } else if (d.preset) {
        const preset = presets[d.preset];
        base.value = preset[0];
        base.placeholder = d.preset === 'gateway' ? 'http://<LAN IP>:<port>/v1' : preset[0];
        model.value = preset[1];
        key.value = session.keyFor(base.value);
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
      session.dispose();
      key.value = '';
    },
    { once: true },
  );
  refresh();
  return { refresh, clear, open, visible: () => !panel.hidden,
    modelName: () => session.mode === 'external' ? session.config.model : tr('内置示例', 'Built-in assistant') };
}

const presets: Record<string, [string, string]> = {
  openai: ['https://api.openai.com/v1', 'gpt-4o-mini'],
  deepseek: ['https://api.deepseek.com/v1', 'deepseek-chat'],
  ollama: ['http://localhost:11434/v1', 'llama3.2'],
  gateway: ['', ''],
};
