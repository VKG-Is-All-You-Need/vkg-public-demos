import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTourGuideOverlay } from '../src/vkgGuide';

interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
  x: number;
  y: number;
}

function makeRect(left: number, top: number, width: number, height: number): RectLike {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
  };
}

class MockClassList {
  private set = new Set<string>();
  constructor(initial = '') {
    for (const token of initial.split(/\s+/).filter(Boolean)) this.set.add(token);
  }
  add(...tokens: string[]) {
    for (const t of tokens) this.set.add(t);
  }
  remove(...tokens: string[]) {
    for (const t of tokens) this.set.delete(t);
  }
  contains(token: string) {
    return this.set.has(token);
  }
  toString() {
    return [...this.set].join(' ');
  }
}

class MockElement {
  readonly tagName: string;
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly children: MockElement[] = [];
  parentNode: MockElement | null = null;
  textContent = '';
  isConnected = true;
  classList = new MockClassList();
  rect: RectLike = makeRect(0, 0, 0, 0);
  computedStyle: Partial<CSSStyleDeclaration> = {
    display: 'block',
    visibility: 'visible',
    opacity: '1',
  };
  scrollIntoViewCalls: ScrollIntoViewOptions[] = [];

  constructor(tagName: string) {
    this.tagName = tagName.toLowerCase();
  }

  get className(): string {
    return this.attributes.get('class') ?? this.classList.toString();
  }

  set className(value: string) {
    this.attributes.set('class', value);
    this.classList = new MockClassList(value);
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
    if (name === 'class') {
      this.classList = new MockClassList(value);
    }
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  appendChild(child: MockElement): MockElement {
    child.parentNode = this;
    child.isConnected = true;
    this.children.push(child);
    return child;
  }

  removeChild(child: MockElement): MockElement {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
      child.isConnected = false;
    }
    return child;
  }

  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  getBoundingClientRect(): DOMRect {
    return this.rect as unknown as DOMRect;
  }

  scrollIntoView(opts?: boolean | ScrollIntoViewOptions) {
    if (typeof opts === 'object' && opts) {
      this.scrollIntoViewCalls.push(opts);
    } else {
      this.scrollIntoViewCalls.push({});
    }
  }

  findByClass(className: string): MockElement | null {
    if (this.classList.contains(className)) return this;
    for (const child of this.children) {
      const found = child.findByClass(className);
      if (found) return found;
    }
    return null;
  }
}

class MockRootElement extends MockElement {
  private selectorMap = new Map<string, MockElement>();
  throwOnInvalidSelector = true;

  constructor() {
    super('div');
  }

  register(selector: string, el: MockElement) {
    this.selectorMap.set(selector, el);
  }

  unregister(selector: string) {
    this.selectorMap.delete(selector);
  }

  querySelector(selector: string): Element | null {
    if (this.throwOnInvalidSelector && selector.includes('[[[')) {
      throw new SyntaxError('Invalid selector');
    }
    return (this.selectorMap.get(selector) ?? null) as unknown as Element | null;
  }
}

describe('createTourGuideOverlay (vkgGuide.ts)', () => {
  let root: MockRootElement;
  let resizeListeners: Set<EventListener>;
  let scrollCaptureListeners: Set<EventListener>;
  let rafQueue: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let cancelledRafIds: number[];
  let roInstances: {
    observed: Set<Element>;
    disconnected: boolean;
    callback: ResizeObserverCallback;
  }[];

  const flushRaf = (timestamp: number) => {
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) {
      cb(timestamp);
    }
  };

  beforeEach(() => {
    root = new MockRootElement();
    resizeListeners = new Set();
    scrollCaptureListeners = new Set();
    rafQueue = new Map();
    nextRafId = 1;
    cancelledRafIds = [];
    roInstances = [];

    const mockDocument = {
      body: root,
      createElement: (tag: string) => new MockElement(tag),
      createElementNS: (_ns: string, tag: string) => new MockElement(tag),
      querySelector: (selector: string) => root.querySelector(selector),
    };

    const mockWindow = {
      innerWidth: 1280,
      innerHeight: 720,
      addEventListener(
        type: string,
        fn: EventListener,
        opts?: boolean | AddEventListenerOptions,
      ) {
        if (type === 'resize') resizeListeners.add(fn);
        if (type === 'scroll' && (opts === true || (typeof opts === 'object' && opts?.capture))) {
          scrollCaptureListeners.add(fn);
        }
      },
      removeEventListener(
        type: string,
        fn: EventListener,
        opts?: boolean | EventListenerOptions,
      ) {
        if (type === 'resize') resizeListeners.delete(fn);
        if (type === 'scroll' && (opts === true || (typeof opts === 'object' && opts?.capture))) {
          scrollCaptureListeners.delete(fn);
        }
      },
    };

    class MockResizeObserver {
      private record: (typeof roInstances)[number];
      constructor(cb: ResizeObserverCallback) {
        this.record = { observed: new Set(), disconnected: false, callback: cb };
        roInstances.push(this.record);
      }
      observe(el: Element) {
        this.record.disconnected = false;
        this.record.observed.add(el);
      }
      unobserve(el: Element) {
        this.record.observed.delete(el);
      }
      disconnect() {
        this.record.observed.clear();
        this.record.disconnected = true;
      }
    }

    vi.stubGlobal('document', mockDocument);
    vi.stubGlobal('window', mockWindow);
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    vi.stubGlobal('getComputedStyle', (el: MockElement) => el.computedStyle);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      cancelledRafIds.push(id);
      rafQueue.delete(id);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('locates data-tour-target, scrolls once on target change, renders spotlight ring/tip/arrow with fixed non-blocking overlay, and safely escapes hint text', () => {
    const targetBtn = new MockElement('button');
    targetBtn.rect = makeRect(960, 420, 180, 38);
    const tourCard = new MockElement('section');
    tourCard.rect = makeRect(360, 460, 520, 180);

    root.register('[data-tour-target="action-tie32"]', targetBtn);
    root.register('.tour', tourCard);

    const overlay = createTourGuideOverlay(root as unknown as HTMLElement);
    const xssHint = '点击执行 <img src=x onerror=alert(1)> TIE-32';
    const found = overlay.update({
      targetSelector: '[data-tour-target="action-tie32"]',
      hint: xssHint,
      phase: 'guiding',
    });

    expect(found).toBe(true);
    expect(root.children).toHaveLength(1);

    const overlayEl = root.children[0];
    expect(overlayEl.className).toBe('vkg-guide-overlay');
    expect(overlayEl.style.position).toBe('fixed');
    expect(overlayEl.style.inset).toBe('0');
    expect(overlayEl.style.pointerEvents).toBe('none');
    expect(overlayEl.style.zIndex).toBe('90');
    expect(overlayEl.dataset.phase).toBe('guiding');

    // 首次切换目标调用 scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' })
    expect(targetBtn.scrollIntoViewCalls).toEqual([
      { block: 'center', inline: 'nearest', behavior: 'smooth' },
    ]);

    // 同一目标再次 update 不应重复触发 scrollIntoView
    overlay.update({
      targetSelector: '[data-tour-target="action-tie32"]',
      hint: xssHint,
      phase: 'guiding',
    });
    expect(targetBtn.scrollIntoViewCalls).toHaveLength(1);

    // 高亮框坐标（含 5px 外扩）
    const ring = overlayEl.findByClass('vkg-guide-ring')!;
    expect(ring.style.left).toBe('955px');
    expect(ring.style.top).toBe('415px');
    expect(ring.style.width).toBe('190px');
    expect(ring.style.height).toBe('48px');

    // 引导气泡通过纯 textContent 渲染，绝不注入子 DOM
    const tip = overlayEl.findByClass('vkg-guide-tip')!;
    expect(tip.textContent).toBe(xssHint);
    expect(tip.children).toHaveLength(0);
    expect(tip.style.display).toBe('');

    // SVG 贝塞尔虚线箭头从 .tour 连向目标
    const arrow = overlayEl.findByClass('vkg-guide-arrow')!;
    expect(arrow.getAttribute('d')).toMatch(/^M .+ Q .+ .+$/);

    // 监听 resize、scroll(capture) 与 ResizeObserver
    expect(resizeListeners.size).toBe(1);
    expect(scrollCaptureListeners.size).toBe(1);
    expect(roInstances).toHaveLength(1);
    expect(roInstances[0].observed.size).toBe(2);

    overlay.dispose();
  });

  it('auto-flips and clamps tooltip when target is near viewport top/right edge and updates geometry on scroll/resize', () => {
    const topRightBtn = new MockElement('button');
    topRightBtn.rect = makeRect(1140, 10, 120, 32);
    root.register('[data-tour-target="top-right"]', topRightBtn);

    const overlay = createTourGuideOverlay(root as unknown as HTMLElement);
    expect(
      overlay.update({
        targetSelector: '[data-tour-target="top-right"]',
        hint: '靠顶靠右按钮提示',
        phase: 'guiding',
      }),
    ).toBe(true);

    const overlayEl = root.children[0];
    const tip = overlayEl.findByClass('vkg-guide-tip')!;
    // 顶部空间不足自动翻转至下方，且水平防溢出不超出 1280px 视口
    expect(tip.dataset.placement).toBe('bottom');
    expect(parseInt(tip.style.left, 10)).toBeLessThanOrEqual(1280 - 210 - 12);
    expect(parseInt(tip.style.top, 10)).toBeGreaterThan(42);

    // 模拟抽屉滚动后目标下移，触发 capture scroll 监听 -> rAF 同步新位置
    topRightBtn.rect = makeRect(1140, 260, 120, 32);
    for (const fn of scrollCaptureListeners) fn({} as Event);
    flushRaf(16);

    const ring = overlayEl.findByClass('vkg-guide-ring')!;
    expect(ring.style.top).toBe('255px');
    expect(tip.dataset.placement).toBe('top');

    overlay.dispose();
  });

  it('animates cursor glide and click ripple in clicking phase, and degrades statically under reducedMotion', () => {
    const targetBtn = new MockElement('button');
    targetBtn.rect = makeRect(900, 300, 160, 40);
    const tourCard = new MockElement('section');
    tourCard.rect = makeRect(300, 450, 500, 160);
    root.register('[data-tour-target="act"]', targetBtn);
    root.register('.tour', tourCard);

    const overlay = createTourGuideOverlay(root as unknown as HTMLElement);
    overlay.update({
      targetSelector: '[data-tour-target="act"]',
      hint: '自动点击中',
      phase: 'clicking',
      reducedMotion: false,
    });

    const overlayEl = root.children[0];
    const cursor = overlayEl.findByClass('vkg-guide-cursor')!;
    const ripple = overlayEl.findByClass('vkg-guide-ripple')!;

    expect(cursor.style.display).toBe('');
    expect(cursor.style.transform).toMatch(/^translate3d\(/);
    expect(ripple.classList.contains('is-active')).toBe(false);

    // 推进 rAF 至光标抵达目标中心（>= 280ms）：按下并打出扩散波纹
    flushRaf(0);
    flushRaf(300);
    expect(cursor.classList.contains('is-pressing')).toBe(true);
    expect(ripple.style.display).toBe('');
    expect(ripple.classList.contains('is-active')).toBe(true);
    expect(ripple.style.left).toBe('980.0px');
    expect(ripple.style.top).toBe('320.0px');

    // 进入 running / done 阶段：保持轻高亮，隐藏箭头、气泡与光标波纹
    overlay.update({
      targetSelector: '[data-tour-target="act"]',
      hint: '自动点击中',
      phase: 'running',
    });
    expect(overlayEl.dataset.phase).toBe('running');
    expect(cursor.style.display).toBe('none');
    expect(ripple.style.display).toBe('none');
    expect(overlayEl.findByClass('vkg-guide-svg')!.style.display).toBe('none');
    expect(overlayEl.findByClass('vkg-guide-tip')!.style.display).toBe('none');

    // reducedMotion = true：静态高亮与静态气泡，无光标/波纹动画，scrollIntoView 使用 auto
    overlay.clear();
    const target2 = new MockElement('button');
    target2.rect = makeRect(880, 320, 140, 36);
    root.register('[data-tour-target="act2"]', target2);

    overlay.update({
      targetSelector: '[data-tour-target="act2"]',
      hint: '静态引导提示',
      phase: 'clicking',
      reducedMotion: true,
    });
    const staticOverlay = root.children[0];
    expect(staticOverlay.dataset.reducedMotion).toBe('true');
    expect(target2.scrollIntoViewCalls).toEqual([
      { block: 'center', inline: 'nearest', behavior: 'auto' },
    ]);
    expect(staticOverlay.findByClass('vkg-guide-cursor')!.style.display).toBe('none');
    expect(staticOverlay.findByClass('vkg-guide-ripple')!.style.display).toBe('none');
    expect(staticOverlay.findByClass('vkg-guide-tip')!.textContent).toBe('静态引导提示');

    overlay.dispose();
  });

  it('returns false and hides cleanly without throwing when target is missing, collapsed, hidden, or selector is invalid', () => {
    const overlay = createTourGuideOverlay(root as unknown as HTMLElement);

    // 1. 不存在的目标
    expect(overlay.update({ targetSelector: '[data-tour-target="missing"]' })).toBe(false);
    expect(root.children).toHaveLength(0);

    // 2. 零尺寸目标（例如收起的抽屉）
    const zeroBtn = new MockElement('button');
    zeroBtn.rect = makeRect(0, 0, 0, 0);
    root.register('[data-tour-target="collapsed"]', zeroBtn);
    expect(overlay.update({ targetSelector: '[data-tour-target="collapsed"]' })).toBe(false);
    expect(root.children).toHaveLength(0);

    // 3. display: none 隐藏目标
    const hiddenBtn = new MockElement('button');
    hiddenBtn.rect = makeRect(100, 100, 120, 32);
    hiddenBtn.computedStyle = { display: 'none', visibility: 'visible', opacity: '1' };
    root.register('[data-tour-target="hidden"]', hiddenBtn);
    expect(overlay.update({ targetSelector: '[data-tour-target="hidden"]' })).toBe(false);
    expect(root.children).toHaveLength(0);

    // 4. 非法 CSS 选择器不抛错
    expect(() => overlay.update({ targetSelector: '[[[invalid' })).not.toThrow();
    expect(overlay.update({ targetSelector: '[[[invalid' })).toBe(false);

    // 5. 传入 null 隐藏浮层
    expect(overlay.update(null)).toBe(false);
    overlay.dispose();
  });

  it('removes overlay DOM, cancels rAF, disconnects ResizeObserver, and unbinds listeners idempotently on clear() and dispose()', () => {
    const targetBtn = new MockElement('button');
    targetBtn.rect = makeRect(700, 300, 150, 36);
    root.register('[data-tour-target="btn"]', targetBtn);

    const overlay = createTourGuideOverlay(root as unknown as HTMLElement);
    expect(
      overlay.update({
        targetSelector: '[data-tour-target="btn"]',
        phase: 'clicking',
      }),
    ).toBe(true);

    expect(root.children).toHaveLength(1);
    expect(resizeListeners.size).toBe(1);
    expect(scrollCaptureListeners.size).toBe(1);
    expect(rafQueue.size).toBeGreaterThan(0);

    // clear() 彻底移除 DOM、取消 rAF、断开 ResizeObserver、解绑所有监听
    overlay.clear();
    expect(root.children).toHaveLength(0);
    expect(resizeListeners.size).toBe(0);
    expect(scrollCaptureListeners.size).toBe(0);
    expect(rafQueue.size).toBe(0);
    expect(cancelledRafIds.length).toBeGreaterThan(0);
    expect(roInstances[0].disconnected).toBe(true);

    // clear() 幂等，且 clear 后仍可再次 update
    expect(() => overlay.clear()).not.toThrow();
    expect(overlay.update({ targetSelector: '[data-tour-target="btn"]' })).toBe(true);
    expect(root.children).toHaveLength(1);

    // dispose() 彻底销毁并幂等，销毁后 update 恒返回 false
    overlay.dispose();
    expect(root.children).toHaveLength(0);
    expect(resizeListeners.size).toBe(0);
    expect(scrollCaptureListeners.size).toBe(0);
    expect(rafQueue.size).toBe(0);

    expect(() => {
      overlay.dispose();
      overlay.clear();
    }).not.toThrow();
    expect(overlay.update({ targetSelector: '[data-tour-target="btn"]' })).toBe(false);
    expect(root.children).toHaveLength(0);
  });
});
