import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { citationReferences, renderChatMarkdown } from '../city/chatMarkdown';
import type { WikiCitation } from '../engine/cityWiki';

// Node Vitest has no browser DOM. Record the exact element/text operations
// and fail on use of any HTML parser. Chromium tests exercise the real DOM.
class TestElement {
  children: (TestElement | string)[] = [];
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  constructor(readonly localName: string) {}
  set innerHTML(_: string) {
    throw Error('HTML parsing is forbidden');
  }
  set textContent(value: string) {
    this.children = [value];
  }
  get textContent(): string {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
  }
  append(...children: (TestElement | string)[]) {
    this.children.push(...children);
  }
  setAttribute(key: string, value: string) {
    this.attributes[key] = value;
  }
  all(tag: string): TestElement[] {
    return this.children.flatMap((c) =>
      typeof c === 'string' ? [] : [...(c.localName === tag ? [c] : []), ...c.all(tag)],
    );
  }
}
const render = (source: string, refs = new Map<string, WikiCitation>(), lang: 'zh' | 'en' = 'zh') =>
  renderChatMarkdown(source, refs, lang) as unknown as TestElement;

describe('Copilot Markdown DOM', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { createElement: (tag: string) => new TestElement(tag) });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('formats headings, both list styles, emphasis, code and tables', () => {
    const root = render(
      [
        '# 概览',
        '## 交通',
        '### 急救',
        '#### 资源',
        '- **天气**：中雨',
        '* *早高峰*',
        '• 路况',
        '1. 先查',
        '2. 再确认',
        '',
        '| 位置 | 排队 |',
        '|:---|---:|',
        '| 医院 | `5.4` |',
        '```sql',
        'SELECT 1',
        'FROM gis.roads',
        '```',
      ].join('\n'),
    );
    for (const tag of ['h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'strong', 'em', 'table', 'pre'])
      expect(root.all(tag)).toHaveLength(1);
    expect(root.all('li')).toHaveLength(5);
    expect(root.all('strong')[0].textContent).toBe('天气');
    expect(root.all('em')[0].textContent).toBe('早高峰');
    expect(root.all('th')).toHaveLength(2);
    expect(root.all('td')).toHaveLength(2);
    expect(root.all('code').map((n) => n.textContent)).toEqual(['5.4', 'SELECT 1\nFROM gis.roads']);
    expect(root.textContent).not.toMatch(/##|\*\*/);
  });

  it('uses only resolved keys for navigation, including aliases inside tables and emphasis', () => {
    const refs = new Map([
      ['building:10', { key: 'building:10', zh: '市立医院', en: 'City Hospital' }],
      ['edge:14', { key: 'edge:14', zh: '梧桐路急救通道', en: 'Hospital Lifeline Rd' }],
      ['pump:pump-01', { key: 'pump:PUMP-01', zh: '涵洞泵站 PUMP-01', en: 'Culvert Pump-01' }],
      ['emergency:amb-01', { key: 'emergency:AMB-01', zh: '急救车 AMB-01', en: 'Ambulance AMB-01' }],
      ['林晓', { key: 'person:P01', zh: '林晓', en: 'Lin Xiao' }],
    ]);
    const source =
      '**[[building:10]]** [[edge:14]] [[pump:PUMP-01]] [[emergency:AMB-01]] [[林晓]] [[unknown]]\n' +
      '| 名称 | 备注 |\n|---|---|\n| [[building:10|医院]] | `[[edge:14]]` |';
    expect(citationReferences(source).size).toBe(6);
    for (const lang of ['zh', 'en'] as const) {
      const root = render(source, refs, lang);
      const buttons = root.all('button');
      expect(buttons.map((b) => b.dataset.chatEntity)).toEqual(
        [...refs.values()].map((c) => c.key).concat('building:10'),
      );
      expect(buttons.map((b) => b.textContent)).toEqual(
        [...refs.values()].map((c) => c[lang] + ' ↗').concat('医院 ↗'),
      );
      expect(root.textContent).toContain('unknown');
      expect(root.textContent).not.toContain('[[unknown]]');
      expect(root.all('code')[0].textContent).toBe('[[edge:14]]');
      expect(root.all('td')).toHaveLength(2);
    }
  });

  it('removes adjacent bilingual aliases across emphasis, code, plates and parentheses', () => {
    const refs = new Map([
      ['building:1', { key: 'building:1', zh: '枫林居1号楼', en: 'Maple Grove No. 1' }],
      ['building:4', { key: 'building:4', zh: '中央大厦', en: 'Central Tower' }],
      ['vehicle:v0008', { key: 'vehicle:V0008', zh: '沪A·75720', en: 'SH-A 75720' }],
    ]);
    for (const [key, c] of refs)
      for (const lang of ['zh', 'en'] as const) {
        const ref = '[[' + key + ']]';
        for (const name of [c.zh, c.en]) {
          for (const input of [
            ref + ' ' + name,
            ref + '（' + name + '）',
            ref + ' (' + name + ')',
            name + ' ' + ref,
            name + '（' + ref + '）',
            '**' + name + '** (' + ref + ')',
            '**' + ref + '** ' + name,
            ref + ' **' + name + '**',
            '`' + name + '` ' + ref,
            ref + ' `' + name + '`',
          ]) {
            const root = render(input, refs, lang);
            expect(root.textContent, input).toBe(c[lang] + ' ↗');
            expect(root.all('button')).toHaveLength(1);
          }
        }
      }
    expect(render('[[vehicle:V0008]] V0008', refs).textContent).toBe('沪A·75720 ↗');
    expect(render('[[building:4]] Central Towers', refs, 'en').textContent).toContain('Central Towers');
  });

  it('treats HTML, event attributes, hostile labels and script URLs as inert text', () => {
    const payload = '<img src=x onerror=alert(1)> [click](javascript:alert(1)) <script>alert(1)</script>';
    const root = render(
      payload + '\n[[building:10|<svg onload=alert(1)>]] [[javascript:alert(1)]]',
      new Map([['building:10', { key: 'building:10', zh: '市立医院', en: 'City Hospital' }]]),
    );
    expect(root.textContent).toContain(payload);
    expect(root.all('button')).toHaveLength(1);
    expect(root.all('button')[0].dataset).toEqual({ chatEntity: 'building:10' });
    expect(root.all('button')[0].attributes).toEqual({});
    for (const tag of ['script', 'img', 'svg', 'a', 'iframe']) expect(root.all(tag)).toHaveLength(0);
  });
});
