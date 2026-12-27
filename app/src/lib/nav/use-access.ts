import { useProject } from '../session/project-context.tsx';
import { useMe } from '../session/session-context.tsx';

/**
 * Who is asking, for the route table. The client projects are the ones the api listed last, not the ones of the sign-in:
 * access can be given or taken away while the app is open.
 */
export function useAccess() {
  const me = useMe();
  const project = useProject();
  if (project.status !== 'ready') return { me, projectId: null };
  return {
    me: me.role === 'client' ? { ...me, projectIds: project.options.map((o) => o.id) } : me,
    projectId: project.project?.id ?? null,
  };
}
