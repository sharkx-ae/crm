import { useRef, useState } from 'react';
import type { LeadStatus } from '../../contracts/common.ts';
import type { ConversionMappingRow } from '../../contracts/conversion.ts';
import { useResource } from '../data/use-resource.ts';
import { useStillOpen } from '../nav/use-still-open.ts';
import { useSession } from '../session/session-context.tsx';
import {
  changedStatuses,
  type Draft,
  type Edits,
  type Problems,
  problemsOf,
  requestOf,
  type SaveOutcome,
  saveStatuses,
  shownDraft,
} from './mapping.ts';

/**
 * The mapping table of one client project: the saved rows, what was typed over them, and the save. The caller is keyed
 * by project, so nothing typed for one is ever carried into another.
 */
export function useMappings(projectId: string) {
  const { api } = useSession();
  const resource = useResource(projectId, () => api.conversionMappings(projectId));
  const [edits, setEdits] = useState<Edits>({});
  const [problems, setProblems] = useState<Problems>({});
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const stillOpen = useStillOpen();

  const rows = resource.status === 'ready' ? resource.data.items : [];
  const dirty = changedStatuses(rows, edits).length > 0;

  const edit = (row: ConversionMappingRow, patch: Partial<Draft>) => {
    setEdits((all) => ({ ...all, [row.status]: { ...shownDraft(row, all), ...patch } }));
    setProblems((all) => ({ ...all, [row.status]: undefined }));
  };
  const discard = () => {
    setEdits({});
    setProblems({});
  };

  /** null = nothing was sent: a save is already running, or a field is wrong. */
  const save = async (): Promise<SaveOutcome | 'invalid' | null> => {
    if (running.current || resource.status !== 'ready') return null;
    const found = problemsOf(rows, edits);
    setProblems(found);
    if (Object.keys(found).length > 0) return 'invalid';
    running.current = true;
    setBusy(true);
    let items = rows;
    const outcome = await saveStatuses({
      statuses: changedStatuses(rows, edits),
      stillOpen,
      send: (status: LeadStatus) => {
        const row = rows.find((r) => r.status === status) as ConversionMappingRow;
        return api.saveConversionMapping(projectId, status, requestOf(shownDraft(row, edits)));
      },
      onSaved: (saved) => {
        items = items.map((r) => (r.status === saved.status ? saved : r));
        resource.setData({ items });
        setEdits((all) => ({ ...all, [saved.status]: undefined }));
      },
    });
    running.current = false;
    setBusy(false);
    return outcome;
  };

  return { resource, rows, edits, problems, busy, dirty, edit, discard, save, stillOpen };
}
