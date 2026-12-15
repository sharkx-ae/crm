import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ProjectOption } from '../../contracts/projects.ts';
import { inboxStore } from '../data/inbox-store.ts';
import { leadStore } from '../data/lead-store.ts';
import { taskStore } from '../data/task-store.ts';
import { useSession } from './session-context.tsx';

// Which client project the tabs show (R6 wording: the tenant is a "client project"). A client user has exactly one,
// so it never sees a picker; staff see every client project and choose, and the choice lives in memory only.
type ProjectApi =
  | { status: 'loading' }
  | { status: 'error'; error: unknown; reload: () => void }
  | {
      status: 'ready';
      options: ProjectOption[];
      /** null only when staff have no client project at all. */
      project: ProjectOption | null;
      canChoose: boolean;
      select: (id: string) => void;
      reload: () => void;
    };

const ProjectContext = createContext<ProjectApi>({ status: 'loading' });

type Loaded = { options: ProjectOption[] } | { error: unknown } | null;

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { state, api } = useSession();
  const signedIn = state.status === 'signedIn';
  const role = state.status === 'signedIn' ? state.me.role : null;
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `nonce` is the manual reload trigger
  useEffect(() => {
    if (!signedIn) {
      // Sign-out empties everything held in memory (M0 decision 5).
      setLoaded(null);
      setChosen(null);
      leadStore.clear();
      inboxStore.clear();
      taskStore.clear();
      return;
    }
    let live = true;
    setLoaded(null);
    api.projects().then(
      (res) => live && setLoaded({ options: res.options }),
      (error) => live && setLoaded({ error }),
    );
    return () => {
      live = false;
    };
  }, [signedIn, api, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const select = useCallback((id: string) => setChosen(id), []);

  const value = useMemo<ProjectApi>(() => {
    if (!loaded) return { status: 'loading' };
    if ('error' in loaded) return { status: 'error', error: loaded.error, reload };
    const { options } = loaded;
    const project = options.find((o) => o.id === chosen) ?? options[0] ?? null;
    return {
      status: 'ready',
      options,
      project,
      canChoose: role !== 'client' && options.length > 1,
      select,
      reload,
    };
  }, [loaded, chosen, role, select, reload]);

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export const useProject = () => useContext(ProjectContext);
