/**
 * 极简语法着色：为 SPARQL、SQL、Turtle 与 Ontop 映射片段生成带 class 的 HTML。
 * k 关键字、v 变量与占位符、s 字符串、f 空间函数、c 注释。
 */

const KEYWORDS = [
  'SELECT',
  'DISTINCT',
  'WHERE',
  'FILTER',
  'BIND',
  'AS',
  'ORDER',
  'BY',
  'FROM',
  'AND',
  'IN',
  'UNION',
  'ALL',
  'mappingId',
  'target',
  'source',
  'a',
  'rdfs:subClassOf',
];

const TOKEN = new RegExp(
  [
    String.raw`(?<c>(?:--|#)[^\n]*)`,
    String.raw`(?<s>"[^"\n]*"(?:\^\^[\w:]+)?|'[^'\n]*')`,
    String.raw`(?<v>\?\w+|\{\w+\})`,
    String.raw`(?<f>geof:\w+|ST_\w+)`,
    String.raw`(?<k>(?<![\w:/.])(?:${KEYWORDS.join('|')})(?![\w:]))`,
  ].join('|'),
  'g',
);

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function* tokens(code: string) {
  let last = 0;
  for (const match of code.matchAll(TOKEN)) {
    const kind = Object.keys(match.groups ?? {}).find((key) => match.groups![key] !== undefined);
    yield { text: code.slice(last, match.index), kind: undefined };
    yield { text: match[0], kind };
    last = match.index + match[0].length;
  }
  yield { text: code.slice(last), kind: undefined };
}

export function highlight(code: string): string {
  let html = '';
  for (const { text, kind } of tokens(code))
    html += kind ? `<span class="${kind}">${escape(text)}</span>` : escape(text);
  return html;
}

// Turtle Unicode escapes preserve the language-tagged literal when copied into a parser.
export function displayTurtle(code: string, lang: 'zh' | 'en') {
  return lang === 'en' ? code.replace(/[\u3400-\u9fff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16)) : code;
}

export function renderHighlighted(target: HTMLElement, code: string) {
  const fragment = document.createDocumentFragment();
  for (const { text, kind } of tokens(code)) {
    if (kind) {
      const span = document.createElement('span');
      span.className = kind;
      span.textContent = text;
      fragment.append(span);
    } else fragment.append(text);
  }
  target.replaceChildren(fragment);
}
