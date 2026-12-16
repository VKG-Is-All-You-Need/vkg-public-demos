// Node Vitest has no browser DOM. Record the exact element/text operations
// and fail on use of any HTML parser. Chromium tests exercise the real DOM.
export class TestElement {
  style: Record<string, string> = {};
  className = '';
  classList = {
    add: (name: string) => {
      this.className += ' ' + name;
    },
  };
  get lastElementChild() {
    return this.children.at(-1);
  }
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
