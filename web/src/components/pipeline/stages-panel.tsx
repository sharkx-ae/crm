'use client';

import { useTranslations } from 'next-intl';
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import type { Stage } from '../../contracts/pipeline.ts';
import {
  createStage,
  deleteStage,
  renameStage,
  reorderStages,
} from '../../lib/actions/pipeline.ts';
import { cx } from '../../lib/cx.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Field } from '../ui/field.tsx';
import { Icon } from '../ui/icons.tsx';
import { Input } from '../ui/input.tsx';
import { Modal } from '../ui/modal.tsx';
import { Select } from '../ui/select.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/** How far (px) the pointer must travel before a press on the handle becomes a drag. */
const THRESHOLD = 4;

type Drag = { id: string; startY: number; dy: number; armed: boolean };

// The stages of one client (settings). Drag a row by its handle to reorder (or press the up and down arrows on the
// handle); the order shows at once and is put back if the server refuses it. A new stage is added with the button
// after the last one.
export function StagesPanel({ projectId, stages }: { projectId: string; stages: Stage[] }) {
  const t = useTranslations('pipeline.stages');
  const toast = useErrorToast();
  const { toast: note } = useToast();
  const router = useRouter();
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Stage | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const [list, setList] = useState(stages);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const rows = useRef<HTMLOListElement | null>(null);

  useEffect(() => {
    setList(stages);
  }, [stages]);

  const run = (
    work: Promise<{ ok: true } | { ok: false; error: Parameters<typeof toast>[0] }>,
    done: string,
    onFail?: () => void,
  ) => {
    setBusy(true);
    void work.then((res) => {
      setBusy(false);
      if (!res.ok) {
        onFail?.();
        const reason = res.error.details?.reason;
        if (reason === 'last_stage') note(t('last'), { tone: 'error' });
        else if (reason === 'stage_cap') note(t('cap'), { tone: 'error' });
        else if (reason === 'name_taken') note(t('taken'), { tone: 'error' });
        else toast(res.error);
        return;
      }
      note(done);
      setName('');
      setAdding(false);
      setRemoving(null);
      router.refresh();
    });
  };

  const reorder = (next: Stage[]) => {
    const before = list;
    setList(next);
    run(reorderStages({ projectId, ids: next.map((s) => s.id) }), t('reordered'), () =>
      setList(before),
    );
  };

  /** Put `id` at position `to` (0-based) among the others. */
  const place = (id: string, to: number) => {
    const from = list.findIndex((s) => s.id === id);
    const moving = list[from];
    if (!moving || from === to) return;
    const rest = list.filter((s) => s.id !== id);
    reorder([...rest.slice(0, to), moving, ...rest.slice(to)]);
  };

  /** Where a dragged row would land: how many of the other rows sit above the pointer. */
  const slotAt = (id: string, y: number): number => {
    const nodes = rows.current?.querySelectorAll<HTMLElement>('[data-stage-row]') ?? [];
    let above = 0;
    for (const node of nodes) {
      if (node.dataset.stageRow === id) continue;
      const box = node.getBoundingClientRect();
      if (y > box.top + box.height / 2) above += 1;
    }
    return above;
  };

  const onDown = (e: ReactPointerEvent<HTMLElement>, id: string) => {
    if (e.button !== 0 || busy) return;
    setDrag({ id, startY: e.clientY, dy: 0, armed: false });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // No capture: the move events still arrive while the pointer is over the handle.
    }
  };

  const onMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!drag) return;
    const dy = e.clientY - drag.startY;
    if (!drag.armed && Math.abs(dy) < THRESHOLD) return;
    setDrag({ ...drag, dy, armed: true });
    setSlot(slotAt(drag.id, e.clientY));
  };

  const onUp = () => {
    const current = drag;
    const target = slot;
    setDrag(null);
    setSlot(null);
    if (current?.armed && target !== null) place(current.id, target);
  };

  const cancel = () => {
    setDrag(null);
    setSlot(null);
  };

  // Escape puts a dragged row back.
  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrag(null);
        setSlot(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drag]);

  const others = drag ? list.filter((s) => s.id !== drag.id) : list;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-role-ink-muted">
        {t('help')} {t('dragHint')}
      </p>
      <Card flush>
        <ol ref={rows} className="m-0 list-none p-0">
          {list.map((stage, index) => {
            const dragging = drag?.armed && drag.id === stage.id;
            const otherIndex = others.findIndex((s) => s.id === stage.id);
            // The accent line shows where the dragged row will land: above this row.
            const line = drag?.armed && slot !== null && !dragging && otherIndex === slot;
            return (
              <li
                key={stage.id}
                data-stage-row={stage.id}
                style={dragging ? { translate: `0 ${drag.dy}px` } : undefined}
                className={cx(
                  'relative flex items-center gap-3 border-role-line border-b bg-role-panel px-4 py-3 transition-shadow duration-150',
                  dragging && 'z-10 rounded-card shadow-sx-md',
                )}
              >
                {line ? (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 -top-px h-0.5 bg-role-accent"
                  />
                ) : null}
                <button
                  type="button"
                  aria-label={t('drag', { name: stage.name })}
                  disabled={busy}
                  className={cx(
                    'focus-ring grid size-8 flex-none touch-none place-items-center rounded-md text-role-ink-muted transition-colors duration-150 hover:bg-role-hover hover:text-role-ink disabled:opacity-30',
                    dragging ? 'cursor-grabbing' : 'cursor-grab',
                  )}
                  onPointerDown={(e) => onDown(e, stage.id)}
                  onPointerMove={onMove}
                  onPointerUp={onUp}
                  onPointerCancel={cancel}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp' && index > 0) {
                      e.preventDefault();
                      place(stage.id, index - 1);
                    } else if (e.key === 'ArrowDown' && index < list.length - 1) {
                      e.preventDefault();
                      place(stage.id, index + 1);
                    }
                  }}
                >
                  <Icon name="menu" size="sm" />
                </button>
                <span
                  aria-hidden="true"
                  className="grid size-7 flex-none place-items-center rounded-full bg-role-hover font-label text-label text-role-ink tabular-nums"
                >
                  {index + 1}
                </span>
                <StageName
                  stage={stage}
                  disabled={busy}
                  onRename={(next) =>
                    run(renameStage({ projectId, id: stage.id, name: next }), t('renamed'))
                  }
                />
                <span className="hidden whitespace-nowrap text-label text-role-ink-muted tabular-nums sm:inline">
                  {t('leadCount', { n: stage.leadCount })}
                </span>
                <IconButton
                  label={t('delete', { name: stage.name })}
                  icon="trash"
                  className="size-8 flex-none"
                  disabled={busy}
                  onClick={() => {
                    const other = list.find((x) => x.id !== stage.id);
                    setMoveTo(other?.id ?? '');
                    setRemoving(stage);
                  }}
                />
              </li>
            );
          })}
        </ol>
        {/* After the last stage: the way to add one. */}
        <div className="px-4 py-3">
          {adding ? (
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const next = name.trim();
                if (!next) return;
                run(createStage({ projectId, name: next }), t('added'));
              }}
            >
              <div className="min-w-48 flex-1">
                <Field label={t('name')}>
                  <Input
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={40}
                  />
                </Field>
              </div>
              <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
                {busy ? t('adding') : t('add')}
              </Button>
              <Button
                onClick={() => {
                  setAdding(false);
                  setName('');
                }}
              >
                {t('cancel')}
              </Button>
            </form>
          ) : (
            <Button icon="plus" onClick={() => setAdding(true)}>
              {t('addNew')}
            </Button>
          )}
        </div>
      </Card>
      <Modal
        open={removing !== null}
        onOpenChange={(next) => {
          if (!next) setRemoving(null);
        }}
        title={removing ? t('delete', { name: removing.name }) : t('confirmDelete')}
        footer={
          <Button
            variant="primary"
            loading={busy}
            onClick={() => {
              if (!removing) return;
              run(
                deleteStage({
                  projectId,
                  id: removing.id,
                  moveTo: removing.leadCount > 0 ? moveTo || undefined : undefined,
                }),
                t('deleted'),
              );
            }}
          >
            {t('confirmDelete')}
          </Button>
        }
      >
        {removing && removing.leadCount > 0 ? (
          <Field label={t('moveLabel')}>
            <Select
              value={moveTo}
              onValueChange={setMoveTo}
              options={list
                .filter((s) => s.id !== removing.id)
                .map((s) => ({ value: s.id, label: s.name }))}
            />
          </Field>
        ) : (
          <p className="text-role-ink-muted">{t('help')}</p>
        )}
      </Modal>
    </div>
  );
}

function StageName({
  stage,
  disabled,
  onRename,
}: {
  stage: Stage;
  disabled: boolean;
  onRename: (name: string) => void;
}) {
  const t = useTranslations('pipeline.stages');
  const [value, setValue] = useState(stage.name);
  const changed = value.trim() !== '' && value.trim() !== stage.name;
  return (
    <form
      className="flex min-w-0 flex-1 items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        const next = value.trim();
        if (next && next !== stage.name) onRename(next);
      }}
    >
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        maxLength={40}
        aria-label={t('rename')}
      />
      {changed ? (
        <IconButton
          type="submit"
          label={t('rename')}
          icon="check"
          className="size-8 flex-none text-yan-blue"
          disabled={disabled}
        />
      ) : null}
    </form>
  );
}
