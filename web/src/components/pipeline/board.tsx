'use client';

import { useTranslations } from 'next-intl';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import type { BoardColumn } from '../../contracts/pipeline.ts';
import { moveLeadStage } from '../../lib/actions/pipeline.ts';
import { cx } from '../../lib/cx.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { Avatar } from '../ui/avatar.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Chip } from '../ui/chip.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuLabel } from '../ui/menu.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

type Card = BoardColumn['cards'][number];

const STATUS = { new: 'new', mql: 'mql', sql: 'sql', not_qualified: 'nq' } as const;
/** How far (px) the pointer must travel before a press becomes a drag; below it the press is a click. */
const THRESHOLD = 4;
/** Near the board's edge (px) the board scrolls sideways while a card is carried. */
const EDGE = 56;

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
};
type Carried = { card: Card; x: number; y: number; ox: number; oy: number; w: number };

// The kanban board: one column per stage, cards you drag from one column to another (mouse, pen or touch by the name),
// or move with the keyboard (arrow toward the next stage, or the Move to menu). Each column scrolls on its own, the
// header and the page stay put. A move is shown at once and put back if the server refuses it.
export function Board({ projectId, columns }: { projectId: string; columns: BoardColumn[] }) {
  const t = useTranslations('pipeline.board');
  const toast = useErrorToast();
  const [live, setLive] = useState('');
  const [board, setBoard] = useState(columns);
  const [carried, setCarried] = useState<Carried | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const press = useRef<Press | null>(null);
  const track = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setBoard(columns);
  }, [columns]);

  const drop = useCallback(() => {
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

  const move = (leadId: string, stageId: string, stageName: string) => {
    const snapshot = board;
    setBoard(relocate(board, leadId, stageId));
    setLive(t('moved', { stage: stageName }));
    void moveLeadStage({ projectId, leadId, stageId }).then((res) => {
      if (!res.ok) {
        setBoard(snapshot);
        setLive('');
        toast(res.error);
      }
    });
  };

  const onDown = (e: ReactPointerEvent<HTMLElement>, card: Card, from: string) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('a,[data-no-drag]')) return;
    // A finger scrolls the column: it only picks a card up by its name (which has touch-action: none).
    if (e.pointerType !== 'mouse' && !target.closest('[data-grab]')) return;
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
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // No capture (a test, an old browser): the move events still come while the pointer is over the card.
    }
  };

  const onMove = (e: ReactPointerEvent<HTMLElement>, card: Card) => {
    const current = press.current;
    if (!current || current.id !== card.id) return;
    if (!current.armed) {
      if (Math.hypot(e.clientX - current.x, e.clientY - current.y) < THRESHOLD) return;
      current.armed = true;
    }
    setCarried({ card, x: e.clientX, y: e.clientY, ox: current.ox, oy: current.oy, w: current.w });
    setOver(columnAt(e.clientX, e.clientY));
    const strip = track.current;
    if (strip) {
      const box = strip.getBoundingClientRect();
      if (e.clientX < box.left + EDGE) strip.scrollLeft -= 18;
      else if (e.clientX > box.right - EDGE) strip.scrollLeft += 18;
    }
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

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div aria-live="polite" className="sr-only">
        {live}
      </div>
      <p className="flex-none text-label text-sx-muted">{t('hint')}</p>
      {/* The wrapper takes the free height; the columns are pinned inside it, so a long column scrolls in itself and
          never makes the page grow. */}
      <div className="relative min-h-[24rem] flex-1">
        <section
          ref={track}
          className="absolute inset-0 flex gap-4 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
                  'flex h-full w-72 flex-none flex-col rounded-card border bg-sx-shell transition-colors duration-150',
                  hot ? 'border-sx-red bg-sx-red-soft/40' : 'border-sx-border',
                )}
              >
                <header className="flex flex-none items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
                  <h2 className="min-w-0 truncate font-heading text-section text-sx-black">
                    <UserText>{column.stage.name}</UserText>
                  </h2>
                  <span className="rounded-full border border-sx-border bg-sx-paper px-2 py-0.5 font-label text-label text-sx-muted tabular-nums">
                    {column.total}
                  </span>
                </header>
                <ul className="m-0 flex min-h-0 flex-1 list-none flex-col gap-2 overflow-y-auto p-2 pt-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {column.cards.length === 0 ? (
                    <li className="rounded-field border border-sx-line border-dashed p-4 text-center text-label text-sx-muted">
                      {t('empty')}
                    </li>
                  ) : null}
                  {column.cards.map((card) => (
                    <li key={card.id}>
                      <LeadCard
                        card={card}
                        projectId={projectId}
                        lifted={carried?.card.id === card.id}
                        onPointerDown={(e) => onDown(e, card, column.stage.id)}
                        onPointerMove={(e) => onMove(e, card)}
                        onPointerUp={(e) => onUp(e, card)}
                        onPointerCancel={drop}
                        onForward={() => {
                          const next = board[index + 1];
                          if (next) move(card.id, next.stage.id, next.stage.name);
                        }}
                        stages={board
                          .filter((c) => c.stage.id !== column.stage.id)
                          .map((c) => c.stage)}
                        onMove={(stage) => move(card.id, stage.id, stage.name)}
                      />
                    </li>
                  ))}
                  {more > 0 ? (
                    <li className="px-1 pt-1 text-label text-sx-muted">{t('more', { n: more })}</li>
                  ) : null}
                </ul>
              </section>
            );
          })}
        </section>
      </div>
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

function LeadCard({
  card,
  projectId,
  ghost = false,
  lifted = false,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onForward,
  stages = [],
  onMove,
}: {
  card: Card;
  projectId: string;
  /** The copy that follows the pointer: no controls, a deeper shadow. */
  ghost?: boolean;
  /** The original while its copy is being carried. */
  lifted?: boolean;
  onPointerDown?: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove?: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp?: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel?: () => void;
  onForward?: () => void;
  stages?: BoardColumn['stage'][];
  onMove?: (stage: BoardColumn['stage']) => void;
}) {
  const t = useTranslations('pipeline.board');
  const tLeads = useTranslations('leads');
  const tStatus = useTranslations('common.status');
  const name = card.name ?? t('unnamed');

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      className={cx(
        'flex cursor-grab select-none flex-col gap-2 rounded-card border border-sx-border bg-sx-paper p-3 transition-shadow duration-150',
        ghost ? 'shadow-sx-md' : 'shadow-sx hover:shadow-sx-md',
        lifted && 'opacity-40',
      )}
    >
      <div className="flex items-start gap-1">
        <button
          type="button"
          data-grab=""
          aria-label={t('grab', { name })}
          className="focus-ring min-w-0 flex-1 cursor-grab touch-none rounded-md py-0.5 text-start font-heading text-sx-black"
          onKeyDown={(e) => {
            const rtl = document.documentElement.dir === 'rtl';
            if (e.key !== (rtl ? 'ArrowLeft' : 'ArrowRight')) return;
            e.preventDefault();
            onForward?.();
          }}
        >
          <span className="line-clamp-2 break-words">
            <UserText>{name}</UserText>
          </span>
        </button>
        {ghost ? null : (
          <>
            <Link
              href={`/p/${projectId}/leads?lead=${card.id}`}
              aria-label={tLeads('open', { name })}
              className="focus-ring grid size-7 flex-none place-items-center rounded-md text-sx-muted transition-colors duration-150 hover:bg-sx-shell hover:text-sx-black"
            >
              <Icon name="ext" size="sm" />
            </Link>
            <Menu
              label={t('moveToStage')}
              trigger={
                <button
                  type="button"
                  data-no-drag=""
                  aria-label={t('moveToFor', { name })}
                  className="focus-ring flex h-7 flex-none cursor-pointer items-center gap-1 rounded-md border border-sx-border px-2 font-label text-label text-sx-black transition-colors duration-150 hover:bg-sx-shell"
                >
                  {t('moveTo')}
                  <Icon name="down" size="sm" />
                </button>
              }
            >
              <MenuLabel>{t('moveToStage')}</MenuLabel>
              {stages.map((stage) => (
                <MenuItem key={stage.id} onSelect={() => onMove?.(stage)}>
                  <UserText>{stage.name}</UserText>
                </MenuItem>
              ))}
            </Menu>
          </>
        )}
      </div>
      {card.campaign ? (
        <p className="truncate text-label text-sx-muted">
          <UserText>{card.campaign}</UserText>
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <Chip tone={STATUS[card.status]}>{tStatus(card.status)}</Chip>
        <span className="flex min-w-0 items-center gap-1.5 text-label text-sx-muted">
          {card.ownerName ? <Avatar name={card.ownerName} size="sm" /> : null}
          <span className="truncate">
            <UserText>{card.ownerName ?? t('unassigned')}</UserText>
          </span>
        </span>
      </div>
    </div>
  );
}

function relocate(columns: BoardColumn[], leadId: string, stageId: string): BoardColumn[] {
  let moving: Card | undefined;
  const without = columns.map((column) => {
    const cards = column.cards.filter((card) => {
      if (card.id !== leadId) return true;
      moving = card;
      return false;
    });
    return { ...column, cards, total: column.total - (column.cards.length - cards.length) };
  });
  if (!moving) return columns;
  const card = moving;
  return without.map((column) =>
    column.stage.id === stageId
      ? { ...column, cards: [...column.cards, card], total: column.total + 1 }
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
