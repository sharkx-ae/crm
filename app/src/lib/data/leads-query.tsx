import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type LeadFilters, NO_FILTERS } from '../leads/filters.ts';
import { settledProject } from '../session/project-choice.ts';
import { useProject } from '../session/project-context.tsx';
import { useSession } from '../session/session-context.tsx';

// The Leads tab's search, tab and filters, shared with the filters sheet (a separate route). In memory only.
export { type LeadFilters, NO_FILTERS, onlyFilter } from '../leads/filters.ts';

/** Filters that are set besides the tab and the search words (what the filter button's badge counts). */
export const activeFilterCount = (f: LeadFilters) =>
  (f.source ? 1 : 0) + (f.owner ? 1 : 0) + (f.received !== 'all' ? 1 : 0);

export const hasAnyFilter = (f: LeadFilters) =>
  f.tab !== 'all' || f.q !== '' || activeFilterCount(f) > 0;

type Api = {
  filters: LeadFilters;
  set: (patch: Partial<LeadFilters>) => void;
  clear: () => void;
  /** What the list last loaded, for the filters sheet: "Show N leads", the sources to pick, the owners (staff). */
  page: PageMeta;
  reportPage: (p: PageMeta) => void;
};

export type PageMeta = { total: number; sources: string[]; owners: { id: string; name: string }[] };
const NO_PAGE: PageMeta = { total: 0, sources: [], owners: [] };

const Ctx = createContext<Api | null>(null);

export function LeadsQueryProvider({ children }: { children: ReactNode }) {
  const [filters, setFilters] = useState<LeadFilters>(NO_FILTERS);
  const [page, setPage] = useState<PageMeta>(NO_PAGE);
  const set = useCallback(
    (patch: Partial<LeadFilters>) => setFilters((f) => ({ ...f, ...patch })),
    [],
  );
  const clear = useCallback(() => setFilters(NO_FILTERS), []);
  // Another client project starts with clean filters, whoever changed it: the picker, a tapped notification, or a
  // project that was taken away (M10 S8). Reading the same one again (a saved time zone or website, M17 S4) keeps them.
  const signedIn = useSession().state.status === 'signedIn';
  const project = useProject();
  const projectId = project.status === 'ready' ? (project.project?.id ?? null) : null;
  const owner = useRef<string | null>(null);
  useEffect(() => {
    const next = settledProject(owner.current, { signedIn, status: project.status, projectId });
    if (next === owner.current) return;
    owner.current = next;
    setFilters(NO_FILTERS);
    setPage(NO_PAGE);
  }, [signedIn, project.status, projectId]);
  const value = useMemo(
    () => ({ filters, set, clear, page, reportPage: setPage }),
    [filters, set, clear, page],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLeadsQuery(): Api {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useLeadsQuery needs <LeadsQueryProvider>');
  return ctx;
}
