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
import type { ProjectOption } from '../../contracts/projects.ts';
import { faviconCache } from '../clients/favicon.ts';
import { contactStore } from '../data/contact-store.ts';
import { inboxStore } from '../data/inbox-store.ts';
import { integrationsStore } from '../data/integrations-store.ts';
import { leadStore } from '../data/lead-store.ts';
import { numberFilter } from '../data/number-filter.ts';
import { pipelineStore } from '../data/pipeline-store.ts';
import { reportsStore } from '../data/reports-store.ts';
import { taskStore } from '../data/task-store.ts';
import { ticketStore } from '../data/ticket-store.ts';
import { removeExports } from '../export/temp-file.ts';
import { canChoose, openProject, resolveProject, sameOptionIds } from './project-choice.ts';
import { useSession } from './session-context.tsx';

// Which client project the tabs show (R6 wording: the tenant is a "client project"). Staff see every client project; a
// client user sees the ones it belongs to (R17, M10 S8). Anyone with more than one chooses, and the choice lives in
// memory only. A person with one project never sees a picker.
type ProjectApi =
  | { status: 'loading' }
  | { status: 'error'; error: unknown; reload: () => void }
  | {
      status: 'ready';
      options: ProjectOption[];
      /** null only when staff have no client project at all. */
      project: ProjectOption | null;
      canChoose: boolean;
      /** Show another client project. An id that is not one of the options is ignored. */
      select: (id: string) => void;
      /**
       * Show a client project that may be new (a row in Connections, a tapped notification): in the list it is chosen
       * at once; if not, the list is asked for again first. True only when that project is now the chosen one, so
       * nothing opens for it before that (M23-17).
       */
      open: (id: string, isCurrent?: () => boolean) => Promise<boolean>;
      /** Ask for the options again; with an id, that client project (a new one) is the one shown then. */
      reload: (id?: string) => void;
    };

const ProjectContext = createContext<ProjectApi>({ status: 'loading' });

type Loaded = { options: ProjectOption[] } | { error: unknown } | null;

// After a 404, ask for the options again at most this often.
const RECHECK_MS = 3000;

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { state, api, onNotFound } = useSession();
  const signedIn = state.status === 'signedIn';
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const options = loaded && 'options' in loaded ? loaded.options : null;
  const optionsRef = useRef<ProjectOption[] | null>(null);
  optionsRef.current = options;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `nonce` is the manual reload trigger
  useEffect(() => {
    if (!signedIn) {
      // Sign-out empties everything held in memory (M0 decision 5).
      setLoaded(null);
      setChosen(null);
      faviconCache.clear();
      leadStore.clear();
      inboxStore.clear();
      taskStore.clear();
      ticketStore.clear();
      numberFilter.clear();
      contactStore.clear();
      reportsStore.clear();
      pipelineStore.clear();
      integrationsStore.clear();
      // Also the first run after the app starts: an export file left by a force-close goes now (M18 S2).
      removeExports();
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

  // Access to the open project can be taken away while the app is open: the api then answers 404. Ask for the options
  // again, quietly (no loading state); when the project is gone, the first one left takes its place.
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    let busy = false;
    let last = 0;
    const stop = onNotFound(() => {
      const now = Date.now();
      if (busy || now - last < RECHECK_MS) return;
      busy = true;
      last = now;
      api
        .projects()
        .then((res) => {
          if (!live) return;
          setLoaded((cur) =>
            cur && 'options' in cur && sameOptionIds(cur.options, res.options)
              ? cur
              : { options: res.options },
          );
        })
        .catch(() => undefined) // a failed re-check changes nothing
        .finally(() => {
          busy = false;
        });
    });
    return () => {
      live = false;
      stop();
    };
  }, [signedIn, api, onNotFound]);

  const reload = useCallback((id?: string) => {
    if (typeof id === 'string') setChosen(id); // as an onPress handler it gets an event
    setNonce((n) => n + 1);
  }, []);
  // Moves on at every sign-in and sign-out, so an answer asked for by an earlier session is never used.
  const sessionEpoch = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `signedIn` is the trigger
  useEffect(() => {
    sessionEpoch.current += 1;
  }, [signedIn]);
  const open = useCallback(
    async (id: string, isCurrent: () => boolean = () => true) => {
      const epoch = sessionEpoch.current;
      const current = () => epoch === sessionEpoch.current && isCurrent();
      const res = await openProject(
        optionsRef.current,
        id,
        async () => (await api.projects()).options,
        current,
      );
      if (res.options) {
        optionsRef.current = res.options;
        setLoaded({ options: res.options });
      }
      if (res.ok) setChosen(id);
      return res.ok;
    },
    [api],
  );
  const select = useCallback((id: string) => {
    const known = optionsRef.current;
    if (known && !known.some((o) => o.id === id)) return;
    setChosen(id);
  }, []);

  const value = useMemo<ProjectApi>(() => {
    if (!loaded) return { status: 'loading' };
    if ('error' in loaded) return { status: 'error', error: loaded.error, reload };
    const project = resolveProject(loaded.options, chosen);
    return {
      status: 'ready',
      options: loaded.options,
      project,
      canChoose: canChoose(loaded.options),
      select,
      open,
      reload,
    };
  }, [loaded, chosen, select, open, reload]);

  // Another client project: nothing of the old one may stay in memory on any tab (M10 S8). This also covers a project
  // that was taken away. The leads filters reset on the same change (see LeadsQueryProvider).
  const projectId = value.status === 'ready' ? (value.project?.id ?? null) : null;
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!projectId) return;
    if (shown.current && shown.current !== projectId) {
      leadStore.clear();
      inboxStore.clear();
      taskStore.clear();
      ticketStore.clear();
      numberFilter.clear();
      contactStore.clear();
      reportsStore.clear();
      pipelineStore.clear();
      integrationsStore.clear();
    }
    shown.current = projectId;
  }, [projectId]);
  useEffect(() => {
    if (!signedIn) shown.current = null;
  }, [signedIn]);

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export const useProject = () => useContext(ProjectContext);
