import { afterEach, describe, expect, it } from 'vitest';
import { renderCityPage } from '../appTemplate';
import {
  DEFAULT_TOUR_CARD_MARGIN,
  clampFloatingCardPosition,
  computeDraggedCardPosition,
  isCityCardInteractiveTarget,
  reclampFloatingCardState,
  toggleTourCardMinimized,
} from '../city/floatingCardDrag';
import { infoCard, type ClassUsage } from '../city/info';
import { renderWikiDossierHtml } from '../city/wikiView';
import type { EntityWikiDossier } from '../engine/cityWiki';
import { setLang } from '../i18n/runtime';
import { ALL_SOURCES } from '../lib/city/sources';

afterEach(() => {
  setLang('zh');
});

describe('demos/city floatingCardDrag layout, clamping & interactive target guards', () => {
  const stage = { width: 1376, height: 756 };
  const timelineInset = { bottom: 80 }; // 64px timeline + 16px bottom offset
  const collapsedCard = { width: 410, height: 112 };
  const expandedCard = { width: 410, height: 520 };

  it('computes realistic drag deltas (dx: +160, dy: -120) accurately within stage bounds', () => {
    const origin = { cardX: 483, cardY: 552, pointerX: 620, pointerY: 570 };
    const moved = computeDraggedCardPosition(
      origin,
      { x: origin.pointerX + 160, y: origin.pointerY - 120 },
      collapsedCard,
      stage,
      timelineInset,
    );
    expect(moved).toEqual({ x: 643, y: 432 });
    expect(moved.x).toBeGreaterThanOrEqual(DEFAULT_TOUR_CARD_MARGIN);
    expect(moved.x + collapsedCard.width).toBeLessThanOrEqual(stage.width - DEFAULT_TOUR_CARD_MARGIN);
    expect(moved.y).toBeGreaterThanOrEqual(DEFAULT_TOUR_CARD_MARGIN);
    expect(moved.y + collapsedCard.height).toBeLessThanOrEqual(
      stage.height - timelineInset.bottom - DEFAULT_TOUR_CARD_MARGIN,
    );
  });

  it('clamps extreme drags strictly inside stage margins and above the bottom timeline bar', () => {
    const topLeft = clampFloatingCardPosition(
      { x: -800, y: -600 },
      expandedCard,
      stage,
      timelineInset,
    );
    expect(topLeft).toEqual({
      x: DEFAULT_TOUR_CARD_MARGIN,
      y: DEFAULT_TOUR_CARD_MARGIN,
    });

    const bottomRight = clampFloatingCardPosition(
      { x: 4000, y: 4000 },
      expandedCard,
      stage,
      timelineInset,
    );
    expect(bottomRight).toEqual({
      x: stage.width - expandedCard.width - DEFAULT_TOUR_CARD_MARGIN,
      y: stage.height - timelineInset.bottom - expandedCard.height - DEFAULT_TOUR_CARD_MARGIN,
    });
    expect(bottomRight.y + expandedCard.height).toBe(
      stage.height - timelineInset.bottom - DEFAULT_TOUR_CARD_MARGIN,
    );
  });

  it('respects all four stage insets and guards non-finite inputs and tiny viewports', () => {
    const clampedWithTop = clampFloatingCardPosition(
      { x: 0, y: 0 },
      collapsedCard,
      stage,
      { top: 56, bottom: 80, left: 10, right: 10 },
      12,
    );
    expect(clampedWithTop).toEqual({ x: 22, y: 68 });

    const nonFinite = clampFloatingCardPosition(
      { x: Number.NaN, y: Number.POSITIVE_INFINITY },
      collapsedCard,
      stage,
      timelineInset,
      12,
    );
    expect(nonFinite).toEqual({ x: 12, y: 12 });

    const tinyStage = clampFloatingCardPosition(
      { x: 300, y: 400 },
      { width: 500, height: 400 },
      { width: 320, height: 240 },
      timelineInset,
      12,
    );
    expect(tinyStage).toEqual({ x: 12, y: 12 });
  });

  it('preserves dragged X across collapse -> drag to bottom -> expand and re-clamps Y above timeline', () => {
    // User collapses card and drags it right down near the timeline bar
    const collapsedState = {
      minimized: true,
      position: clampFloatingCardPosition(
        { x: 720, y: 900 },
        collapsedCard,
        stage,
        timelineInset,
      ),
    };
    expect(collapsedState.position).toEqual({
      x: 720,
      y: stage.height - timelineInset.bottom - collapsedCard.height - DEFAULT_TOUR_CARD_MARGIN,
    });

    // User expands card back to full Wiki height
    const expanded = toggleTourCardMinimized(collapsedState);
    expect(expanded.minimized).toBe(false);
    expect(expanded.position).toEqual(collapsedState.position);

    // Re-clamping lifts Y so expanded card never clips or overlaps the timeline bar
    const reclamped = reclampFloatingCardState(expanded, expandedCard, stage, timelineInset);
    expect(reclamped.position).toEqual({
      x: 720,
      y: stage.height - timelineInset.bottom - expandedCard.height - DEFAULT_TOUR_CARD_MARGIN,
    });
    expect(reclamped.position!.y + expandedCard.height).toBeLessThanOrEqual(
      stage.height - timelineInset.bottom - DEFAULT_TOUR_CARD_MARGIN,
    );
  });

  it('re-clamps dragged position on window/stage resize while leaving un-dragged cards untouched', () => {
    const dragged = { minimized: false, position: { x: 920, y: 200 } };
    const shrunk = reclampFloatingCardState(
      dragged,
      expandedCard,
      { width: 1120, height: 640 },
      timelineInset,
    );
    expect(shrunk.position).toEqual({
      x: 1120 - expandedCard.width - DEFAULT_TOUR_CARD_MARGIN,
      y: 640 - timelineInset.bottom - expandedCard.height - DEFAULT_TOUR_CARD_MARGIN,
    });

    const undragged = { minimized: false, position: null };
    expect(reclampFloatingCardState(undragged, expandedCard, stage, timelineInset)).toBe(undragged);
  });

  it('ignores interactive targets (buttons, links, summaries, wiki links) and allows drag handles', () => {
    const makeFakeEl = (matchedTokens: string[]) => ({
      closest: (selector: string) =>
        matchedTokens.some((tok) => selector.includes(tok)) ? {} : null,
    });

    expect(isCityCardInteractiveTarget(makeFakeEl(['button']) as unknown as EventTarget)).toBe(true);
    expect(isCityCardInteractiveTarget(makeFakeEl(['a']) as unknown as EventTarget)).toBe(true);
    expect(isCityCardInteractiveTarget(makeFakeEl(['summary']) as unknown as EventTarget)).toBe(true);
    expect(isCityCardInteractiveTarget(makeFakeEl(['.wiki-link-pill']) as unknown as EventTarget)).toBe(true);
    expect(isCityCardInteractiveTarget(makeFakeEl(['[data-wiki-link]']) as unknown as EventTarget)).toBe(true);
    expect(isCityCardInteractiveTarget(makeFakeEl(['[data-card-no-drag]']) as unknown as EventTarget)).toBe(true);

    // Text node nested inside a button still resolves as interactive via parentElement
    const textInsideButton = {
      parentElement: makeFakeEl(['button']),
    };
    expect(isCityCardInteractiveTarget(textInsideButton as unknown as EventTarget)).toBe(true);

    // Grip span & title header are draggable (not interactive)
    const dragGrip = makeFakeEl([]);
    expect(isCityCardInteractiveTarget(dragGrip as unknown as EventTarget)).toBe(false);
    expect(isCityCardInteractiveTarget(null)).toBe(false);
  });

  it('renders bilingual drag grips/tooltips on Wiki card, Info card, and manual-mode Tour card', () => {
    const sampleWiki: EntityWikiDossier = {
      entityKey: 'building:1',
      iri: 'https://vkg.city/entity/building/1',
      selection: { type: 'building', id: 1 },
      className: ':Building',
      semanticVersion: 'v1.0',
      titleZh: '枫林居1号楼',
      titleEn: 'Maple Court Bldg 1',
      kindZh: '住宅',
      kindEn: 'Residential',
      yamlFrontmatter: 'entity: building:1\nclass: :Building',
      facts: [], detail: true, ledgers: [],
      timeSeries: {
        entityId: 'building:1',
        metric: 'occupancy',
        unit: '%',
        threshold: null,
        currentValue: 72,
        points: [],
        executedSql: 'SELECT 1',
        params: [],
        sqlDurationMs: 1,
      },
      outgoingLinks: [],
      backlinks: [],
      quickTools: [],
      notes: [],
    };

    setLang('zh');
    const wikiZh = renderWikiDossierHtml(sampleWiki, {
      simTime: 18 * 3600,
      collapsed: true,
      canBack: false,
      canForward: false,
    });
    expect(wikiZh).toContain('data-card-drag-handle=""');
    expect(wikiZh).toContain('⋮⋮');
    expect(wikiZh).toContain('title="拖动移动位置"');

    const infoZh = infoCard(
      { type: 'layer', id: 'ontology' },
      new Set(ALL_SOURCES),
      [],
      null,
      new Map() as ClassUsage,
      'v1.0',
    );
    expect(infoZh).toContain('data-card-drag-handle=""');
    expect(infoZh).toContain('⋮⋮');
    expect(infoZh).toContain('title="拖动移动位置"');

    const pageZh = renderCityPage('zh');
    expect(pageZh).toContain('data-tour hidden data-mode="manual" data-minimized="false"');
    expect(pageZh).toContain('data-tour-drag-handle=""');
    expect(pageZh).toContain('data-tour-minimize-toggle=""');
    expect(pageZh).toContain('data-tour-autoplay-toggle=""');
    expect(pageZh).toContain('title="拖动移动位置"');

    setLang('en');
    const wikiEn = renderWikiDossierHtml(sampleWiki, {
      simTime: 18 * 3600,
      collapsed: false,
      canBack: true,
      canForward: false,
    });
    expect(wikiEn).toContain('title="Drag to move"');
    expect(wikiEn).not.toMatch(/[\u4e00-\u9fff]/);

    const pageEn = renderCityPage('en');
    expect(pageEn).toContain('title="Drag to move"');
    expect(pageEn).toContain('Minimize');
  });
});
