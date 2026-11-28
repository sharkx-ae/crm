'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { Stage } from '../../contracts/pipeline.ts';
import {
  createStage,
  deleteStage,
  renameStage,
  reorderStages,
} from '../../lib/actions/pipeline.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { Modal } from '../ui/modal.tsx';
import { Select } from '../ui/select.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

export function StagesPanel({ projectId, stages }: { projectId: string; stages: Stage[] }) {
  const t = useTranslations('pipeline.stages');
  const toast = useErrorToast();
  const { toast: note } = useToast();
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Stage | null>(null);
  const [moveTo, setMoveTo] = useState('');

  const run = (
    work: Promise<{ ok: true } | { ok: false; error: Parameters<typeof toast>[0] }>,
    done: string,
  ) => {
    setBusy(true);
    void work.then((res) => {
      setBusy(false);
      if (!res.ok) {
        const reason = res.error.details?.reason;
        if (reason === 'last_stage') note(t('last'), { tone: 'error' });
        else if (reason === 'stage_cap') note(t('cap'), { tone: 'error' });
        else if (reason === 'name_taken') note(t('taken'), { tone: 'error' });
        else toast(res.error);
        return;
      }
      note(done);
      setName('');
      setRemoving(null);
      router.refresh();
    });
  };

  const order = (ids: string[]) => run(reorderStages({ projectId, ids }), t('reordered'));

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <p className="text-sx-muted">{t('help')}</p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const next = name.trim();
          if (!next) return;
          run(createStage({ projectId, name: next }), t('added'));
        }}
      >
        <Field label={t('name')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
        </Field>
        <Button type="submit" variant="primary" loading={busy}>
          {busy ? t('adding') : t('add')}
        </Button>
      </form>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {stages.map((stage, index) => (
          <li
            key={stage.id}
            className="flex flex-wrap items-center gap-2 rounded-card border border-sx-border bg-sx-paper p-3"
          >
            <StageName
              stage={stage}
              disabled={busy}
              onRename={(next) =>
                run(renameStage({ projectId, id: stage.id, name: next }), t('renamed'))
              }
            />
            <span className="text-label text-sx-muted">{stage.leadCount}</span>
            <Button
              size="sm"
              disabled={index === 0 || busy}
              aria-label={t('up', { name: stage.name })}
              onClick={() => {
                const ids = stages.map((s) => s.id);
                const swap = ids[index - 1];
                const cur = ids[index];
                if (!swap || !cur) return;
                ids[index - 1] = cur;
                ids[index] = swap;
                order(ids);
              }}
            >
              {t('up', { name: stage.name })}
            </Button>
            <Button
              size="sm"
              disabled={index === stages.length - 1 || busy}
              aria-label={t('down', { name: stage.name })}
              onClick={() => {
                const ids = stages.map((s) => s.id);
                const swap = ids[index + 1];
                const cur = ids[index];
                if (!swap || !cur) return;
                ids[index + 1] = cur;
                ids[index] = swap;
                order(ids);
              }}
            >
              {t('down', { name: stage.name })}
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                const other = stages.find((s) => s.id !== stage.id);
                setMoveTo(other?.id ?? '');
                setRemoving(stage);
              }}
            >
              {t('delete', { name: stage.name })}
            </Button>
          </li>
        ))}
      </ol>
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
              options={stages
                .filter((s) => s.id !== removing.id)
                .map((s) => ({ value: s.id, label: s.name }))}
            />
          </Field>
        ) : (
          <p className="text-sx-muted">{t('help')}</p>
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
  return (
    <form
      className="flex min-w-0 flex-1 items-center gap-2"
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
      <Button type="submit" size="sm" disabled={disabled || value.trim() === stage.name}>
        {t('rename')}
      </Button>
    </form>
  );
}
