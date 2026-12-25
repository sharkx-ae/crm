'use client';

import { useFormatter, useTranslations } from 'next-intl';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
} from 'react';
import { createPortal } from 'react-dom';
import type { BoardColumn } from '../../contracts/pipeline.ts';
import { moveLeadStage } from '../../lib/actions/pipeline.ts';
import { cx } from '../../lib/cx.ts';
import { Link, useRouter } from '../../lib/i18n/navigation.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { useEventsRefresh } from '../../lib/use-events-refresh.ts';
import { DeleteLeadModal, type DeleteTarget } from '../leads/delete-lead-modal.tsx';
import { SourceMark } from '../leads/source-badge.tsx';
import { Avatar } from '../ui/avatar.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Chip } from '../ui/chip.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../ui/menu.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

type Card = BoardColumn['cards'][number];

const STATUS = { new: 'new', mql: 'mql', sql: 'sql', not_qualified: 'nq' } as const;
/** Decorative dot of a column's header, by position. */
const STAGE_DOT = ['bg-yan-blue', 'bg-yan-violet', 'bg-yan-rose'] as const;
/** How far (px) the pointer must travel before a press becomes a drag; below it the press is a click. */
const THRESHOLD = 4;
/** Near the board's edge (px) the board scrolls sideways while a card is carried. */
const EDGE = 56;
/** How often (ms) the board checks for changes made elsewhere, such as a lead deleted on the Leads page. */
const REFRESH_MS = 5000;
/** A finger must rest on a card this long (ms) before it picks the card up, so a scroll never moves a card. */
const HOLD_MS = 250;
/** Distance (px) a finger may drift during the hold; past it the person is scrolling, not carrying. */
const HOLD_SLOP = 10;
/** Edge scroll speed (px per tick) while a card is carried. */
const EDGE_STEP = 18;

type Press = {
  id: string;
  from: string;
  x: number;
  y: number;
  /** Where inside the card the pointer took hold, so the carried copy stays under the same spot. */
  ox: number;
  oy: number;
  w: number;
  armed: boolean;
  /** A mouse or the grip picks up at once; a finger on the name only after the hold. */
  ready: boolean;
  touch: boolean;
  timer: ReturnType<typeof setTimeout> | null;
};
type Carried = { card: Card; x: number; y: number; ox: number; oy: number; w: number };

// The kanban board: one column per stage, cards you drag from one column to another (a finger rests on the card first),
// or move with the keyboard (arrow keys toward the next or previous stage). Each column scrolls on its own, the
// header and the page stay put. A move is shown at once and put back if the server refuses it.
export function Board({
  projectId,
  columns,
  filtered = false,
}: {
  projectId: string;
  columns: BoardColumn[];
  /** Filters are set: an empty board then means "nothing matches", not "no leads yet". */
  filtered?: boolean;
}) {
  const t = useTranslations('pipeline.board');
  const format = useFormatter();
  const toast = useErrorToast();
  const [live, setLive] = useState('');
  const [board, setBoard] = useState(columns);
  const [carried, setCarried] = useState<Carried | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const press = useRef<Press | null>(null);
  const track = useRef<HTMLElement | null>(null);
  const pointerX = useRef(0);
  const [active, setActive] = useState(0);

  // Leads deleted here. Data read before the delete (a refresh in flight, the undo of a refused move) still holds them.
  const gone = useRef(new Set<string>());
  const withoutGone = useCallback(
    (list: BoardColumn[]) => [...gone.current].reduce((acc, id) => remove(acc, id).columns, list),
    [],
  );

  useEffect(() => {
    setBoard(withoutGone(columns));
  }, [columns, withoutGone]);

  // Leads added, moved or deleted elsewhere show up without a reload. Never while a card is held or a move is saving.
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [saving, setSaving] = useState(0);
  useEventsRefresh({
    intervalMs: REFRESH_MS,
    paused:
      refreshing || saving > 0 || carried !== null || press.current !== null || deleting !== null,
    acceptKinds: ['lead'],
    onRefresh: () => startRefresh(() => router.refresh()),
  });

  const drop = useCallback(() => {
    if (press.current?.timer) clearTimeout(press.current.timer);
    press.current = null;
    setCarried(null);
    setOver(null);
  }, []);

  // Escape puts a carried card back.
  useEffect(() => {
    if (!carried) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') drop();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [carried, drop]);

  // A finger that has held a card must not scroll the page: stop the browser's pan once the card is in the hand.
  useEffect(() => {
    const stop = (e: TouchEvent) => {
      if (press.current?.ready && press.current.touch && e.cancelable) e.preventDefault();
    };
    window.addEventListener('touchmove', stop, { passive: false });
    return () => window.removeEventListener('touchmove', stop);
  }, []);

  // While a card is carried near the board's edge, the board keeps scrolling even if the pointer holds still.
  useEffect(() => {
    if (!carried) return;
    const timer = setInterval(() => {
      const strip = track.current;
      if (!strip) return;
      const box = strip.getBoundingClientRect();
      if (pointerX.current < box.left + EDGE) strip.scrollLeft -= EDGE_STEP;
      else if (pointerX.current > box.right - EDGE) strip.scrollLeft += EDGE_STEP;
    }, 16);
    return () => clearInterval(timer);
  }, [carried]);

  // The stage switcher follows the column nearest the board's start edge.
  const syncActive = () => {
    const strip = track.current;
    if (!strip) return;
    const box = strip.getBoundingClientRect();
    const mid = box.left + box.width / 2;
    let best = 0;
    let bestGap = Number.POSITIVE_INFINITY;
    strip.querySelectorAll<HTMLElement>('[data-stage-id]').forEach((node, i) => {
      const r = node.getBoundingClientRect();
      const gap = Math.abs(r.left + r.width / 2 - mid);
      if (gap < bestGap) {
        bestGap = gap;
        best = i;
      }
    });
    setActive(best);
  };

  const showStage = (index: number) => {
    const column = board[index];
    if (!column) return;
    setActive(index);
    setLive(t('countInStage', { stage: column.stage.name, n: column.total }));
    track.current
      ?.querySelector<HTMLElement>(`[data-stage-id="${column.stage.id}"]`)
      ?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
  };

  const move = (leadId: string, stageId: string, stageName: string) => {
    const snapshot = board;
    setBoard(relocate(board, leadId, stageId));
    setLive(t('moved', { stage: stageName }));
    setSaving((n) => n + 1);
    void moveLeadStage({ projectId, leadId, stageId }).then((res) => {
      setSaving((n) => n - 1);
      if (!res.ok) {
        setBoard(withoutGone(snapshot));
        setLive('');
        toast(res.error);
      }
    });
  };

  // The lead is gone for good (the same delete as the Leads page): take its card off the board at once.
  const deleted = (leadId: string) => {
    gone.current.add(leadId);
    setDeleting(null);
    setBoard((current) => remove(current, leadId).columns);
    startRefresh(() => router.refresh());
  };

  const onDown = (e: ReactPointerEvent<HTMLElement>, card: Card, from: string) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    // The Move to menu is portaled but its events still bubble through React: ignore anything outside the card.
    if (!e.currentTarget.contains(target)) return;
    if (target.closest('a,[data-no-drag]')) return;
    // A finger scrolls the column: it only picks a card up after a short hold.
    const touch = e.pointerType === 'touch';
    const box = e.currentTarget.getBoundingClientRect();
    press.current = {
      id: card.id,
      from,
      x: e.clientX,
      y: e.clientY,
      ox: e.clientX - box.left,
      oy: e.clientY - box.top,
      w: box.width,
      armed: false,
      ready: !touch,
      touch,
      timer: null,
    };
    if (!press.current.ready) {
      const held = press.current;
      held.timer = setTimeout(() => {
        held.ready = true;
        held.timer = null;
      }, HOLD_MS);
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // No capture (a test, an old browser): the move events still come while the pointer is over the card.
    }
  };

  const onMove = (e: ReactPointerEvent<HTMLElement>, card: Card) => {
    const current = press.current;
    if (!current || current.id !== card.id) return;
    const travelled = Math.hypot(e.clientX - current.x, e.clientY - current.y);
    if (!current.ready) {
      // Moved before the hold finished: the person is scrolling, so let go of the press.
      if (travelled > HOLD_SLOP) drop();
      return;
    }
    if (!current.armed) {
      if (travelled < THRESHOLD) return;
      current.armed = true;
    }
    pointerX.current = e.clientX;
    setCarried({ card, x: e.clientX, y: e.clientY, ox: current.ox, oy: current.oy, w: current.w });
    setOver(columnAt(e.clientX, e.clientY));
  };

  const onUp = (e: ReactPointerEvent<HTMLElement>, card: Card) => {
    const current = press.current;
    if (!current || current.id !== card.id) return;
    const armed = current.armed;
    const from = current.from;
    drop();
    if (!armed) return;
    const target = columnAt(e.clientX, e.clientY);
    if (!target || target === from) return;
    const next = board.find((c) => c.stage.id === target);
    if (next) move(card.id, next.stage.id, next.stage.name);
  };

  const empty = board.every((c) => c.total === 0 && c.cards.length === 0);
  const stages = board.map((c) => ({ id: c.stage.id, name: c.stage.name }));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div aria-live="polite" className="sr-only">
        {live}
      </div>
      {empty ? (
        <div className="rounded-card border border-role-line bg-role-panel">
          {filtered ? (
            <EmptyState
              title={t('noMatch')}
              action={
                <Button asChild>
                  <Link href={`/p/${projectId}/pipeline`}>{t('clearFilters')}</Link>
                </Button>
              }
            />
          ) : (
            <EmptyState title={t('emptyBoardTitle')} body={t('emptyBoardBody')} />
          )}
        </div>
      ) : (
        <>
          <p className="flex-none text-label text-role-ink-muted">{t('hint')}</p>
          <nav
            aria-label={t('stageSwitcher')}
            className="-mx-1 flex flex-none gap-2 overflow-x-auto px-1 pb-1 scrollbar-none sm:hidden"
          >
            {board.map((column, index) => (
              <button
                key={column.stage.id}
                type="button"
                aria-current={index === active ? 'true' : undefined}
                aria-label={t('countInStage', { stage: column.stage.name, n: column.total })}
                onClick={() => showStage(index)}
                className={cx(
                  'focus-ring inline-flex min-h-11 flex-none cursor-pointer items-center gap-2 rounded-field border px-3.5 text-label transition-colors duration-150',
                  index === active
                    ? 'border-role-accent bg-role-accent-soft text-role-ink'
                    : 'border-role-line bg-role-panel text-role-ink-muted hover:text-role-ink',
                )}
              >
                <span className="max-w-[10rem] truncate">
                  <UserText>{column.stage.name}</UserText>
                </span>
                <span className="tabular-nums">{format.number(column.total)}</span>
              </button>
            ))}
          </nav>
          {/* The wrapper takes the free height; the columns are pinned inside it, so a long column scrolls in itself
              and never makes the page grow. */}
          <div className="relative min-h-[24rem] flex-1">
            <section
              ref={track}
              onScroll={syncActive}
              className={cx(
                'absolute inset-0 flex gap-4 overflow-x-auto overscroll-x-contain pb-2 scroll-ps-0 scrollbar-none',
                carried ? 'snap-none' : 'snap-x snap-mandatory sm:snap-proximity',
              )}
              aria-label={t('label')}
            >
              {board.map((column, index) => {
                const more = column.total - column.cards.length;
                const hot = over === column.stage.id && carried !== null;
                return (
                  <section
                    key={column.stage.id}
                    data-stage-id={column.stage.id}
                    className={cx(
                      'flex h-full w-full flex-none snap-start flex-col rounded-card border transition-colors duration-150',
                      'sm:w-[calc((100%-1rem)/2)] sm:min-w-[280px] wide:w-auto wide:max-w-[24rem] wide:min-w-[280px] wide:flex-1 wide:basis-0',
                      hot
                        ? 'border-role-focus bg-role-accent-soft/40'
                        : 'border-role-line bg-role-panel/50',
                    )}
                  >
                    <header className="flex flex-none items-center gap-2.5 px-4 pt-3.5 pb-2.5">
                      <span
                        aria-hidden="true"
                        className={cx(
                          'size-2.5 flex-none rounded-full',
                          STAGE_DOT[index % STAGE_DOT.length],
                        )}
                      />
                      <h2
                        title={column.stage.name}
                        className="min-w-0 flex-1 truncate font-heading text-section text-role-ink"
                      >
                        <UserText>{column.stage.name}</UserText>
                      </h2>
                      <span className="rounded-full border border-role-line bg-role-panel px-2 py-0.5 font-label text-label text-role-ink-muted tabular-nums">
                        {format.number(column.total)}
                      </span>
                    </header>
                    <ul className="m-0 flex min-h-0 flex-1 list-none flex-col gap-2.5 overflow-y-auto p-2 pt-0 scrollbar-none">
                      {column.cards.length === 0 ? (
                        <li
                          className={cx(
                            'rounded-field border border-dashed p-4 text-center text-label',
                            carried
                              ? 'border-role-focus text-role-ink'
                              : 'border-role-line-strong text-role-ink-muted',
                          )}
                        >
                          {t('emptyColumn')}
                        </li>
                      ) : null}
                      {column.cards.map((card) => (
                        <li key={card.id}>
                          <LeadCard
                            card={card}
                            projectId={projectId}
                            stages={stages}
                            stageId={column.stage.id}
                            lifted={carried?.card.id === card.id}
                            onPointerDown={(e) => onDown(e, card, column.stage.id)}
                            onPointerMove={(e) => onMove(e, card)}
                            onPointerUp={(e) => onUp(e, card)}
                            onPointerCancel={drop}
                            onMoveTo={(stage) => move(card.id, stage.id, stage.name)}
                            onDelete={() =>
                              setDeleting({ id: card.id, label: card.name ?? t('unnamed') })
                            }
                            onStep={(by) => {
                              const next = board[index + by];
                              if (next) move(card.id, next.stage.id, next.stage.name);
                            }}
                          />
                        </li>
                      ))}
                      {more > 0 ? (
                        <li className="px-1 pt-1 text-label text-role-ink-muted">
                          {t('more', { n: format.number(more) })}
                        </li>
                      ) : null}
                    </ul>
                  </section>
                );
              })}
            </section>
          </div>
        </>
      )}
      <DeleteLeadModal
        target={deleting}
        projectId={projectId}
        onClose={() => setDeleting(null)}
        onDeleted={deleted}
      />
      {/* The card in the hand: a copy that follows the pointer (the original stays dimmed in its column). */}
      {carried
        ? createPortal(
            <div
              aria-hidden="true"
              className="pointer-events-none fixed z-95 rotate-2 cursor-grabbing"
              style={{
                left: carried.x - carried.ox,
                top: carried.y - carried.oy,
                width: carried.w,
              }}
            >
              <LeadCard card={carried.card} projectId={projectId} ghost />
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

// A card action: 44 by 44 px on a phone or tablet, tighter where a pointer is the norm.
const ACTION =
  'focus-ring grid size-11 flex-none cursor-pointer place-items-center rounded-field text-role-ink-muted transition-colors duration-150 hover:bg-role-hover rail:size-9';

function LeadCard({
  card,
  projectId,
  stages = [],
  stageId,
  ghost = false,
  lifted = false,
  onMoveTo,
  onDelete,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onStep,
}: {
  card: Card;
  projectId: string;
  /** Every stage, for the Move to menu. */
  stages?: { id: string; name: string }[];
  /** The stage this card is in now. */
  stageId?: string;
  /** The copy that follows the pointer: no controls, a deeper shadow. */
  ghost?: boolean;
  /** The original while its copy is being carried. */
  lifted?: boolean;
  onPointerDown?: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove?: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp?: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel?: () => void;
  onMoveTo?: (stage: { id: string; name: string }) => void;
  /** Asks before the lead is deleted. */
  onDelete?: () => void;
  /** Keyboard: +1 moves to the next stage, -1 to the previous one (in the reading direction). */
  onStep?: (by: 1 | -1) => void;
}) {
  const t = useTranslations('pipeline.board');
  const tLeads = useTranslations('leads');
  const tStatus = useTranslations('common.status');
  const tSource = useTranslations('common.source');
  const format = useProjectFormat();
  const name = card.name ?? t('unnamed');

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      className={cx(
        'flex cursor-grab select-none flex-col rounded-field border border-role-line bg-role-panel p-3 transition-shadow duration-150',
        ghost ? 'shadow-sx-md' : 'shadow-sx hover:shadow-sx-md',
        lifted && 'opacity-40',
      )}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          data-grab=""
          aria-label={t('grab', { name })}
          className="focus-ring min-w-0 flex-1 cursor-grab py-2.5 rail:py-1.5 rounded-md text-start font-heading text-section text-role-ink"
          onKeyDown={(e) => {
            const rtl = document.documentElement.dir === 'rtl';
            const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
            const back = rtl ? 'ArrowRight' : 'ArrowLeft';
            if (e.key !== forward && e.key !== back) return;
            e.preventDefault();
            onStep?.(e.key === forward ? 1 : -1);
          }}
        >
          <span className="line-clamp-2 break-words">
            <UserText>{name}</UserText>
          </span>
        </button>
        {ghost ? null : (
          <div className="-me-1.5 flex flex-none">
            <button
              type="button"
              data-no-drag=""
              aria-label={t('delete', { name })}
              title={tLeads('delete.confirm')}
              onClick={onDelete}
              className={cx(ACTION, 'hover:text-role-danger')}
            >
              <Icon name="trash" size="sm" />
            </button>
            <Menu
              align="end"
              label={t('menu', { name })}
              trigger={
                <button
                  type="button"
                  data-no-drag=""
                  aria-label={t('menu', { name })}
                  className={cx(ACTION, 'hover:text-role-ink')}
                >
                  <Icon name="more" size="sm" />
                </button>
              }
            >
              <MenuItem asChild>
                <Link href={`/p/${projectId}/leads?lead=${card.id}`}>{t('openLead')}</Link>
              </MenuItem>
              <MenuSeparator />
              <MenuLabel>{t('moveTo')}</MenuLabel>
              {stages.map((stage) => (
                <MenuItem
                  key={stage.id}
                  disabled={stage.id === stageId}
                  onSelect={() => onMoveTo?.(stage)}
                >
                  <UserText>{t('moveToStage', { stage: stage.name })}</UserText>
                </MenuItem>
              ))}
            </Menu>
          </div>
        )}
      </div>
      <div className="mt-1 flex min-w-0 items-center gap-2 text-label">
        <SourceMark source={card.source === 'google' ? 'googleAds' : card.source} size={22} />
        <span className="min-w-0 truncate font-heading text-role-ink">{tSource(card.source)}</span>
        <time dateTime={card.createdAt} className="ms-auto flex-none text-role-ink-muted">
          {format.ago(card.createdAt)}
        </time>
      </div>
      {card.campaign ? (
        <p className="mt-1.5 truncate text-label text-role-ink-muted">
          <UserText>{card.campaign}</UserText>
        </p>
      ) : null}
      <div className="mt-3 flex items-center justify-between gap-2 border-role-line border-t pt-2.5">
        <Chip tone={STATUS[card.status]} pill>
          {tStatus(card.status)}
        </Chip>
        <span className="flex min-w-0 items-center gap-1.5 text-label text-role-ink-muted">
          <span className="truncate">
            <UserText>{card.ownerName ?? t('unassigned')}</UserText>
          </span>
          {card.ownerName ? (
            <Avatar name={card.ownerName} size="sm" />
          ) : (
            <span
              aria-hidden="true"
              className="size-[26px] flex-none rounded-full border border-role-line-strong border-dashed"
            />
          )}
        </span>
      </div>
    </div>
  );
}

// Takes a card off the board and lowers its column's total.
function remove(
  columns: BoardColumn[],
  leadId: string,
): { columns: BoardColumn[]; card: Card | undefined } {
  let moving: Card | undefined;
  const next = columns.map((column) => {
    const cards = column.cards.filter((card) => {
      if (card.id !== leadId) return true;
      moving = card;
      return false;
    });
    return { ...column, cards, total: column.total - (column.cards.length - cards.length) };
  });
  return { columns: next, card: moving };
}

// A moved card goes to the TOP of its new stage, as the server will order it (newest arrival first).
function relocate(columns: BoardColumn[], leadId: string, stageId: string): BoardColumn[] {
  const { columns: without, card } = remove(columns, leadId);
  if (!card) return columns;
  return without.map((column) =>
    column.stage.id === stageId
      ? { ...column, cards: [card, ...column.cards], total: column.total + 1 }
      : column,
  );
}

function columnAt(x: number, y: number): string | null {
  const nodes = document.querySelectorAll<HTMLElement>('[data-stage-id]');
  for (const node of nodes) {
    const box = node.getBoundingClientRect();
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
      return node.getAttribute('data-stage-id');
    }
  }
  return null;
}
