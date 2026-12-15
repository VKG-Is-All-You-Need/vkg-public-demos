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
  ctrl: VkgTourController | null;
  state: VkgTourState;
  reducedMotion?: boolean;
  guideSyncKey?: number;
  externalBusy?: boolean;
}

export function VkgTourCard({
  ctrl,
  state,
  reducedMotion = false,
  guideSyncKey = 0,
  externalBusy = false,
}: Props) {
  const { locale, t } = useLocale();
  const barRef = useRef<HTMLSpanElement>(null);
  const guideRef = useRef<VkgTourGuideOverlay | null>(null);

  // Independent DOM spotlight guide overlay lifecycle (strictly decoupled from Tour FSM)
  useEffect(() => {
    const overlay = createTourGuideOverlay();
    guideRef.current = overlay;
    return () => {
      overlay.dispose();
      guideRef.current = null;
    };
  }, []);

  useEffect(() => {
    const overlay = guideRef.current;
    if (!overlay) return;
    if (state.active && state.status === 'ready' && state.step?.targetSelector) {
      overlay.update({
        targetSelector: state.step.targetSelector,
        sourceSelector: '.tour',
        hint: state.step.targetHint,
        phase: state.actionState,
        reducedMotion,
      });
    } else {
      overlay.clear();
    }
  }, [
    state.active,
    state.status,
    state.step,
    state.actionState,
    reducedMotion,
    guideSyncKey,
  ]);

  // Top progress bar: reflects regular duration AND autoDemo postActionHoldMs via timerDurationMs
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

  if (!ctrl || !state.active || !state.step) return null;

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
    <section className="tour" aria-live="polite" aria-label={t('tour.cardAria')}>
      <div className="tour-progress" aria-hidden="true">
        <span ref={barRef} />
      </div>

      {state.scenarios.length > 1 && (
        <div className="tour-scenarios" role="group" aria-label={t('tour.scenariosAria')}>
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
              state.actionBusy ||
              externalBusy ||
              state.actionState === 'running' ||
              state.actionState === 'done'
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
