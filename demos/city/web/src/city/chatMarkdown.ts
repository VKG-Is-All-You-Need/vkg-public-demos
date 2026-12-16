import type { Locale } from 'vkg-i18n';
import type { WikiCitation } from '../engine/cityWiki';

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function entityButton(chip: WikiCitation, lang: Locale, label?: string) {
  const button = element('button', (label || chip[lang]) + ' ↗', 'cp-chip');
  button.type = 'button';
  button.dataset.chatEntity = chip.key;
  button.title = chip[lang];
  return button;
}

const citation = /\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]*))?\]\]/g;
export function citationReferences(text: string) {
  return new Set(Array.from(text.matchAll(citation), (m) => m[1].trim().toLowerCase()));
}

const heading = /^(#{1,4})\s+(.+)$/;
const listItem = /^(?:[-*•]|(\d+)\.)\s+(.+)$/;
const fence = /^```/;
const inline =
  /\x60([^\x60\n]+)\x60|\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]*))?\]\]|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;

// A pipe inside an entity alias or inline code belongs to its cell.
function cells(line: string) {
  const body = line.trim().replace(/^\||\|$/g, '');
  const parts = [''];
  for (const m of body.matchAll(/\[\[[^\[\]]*\]\]|\x60[^\x60]*\x60|\\\||\||[^\[\x60|\\]+|./g)) {
    if (m[0] === '|') parts.push('');
    else parts[parts.length - 1] += m[0] === '\\|' ? '|' : m[0];
  }
  return parts.map((s) => s.trim());
}

const escaped = (s: string) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');

// Work within one inline run or table cell. Keep code spans literal and
// retain emphasis on the link even if the duplicate sits outside it.
function deduplicate(text: string, citations: ReadonlyMap<string, WikiCitation>) {
  const tokens = /`[^`]*`|(\*\*|\*|)(\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]*))?\]\])\1/g;
  let output = '',
    start = 0;
  for (const match of text.matchAll(tokens)) {
    const [token, , , ref, label] = match;
    if (!ref) continue;
    const chip = citations.get(ref.trim().toLowerCase());
    if (!chip) continue;
    let left = output + text.slice(start, match.index);
    start = match.index! + token.length;
    let right = text.slice(start);
    const code = chip.key.split(':')[1];
    const names = [chip.zh, chip.en, label?.trim(), ...(chip.aliases ?? [])];
    if (code && /[a-z]/i.test(code) && /\d/.test(code)) names.push(code);
    const aliases = [...new Set(names.filter((s): s is string => !!s))].sort((a, b) => b.length - a.length);
    for (const name of aliases) {
      const lit = escaped(name);
      const decorated = '(?:\\*\\*' + lit + '\\*\\*|\\x60' + lit + '\\x60|' + lit + ')';
      const before = /^[a-z0-9]/i.test(name) ? '(?<![a-z0-9])' : '';
      const after = /[a-z0-9]$/i.test(name) ? '(?![a-z0-9])' : '';
      const leading = new RegExp(before + decorated + '\\s*([（(]?)\\s*$', 'i').exec(left);
      if (leading && (!leading[1] || /^\s*[）)]/.test(right))) {
        left = left.slice(0, leading.index);
        if (leading[1]) right = right.replace(/^\s*[）)]/, '');
      }
      const trailing = new RegExp(
        '^\\s*(?:[（(]\\s*' + decorated + '\\s*[）)]|' + decorated + after + ')',
        'i',
      );
      right = right.replace(trailing, '');
    }
    output = left + token;
    start = text.length - right.length;
  }
  return output + text.slice(start);
}

// Only this small set of Markdown constructs creates nodes. Other syntax,
// including HTML and link destinations, remains literal text.
export function renderChatMarkdown(
  source: string,
  citations: ReadonlyMap<string, WikiCitation>,
  lang: Locale,
) {
  const root = element('div', undefined, 'cp-copy cp-markdown');
  const labels = new Map<string, WikiCitation>();
  for (const [key, chip] of citations) {
    for (const name of [chip.zh, chip.en]) {
      if (name.length >= 2 && (key === name.toLowerCase() || key === chip.key.toLowerCase()))
        labels.set(name.toLowerCase(), chip);
    }
  }
  const names = [...labels.keys()].sort((a, b) => b.length - a.length).map(escaped);
  const pattern = names.length
    ? new RegExp('(?<![a-z0-9])(?:' + names.join('|') + ')(?![a-z0-9])', 'gi')
    : null;
  const plain = (node: HTMLElement, text: string) => {
    let start = 0;
    if (pattern)
      for (const m of text.matchAll(pattern)) {
        const chip = labels.get(m[0].toLowerCase())!;
        node.append(text.slice(start, m.index), entityButton(chip, lang));
        start = m.index! + m[0].length;
      }
    node.append(text.slice(start));
  };
  const write = (node: HTMLElement, text: string) => {
    text = deduplicate(text, citations);
    let start = 0;
    for (const m of text.matchAll(inline)) {
      const [token, code, ref, label, bold, italic] = m;
      plain(node, text.slice(start, m.index));
      if (code !== undefined) node.append(element('code', code));
      else if (ref !== undefined) {
        const chip = citations.get(ref.trim().toLowerCase());
        node.append(chip ? entityButton(chip, lang, label?.trim()) : label?.trim() || ref.trim());
      } else {
        const emphasis = element(bold ? 'strong' : 'em');
        write(emphasis, bold ?? italic);
        node.append(emphasis);
      }
      start = m.index! + token.length;
    }
    plain(node, text.slice(start));
  };
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let paragraph: HTMLElement | undefined;
  let list: HTMLElement | undefined;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i++].trim();
    const item = listItem.exec(line);
    if (item) {
      const tag = item[1] ? 'ol' : 'ul';
      if (list?.localName !== tag) {
        list = element(tag);
        if (tag === 'ol') list.setAttribute('start', String(Number(item[1]) || 1));
        root.append(list);
      }
      const li = element('li');
      write(li, item[2]);
      list.append(li);
      paragraph = undefined;
      continue;
    }
    list = undefined;
    const title = heading.exec(line);
    if (!line) paragraph = undefined;
    else if (fence.test(line)) {
      const code: string[] = [];
      while (i < lines.length && !fence.test(lines[i].trim())) code.push(lines[i++]);
      i++;
      const pre = element('pre');
      pre.append(element('code', code.join('\n')));
      root.append(pre);
      paragraph = undefined;
    } else if (title) {
      const h = element((['h1', 'h2', 'h3', 'h4'] as const)[title[1].length - 1]);
      write(h, title[2]);
      root.append(h);
      paragraph = undefined;
    } else if (
      line.includes('|') &&
      lines[i]?.includes('|') &&
      cells(lines[i]).every((c) => /^:?-{2,}:?$/.test(c))
    ) {
      const wrap = element('div', undefined, 'cp-md-table');
      const table = element('table');
      const appendRow = (parent: HTMLElement, row: string, tag: 'th' | 'td') => {
        const tr = element('tr');
        for (const value of cells(row)) {
          const cell = element(tag);
          write(cell, value);
          tr.append(cell);
        }
        parent.append(tr);
      };
      const head = element('thead'),
        body = element('tbody');
      appendRow(head, line, 'th');
      i++;
      while (lines[i]?.includes('|') && !fence.test(lines[i].trim())) {
        if (!lines[i].trimStart().startsWith('|') && cells(lines[i]).length === 1) break;
        appendRow(body, lines[i++], 'td');
      }
      table.append(head, body);
      wrap.append(table);
      root.append(wrap);
      paragraph = undefined;
    } else {
      if (!paragraph) {
        paragraph = element('p');
        root.append(paragraph);
      } else paragraph.append(element('br'));
      write(paragraph, line);
    }
  }
  return root;
}
