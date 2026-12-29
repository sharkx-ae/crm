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
import { newestOnly } from '../data/latest-gate.ts';
import { clearForProjectChange, clearForSignOut } from '../data/store-registry.ts';
import { removeLeftovers } from '../files/leftovers.ts';
import { canChoose, openProject, resolveProject, sameOptionIds } from './project-choice.ts';
import { useSession } from './session-context.tsx';

// Which client project the tabs show (R6 wording: the tenant is a "client project"). Staff see every client project; a
// client user sees the ones it belongs to (R17, M10 S8). Anyone with more than one chooses, and the choice lives in
// memory only. A person with one project never sees a picker.
type ProjectApi = {
  /**
   * Show a client project that may be new (a row in Connections or Client projects, a tapped notification): in the list it
   * is chosen at once; if not, the list is asked for again first. True only when that project is now the chosen one, so
   * nothing opens for it before that (M23-17).
   */
  open: (id: string, isCurrent?: () => boolean) => Promise<boolean>;
  /**
   * Ask for the options again; with an id, that client project (a new one) is the one shown then. Also while the list is
   * loading: what was asked before a save may hold the old values, so it is asked anew. What is on screen stays until an
   * answer comes, also when a request fails, so a form the person is typing in is not taken away; only a project that is not in
   * the list yet waits.
   */
  reload: (id?: string) => void;
} & (
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | {
      status: 'ready';
      options: ProjectOption[];
      /** null when there is none: an agency without client projects, or a client user whose last one was taken away. */
      project: ProjectOption | null;
      canChoose: boolean;
      /** Show another client project. An id that is not one of the options is ignored. */
      select: (id: string) => void;
    }
);

const ProjectContext = createContext<ProjectApi>({
  status: 'loading',
  reload: () => undefined,
  open: async () => false,
});

type Loaded = { options: ProjectOption[] } | { error: unknown } | null;

// After a 404, ask for the options again at most this often.
const RECHECK_MS = 3000;
// After a re-read that failed while a list is on screen, ask again after this long.
const REREAD_MS = 15_000;

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { state, api, onNotFound } = useSession();
  const signedIn = state.status === 'signedIn';
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const options = loaded && 'options' in loaded ? loaded.options : null;
  const optionsRef = useRef<ProjectOption[] | null>(null);
  optionsRef.current = options;
  // The list is asked for from four places at once (here, `reload`, `open`, after a 404) and the answers can come in any
  // order. One asked for before the list in use is dropped: it could be without the client project that is on screen.
  const lists = useRef(newestOnly()).current;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `nonce` is the manual reload trigger
  useEffect(() => {
    if (!signedIn) {
      // Sign-out empties everything held in memory (M0 decision 5).
      setLoaded(null);
      setChosen(null);
      clearForSignOut(); // the one list: lib/data/store-registry.ts
      // Also the first run after the app starts: an export file or a picked file left by a kill goes now (M18 S2, M23-37).
      removeLeftovers();
      return;
    }
    let live = true;
    const use = lists.ask();
    let again: ReturnType<typeof setTimeout> | undefined;
    api.projects().then(
      (res) => live && use() && setLoaded({ options: res.options }),
      (error) => {
        if (!live) return;
        // What is on screen stays, with a form the person is typing in. It may hold an old name or time zone, so the
        // list (a read, never a save) is asked for again until it comes.
        if (optionsRef.current) again = setTimeout(() => setNonce((n) => n + 1), REREAD_MS);
        else setLoaded({ error });
      },
    );
    return () => {
      live = false;
      clearTimeout(again);
    };
  }, [signedIn, api, nonce, lists]);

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
      const use = lists.ask();
      api
        .projects()
        .then((res) => {
          if (!live || !use()) return;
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
  }, [signedIn, api, onNotFound, lists]);

  const reload = useCallback(
    (id?: string) => {
      const wanted = typeof id === 'string' ? id : null; // as an onPress handler it gets an event
      if (wanted) setChosen(wanted);
      // Without a list, or for a project that is not in it yet, there is nothing right to show: loading.
      const known = optionsRef.current;
      if (!known || (wanted && !known.some((o) => o.id === wanted))) {
        setLoaded(null);
        optionsRef.current = null;
      }
      if (wanted) lists.dropAsked(); // what was asked before may be without it
      setNonce((n) => n + 1);
    },
    [lists],
  );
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
      let use = () => true;
      const res = await openProject(
        optionsRef.current,
        id,
        async () => {
          use = lists.ask();
          return (await api.projects()).options;
        },
        current,
      );
      if (res.options) {
        // A newer list came first, or is on its way: that one says whether the client project is there.
        if (!use()) {
          if (!optionsRef.current?.some((o) => o.id === id)) return false;
        } else {
          optionsRef.current = res.options;
          setLoaded({ options: res.options });
        }
      }
      if (res.ok) setChosen(id);
      return res.ok;
    },
    [api, lists],
  );
  const select = useCallback((id: string) => {
    const known = optionsRef.current;
    if (known && !known.some((o) => o.id === id)) return;
    setChosen(id);
  }, []);

  const value = useMemo<ProjectApi>(() => {
    if (!loaded) return { status: 'loading', reload, open };
    if ('error' in loaded) return { status: 'error', error: loaded.error, reload, open };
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
    if (value.status !== 'ready') return; // loading, or not loaded: no change of project
    // Also when none is left (the last one was taken away).
    if (shown.current && shown.current !== projectId) {
      clearForProjectChange(); // the one list: lib/data/store-registry.ts
    }
    shown.current = projectId;
  }, [value.status, projectId]);
  useEffect(() => {
    if (!signedIn) shown.current = null;
  }, [signedIn]);

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export const useProject = () => useContext(ProjectContext);
