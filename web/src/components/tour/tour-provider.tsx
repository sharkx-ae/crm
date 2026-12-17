'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Component,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { TourState } from '../../contracts/tour.ts';
import { saveTourProgress } from '../../lib/actions/tour.ts';
import { usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { projectIdOf } from '../../lib/nav/routes.ts';
import {
  isTourHome,
  openingPhase,
  stepHref,
  type TourStepDef,
  WELCOME_ID,
  WELCOME_VERSION,
  welcomeSteps,
} from '../../lib/tour/catalog.ts';
import { resolveTarget, targetBox } from '../../lib/tour/target.ts';
import { useShell } from '../shell/shell-context.tsx';
import { useToast } from '../ui/toast.tsx';
import { TourCard } from './tour-card.tsx';
import { TourSpotlight } from './tour-spotlight.tsx';

type RunState =
  | { kind: 'off' }
  | { kind: 'deferred' }
  | { kind: 'run'; index: number; steps: TourStepDef[] };

type SaveBody = {
  tourId: typeof WELCOME_ID;
  version: number;
  status: 'in_progress' | 'completed' | 'skipped';
  stepIndex: number;
};

type TourApi = { replay: () => void };

const TourContext = createContext<TourApi | null>(null);

export function useTour(): TourApi {
  const value = useContext(TourContext);
  if (!value) throw new Error('useTour needs the tour provider');
  return value;
}

// The desk rail (icon strip that opens on hover) exists only at >=900px with a hover pointer.
// A wide touch screen uses the off-canvas drawer, same as a phone, so rail steps use the menu button.
const NARROW = '(max-width: 899px)';
const NO_HOVER = '(hover: none)';

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(query);
    const apply = () => setMatches(media.matches);
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [query]);
  return matches;
}

/** A menu row unmounts when the menu closes. Remember the trigger, which stays on the page. */
function restoreTarget(active: Element | null): HTMLElement | null {
  if (!(active instanceof HTMLElement)) return null;
  const menu = active.closest('[role="menu"]');
  if (menu?.id) {
    const trigger = document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(menu.id)}"]`);
    if (trigger) return trigger;
  }
  return active;
}

function sideOf(step: TourStepDef, rtl: boolean): 'top' | 'right' | 'bottom' | 'left' {
  if (step.placement === 'top') return 'top';
  if (step.placement === 'bottom') return 'bottom';
  const towardEnd = step.placement !== 'start';
  if (rtl) return towardEnd ? 'left' : 'right';
  return towardEnd ? 'right' : 'left';
}

function copy(t: (key: string) => string, key: string): string {
  return t(key);
}

/**
 * First-login tour. Mounted under the signed-in shell only, so login, 2FA and public pages never see it.
 * There is no view-as-client on the web: the row always belongs to the signed-in person.
 * A thrown error is contained by TourBoundary and the rest of the app stays up.
 */
export function TourProvider({
  tours = null,
  children,
}: {
  /** `null` means the progress read failed: do not auto-start. An empty list is a new person. */
  tours?: TourState[] | null;
  children: ReactNode;
}) {
  const { me, options } = useShell();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const router = useRouter();
  const t = useTranslations('tour');
  const tErr = useTranslations('errors');
  const { toast } = useToast();
  const narrow = useMedia(NARROW);
  const noHover = useMedia(NO_HOVER);
  const phone = narrow || noHover;
  const rtl = useDirRtl();
  const hasProject = me.role === 'client' ? me.projectIds.length > 0 : options.length > 0;
  const built = useMemo(() => welcomeSteps(me.role, hasProject), [me.role, hasProject]);
  const projectIds = useMemo(
    () => (me.role === 'client' ? me.projectIds : options.map((option) => option.id)),
    [me.projectIds, me.role, options],
  );

  const [run, setRun] = useState<RunState>(() => {
    const phase = openingPhase(tours, pathname, search);
    if (phase.mode === 'off') return { kind: 'off' };
    if (phase.mode === 'deferred') return { kind: 'deferred' };
    const index = clamp(phase.step, built.length);
    return { kind: 'run', index, steps: built };
  });
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [paused, setPaused] = useState(false);
  const runRef = useRef(run);
  runRef.current = run;
  const pending = useRef<SaveBody | null>(null);
  const failures = useRef(0);
  const previousFocus = useRef<HTMLElement | null>(null);
  const timer = useRef(0);

  const persist = useCallback(
    (status: SaveBody['status'], stepIndex: number, immediate: boolean) => {
      const body: SaveBody = {
        tourId: WELCOME_ID,
        version: WELCOME_VERSION,
        status,
        stepIndex,
      };
      pending.current = body;
      const send = () => {
        void saveTourProgress(body)
          .then((res) => {
            if (!res.ok) {
              failures.current += 1;
              if (failures.current >= 2) toast(tErr('INTERNAL'), { tone: 'error' });
              return;
            }
            failures.current = 0;
            const current = runRef.current;
            if (
              current.kind === 'run' &&
              res.data.status !== 'in_progress' &&
              body.status === 'in_progress'
            ) {
              runRef.current = { kind: 'off' };
              setRun({ kind: 'off' });
            }
          })
          .catch(() => {
            failures.current += 1;
            if (failures.current >= 2) toast(tErr('INTERNAL'), { tone: 'error' });
          });
      };
      window.clearTimeout(timer.current);
      if (immediate) send();
      else timer.current = window.setTimeout(send, 400);
    },
    [tErr, toast],
  );

  const finish = useCallback(
    (status: 'completed' | 'skipped') => {
      const current = runRef.current;
      if (current.kind !== 'run') return;
      runRef.current = { kind: 'off' };
      setRun({ kind: 'off' });
      setAnchor(null);
      persist(status, current.index, true);
      const backTo = previousFocus.current;
      if (backTo?.isConnected) backTo.focus();
    },
    [persist],
  );

  const next = useCallback(() => {
    const current = runRef.current;
    if (current.kind !== 'run') return;
    if (current.index >= current.steps.length - 1) {
      finish('completed');
      return;
    }
    const index = current.index + 1;
    const nextRun = { ...current, index };
    runRef.current = nextRun;
    setRun(nextRun);
    persist('in_progress', index, false);
  }, [finish, persist]);

  const back = useCallback(() => {
    const current = runRef.current;
    if (current.kind !== 'run' || current.index === 0) return;
    const index = current.index - 1;
    const nextRun = { ...current, index };
    runRef.current = nextRun;
    setRun(nextRun);
    persist('in_progress', index, false);
  }, [persist]);

  const replay = useCallback(() => {
    const restore = restoreTarget(document.activeElement);
    if (restore) previousFocus.current = restore;
    const steps = welcomeSteps(me.role, hasProject);
    const nextRun: RunState = { kind: 'run', index: 0, steps };
    runRef.current = nextRun;
    setRun(nextRun);
    persist('in_progress', 0, true);
  }, [hasProject, me.role, persist]);

  const api = useMemo(() => ({ replay }), [replay]);

  useEffect(() => {
    if (run.kind !== 'deferred') return;
    if (isTourHome(pathname, me.role)) setRun({ kind: 'run', index: 0, steps: built });
  }, [built, me.role, pathname, run.kind]);

  const savedIndex = run.kind === 'run' ? run.index : -1;
  useEffect(() => {
    if (savedIndex < 0) return;
    persist('in_progress', savedIndex, false);
  }, [persist, savedIndex]);

  useEffect(() => {
    const flush = () => {
      const body = pending.current;
      if (!body) return;
      void fetch(`/api/me/tours/${body.tourId}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          version: body.version,
          status: body.status,
          stepIndex: body.stepIndex,
        }),
        keepalive: true,
      });
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  useEffect(() => {
    if (run.kind !== 'run') return;
    const blocked = () =>
      [...document.querySelectorAll('[role="dialog"]')].some(
        (el) =>
          !el.closest('[data-tour-layer]') &&
          el.getAttribute('data-tour-layer') === null &&
          !el.querySelector('[data-tour-layer]'),
      );
    const check = () => setPaused(blocked());
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['role', 'open', 'data-state'],
    });
    return () => observer.disconnect();
  }, [run.kind]);

  useEffect(() => {
    if (run.kind !== 'run' || paused) return;
    const onKey = (event: KeyboardEvent) => {
      const backKey = rtl ? 'ArrowRight' : 'ArrowLeft';
      const nextKey = rtl ? 'ArrowLeft' : 'ArrowRight';
      if (event.key === 'Escape') {
        event.preventDefault();
        finish('skipped');
      } else if (event.key === backKey) {
        event.preventDefault();
        back();
      } else if (event.key === nextKey) {
        event.preventDefault();
        next();
      } else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        next();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [back, finish, next, paused, rtl, run.kind]);

  useEffect(() => {
    if (run.kind !== 'run') return;
    const item = run.steps[run.index];
    if (!item?.route) return;
    const href = stepHref(item, projectIdOf(pathname), projectIds);
    if (href && href !== pathname) router.push(href);
  }, [pathname, projectIds, run, router]);

  useEffect(() => {
    if (run.kind !== 'run' || paused) {
      setAnchor(null);
      return;
    }
    const scroller = document.querySelector<HTMLElement>('[data-tour-scroll]');
    const previousOverflow = scroller?.style.overflow ?? '';
    const lockScroll = () => {
      if (scroller) scroller.style.overflow = 'hidden';
    };
    const item = run.steps[run.index];
    if (!item) return;
    if (!item.target) {
      setAnchor(null);
      lockScroll();
      return () => {
        if (scroller) scroller.style.overflow = previousOverflow;
      };
    }
    const rail = item.target.startsWith('rail.');
    const primary = phone && rail ? 'topbar.menu' : item.target;
    const fallback = phone && rail ? undefined : item.fallback;
    const railEl = document.getElementById('sx-rail');
    if (!phone && rail) railEl?.setAttribute('data-tour-hold', '');
    else railEl?.removeAttribute('data-tour-hold');
    let cancelled = false;
    void resolveTarget(primary, fallback, !phone && rail ? 200 : 0).then((el) => {
      if (cancelled) return;
      if (!el) {
        setRun((current) => {
          const next = dropStep(current);
          runRef.current = next;
          return next;
        });
        return;
      }
      try {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch {
        // A test DOM without layout must not take the tour down.
      }
      // Lock after the scroll. Locking first freezes a target that sits below the fold.
      lockScroll();
      setAnchor(el);
    });
    return () => {
      cancelled = true;
      railEl?.removeAttribute('data-tour-hold');
      if (scroller) scroller.style.overflow = previousOverflow;
    };
  }, [paused, phone, run]);

  const step = run.kind === 'run' ? run.steps[run.index] : undefined;
  const box = anchor ? targetBox(anchor) : null;
  const ready = !step?.target || anchor !== null;
  const show = run.kind === 'run' && step !== undefined && !paused && ready;
  const sheet = phone && Boolean(step?.target);
  const mode = sheet ? 'sheet' : step?.target && box ? 'anchor' : 'center';
  const index = run.kind === 'run' ? run.index : 0;
  const total = run.kind === 'run' ? run.steps.length : 1;
  const say = t as (key: string) => string;

  return (
    <TourContext.Provider value={api}>
      {children}
      {show && step ? (
        <TourBoundary>
          <Described anchor={anchor} />
          {mode === 'anchor' && box ? (
            <TourSpotlight box={box} ring={!sheet} />
          ) : (
            <div className="fixed inset-0 z-[120] bg-role-scrim" />
          )}
          <TourCard
            key={step.id}
            mode={mode}
            title={copy(say, step.titleKey)}
            body={copy(say, step.bodyKey)}
            index={index}
            total={total}
            placement={sideOf(step, rtl)}
            anchorStyle={
              box
                ? {
                    top: box.top,
                    insetInlineStart: box.start,
                    width: box.width,
                    height: box.height,
                  }
                : undefined
            }
            onBack={back}
            onNext={next}
            onSkip={() => finish('skipped')}
          />
        </TourBoundary>
      ) : null}
    </TourContext.Provider>
  );
}

function Described({ anchor }: { anchor: HTMLElement | null }) {
  useEffect(() => {
    if (!anchor) return;
    anchor.setAttribute('aria-describedby', 'tour-step-body');
    return () => anchor.removeAttribute('aria-describedby');
  }, [anchor]);
  return null;
}

function clamp(step: number, length: number): number {
  if (length <= 0) return 0;
  return Math.min(Math.max(0, step), length - 1);
}

function dropStep(current: RunState): RunState {
  if (current.kind !== 'run') return current;
  const steps = current.steps.filter((_, index) => index !== current.index);
  if (steps.length === 0) return { kind: 'off' };
  return { kind: 'run', index: Math.min(current.index, steps.length - 1), steps };
}

function useDirRtl(): boolean {
  const [rtl, setRtl] = useState(false);
  useEffect(() => {
    setRtl(document.documentElement.dir === 'rtl');
  }, []);
  return rtl;
}

class TourBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
