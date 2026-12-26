'use client';

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { LeadStatus } from '../../contracts/common.ts';
import type { LeadDetail, LeadsPage } from '../../contracts/leads.ts';

// What the person just did, shown at once: a mark or a new owner changes the row, the counts and the open lead on the
// spot, while the server call and the refresh that follows catch up. A patch is dropped when the server's data agrees
// with it (or, if the call failed, by `revert`). Outside a provider (a client overview, a test) it does nothing.
export type LeadPatch = {
  /** The status before the first status patch, so the counts can move one from there to here. */
  from?: LeadStatus;
  status?: LeadStatus;
  reason?: string | null;
  ownerId?: string | null;
  ownerName?: string | null;
  /** The lead was deleted (L7): its row leaves the page and the counts, and the open drawer goes with it. */
  deleted?: true;
  /** Edited details (L7), as the server's row now shows them. */
  name?: string | null;
  phone?: string | null;
  phoneDisplay?: string | null;
  email?: string | null;
  campaign?: string | null;
  services?: string | null;
  product?: string | null;
  appointmentAt?: string | null;
};
type Change = Partial<Omit<LeadPatch, 'from'>>;

type Overlay = {
  data: LeadsPage;
  detail: LeadDetail | null;
  patch: (id: string, current: LeadStatus | undefined, change: Change) => void;
  revert: (id: string) => void;
};
const OverlayContext = createContext<Overlay | null>(null);

const TAB = { new: 'unreviewed', mql: 'mql', sql: 'sql', not_qualified: 'not_qualified' } as const;

const EDITED = [
  'name',
  'phone',
  'phoneDisplay',
  'email',
  'campaign',
  'services',
  'product',
  'appointmentAt',
] as const;

function applyToRow<R extends { id: string; status: LeadStatus; reason: string | null }>(
  row: R,
  patch: LeadPatch | undefined,
): R {
  if (!patch) return row;
  const next = { ...row } as R & { ownerId?: string | null; ownerName?: string | null };
  if (patch.status !== undefined) {
    next.status = patch.status;
    next.reason = patch.status === 'not_qualified' ? (patch.reason ?? null) : null;
  }
  if ('ownerId' in next && patch.ownerId !== undefined) next.ownerId = patch.ownerId;
  if ('ownerName' in next && patch.ownerName !== undefined) next.ownerName = patch.ownerName;
  for (const key of EDITED) {
    const value = patch[key];
    if (value !== undefined && key in next) (next as Record<string, unknown>)[key] = value;
  }
  return next;
}

function applyToPage(data: LeadsPage, patches: Record<string, LeadPatch>): LeadsPage {
  const entries = Object.entries(patches);
  if (entries.length === 0) return data;
  const counts = { ...data.counts };
  for (const [, p] of entries) {
    if (p.status === undefined || p.from === undefined || p.status === p.from) continue;
    counts[TAB[p.from]] -= 1;
    counts[TAB[p.status]] += 1;
  }
  const total = { n: data.total };
  const rows: LeadsPage['rows'] = [];
  for (const row of data.rows) {
    const p = patches[row.id];
    if (!p?.deleted) {
      rows.push(applyToRow(row, p) as never);
      continue;
    }
    // A deleted row leaves its tab's count and "All", as the server's next answer will.
    counts[TAB[p.status ?? row.status]] -= 1;
    counts.all -= 1;
    total.n -= 1;
  }
  return { ...data, counts, total: total.n, rows } as LeadsPage;
}

function applyToDetail(detail: LeadDetail | null, patches: Record<string, LeadPatch>) {
  if (!detail) return detail;
  const patch = patches[detail.lead.id];
  if (patch?.deleted) return null;
  return patch ? ({ ...detail, lead: applyToRow(detail.lead, patch) } as LeadDetail) : detail;
}

/** True when what the server sent already shows what the patch says. */
function settled(
  patch: LeadPatch,
  found: { status: LeadStatus; ownerId?: string | null } | undefined,
) {
  if (!found) return true;
  if (patch.deleted) return false;
  for (const key of EDITED) {
    if (
      patch[key] !== undefined &&
      key in found &&
      (found as Record<string, unknown>)[key] !== patch[key]
    ) {
      return false;
    }
  }
  if (patch.status !== undefined && found.status !== patch.status) return false;
  if (patch.ownerId !== undefined && 'ownerId' in found && found.ownerId !== patch.ownerId) {
    return false;
  }
  return true;
}

export function LeadOverlayProvider({
  data,
  detail,
  children,
}: {
  data: LeadsPage;
  detail: LeadDetail | null;
  children: (shown: { data: LeadsPage; detail: LeadDetail | null }) => ReactNode;
}) {
  const [patches, setPatches] = useState<Record<string, LeadPatch>>({});

  // New data from the server: forget the patches it already agrees with.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the server data changes, not when a patch is added
  useEffect(() => {
    setPatches((prev) => {
      const ids = Object.keys(prev);
      if (ids.length === 0) return prev;
      const next = { ...prev };
      for (const id of ids) {
        const patch = prev[id] as LeadPatch;
        const found =
          data.rows.find((r) => r.id === id) ?? (detail?.lead.id === id ? detail.lead : undefined);
        if (settled(patch, found)) delete next[id];
      }
      return Object.keys(next).length === ids.length ? prev : next;
    });
  }, [data, detail]);

  const patch = useCallback((id: string, current: LeadStatus | undefined, change: Change) => {
    setPatches((prev) => {
      const before = prev[id];
      const from = before?.from ?? (change.status !== undefined ? current : undefined);
      return { ...prev, [id]: { ...before, ...change, from } };
    });
  }, []);
  const revert = useCallback((id: string) => {
    setPatches((prev) => {
      const { [id]: _gone, ...rest } = prev;
      return rest;
    });
  }, []);

  const shown = useMemo(
    () => ({ data: applyToPage(data, patches), detail: applyToDetail(detail, patches) }),
    [data, detail, patches],
  );
  const value = useMemo<Overlay>(() => ({ ...shown, patch, revert }), [shown, patch, revert]);

  return <OverlayContext.Provider value={value}>{children(shown)}</OverlayContext.Provider>;
}

/** Show a change at once. Returns the way back, for when the server refuses it. */
export function useLeadPatch() {
  const overlay = useContext(OverlayContext);
  return {
    patch: overlay?.patch ?? (() => {}),
    revert: overlay?.revert ?? (() => {}),
  };
}
