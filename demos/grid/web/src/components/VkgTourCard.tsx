import { useEffect, useRef } from 'react';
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
 * 集成独立 DOM 聚光引导浮层（createTourGuideOverlay）、一键自动模拟/手动引导切换、
 * 卡片内快捷主操作按钮（.tour-cta）与进度条 timerDurationMs 同步。
 */
export function VkgTourCard({ ctrl, state, reducedMotion = false, guideSyncKey }: Props) {
  const { locale, t } = useLocale();
  const barRef = useRef<HTMLSpanElement>(null);
  const guideRef = useRef<VkgTourGuideOverlay | null>(null);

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
  ]);

  // 顶部进度条：同步反映普通步 duration 与自动演播动作完成后 postActionHoldMs 停留进度
  useEffect(() => {
    const el = barRef.current;
    if (!el || !state.active || !state.step) return;
    const isLast = state.index === state.total - 1;
    el.style.transition = 'none';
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
    state.actionState,
    state.index,
    state.paused,
    state.progress,
    state.status,
    state.step,
    state.timerDurationMs,
    state.total,
  ]);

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
    state.status !== 'error' &&
    (state.status === 'loading' ||
      state.timerDurationMs > 0 ||
      Boolean(
        state.autoDemo &&
          state.step.autoAction &&
          (state.actionState === 'guiding' ||
            state.actionState === 'clicking' ||
            state.actionState === 'running'),
      ));

  return (
    <section className="tour" aria-live="polite">
      <div className="tour-progress" aria-hidden="true">
        <span ref={barRef} />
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

      <div className="tour-head">
        <p className="tour-step">
          {state.index + 1} / {state.total}
          {state.step.badge && <span className="tour-badge">{state.step.badge}</span>}
        </p>
        <button
          type="button"
          className="tour-mode-toggle"
          aria-pressed={state.autoDemo}
          onClick={() => ctrl.toggleAutoDemo()}
        >
          {state.autoDemo ? t('tour.modeAuto') : t('tour.modeManual')}
        </button>
      </div>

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
        <button
          type="button"
          className="tour-pause"
          disabled={!canPause}
          aria-pressed={state.paused}
          onClick={() => ctrl.togglePause()}
        >
          {state.paused ? t('tour.resume') : t('tour.pause')}
        </button>
        <button type="button" className="tour-next" onClick={() => ctrl.next()}>
          {isLast ? t('tour.finish') : t('tour.next')}
        </button>
      </div>
    </section>
  );
}
