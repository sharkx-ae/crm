const TARGET_WAIT_MS = 1500;

function shown(id: string): HTMLElement | null {
  const el = document.querySelector<HTMLElement>(`[data-tour="${CSS.escape(id)}"]`);
  if (!el) return null;
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return null;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  return el;
}

/**
 * Finds the highlighted element. A rail target can settle for `settleMs` while the rail opens.
 * After 1.5s the fallback is used, or the step is skipped when neither is on the page.
 */
export function resolveTarget(
  primary: string | undefined,
  fallback: string | undefined,
  settleMs: number,
  timeoutMs = TARGET_WAIT_MS,
): Promise<HTMLElement | null> {
  return new Promise((resolve) => {
    const started = performance.now();
    let foundAt = 0;
    let timer = 0;
    const finish = (el: HTMLElement | null) => {
      window.clearTimeout(timer);
      resolve(el);
    };
    const tick = () => {
      const primaryEl = primary ? shown(primary) : null;
      const now = performance.now();
      if (primaryEl) {
        if (foundAt === 0) foundAt = now;
        if (now - foundAt >= settleMs) return finish(primaryEl);
      } else {
        foundAt = 0;
      }
      if (now - started >= timeoutMs) {
        return finish(fallback ? shown(fallback) : null);
      }
      timer = window.setTimeout(tick, 50);
    };
    tick();
  });
}

/** Viewport box of a target, grown by 8px so the ring sits just outside it. */
export function targetBox(el: HTMLElement): {
  top: number;
  start: number;
  width: number;
  height: number;
} {
  const rect = el.getBoundingClientRect();
  const pad = 8;
  const rtl = document.documentElement.dir === 'rtl';
  const start = rtl ? window.innerWidth - rect.right - pad : rect.left - pad;
  return {
    top: Math.max(0, rect.top - pad),
    start: Math.max(0, start),
    width: rect.width + pad * 2,
    height: rect.height + pad * 2,
  };
}
