'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { BoardColumn } from '../../contracts/pipeline.ts';
import { moveLeadStage } from '../../lib/actions/pipeline.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { UserText } from '../ui/bidi.tsx';
import { Chip } from '../ui/chip.tsx';
import { Menu, MenuItem } from '../ui/menu.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

const STATUS = { new: 'new', mql: 'mql', sql: 'sql', not_qualified: 'nq' } as const;
const THRESHOLD = 4;

export function Board({ projectId, columns }: { projectId: string; columns: BoardColumn[] }) {
  const t = useTranslations('pipeline.board');
  const tLeads = useTranslations('leads');
  const tStatus = useTranslations('common.status');
  const toast = useErrorToast();
  const [live, setLive] = useState('');
  const [board, setBoard] = useState(columns);
  const drag = useRef<{ id: string; from: string; x: number; y: number; armed: boolean } | null>(
    null,
  );

  useEffect(() => {
    setBoard(columns);
  }, [columns]);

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

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div aria-live="polite" className="sr-only">
        {live}
      </div>
      <section className="flex gap-4 overflow-x-auto pb-2" aria-label={t('label')}>
        {board.map((column, index) => {
          const more = column.total - column.cards.length;
          return (
            <section
              key={column.stage.id}
              data-stage-id={column.stage.id}
              className="flex w-72 flex-none flex-col gap-2 rounded-card border border-sx-border bg-sx-shell p-3"
            >
              <header className="flex items-baseline justify-between gap-2">
                <h2 className="font-heading text-section text-sx-black">
                  <UserText>{column.stage.name}</UserText>
                </h2>
                <span className="text-label text-sx-muted tabular-nums">{column.total}</span>
              </header>
              {column.cards.length === 0 ? <p className="text-sx-muted">{t('empty')}</p> : null}
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {column.cards.map((card) => {
                  const name = card.name ?? t('unnamed');
                  return (
                    <li key={card.id}>
                      <div className="flex flex-col gap-1 rounded-card border border-sx-border bg-sx-paper p-3">
                        <button
                          type="button"
                          aria-label={t('grab', { name })}
                          className="focus-ring cursor-grab self-start font-label text-sx-black"
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            drag.current = {
                              id: card.id,
                              from: column.stage.id,
                              x: e.clientX,
                              y: e.clientY,
                              armed: false,
                            };
                            e.currentTarget.setPointerCapture(e.pointerId);
                          }}
                          onPointerMove={(e) => {
                            const current = drag.current;
                            if (!current || current.id !== card.id || current.armed) return;
                            if (
                              Math.hypot(e.clientX - current.x, e.clientY - current.y) >= THRESHOLD
                            ) {
                              current.armed = true;
                            }
                          }}
                          onPointerUp={(e) => {
                            const current = drag.current;
                            drag.current = null;
                            if (!current?.armed) return;
                            const target = columnAt(e.clientX, e.clientY);
                            if (!target || target === current.from) return;
                            const next = board.find((c) => c.stage.id === target);
                            if (next) move(card.id, next.stage.id, next.stage.name);
                          }}
                          onKeyDown={(e) => {
                            const rtl = document.documentElement.dir === 'rtl';
                            const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
                            if (e.key !== forward) return;
                            const next = board[index + 1];
                            if (!next) return;
                            e.preventDefault();
                            move(card.id, next.stage.id, next.stage.name);
                          }}
                        >
                          <UserText>{name}</UserText>
                        </button>
                        <Link
                          href={`/p/${projectId}/leads?lead=${card.id}`}
                          className="font-label text-sx-black"
                        >
                          {tLeads('open', { name })}
                        </Link>
                        {card.campaign ? (
                          <p className="text-label text-sx-muted">
                            <UserText>{card.campaign}</UserText>
                          </p>
                        ) : null}
                        <Chip tone={STATUS[card.status]}>{tStatus(card.status)}</Chip>
                        <p className="text-label text-sx-muted">
                          <UserText>{card.ownerName ?? t('unassigned')}</UserText>
                        </p>
                        <Menu
                          label={t('moveTo')}
                          trigger={
                            <button type="button" className="focus-ring font-label text-sx-black">
                              {t('moveTo')}
                            </button>
                          }
                        >
                          {board
                            .filter((c) => c.stage.id !== column.stage.id)
                            .map((c) => (
                              <MenuItem
                                key={c.stage.id}
                                onSelect={() => move(card.id, c.stage.id, c.stage.name)}
                              >
                                <UserText>{c.stage.name}</UserText>
                              </MenuItem>
                            ))}
                        </Menu>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {more > 0 ? (
                <p className="text-label text-sx-muted">{t('more', { n: more })}</p>
              ) : null}
            </section>
          );
        })}
      </section>
    </div>
  );
}

function relocate(columns: BoardColumn[], leadId: string, stageId: string): BoardColumn[] {
  let moving: BoardColumn['cards'][number] | undefined;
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
