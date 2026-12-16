import { afterEach, expect, it, vi } from 'vitest';
import { addedSources, STEP_MS, stepGuide } from '../city/builderGuide';
import { stageDelta } from '../city/builderGraph';
import { createBuilder } from '../city/ontologyBuilder';
import { setLang } from '../i18n/runtime';

const sources = [
  ['gis'],
  ['hr', 'commerce', 'traffic'],
  ['iot', 'weather', 'mobility'],
  ['community', 'ops'],
  ['hydro_ext'],
];
const examples = [
  'building:10',
  'company:starlight',
  'sensor:E05',
  'event:er_congestion',
  'event:culvert_flooding',
];

afterEach(() => {
  setLang('zh');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each(['zh', 'en'] as const)('guides each step in plain %s with a working action and spotlight', (lang) => {
  setLang(lang);
  for (const [index, expected] of sources.entries()) {
    const step = index + 1;
    const guide = stepGuide(step, false);
    expect(guide.spotlight).toBe(examples[index]);
    for (const text of [
      guide.why,
      guide.how,
      guide.unlocked,
      guide.action.label,
      stepGuide(5, true).action.label,
    ]) {
      expect(text.trim()).not.toBe('');
      expect(text).not.toMatch(
        /语义投影|谓词|研究抽象|不必全是|盲猜|传统系统|空壳地图|不再是|不止|Not just databases|traditional systems|semantic projection|predicate|research abstraction/i,
      );
      if (lang === 'en') expect(text).not.toMatch(/\p{Script=Han}/u);
      else expect(text).toMatch(/\p{Script=Han}/u);
    }
    expect(guide.action.kind).toBe(step < 4 ? 'sample' : step === 4 ? 'rca' : 'evolve');
    if (guide.action.kind === 'sample') {
      expect(guide.action.sources.length).toBeGreaterThan(0);
      for (const id of guide.action.sources) expect(expected).toContain(id);
    }
    expect(addedSources(step).map((s) => s.id)).toEqual(expected);
    expect(stageDelta(step).sources).toBe(expected.length);
  }
  expect(stepGuide(5, true).spotlight).toBe('flood_sensor:FS-01');
});

// Exercise the delegated click handler and playback timer with the database still loading.
function mount() {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', { activeElement: null });
  const root = Object.assign(new EventTarget(), {
    innerHTML: '',
    querySelector: () => ({ remove: vi.fn(), scrollLeft: 0, scrollTop: 0 }),
  });
  createBuilder(
    root as unknown as HTMLElement,
    {
      visible: () => true,
      engine: () => null,
      context: () => ({ simTime: 0, sources: new Set(), detail: false }),
      evolve: vi.fn(),
      locate: vi.fn(),
      rca: vi.fn(),
    },
    new AbortController().signal,
  );
  const click = (dataset: DOMStringMap) => {
    const ev = new Event('click');
    Object.defineProperty(ev, 'target', { value: { closest: () => ({ dataset }) } });
    root.dispatchEvent(ev);
  };
  const current = () => Number(root.innerHTML.match(/data-step="(\d)" aria-current="step"/)?.[1]);
  click({ control: 'play' });
  return { root, click, current };
}

it('gives each step 6.5 seconds, stops at five and replays from one', () => {
  const { root, click, current } = mount();
  expect(STEP_MS).toBe(6500);
  for (let step = 1; step < 5; step++) {
    vi.advanceTimersByTime(STEP_MS - 1);
    expect(current()).toBe(step);
    expect(root.innerHTML).toContain('ob-progress');
    expect([...root.innerHTML.matchAll(/data-preview="(\w+)" class="new"/g)].map((m) => m[1])).toEqual(
      sources[step - 1],
    );
    vi.advanceTimersByTime(1);
  }
  expect(root.innerHTML).not.toContain('ob-progress');
  expect(vi.getTimerCount()).toBe(0);
  expect(current()).toBe(5);
  click({ control: 'play' });
  expect(current()).toBe(1);
  expect(vi.getTimerCount()).toBe(1);
});

it.each([{ node: 'class:Park' }, { preview: 'gis' }, { filter: '1' }, { control: 'sample' }])(
  'pauses on interaction with %o before the next step',
  (dataset) => {
    const { click, current } = mount();
    vi.advanceTimersByTime(STEP_MS - 1);
    click(dataset);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(STEP_MS * 2);
    expect(current()).toBe(1);
  },
);
