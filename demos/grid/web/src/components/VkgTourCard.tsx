import { type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  DEFAULT_TOUR_CARD_MARGIN,
  clampTourCardPosition,
  isInteractiveDragTarget,
  toggleTourCardMinimized,
  updateTourCardPositionForResize,
  type TourCardViewState,
} from 'vkg-3d-layers/tourCardLayout';
import { createTourGuideOverlay } from 'vkg-3d-layers/vkgGuide';
import type {
  VkgTourController,
  VkgTourGuideOverlay,
  VkgTourState,
} from 'vkg-3d-layers/vkgTypes';
import { formatRuntimeError } from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';

interface Props {
  ctrl: VkgTourController;
  state: VkgTourState;
  reducedMotion?: boolean;
  /** 可选：抽屉开合 / Tab 切换 / 列表变更同步键，确保抽屉滑出或 DOM 更新后聚光环精准落位 */
  guideSyncKey?: string;
}

/**
 * 原生多剧本异步 `.tour` 导视讲解卡片薄绑定（同步 `vkg-3d-layers @ c337279` README 标准实现）。
 * 支持手动优先导览模式、可拖动卡片定位（Pointer Events + 边界钳位）、缩小/展开胶囊折叠，
 * 以及独立 DOM 聚光引导浮层（createTourGuideOverlay）与卡片内快捷主操作按钮（.tour-cta）。
 */
export function VkgTourCard({ ctrl, state, reducedMotion = false, guideSyncKey }: Props) {
  const { locale, t } = useLocale();
  const cardRef = useRef<HTMLElement | null>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const guideRef = useRef<VkgTourGuideOverlay | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const wasActiveRef = useRef(state.active);

  const [cardView, setCardView] = useState<TourCardViewState>({
    minimized: false,
    position: null,
  });
  const [isDragging, setIsDragging] = useState(false);

  // When tour opens from inactive -> active, restore expanded view while preserving dragged position
  useEffect(() => {
    if (state.active && !wasActiveRef.current) {
      setCardView((prev) => (prev.minimized ? { ...prev, minimized: false } : prev));
    }
    wasActiveRef.current = state.active;
  }, [state.active]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  // Re-clamp dragged position on resize or minimize/expand state changes
  useLayoutEffect(() => {
    if (!state.active || !cardView.position) return;
    const cardEl = cardRef.current;
    const parentEl =
      (cardEl?.offsetParent as HTMLElement | null) ??
      cardEl?.closest<HTMLElement>('.stage') ??
      cardEl?.parentElement ??
      null;
    if (!cardEl || !parentEl) return;

    const reclamp = () => {
      const cRect = cardEl.getBoundingClientRect();
      const pRect = parentEl.getBoundingClientRect();
      if (cRect.width <= 0 || cRect.height <= 0 || pRect.width <= 0 || pRect.height <= 0) return;
      setCardView((prev) => {
        const next = updateTourCardPositionForResize(
          prev,
          { width: cRect.width, height: cRect.height },
          { width: pRect.width, height: pRect.height },
          DEFAULT_TOUR_CARD_MARGIN,
        );
        if (next.position?.x === prev.position?.x && next.position?.y === prev.position?.y) {
          return prev;
        }
        return next;
      });
    };

    reclamp();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(reclamp) : null;
    ro?.observe(cardEl);
    ro?.observe(parentEl);
    window.addEventListener('resize', reclamp);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', reclamp);
    };
  }, [state.active, cardView.minimized, cardView.position, state.index, state.status]);

  // 独立 DOM 聚光引导浮层生命周期绑定（绝不混入状态机）
  useEffect(() => {
    const overlay = createTourGuideOverlay();
    guideRef.current = overlay;
    return () => {
      overlay.dispose();
      guideRef.current = null;
    };
  }, []);

  // 同步聚光引导目标，并在右侧抽屉滑入过渡期间跟随刷新坐标
  useEffect(() => {
    const overlay = guideRef.current;
    if (!overlay) return;

    const targetSelector = state.step?.targetSelector;
    if (!(state.active && state.status === 'ready' && targetSelector)) {
      overlay.clear();
      return;
    }

    const syncGuide = () => {
      const targetEl = document.querySelector(targetSelector);
      if (!targetEl || targetEl.closest('.side-drawer.is-collapsed')) {
        overlay.clear();
        return;
      }
      overlay.update({
        targetSelector,
        sourceSelector: '.tour',
        hint: state.step?.targetHint,
        phase: state.actionState,
        reducedMotion,
      });
    };

    syncGuide();

    let rafId: number | null = null;
    const startTs = performance.now();
    const trackTransition = (now: number) => {
      syncGuide();
      if (now - startTs < 420) {
        rafId = requestAnimationFrame(trackTransition);
      } else {
        rafId = null;
      }
    };
    if (!reducedMotion && typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(trackTransition);
    }

    const drawerEl = document.querySelector('.side-drawer');
    const onTransitionEnd = () => syncGuide();
    drawerEl?.addEventListener('transitionend', onTransitionEnd);

    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      drawerEl?.removeEventListener('transitionend', onTransitionEnd);
    };
  }, [
    state.active,
    state.status,
    state.step,
    state.actionState,
    reducedMotion,
    guideSyncKey,
    cardView.minimized,
    cardView.position?.x,
    cardView.position?.y,
  ]);

  // 顶部进度条：手动模式展示当前步进度（无倒计时），自动模式同步剩余时长线性过渡
  useEffect(() => {
    const el = barRef.current;
    if (!el || !state.active || !state.step) return;
    const isLast = state.index === state.total - 1;
    el.style.transition = 'none';
    if (!state.autoDemo) {
      el.style.width = `${((state.index + 1) / Math.max(1, state.total)) * 100}%`;
      return;
    }
    if (state.status !== 'ready') {
      el.style.width = '0%';
      return;
    }
    if (state.timerDurationMs <= 0) {
      el.style.width =
        isLast && (state.actionState === 'idle' || state.actionState === 'done') ? '100%' : '0%';
      return;
    }
    el.style.width = `${state.progress * 100}%`;
    if (!state.paused) {
      const remainingSec = Math.max(0, (state.timerDurationMs / 1000) * (1 - state.progress));
      void el.offsetWidth;
      el.style.transition = `width ${remainingSec.toFixed(3)}s linear`;
      el.style.width = '100%';
    }
  }, [
    state.active,
    state.autoDemo,
    state.actionState,
    state.index,
    state.paused,
    state.progress,
    state.status,
    state.step,
    state.timerDurationMs,
    state.total,
    cardView.minimized,
  ]);

  const handleDragPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || isInteractiveDragTarget(e.target)) return;
    const cardEl = cardRef.current;
    const parentEl =
      (cardEl?.offsetParent as HTMLElement | null) ??
      cardEl?.closest<HTMLElement>('.stage') ??
      cardEl?.parentElement ??
      null;
    if (!cardEl || !parentEl) return;

    const cardRect = cardEl.getBoundingClientRect();
    const parentRect = parentEl.getBoundingClientRect();
    if (parentRect.width <= 0 || parentRect.height <= 0) return;

    dragCleanupRef.current?.();

    const startX = cardRect.left - parentRect.left;
    const startY = cardRect.top - parentRect.top;
    const pointerStartX = e.clientX;
    const pointerStartY = e.clientY;
    const pointerId = e.pointerId;
    const captureTarget = e.currentTarget;

    e.preventDefault();
    try {
      captureTarget.setPointerCapture?.(pointerId);
    } catch {
      // Ignore synthetic events without active pointer
    }
    setIsDragging(true);

    const onPointerMove = (ev: PointerEvent) => {
      const clamped = clampTourCardPosition(
        {
          x: startX + (ev.clientX - pointerStartX),
          y: startY + (ev.clientY - pointerStartY),
        },
        { width: cardRect.width, height: cardRect.height },
        { width: parentRect.width, height: parentRect.height },
        DEFAULT_TOUR_CARD_MARGIN,
      );
      setCardView((prev) =>
        prev.position?.x === clamped.x && prev.position?.y === clamped.y
          ? prev
          : { ...prev, position: clamped },
      );
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      try {
        if (captureTarget.hasPointerCapture?.(pointerId)) {
          captureTarget.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore release errors
      }
      setIsDragging(false);
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null;
      }
    };

    const onPointerEnd = () => cleanup();

    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
  };

  if (!state.active || !state.step) return null;

  const isLast = state.index === state.total - 1;
  const hasCta = Boolean(state.step.ctaLabel || state.step.autoAction);
  const baseCtaLabel = state.step.ctaLabel ?? t('tour.ctaFallback');
  const ctaText =
    state.actionState === 'running'
      ? t('tour.ctaRunning', { label: baseCtaLabel })
      : state.actionState === 'done'
        ? t('tour.ctaDone', { label: baseCtaLabel })
        : state.actionState === 'error'
          ? t('tour.ctaRetry', { label: baseCtaLabel })
          : baseCtaLabel;

  const canPause =
    state.autoDemo &&
    state.status !== 'error' &&
    (state.status === 'loading' ||
      state.timerDurationMs > 0 ||
      Boolean(
        state.step.autoAction &&
          (state.actionState === 'guiding' ||
            state.actionState === 'clicking' ||
            state.actionState === 'running'),
      ));

  const cardClassName = [
    'tour',
    cardView.minimized ? 'is-minimized' : '',
    cardView.position ? 'is-dragged' : '',
    isDragging ? 'is-dragging' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const cardStyle = cardView.position
    ? {
        left: `${cardView.position.x}px`,
        top: `${cardView.position.y}px`,
        bottom: 'auto',
        right: 'auto',
        translate: 'none',
      }
    : undefined;

  return (
    <section
      ref={cardRef}
      className={cardClassName}
      data-mode={state.autoDemo ? 'auto' : 'manual'}
      data-minimized={cardView.minimized ? 'true' : 'false'}
      style={cardStyle}
      aria-live="polite"
    >
      {cardView.minimized ? (
        <div
          className="tour-mini-bar"
          data-tour-drag-handle=""
          title={t('tour.dragHint')}
          onPointerDown={handleDragPointerDown}
        >
          <span className="tour-drag-grip" aria-hidden="true">
            ⋮⋮
          </span>
          <span className="tour-mini-step tour-step">
            {state.index + 1} / {state.total}
          </span>
          <span className="tour-mini-title" title={state.step.title}>
            {state.step.title}
          </span>
          <button
            type="button"
            className="tour-mini-nav"
            disabled={state.index === 0}
            aria-label={t('tour.prev')}
            title={t('tour.prev')}
            onClick={() => ctrl.prev()}
          >
            ‹
          </button>
          <button
            type="button"
            className="tour-mini-nav"
            aria-label={isLast ? t('tour.finish') : t('tour.next')}
            title={isLast ? t('tour.finish') : t('tour.next')}
            onClick={() => ctrl.next()}
          >
            ›
          </button>
          <button
            type="button"
            className="tour-minimize-btn"
            data-tour-minimize-toggle=""
            aria-expanded={false}
            aria-label={t('tour.expandAria')}
            title={t('tour.expandAria')}
            onClick={() => setCardView((prev) => toggleTourCardMinimized(prev))}
          >
            {t('tour.expand')}
          </button>
        </div>
      ) : (
        <>
          <div
            className="tour-progress"
            data-mode={state.autoDemo ? 'auto' : 'manual'}
            aria-hidden="true"
          >
            <span ref={barRef} />
          </div>

          <div
            className="tour-head"
            data-tour-drag-handle=""
            title={t('tour.dragHint')}
            onPointerDown={handleDragPointerDown}
          >
            <div className="tour-head-left">
              <span className="tour-drag-grip" aria-hidden="true">
                ⋮⋮
              </span>
              <p className="tour-step">
                {state.index + 1} / {state.total}
                {state.step.badge && <span className="tour-badge">{state.step.badge}</span>}
              </p>
              <span
                className="tour-mode-pill"
                data-mode={state.autoDemo ? (state.paused ? 'paused' : 'auto') : 'manual'}
              >
                {state.autoDemo
                  ? state.paused
                    ? t('tour.statusPaused')
                    : t('tour.statusAuto')
                  : t('tour.statusManual')}
              </span>
            </div>
            <div className="tour-head-controls">
              <button
                type="button"
                className="tour-mode-toggle"
                data-tour-autoplay-toggle=""
                aria-pressed={state.autoDemo}
                title={state.autoDemo ? t('tour.modeAutoTitle') : t('tour.modeManualTitle')}
                onClick={() => ctrl.toggleAutoDemo()}
              >
                {state.autoDemo ? t('tour.modeAuto') : t('tour.modeManual')}
              </button>
              <button
                type="button"
                className="tour-minimize-btn"
                data-tour-minimize-toggle=""
                aria-expanded={true}
                aria-label={t('tour.minimizeAria')}
                title={t('tour.minimizeAria')}
                onClick={() => setCardView((prev) => toggleTourCardMinimized(prev))}
              >
                {t('tour.minimize')}
              </button>
            </div>
          </div>

          {state.scenarios.length > 1 && (
            <div className="tour-scenarios" role="tablist" aria-label={t('tour.scenariosAria')}>
              {state.scenarios.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  className="tour-scenario-pill"
                  aria-pressed={sc.id === state.activeScenarioId}
                  title={sc.summary}
                  onClick={() => ctrl.switchScenario(sc.id, 0)}
                >
                  {sc.label}
                  {sc.tag && <span className="tour-scenario-tag">{sc.tag}</span>}
                </button>
              ))}
            </div>
          )}

          {state.total > 1 && (
            <div className="tour-step-dots" role="group" aria-label={t('tour.scenariosAria')}>
              {Array.from({ length: state.total }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  className={`tour-step-dot${
                    i === state.index ? ' is-current' : i < state.index ? ' is-done' : ''
                  }`}
                  aria-label={t('tour.stepJumpAria', { step: i + 1 })}
                  aria-current={i === state.index ? 'step' : undefined}
                  onClick={() => ctrl.goTo(i)}
                />
              ))}
            </div>
          )}

          <h3 className="tour-title">{state.step.title}</h3>
          <p className="tour-text">{state.step.text}</p>

          {state.runtimeBanner && (
            <div className="tour-banner" data-status={state.runtimeBanner.status}>
              {state.runtimeBanner.text}
            </div>
          )}

          {state.runtimeMetrics && state.runtimeMetrics.length > 0 && (
            <div className="tour-metrics">
              {state.runtimeMetrics.map((m) => (
                <span key={m.label} className="tour-metric" data-tone={m.tone ?? 'neutral'}>
                  {m.label}
                  <b>{m.value}</b>
                </span>
              ))}
            </div>
          )}

          {state.status === 'loading' && (
            <div className="tour-status" data-state="loading">
              {state.loadingText ?? t('tour.loadingFallback')}
            </div>
          )}

          {state.status === 'error' && (
            <div className="tour-status" data-state="error">
              <span>{formatRuntimeError(state.errorMessage, locale)}</span>
              <button type="button" className="tour-retry" onClick={() => ctrl.retry()}>
                {t('tour.retry')}
              </button>
            </div>
          )}

          {state.status === 'ready' && state.actionState === 'error' && (
            <div className="tour-status" data-state="error">
              <span>{formatRuntimeError(state.actionError, locale)}</span>
              <button
                type="button"
                className="tour-retry"
                onClick={() => void ctrl.triggerStepAction()}
              >
                {t('tour.retryAction')}
              </button>
            </div>
          )}

          {hasCta && state.status === 'ready' && (
            <div className="tour-cta-row">
              <button
                type="button"
                className="tour-cta"
                data-state={state.actionState}
                disabled={
                  state.actionBusy || state.actionState === 'running' || state.actionState === 'done'
                }
                onClick={() => void ctrl.triggerStepAction()}
              >
                {ctaText}
              </button>
            </div>
          )}

          <div className="tour-actions">
            <button type="button" className="tour-skip" onClick={() => ctrl.skip()}>
              {t('tour.skip')}
            </button>
            <button
              type="button"
              className="tour-prev"
              disabled={state.index === 0}
              onClick={() => ctrl.prev()}
            >
              {t('tour.prev')}
            </button>
            {canPause && (
              <button
                type="button"
                className="tour-pause"
                aria-pressed={state.paused}
                onClick={() => ctrl.togglePause()}
              >
                {state.paused ? t('tour.resume') : t('tour.pause')}
              </button>
            )}
            <button type="button" className="tour-next" onClick={() => ctrl.next()}>
              {isLast ? t('tour.finish') : t('tour.next')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
